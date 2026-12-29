import { IM_START, STOP_IDS, V, type Settings } from './config'
import type { HaidassTokenizer } from './tokenizer'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
}

export function newMessageId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function buildPrompt(tokenizer: HaidassTokenizer, history: ChatMessage[]): number[] {
  let s = ''
  for (const m of history) s += `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`
  s += '<|im_start|>assistant\n'
  return tokenizer.encode(s)
}

export function sampleNext(logits: Float32Array, genIds: number[], settings: Settings): number {
  logits[IM_START] = -Infinity
  for (let i = 36802; i < V; i++) logits[i] = -Infinity

  const rep = settings.repPenalty
  if (rep > 1 && genIds.length) {
    for (const t of new Set(genIds.slice(-64))) {
      const v = logits[t]
      logits[t] = v > 0 ? v / rep : v * rep
    }
  }

  const temp = settings.temperature
  if (temp <= 1e-4) {
    let best = 0
    let bv = -Infinity
    for (let i = 0; i < V; i++) {
      if (logits[i] > bv) {
        bv = logits[i]
        best = i
      }
    }
    return best
  }

  let max = -Infinity
  for (let i = 0; i < V; i++) {
    logits[i] /= temp
    if (logits[i] > max) max = logits[i]
  }
  let sum = 0
  for (let i = 0; i < V; i++) {
    const p = Math.exp(logits[i] - max)
    logits[i] = p
    sum += p
  }

  const topP = settings.topP
  if (topP < 1) {
    const sorted = new Float32Array(logits).sort()
    const limit = topP * sum
    let cum = 0
    let cutoff = Infinity
    for (let i = sorted.length - 1; i >= 0; i--) {
      const p = sorted[i]
      if (p <= 0) break
      if (cum > limit) {
        cutoff = p
        break
      }
      cum += p
    }
    if (cutoff !== Infinity) {
      let kept = 0
      for (let i = 0; i < V; i++) {
        if (logits[i] <= cutoff) logits[i] = 0
        else kept += logits[i]
      }
      sum = kept
    }
  }

  let r = Math.random() * sum
  for (let i = 0; i < V; i++) {
    const p = logits[i]
    if (p <= 0) continue
    r -= p
    if (r <= 0) return i
  }
  return 0
}

export function isStopToken(id: number): boolean {
  return STOP_IDS.has(id)
}
