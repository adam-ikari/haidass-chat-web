import {
  deleteSmallModel,
  downloadSmallModel,
  getSmallModelStatus,
  hasAnyModelFiles,
  type SmallModelDownloadCallbacks,
  type SmallModelStatus,
} from './small-model'
import { LEGACY_SLOW_MODELS, SLOW_MODEL, SLOW_MTP_MODEL, SLOW_MODEL_TOTAL_BYTES } from './slow-spec'
import type { ChatMessage } from './inference'

export { SLOW_MODEL, SLOW_MTP_MODEL, SLOW_MODEL_TOTAL_BYTES } from './slow-spec'

export interface SlowReplyOptions {
  system: string
  history: ChatMessage[]
  maxNewTokens?: number
  temperature?: number
  topP?: number
  repetitionPenalty?: number
  shouldStop?: () => boolean
  onToken?: (delta: string) => void
}

export interface SlowReplyResult {
  text: string
  tokens: number
  device: 'webgpu' | 'wasm'
}

interface SlowJob {
  id: number
  opts: SlowReplyOptions
  resolve: (result: SlowReplyResult) => void
  reject: (err: Error) => void
  timer: number | null
  text: string
  stopSent: boolean
}

let worker: Worker | null = null
let nextId = 1
let current: SlowJob | null = null

/** The slow model uses fp16 hybrid attention and only runs on WebGPU. */
export function slowModelSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator
}

function settleStop(job: SlowJob): void {
  if (job.stopSent) return
  job.stopSent = true
  worker?.postMessage({ type: 'cancel', id: job.id })
}

function ensureWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./slow-worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (event: MessageEvent) => {
    const msg = event.data as
      | { type: 'started'; id: number }
      | { type: 'token'; id: number; deltaText: string }
      | { type: 'done'; id: number; text: string; tokens: number; device: 'webgpu' | 'wasm' }
      | { type: 'cancelled'; id: number; text?: string; tokens: number; device?: 'webgpu' | 'wasm'; cancelLatencyMs: number }
      | { type: 'error'; id: number; message: string }
    const job = current
    if (!job || !msg || msg.id !== job.id) return
    if (msg.type === 'started') return
    if (msg.type === 'token') {
      if (job.opts.shouldStop?.()) settleStop(job)
      job.text += msg.deltaText
      job.opts.onToken?.(msg.deltaText)
      return
    }
    if (job.timer !== null) window.clearInterval(job.timer)
    job.timer = null
    current = null
    if (msg.type === 'done') {
      job.resolve({ text: msg.text, tokens: msg.tokens, device: msg.device })
    } else if (msg.type === 'cancelled') {
      job.resolve({ text: msg.text ?? job.text.trim(), tokens: msg.tokens, device: msg.device ?? 'webgpu' })
    } else {
      job.reject(new Error(msg.message))
    }
  }
  w.onerror = (event) => {
    const err = new Error(event.message || 'slow model worker failed')
    if (current) {
      const job = current
      current = null
      if (job.timer !== null) window.clearInterval(job.timer)
      job.reject(err)
    }
    w.terminate()
    worker = null
  }
  worker = w
  return w
}

let legacyCleanup: Promise<void> | null = null

/** Remove replaced model versions only after the current version is installed or deleted. */
function cleanupLegacySlowModels(): Promise<void> {
  if (!legacyCleanup) {
    legacyCleanup = Promise.all(LEGACY_SLOW_MODELS.map((spec) => deleteSmallModel(spec)))
      .then(() => undefined)
      .catch(() => undefined)
  }
  return legacyCleanup
}

async function hasLegacySlowModelCache(): Promise<boolean> {
  for (const spec of LEGACY_SLOW_MODELS) {
    if (await hasAnyModelFiles(spec)) return true
  }
  return false
}

export async function getSlowModelStatus(): Promise<SmallModelStatus> {
  if (!slowModelSupported()) {
    return {
      cached: false,
      outdated: false,
      cachedFiles: 0,
      totalFiles: SLOW_MODEL.files.length + SLOW_MTP_MODEL.files.length,
      totalBytes: SLOW_MODEL_TOTAL_BYTES,
    }
  }
  const [status, mtpStatus, legacy] = await Promise.all([
    getSmallModelStatus(SLOW_MODEL),
    getSmallModelStatus(SLOW_MTP_MODEL),
    hasLegacySlowModelCache(),
  ])
  const combined: SmallModelStatus = {
    cached: status.cached && mtpStatus.cached,
    outdated: status.outdated || mtpStatus.outdated || legacy,
    cachedFiles: status.cachedFiles + mtpStatus.cachedFiles,
    totalFiles: status.totalFiles + mtpStatus.totalFiles,
    totalBytes: SLOW_MODEL_TOTAL_BYTES,
  }
  if (combined.cached) {
    if (legacy) void cleanupLegacySlowModels()
    return { ...combined, outdated: status.outdated || mtpStatus.outdated }
  }
  return combined
}

export async function downloadSlowModel(callbacks?: SmallModelDownloadCallbacks): Promise<void> {
  if (!slowModelSupported()) throw new Error('slow model requires WebGPU')
  const total = SLOW_MODEL_TOTAL_BYTES
  await downloadSmallModel(SLOW_MODEL, {
    onProgress: (got) => callbacks?.onProgress?.(got, total),
  })
  await downloadSmallModel(SLOW_MTP_MODEL, {
    onProgress: (got) => callbacks?.onProgress?.(SLOW_MODEL.totalBytes + got, total),
  })
  await cleanupLegacySlowModels()
}

export async function isSlowModelCached(): Promise<boolean> {
  if (!slowModelSupported()) return false
  return (await getSlowModelStatus()).cached
}

/** Stop the active slow generation as soon as the user barges in. */
export function cancelSlowReply(): void {
  if (current) settleStop(current)
}

export async function disposeSlowModel(): Promise<void> {
  if (current) {
    const job = current
    current = null
    if (job.timer !== null) window.clearInterval(job.timer)
    worker?.postMessage({ type: 'cancel', id: job.id })
    job.resolve({ text: job.text.trim(), tokens: 0, device: 'webgpu' })
  }
  if (worker) {
    worker.terminate()
    worker = null
  }
}

export async function deleteSlowModel(): Promise<void> {
  await disposeSlowModel()
  await deleteSmallModel(SLOW_MODEL)
  await deleteSmallModel(SLOW_MTP_MODEL)
  await cleanupLegacySlowModels()
}

export function generateSlowReply(opts: SlowReplyOptions): Promise<SlowReplyResult> {
  if (typeof Worker === 'undefined') {
    return Promise.reject(new Error('slow model worker unsupported'))
  }
  if (current) {
    const previous = current
    if (previous.timer !== null) window.clearInterval(previous.timer)
    previous.timer = null
    current = null
    worker?.postMessage({ type: 'cancel', id: previous.id })
    previous.resolve({ text: previous.text.trim(), tokens: 0, device: 'webgpu' })
  }
  const w = ensureWorker()
  const id = nextId++
  return new Promise<SlowReplyResult>((resolve, reject) => {
    const job: SlowJob = { id, opts, resolve, reject, timer: null, text: '', stopSent: false }
    current = job
    job.timer = window.setInterval(() => {
      if (opts.shouldStop?.()) settleStop(job)
    }, 50)
    w.postMessage({
      type: 'generate',
      id,
      rootUrl: new URL('./', window.location.href).href,
      system: opts.system,
      history: opts.history,
      maxNewTokens: opts.maxNewTokens,
      temperature: opts.temperature,
      topP: opts.topP,
      repetitionPenalty: opts.repetitionPenalty,
    })
  })
}
