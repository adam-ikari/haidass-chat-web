import { MODEL_BASE, type Settings } from './config'

export interface FastReplyOptions {
  system: string
  user: string
  settings: Settings
  maxNew: number
  onToken?: (text: string, tokens: number) => void
  shouldStop?: () => boolean
}

export interface FastTokensOptions {
  ids: number[]
  settings: Settings
  maxNew: number
  onToken?: (text: string, tokens: number) => void
  shouldStop?: () => boolean
}

export interface FastReplyResult {
  text: string
  tokens: number
  stopped: boolean
}

interface CurrentJob {
  id: number
  shouldStop?: () => boolean
  onToken?: (text: string, tokens: number) => void
  resolve: (result: FastReplyResult) => void
  reject: (err: Error) => void
}

let worker: Worker | null = null
let nextId = 1
let current: CurrentJob | null = null
let initialized = false

function rootUrl(): string {
  return new URL('./', window.location.href).href
}

function ensureWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./fast-worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (event: MessageEvent) => {
    const msg = event.data as
      | { type: 'ready'; backend: string }
      | { type: 'preload-error'; message: string }
      | { type: 'token'; id: number; text: string; tokens: number }
      | { type: 'done'; id: number; text: string; tokens: number; cancelled: boolean }
      | { type: 'error'; id: number; message: string }
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'ready') {
      return
    }
    if (msg.type === 'preload-error') {
      console.warn(`fast worker preload failed: ${msg.message}`)
      return
    }
    if (!current || msg.id !== current.id) return
    const job = current
    if (msg.type === 'token') {
      if (job.shouldStop?.()) {
        cancelFastReply()
        return
      }
      job.onToken?.(msg.text, msg.tokens)
    } else if (msg.type === 'done') {
      current = null
      job.resolve({ text: msg.text, tokens: msg.tokens, stopped: msg.cancelled })
    } else if (msg.type === 'error') {
      current = null
      job.reject(new Error(msg.message))
    }
  }
  w.onerror = (event) => {
    console.warn('fast worker script error', event.message)
    const err = new Error(event.message || 'fast model worker failed')
    if (current) {
      current.reject(err)
      current = null
    }
    worker?.terminate()
    worker = null
    initialized = false
  }
  worker = w
  return w
}

function postInit(w: Worker): void {
  if (initialized) return
  initialized = true
  w.postMessage({ type: 'init', rootUrl: rootUrl(), modelBase: MODEL_BASE })
}

/** Start loading the fast engine in a worker after the main model becomes ready. */
export function warmFastModel(): void {
  if (typeof Worker === 'undefined') return
  try {
    postInit(ensureWorker())
  } catch (err) {
    console.warn('fast worker unavailable', err)
  }
}

export function cancelFastReply(): void {
  if (!current) return
  const job = current
  current = null
  if (worker) worker.postMessage({ type: 'cancel', id: job.id })
  job.resolve({ text: '', tokens: 0, stopped: true })
}

function postGenerate(payload: Record<string, unknown>, opts: {
  shouldStop?: () => boolean
  onToken?: (text: string, tokens: number) => void
}): Promise<FastReplyResult> {
  if (typeof Worker === 'undefined') {
    return Promise.reject(new Error('fast worker unsupported'))
  }
  if (current) cancelFastReply()
  const w = ensureWorker()
  postInit(w)
  const id = nextId++
  return new Promise<FastReplyResult>((resolve, reject) => {
    current = { id, ...opts, resolve, reject }
    w.postMessage({
      type: 'generate',
      id,
      stream: Boolean(opts.onToken),
      ...payload,
    })
  })
}

export function generateFastReply(opts: FastReplyOptions): Promise<FastReplyResult> {
  return postGenerate(
    { system: opts.system, user: opts.user, settings: opts.settings, maxNew: opts.maxNew },
    { onToken: opts.onToken, shouldStop: opts.shouldStop },
  )
}

/** Generate from already-built prompt token ids (full context from buildContext). */
export function generateFastTokens(opts: FastTokensOptions): Promise<FastReplyResult> {
  return postGenerate(
    { ids: opts.ids, settings: opts.settings, maxNew: opts.maxNew },
    { onToken: opts.onToken, shouldStop: opts.shouldStop },
  )
}
