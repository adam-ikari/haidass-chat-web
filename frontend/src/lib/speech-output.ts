import { LANG, MODEL_KEY } from './config'

export function speechLocale(): string {
  return LANG === 'zh' ? 'zh-CN' : 'en-US'
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  )
}

export function autoSpeakStorageKey(): string {
  return `hd-autospeak-${MODEL_KEY}`
}

export function loadAutoSpeak(): boolean {
  try {
    const raw = localStorage.getItem(autoSpeakStorageKey())
    return raw === null ? true : raw === '1'
  } catch {
    return true
  }
}

export function saveAutoSpeak(enabled: boolean): void {
  try {
    localStorage.setItem(autoSpeakStorageKey(), enabled ? '1' : '0')
  } catch {
    // storage disabled
  }
}

export interface SpeechStream {
  /** Feed incremental assistant text; completed sentences are spoken immediately. */
  push(delta: string): void
  /** Flush the remaining buffered text when generation completes. */
  flush(): void
  cancel(): void
  readonly cancelled: boolean
}

const ECHO_TAIL_LIMIT = 600
const ECHO_WINDOW_MS = 1800
const MAX_QUEUED_UTTERANCES = 3

let speechEpoch = 0
let currentUtteranceText = ''
let recentSpokenText = ''
let lastSpokenAt = 0

/**
 * Only audio that is currently speaking or was just audible can echo back
 * through the microphone; queued-but-unspoken text must not reject a real
 * barge-in.
 */
export function getSpokenEchoSource(): string {
  const recent =
    recentSpokenText && performance.now() - lastSpokenAt <= ECHO_WINDOW_MS ? recentSpokenText : ''
  return `${recent}${currentUtteranceText}`
}

export function isAssistantSpeaking(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false
  try {
    return window.speechSynthesis.speaking || window.speechSynthesis.pending
  } catch {
    return false
  }
}

export function stopAllSpeech(): void {
  speechEpoch++
  if (currentUtteranceText) {
    recentSpokenText = `${recentSpokenText}${currentUtteranceText}`.slice(-ECHO_TAIL_LIMIT)
    lastSpokenAt = performance.now()
    currentUtteranceText = ''
  }
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  try {
    window.speechSynthesis.cancel()
  } catch {
    // ignore
  }
}

function isSpeechBoundary(buffer: string, index: number, start: number, final: boolean): boolean {
  const ch = buffer[index]
  if ('。！？!?；;\n'.includes(ch)) return true
  if (ch === '.') {
    const next = buffer[index + 1]
    if (next === undefined) return final
    return /\s/.test(next)
  }
  if ('，,：:'.includes(ch)) return index - start >= 18
  return false
}

function extractSpeech(buffer: string, final: boolean): { chunks: string[]; rest: string } {
  const chunks: string[] = []
  let start = 0
  for (let i = 0; i < buffer.length; i++) {
    if (!isSpeechBoundary(buffer, i, start, final)) continue
    const piece = buffer.slice(start, i + 1).trim()
    if (piece && /[\p{L}\p{N}]/u.test(piece)) chunks.push(piece)
    start = i + 1
  }
  return { chunks, rest: buffer.slice(start) }
}

export function createSpeechStream(lang = speechLocale()): SpeechStream {
  const epoch = speechEpoch
  let cancelled = false
  let buffer = ''
  let speaking = false
  const queue: string[] = []

  const alive = () => !cancelled && epoch === speechEpoch

  const speak = (text: string) => {
    if (!alive() || !text.trim() || !isSpeechSynthesisSupported()) return
    speaking = true
    currentUtteranceText = text
    lastSpokenAt = performance.now()
    let done = false
    let watchdog = 0
    const finish = () => {
      if (done) return
      done = true
      window.clearTimeout(watchdog)
      if (epoch !== speechEpoch) return
      if (currentUtteranceText === text) {
        recentSpokenText = `${recentSpokenText}${text}`.slice(-ECHO_TAIL_LIMIT)
        lastSpokenAt = performance.now()
        currentUtteranceText = ''
      }
      speaking = false
      pump()
    }
    try {
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = lang
      utterance.rate = 1
      utterance.onstart = () => {
        lastSpokenAt = performance.now()
      }
      utterance.onboundary = () => {
        lastSpokenAt = performance.now()
      }
      utterance.onend = finish
      utterance.onerror = finish
      if (window.speechSynthesis.paused) window.speechSynthesis.resume()
      watchdog = window.setTimeout(finish, Math.max(3000, text.length * 180))
      window.speechSynthesis.speak(utterance)
    } catch {
      finish()
    }
  }

  const pump = () => {
    if (!alive() || speaking) return
    const next = queue.shift()
    if (next) speak(next)
  }

  const enqueue = (text: string) => {
    if (!alive() || !text.trim() || !isSpeechSynthesisSupported()) return
    if (queue.length >= MAX_QUEUED_UTTERANCES) {
      // Generation can outrun speech synthesis. Merge into the last queued
      // utterance instead of dropping it, so every sentence is still spoken.
      queue[queue.length - 1] = `${queue[queue.length - 1]} ${text}`
    } else {
      queue.push(text)
    }
    pump()
  }

  return {
    get cancelled() {
      return !alive()
    },
    push(delta: string) {
      if (!alive() || !delta) return
      buffer += delta
      const { chunks, rest } = extractSpeech(buffer, false)
      buffer = rest
      for (const chunk of chunks) enqueue(chunk)
    },
    flush() {
      if (!alive()) return
      const { chunks, rest } = extractSpeech(buffer, true)
      buffer = ''
      for (const chunk of chunks) enqueue(chunk)
      if (rest.trim()) enqueue(rest)
    },
    cancel() {
      if (!alive()) return
      cancelled = true
      buffer = ''
      speaking = false
      queue.length = 0
      stopAllSpeech()
    },
  }
}
