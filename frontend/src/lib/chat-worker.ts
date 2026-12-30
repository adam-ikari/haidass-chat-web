import { defaultSettings, type Settings } from './config'
import { engineRegistry } from './engine/backend'
import type { BackendKind, InferenceEngine } from './engine/types'
import { isStopToken, sampleNext } from './inference'
import type { PrefillRequest, StreamRequest, WorkerCommand, WorkerEvent } from './stream-protocol'

const STAGE_MAX_SEQ = 512
const CHECKPOINT_STRIDE = 64
const MAX_CHECKPOINTS = 32
const LATEST_CHECKPOINT_SLOT = MAX_CHECKPOINTS - 1
const checkpointMeta: Record<'chat' | 'stage', Array<number[] | null>> = {
  chat: Array<number[] | null>(MAX_CHECKPOINTS).fill(null),
  stage: Array<number[] | null>(MAX_CHECKPOINTS).fill(null),
}

function matchPrefix(tokens: number[], ids: number[]): boolean {
  if (!tokens.length || tokens.length >= ids.length) return false
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] !== ids[i]) return false
  }
  return true
}

function findReusableCheckpoint(
  meta: Array<number[] | null>,
  ids: number[],
): { slot: number; length: number } {
  let bestSlot = -1
  let bestLength = -1
  for (let slot = MAX_CHECKPOINTS - 1; slot >= 1; slot--) {
    const tokens = meta[slot]
    if (!tokens || tokens.length <= bestLength || !matchPrefix(tokens, ids)) continue
    bestSlot = slot
    bestLength = tokens.length
  }
  return { slot: bestSlot, length: bestLength }
}

interface ActiveRequest {
  req: StreamRequest
  cancelled: boolean
  cancelAt: number
  started: boolean
  sentenceStop: boolean
}

let chatSession: InferenceEngine | null = null
let stageSession: InferenceEngine | null = null
let draftEpoch = 0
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

function saveProgressCheckpoint(
  session: InferenceEngine,
  meta: Array<number[] | null>,
  tokens: number[],
  position: number,
): void {
  if (position % CHECKPOINT_STRIDE !== 0) return
  const slot = position / CHECKPOINT_STRIDE
  if (slot < 1 || slot >= LATEST_CHECKPOINT_SLOT) return
  session.saveCheckpoint(slot)
  meta[slot] = tokens.slice(0, position)
}

async function runPrefill(req: PrefillRequest, epoch: number): Promise<void> {
  if (epoch !== draftEpoch || !chatSession) return
  const target = req.inputIds.slice(0, -1)
  if (target.length === 0) return
  const session = chatSession
  const meta = checkpointMeta.chat
  const shouldStop = () => epoch !== draftEpoch
  const reusable = findReusableCheckpoint(meta, target)
  let startPos = 0
  let restored = false
  if (reusable.slot >= 0) {
    restored = session.restoreCheckpoint(reusable.slot)
    if (restored) {
      startPos = reusable.length
      for (let slot = reusable.slot + 1; slot < MAX_CHECKPOINTS; slot++) meta[slot] = null
    }
  }
  if (!restored) {
    await session.reset()
    meta.fill(null)
    startPos = 0
  }
  if (shouldStop()) return
  const suffix = startPos ? target.slice(startPos) : target
  await session.prefill(suffix, shouldStop, (index) => {
    saveProgressCheckpoint(session, meta, target, startPos + index + 1)
  })
  if (shouldStop()) return
  session.saveCheckpoint(LATEST_CHECKPOINT_SLOT)
  meta[LATEST_CHECKPOINT_SLOT] = target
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
    const wasmUrl = new URL('../haidass_engine.wasm', self.location.href).href
    const loaded = await engineRegistry.load(raw, maxSeq, { wasmUrl })
    chatSession = await loaded.model.createSession(maxSeq)
    stageSession = await loaded.model.createSession(STAGE_MAX_SEQ)
    kind = loaded.kind
    fallbackReason = loaded.fallbackReason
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
  const meta = checkpointMeta[req.lane]
  const reusable = findReusableCheckpoint(meta, req.inputIds)
  let startPos = 0
  let restored = false
  if (reusable.slot >= 0) {
    restored = session.restoreCheckpoint(reusable.slot)
    if (restored) {
      startPos = reusable.length
      for (let slot = reusable.slot + 1; slot < MAX_CHECKPOINTS; slot++) meta[slot] = null
    }
  }
  if (!restored) {
    await session.reset()
    meta.fill(null)
    startPos = 0
  }
  post({
    type: 'started',
    id: req.id,
    lane: req.lane,
    startedAt,
    reusedTokens: startPos,
  })
  record.started = true
  const tokenIds: number[] = []
  try {
    if (record.cancelled) {
      postCancelled(record, tokenIds)
      return
    }
    const suffix = startPos ? req.inputIds.slice(startPos) : req.inputIds
    let logits = await session.prefill(
      suffix,
      () => record.cancelled,
      (index) => {
        saveProgressCheckpoint(session, meta, req.inputIds, startPos + index + 1)
      },
    )
    if (!logits) {
      postCancelled(record, tokenIds)
      return
    }
    session.saveCheckpoint(LATEST_CHECKPOINT_SLOT)
    meta[LATEST_CHECKPOINT_SLOT] = req.inputIds.slice()
    const settings = makeSettings(req)
    let reason: 'stop' | 'max' | 'sentence' = 'max'
    for (let step = 0; step < req.maxNewTokens; step++) {
      // Yield to the worker event loop so cancel messages and the other lane's
      // queued requests are processed between tokens instead of starving.
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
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
  if (msg.type === 'cancel-draft') {
    draftEpoch += 1
    return
  }
  if (msg.type === 'prefill') {
    const epoch = ++draftEpoch
    queues.chat = queues.chat.then(() => runPrefill(msg, epoch)).catch(() => undefined)
    return
  }
  if (msg.type !== 'generate') return
  if (msg.lane === 'chat') draftEpoch += 1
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
