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
    try {
      if (cancelled.has(id)) {
        self.postMessage({ type: 'done', id, text: '', tokens: 0, device: 'wasm', cancelled: true })
        return
      }
      const result = await runSlowGeneration(msg.rootUrl || `${location.origin}/`, {
        system: msg.system ?? '',
        history: msg.history ?? [],
        maxNewTokens: msg.maxNewTokens,
        temperature: msg.temperature,
        topP: msg.topP,
        repetitionPenalty: msg.repetitionPenalty,
        shouldStop: () => cancelled.has(id),
        onToken: (cumulative) => {
          self.postMessage({ type: 'token', id, cumulative })
        },
      })
      self.postMessage({
        type: 'done',
        id,
        text: result.text,
        tokens: result.tokens,
        device: result.device,
        cancelled: result.cancelled || cancelled.has(id),
      })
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
