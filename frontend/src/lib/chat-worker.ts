import { defaultSettings, type Settings } from './config'
import { probeWebGpu, WebGpuModel } from './engine/webgpu'
import { WasmModel } from './engine/wasm'
import type { BackendKind, InferenceEngine } from './engine/types'
import { isStopToken, sampleNext } from './inference'
import type { StreamRequest, WorkerCommand, WorkerEvent } from './stream-protocol'

const STAGE_MAX_SEQ = 512

interface ActiveRequest {
  req: StreamRequest
  cancelled: boolean
  cancelAt: number
  started: boolean
  sentenceStop: boolean
}

let chatSession: InferenceEngine | null = null
let stageSession: InferenceEngine | null = null
let kind: BackendKind = 'wasm'
let fallbackReason: string | null = null
let initPromise: Promise<void> | null = null
const queues: Record<'chat' | 'stage', Promise<void>> = {
  chat: Promise.resolve(),
  stage: Promise.resolve(),
}
const active = new Map<string, ActiveRequest>()

function post(event: WorkerEvent) {
  self.postMessage(event)
}

function makeSettings(req: StreamRequest): Settings {
  return {
    ...defaultSettings(),
    temperature: req.temperature,
    topP: req.topP,
    maxNew: req.maxNewTokens,
    repPenalty: req.repPenalty,
  }
}

async function initModel(weights: ArrayBuffer, maxSeq: number): Promise<void> {
  if (initPromise) return initPromise
  initPromise = (async () => {
    const raw = new Uint8Array(weights)
    const wlen = raw.byteLength
    const probe = await probeWebGpu()
    if (probe) {
      try {
        const model = await WebGpuModel.create(probe.device, raw)
        chatSession = await model.createSession(maxSeq)
        stageSession = await model.createSession(STAGE_MAX_SEQ)
        kind = 'webgpu'
        fallbackReason = null
        self.postMessage({ type: 'ready', kind, fallbackReason, maxSeq, stageMaxSeq: STAGE_MAX_SEQ })
        return
      } catch (err) {
        probe.device.destroy()
        fallbackReason = err instanceof Error ? err.message : String(err)
      }
    }
    const wasmUrl = new URL('../haidass_engine.wasm', self.location.href).href
    const { model, writeWeights } = await WasmModel.create(wlen, maxSeq, wasmUrl)
    writeWeights(raw, 0)
    model.finishInit()
    chatSession = model.firstSession()
    stageSession = model.createSession(STAGE_MAX_SEQ)
    kind = 'wasm'
    self.postMessage({ type: 'ready', kind, fallbackReason, maxSeq, stageMaxSeq: STAGE_MAX_SEQ })
  })()
  return initPromise
}

async function runRequest(req: StreamRequest): Promise<void> {
  const record = active.get(req.id)
  if (!record) return
  const session = req.lane === 'stage' ? stageSession : chatSession
  if (!session) {
    post({ type: 'error', id: req.id, lane: req.lane, message: 'model not ready' })
    active.delete(req.id)
    return
  }
  const startedAt = Date.now()
  post({ type: 'started', id: req.id, lane: req.lane, startedAt })
  record.started = true
  const tokenIds: number[] = []
  try {
    await session.reset()
    if (record.cancelled) {
      postCancelled(record, tokenIds)
      return
    }
    let logits = await session.prefill(req.inputIds, () => record.cancelled)
    if (!logits) {
      postCancelled(record, tokenIds)
      return
    }
    const settings = makeSettings(req)
    let reason: 'stop' | 'max' | 'sentence' = 'max'
    for (let step = 0; step < req.maxNewTokens; step++) {
      if (record.cancelled) {
        postCancelled(record, tokenIds)
        return
      }
      const next = sampleNext(logits, tokenIds, settings)
      if (isStopToken(next)) {
        reason = 'stop'
        break
      }
      tokenIds.push(next)
      post({
        type: 'token',
        id: req.id,
        lane: req.lane,
        index: tokenIds.length - 1,
        tokenId: next,
      })
      if (record.sentenceStop && req.stopAtSentence) {
        // Client requested sentence stop after decoding this token.
        record.cancelled = true
        postCancelled(record, tokenIds, 'sentence')
        return
      }
      if (step + 1 >= req.maxNewTokens) {
        reason = 'max'
        break
      }
      logits = await session.step(next)
    }
    post({
      type: 'done',
      id: req.id,
      lane: req.lane,
      reason,
      tokenIds,
      tokens: tokenIds.length,
    })
  } catch (err) {
    post({
      type: 'error',
      id: req.id,
      lane: req.lane,
      message: err instanceof Error ? err.message : String(err),
    })
  } finally {
    active.delete(req.id)
  }
}

function postCancelled(record: ActiveRequest, tokenIds: number[], reason: 'cancel' | 'sentence' = 'cancel') {
  const latency = record.cancelAt ? Math.max(0, Date.now() - record.cancelAt) : 0
  post({
    type: 'cancelled',
    id: record.req.id,
    lane: record.req.lane,
    tokenIds,
    tokens: tokenIds.length,
    cancelLatencyMs: latency,
  })
  void reason
}

self.onmessage = (event: MessageEvent<WorkerCommand | { type: 'init'; weights: ArrayBuffer; maxSeq: number }>) => {
  const msg = event.data
  if (!msg || typeof msg !== 'object') return
  if (msg.type === 'init') {
    void initModel(msg.weights, msg.maxSeq).catch((err) => {
      self.postMessage({ type: 'init-error', message: err instanceof Error ? err.message : String(err) })
    })
    return
  }
  if (msg.type === 'cancel') {
    const record = active.get(msg.id)
    if (record) {
      record.cancelled = true
      record.cancelAt = record.cancelAt || Date.now()
    }
    return
  }
  if (msg.type !== 'generate') return
  const record: ActiveRequest = {
    req: msg,
    cancelled: false,
    cancelAt: 0,
    started: false,
    sentenceStop: false,
  }
  active.set(msg.id, record)
  const lane = msg.lane
  queues[lane] = queues[lane].then(() => runRequest(msg))
}
