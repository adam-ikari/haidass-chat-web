import type { BackendKind } from './engine/types'
import type { GenerationHandle, GenerationLane, StreamHandlers, StreamRequest, WorkerEvent } from './stream-protocol'
import {
  beginInflight,
  finishStreamMetric,
  markFirstToken,
  markRequestQueued,
  markRequestStarted,
  recordDroppedToken,
} from './stream-metrics'

interface Pending {
  id: string
  lane: GenerationLane
  queuedAt: number
  cancelAt: number | null
  sentenceStop: boolean
  handlers: StreamHandlers
}

export interface ChatReadiness {
  kind: BackendKind
  fallbackReason: string | null
  maxSeq: number
  stageMaxSeq: number
}

export class ChatClient {
  readonly kind: BackendKind
  readonly fallbackReason: string | null
  private worker: Worker | null
  private pending = new Map<string, Pending>()
  private nextId = 1
  private disposed = false

  private constructor(
    worker: Worker,
    ready: ChatReadiness,
  ) {
    this.worker = worker
    this.kind = ready.kind
    this.fallbackReason = ready.fallbackReason
    this.maxSeq = ready.maxSeq
    this.stageMaxSeq = ready.stageMaxSeq
  }

  readonly maxSeq: number
  readonly stageMaxSeq: number

  static async create(weights: Uint8Array, maxSeq: number): Promise<ChatClient> {
    const worker = new Worker(new URL('./chat-worker.ts', import.meta.url), { type: 'module' })
    const readiness = new Promise<ChatReadiness>((resolve, reject) => {
      let settled = false
      const cleanup = () => {
        worker.removeEventListener('message', onMessage)
        worker.removeEventListener('error', onError)
      }
      const onMessage = (event: MessageEvent<WorkerEvent>) => {
        const msg = event.data
        if (!msg || typeof msg !== 'object') return
        if (msg.type === 'ready') {
          settled = true
          cleanup()
          resolve({
            kind: msg.kind,
            fallbackReason: msg.fallbackReason,
            maxSeq: msg.maxSeq,
            stageMaxSeq: msg.stageMaxSeq,
          })
        } else if (msg.type === 'init-error') {
          settled = true
          cleanup()
          reject(new Error(msg.message))
        }
      }
      const onError = (event: ErrorEvent) => {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error(event.message || 'chat worker failed to start'))
      }
      worker.addEventListener('message', onMessage)
      worker.addEventListener('error', onError)
    })
    const buffer = weights.buffer
    if (!(buffer instanceof ArrayBuffer)) throw new Error('model weights must be a plain buffer')
    worker.postMessage({ type: 'init', weights: buffer, maxSeq }, [buffer])
    const ready = await readiness
    const client = new ChatClient(worker, ready)
    client.attachWorker(worker)
    return client
  }

  private attachWorker(worker: Worker): void {
    worker.onmessage = (event: MessageEvent<WorkerEvent>) => this.onEvent(event.data)
    worker.onerror = (event) => {
      const err = new Error(event.message || 'chat worker error')
      for (const [id, pending] of this.pending) {
        finishStreamMetric({ id, lane: pending.lane })
        pending.handlers.onError(err)
      }
      this.pending.clear()
      worker.terminate()
      this.worker = null
    }
  }

  generate(req: Omit<StreamRequest, 'type' | 'id'>, handlers: StreamHandlers): GenerationHandle {
    const id = `main-${this.nextId++}`
    const queuedAt = performance.now()
    const pending: Pending = {
      id,
      lane: req.lane,
      queuedAt,
      cancelAt: null,
      sentenceStop: false,
      handlers,
    }
    this.pending.set(id, pending)
    beginInflight()
    markRequestQueued(id, queuedAt, queuedAt)
    if (!this.worker) {
      this.pending.delete(id)
      handlers.onError(new Error('chat worker unavailable'))
      finishStreamMetric({ id, lane: req.lane })
      return { id, cancel: () => undefined }
    }
    this.worker.postMessage({ type: 'generate', id, ...req })
    return {
      id,
      cancel: () => {
        const current = this.pending.get(id)
        if (!current) return
        current.cancelAt = performance.now()
        this.worker?.postMessage({ type: 'cancel', id })
      },
    }
  }

  private onEvent(msg: WorkerEvent): void {
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'ready' || msg.type === 'init-error') return
    const pending = this.pending.get(msg.id)
    if (!pending) {
      if (msg.type === 'token') recordDroppedToken(msg.id)
      return
    }
    if (msg.type === 'started') {
      markRequestStarted(msg.id, pending.queuedAt, msg.reusedTokens ?? 0)
      return
    }
    if (msg.type === 'token') {
      markFirstToken(msg.id)
      const keepGoing = pending.handlers.onToken(msg)
      if (keepGoing === false && !pending.sentenceStop) {
        pending.sentenceStop = true
        pending.cancelAt = performance.now()
        this.worker?.postMessage({ type: 'cancel', id: msg.id })
      }
      return
    }
    if (msg.type === 'done') {
      this.settle(pending, () => pending.handlers.onDone(msg))
      return
    }
    if (msg.type === 'cancelled') {
      const cancelAckMs = pending.cancelAt === null ? msg.cancelLatencyMs : Math.max(0, performance.now() - pending.cancelAt)
      this.settle(pending, () => {
        if (pending.sentenceStop) {
          pending.handlers.onDone({
            type: 'done',
            id: msg.id,
            lane: msg.lane,
            reason: 'sentence',
            tokenIds: msg.tokenIds,
            tokens: msg.tokens,
          })
        } else {
          pending.handlers.onCancelled({ ...msg, cancelLatencyMs: cancelAckMs })
        }
      }, cancelAckMs)
      return
    }
    if (msg.type === 'error') {
      this.settle(pending, () => pending.handlers.onError(new Error(msg.message)))
    }
  }

  private settle(pending: Pending, deliver: () => void, cancelAckMs?: number): void {
    this.pending.delete(pending.id)
    finishStreamMetric({ id: pending.id, lane: pending.lane, cancelAckMs })
    deliver()
  }

  /** Warm the chat KV prefix for the current input draft without generating. */
  prefetchDraft(inputIds: number[]): void {
    if (!this.worker || inputIds.length < 2) return
    this.worker.postMessage({ type: 'prefill', id: `draft-${this.nextId++}`, inputIds })
  }

  cancelDraft(): void {
    this.worker?.postMessage({ type: 'cancel-draft' })
  }

  cancelAll(): void {
    if (!this.worker) return
    for (const pending of this.pending.values()) {
      if (pending.cancelAt === null) pending.cancelAt = performance.now()
      this.worker.postMessage({ type: 'cancel', id: pending.id })
    }
  }

  /** Cancel only background/stage work so foreground chat is never interrupted. */
  cancelStage(): void {
    if (!this.worker) return
    for (const pending of this.pending.values()) {
      if (pending.lane !== 'stage') continue
      if (pending.cancelAt === null) pending.cancelAt = performance.now()
      this.worker.postMessage({ type: 'cancel', id: pending.id })
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const [id, pending] of this.pending) {
      finishStreamMetric({ id, lane: pending.lane })
      pending.handlers.onCancelled({
        type: 'cancelled',
        id,
        lane: pending.lane,
        tokens: 0,
        cancelLatencyMs: 0,
      })
    }
    this.pending.clear()
    this.worker?.terminate()
    this.worker = null
  }
}
