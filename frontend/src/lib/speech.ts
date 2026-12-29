import { LANG, MODEL_KEY } from './config'

// Browser-native Web Speech APIs: no extra speech model download.
// Recognition is continuous/streaming; synthesis is fed sentence chunks while
// the reply is still being generated.

interface RecognitionAlternativeLike {
  transcript: string
}
interface RecognitionResultLike {
  isFinal: boolean
  length: number
  [index: number]: RecognitionAlternativeLike
}
interface RecognitionEventLike {
  resultIndex: number
  results: ArrayLike<RecognitionResultLike>
}
interface RecognitionErrorLike {
  error?: string
}
interface RecognitionLike {
  continuous: boolean
  interimResults: boolean
  lang: string
  maxAlternatives: number
  onstart: (() => void) | null
  onresult: ((event: RecognitionEventLike) => void) | null
  onerror: ((event: RecognitionErrorLike) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognitionCtor = new () => RecognitionLike

function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor
    webkitSpeechRecognition?: RecognitionCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function speechLocale(): string {
  return LANG === 'zh' ? 'zh-CN' : 'en-US'
}

export function isSpeechRecognitionSupported(): boolean {
  return getRecognitionCtor() !== null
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

export interface RecognitionOptions {
  lang?: string
  onInterim: (text: string) => void
  onFinal: (text: string) => void
  onState?: (listening: boolean) => void
  onError?: (error: string) => void
}

export interface RecognitionController {
  stop(): void
  abort(): void
}

/** Start continuous streaming recognition. Auto-restarts after browser idle end. */
export function startRecognition(options: RecognitionOptions): RecognitionController | null {
  const Ctor = getRecognitionCtor()
  if (!Ctor) return null
  const rec = new Ctor()
  rec.continuous = true
  rec.interimResults = true
  rec.lang = options.lang ?? speechLocale()
  rec.maxAlternatives = 1

  let active = true
  let restartTimer: number | null = null
  const setListening = (listening: boolean) => options.onState?.(listening)

  const start = () => {
    if (!active) return
    try {
      rec.start()
      setListening(true)
    } catch (err) {
      if (!active) return
      active = false
      setListening(false)
      options.onError?.(err instanceof Error ? err.message : 'start-failed')
    }
  }

  rec.onstart = () => setListening(true)
  rec.onresult = (event) => {
    let interim = ''
    let finalText = ''
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i]
      if (!result || !result[0]) continue
      const transcript = result[0].transcript || ''
      if (result.isFinal) finalText += transcript
      else interim += transcript
    }
    const interimTrim = interim.trim()
    if (interimTrim) options.onInterim(interimTrim)
    const finalTrim = finalText.trim()
    if (finalTrim) options.onFinal(finalTrim)
  }
  rec.onerror = (event) => {
    const code = event?.error || 'unknown'
    if (!active && code === 'aborted') return
    if (
      code === 'not-allowed' ||
      code === 'service-not-allowed' ||
      code === 'audio-capture' ||
      code === 'language-not-supported'
    ) {
      active = false
      setListening(false)
    }
    options.onError?.(code)
  }
  rec.onend = () => {
    if (!active) {
      setListening(false)
      return
    }
    // Continuous full-duplex listening: restart after the browser's idle end.
    if (restartTimer === null) {
      restartTimer = window.setTimeout(() => {
        restartTimer = null
        start()
      }, 150)
    }
  }

  start()

  const stopInternal = (abort: boolean) => {
    if (!active) return
    active = false
    if (restartTimer !== null) {
      window.clearTimeout(restartTimer)
      restartTimer = null
    }
    try {
      if (abort) rec.abort()
      else rec.stop()
    } catch {
      // ignore
    }
    setListening(false)
  }

  return {
    stop: () => stopInternal(false),
    abort: () => stopInternal(true),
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

let speechEpoch = 0

export function stopAllSpeech(): void {
  speechEpoch++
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

function extractSpeech(
  buffer: string,
  final: boolean,
): { chunks: string[]; rest: string } {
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

  const alive = () => !cancelled && epoch === speechEpoch

  const speak = (text: string) => {
    if (!alive() || !text.trim() || !isSpeechSynthesisSupported()) return
    try {
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = lang
      utterance.rate = 1
      utterance.onerror = () => {}
      if (window.speechSynthesis.paused) window.speechSynthesis.resume()
      window.speechSynthesis.speak(utterance)
    } catch {
      // synthesis failure should never break generation
    }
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
      for (const chunk of chunks) speak(chunk)
    },
    flush() {
      if (!alive()) return
      const { chunks, rest } = extractSpeech(buffer, true)
      buffer = ''
      for (const chunk of chunks) speak(chunk)
      if (rest.trim()) speak(rest)
    },
    cancel() {
      if (!alive()) return
      cancelled = true
      buffer = ''
      stopAllSpeech()
    },
  }
}
