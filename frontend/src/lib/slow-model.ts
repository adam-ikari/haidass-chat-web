import {
  deleteSmallModel,
  downloadSmallModel,
  getSmallModelStatus,
  hasAnyModelFiles,
  type SmallModelDownloadCallbacks,
  type SmallModelStatus,
} from './small-model'
import { LEGACY_SLOW_MODELS, SLOW_MODEL } from './slow-spec'
import type { ChatMessage } from './inference'

export { SLOW_MODEL } from './slow-spec'

export interface SlowReplyOptions {
  system: string
  history: ChatMessage[]
  maxNewTokens?: number
  temperature?: number
  topP?: number
  repetitionPenalty?: number
  shouldStop?: () => boolean
  onToken?: (cumulative: string) => void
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
}

let worker: Worker | null = null
let nextId = 1
let current: SlowJob | null = null

/** The slow model uses fp16 hybrid attention and only runs on WebGPU. */
export function slowModelSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator
}

function settleStop(job: SlowJob): void {
  if (job.timer !== null) window.clearInterval(job.timer)
  job.timer = null
  if (current === job) current = null
  worker?.postMessage({ type: 'cancel', id: job.id })
  job.resolve({ text: '', tokens: 0, device: 'wasm' })
}

function ensureWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./slow-worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (event: MessageEvent) => {
    const msg = event.data as
      | { type: 'token'; id: number; cumulative: string }
      | { type: 'done'; id: number; text: string; tokens: number; device: 'webgpu' | 'wasm'; cancelled: boolean }
      | { type: 'error'; id: number; message: string }
    const job = current
    if (!job || !msg || msg.id !== job.id) return
    if (msg.type === 'token') {
      if (job.opts.shouldStop?.()) {
        settleStop(job)
        return
      }
      job.opts.onToken?.(msg.cumulative)
      return
    }
    if (job.timer !== null) window.clearInterval(job.timer)
    job.timer = null
    current = null
    if (msg.type === 'done') {
      if (msg.cancelled || job.opts.shouldStop?.()) {
        job.resolve({ text: '', tokens: 0, device: msg.device })
      } else {
        job.resolve({ text: msg.text, tokens: msg.tokens, device: msg.device })
      }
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
      totalFiles: SLOW_MODEL.files.length,
      totalBytes: SLOW_MODEL.totalBytes,
    }
  }
  const [status, legacy] = await Promise.all([
    getSmallModelStatus(SLOW_MODEL),
    hasLegacySlowModelCache(),
  ])
  if (status.cached) {
    if (legacy) void cleanupLegacySlowModels()
    return status
  }
  return { ...status, outdated: legacy }
}

export async function downloadSlowModel(callbacks?: SmallModelDownloadCallbacks): Promise<void> {
  if (!slowModelSupported()) throw new Error('slow model requires WebGPU')
  await downloadSmallModel(SLOW_MODEL, callbacks)
  await cleanupLegacySlowModels()
}

export async function isSlowModelCached(): Promise<boolean> {
  if (!slowModelSupported()) return false
  return (await getSlowModelStatus()).cached
}

export async function disposeSlowModel(): Promise<void> {
  if (current) {
    const job = current
    current = null
    if (job.timer !== null) window.clearInterval(job.timer)
    job.resolve({ text: '', tokens: 0, device: 'wasm' })
  }
  if (worker) {
    worker.terminate()
    worker = null
  }
}

export async function deleteSlowModel(): Promise<void> {
  await disposeSlowModel()
  await deleteSmallModel(SLOW_MODEL)
  await cleanupLegacySlowModels()
}

export function generateSlowReply(opts: SlowReplyOptions): Promise<SlowReplyResult> {
  if (typeof Worker === 'undefined') {
    return Promise.reject(new Error('slow model worker unsupported'))
  }
  if (current) settleStop(current)
  const w = ensureWorker()
  const id = nextId++
  return new Promise<SlowReplyResult>((resolve, reject) => {
    const job: SlowJob = { id, opts, resolve, reject, timer: null }
    current = job
    job.timer = window.setInterval(() => {
      if (opts.shouldStop?.()) settleStop(job)
    }, 100)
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
