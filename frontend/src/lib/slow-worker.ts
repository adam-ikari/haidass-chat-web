import { runSlowGeneration } from './slow-runtime'
import type { ChatMessage } from './inference'

interface SlowWorkerMessage {
  type: 'generate' | 'cancel'
  id: number
  rootUrl?: string
  system?: string
  history?: ChatMessage[]
  maxNewTokens?: number
  temperature?: number
  topP?: number
  repetitionPenalty?: number
}

const cancelled = new Set<number>()
let queue = Promise.resolve()

self.onmessage = (event: MessageEvent<SlowWorkerMessage>) => {
  const msg = event.data
  if (!msg || typeof msg !== 'object') return
  if (msg.type === 'cancel') {
    cancelled.add(msg.id)
    return
  }
  if (msg.type !== 'generate') return
  queue = queue.then(async () => {
    const id = msg.id
    const startedAt = Date.now()
    try {
      if (cancelled.has(id)) {
        self.postMessage({ type: 'cancelled', id, text: '', tokens: 0, device: 'webgpu', cancelLatencyMs: 0 })
        return
      }
      self.postMessage({ type: 'started', id, startedAt })
      const result = await runSlowGeneration(msg.rootUrl || `${location.origin}/`, {
        system: msg.system ?? '',
        history: msg.history ?? [],
        maxNewTokens: msg.maxNewTokens,
        temperature: msg.temperature,
        topP: msg.topP,
        repetitionPenalty: msg.repetitionPenalty,
        shouldStop: () => cancelled.has(id),
        onToken: (delta) => {
          self.postMessage({ type: 'token', id, deltaText: delta })
        },
      })
      if (result.cancelled || cancelled.has(id)) {
        self.postMessage({
          type: 'cancelled',
          id,
          text: result.text,
          tokens: result.tokens,
          device: result.device,
          cancelLatencyMs: Math.max(0, Date.now() - startedAt),
        })
      } else {
        self.postMessage({
          type: 'done',
          id,
          text: result.text,
          tokens: result.tokens,
          device: result.device,
        })
      }
    } catch (err) {
      self.postMessage({
        type: 'error',
        id,
        message: err instanceof Error ? err.message : String(err),
      })
    } finally {
      cancelled.delete(id)
    }
  })
}
