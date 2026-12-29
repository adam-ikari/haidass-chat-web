import { LANG, MODEL_KEY } from './config'

// Browser-native Web Speech APIs in on-device mode: recognition forces the
// browser's built-in offline language pack (`processLocally`), and only starts
// when that local mode is supported. No audio is sent to a remote recognizer.
// Synthesis is fed sentence chunks while the reply is still being generated.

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
  processLocally?: boolean
  onstart: (() => void) | null
  onresult: ((event: RecognitionEventLike) => void) | null
  onerror: ((event: RecognitionErrorLike) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type LocalSpeechState = 'available' | 'downloadable' | 'downloading' | 'unavailable'
interface LocalSpeechOptions {
  langs: string[]
  processLocally: boolean
}
type RecognitionCtor = (new () => RecognitionLike) & {
  available?: (options: LocalSpeechOptions) => Promise<LocalSpeechState>
  install?: (options: LocalSpeechOptions) => Promise<boolean>
}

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
  const ctor = getRecognitionCtor()
  return ctor !== null && typeof ctor.available === 'function' && typeof ctor.install === 'function'
}

export async function getLocalSpeechState(lang = speechLocale()): Promise<LocalSpeechState> {
  const ctor = getRecognitionCtor()
  if (!ctor?.available) return 'unavailable'
  try {
    return await ctor.available({ langs: [lang], processLocally: true })
  } catch {
    return 'unavailable'
  }
}

/** Ask the browser to download its built-in offline speech pack (user gesture required). */
export async function installLocalSpeech(lang = speechLocale()): Promise<boolean> {
  const ctor = getRecognitionCtor()
  if (!ctor?.install) return false
  try {
    return await ctor.install({ langs: [lang], processLocally: true })
  } catch {
    return false
  }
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

export type RecognitionPhase = 'idle' | 'starting' | 'listening'

export interface RecognitionOptions {
  lang?: string
  onInterim: (text: string) => void
  onFinal: (text: string) => void
  /** Only reports 'listening' after the browser actually fires onstart. */
  onState?: (phase: RecognitionPhase) => void
  onError?: (error: string) => void
}

export interface RecognitionController {
  stop(): void
  abort(): void
}

const START_TIMEOUT_MS = 8000
const RESTART_DELAY_MS = 200
const SILENCE_COMMIT_MS = 900

/** Start continuous streaming recognition with honest start/listening state. */
export function startRecognition(options: RecognitionOptions): RecognitionController | null {
  const Ctor = getRecognitionCtor()
  if (!Ctor) return null
  if (!isSpeechRecognitionSupported()) return null
  const rec = new Ctor()
  rec.continuous = true
  rec.interimResults = true
  rec.lang = options.lang ?? speechLocale()
  rec.maxAlternatives = 1
  rec.processLocally = true

  let active = true
  let phase: RecognitionPhase = 'idle'
  let restartTimer: number | null = null
  let startTimer: number | null = null
  let noSpeechCount = 0
  let pendingInterim = ''
  let silenceTimer: number | null = null

  const setPhase = (next: RecognitionPhase) => {
    if (phase === next) return
    phase = next
    options.onState?.(next)
  }

  const clearTimers = () => {
    if (restartTimer !== null) {
      window.clearTimeout(restartTimer)
      restartTimer = null
    }
    if (startTimer !== null) {
      window.clearTimeout(startTimer)
      startTimer = null
    }
    if (silenceTimer !== null) {
      window.clearTimeout(silenceTimer)
      silenceTimer = null
    }
  }

  const fail = (code: string) => {
    if (!active) return
    active = false
    pendingInterim = ''
    clearTimers()
    setPhase('idle')
    options.onError?.(code)
  }

  const start = () => {
    if (!active) return
    pendingInterim = ''
    clearTimers()
    setPhase('starting')
    try {
      rec.start()
    } catch (err) {
      fail(err instanceof Error ? err.message : 'start-failed')
      return
    }
    // Some browsers (or blocked speech services) never fire onstart/onerror/onend.
    startTimer = window.setTimeout(() => {
      startTimer = null
      if (!active || phase === 'listening') return
      try {
        rec.abort()
      } catch {
        // ignore
      }
      fail('start-timeout')
    }, START_TIMEOUT_MS)
  }

  rec.onstart = () => {
    if (!active) return
    if (startTimer !== null) {
      window.clearTimeout(startTimer)
      startTimer = null
    }
    setPhase('listening')
  }
  const scheduleCommit = () => {
    if (silenceTimer !== null) window.clearTimeout(silenceTimer)
    silenceTimer = window.setTimeout(() => {
      silenceTimer = null
      commitPending()
    }, SILENCE_COMMIT_MS)
  }

  const commitPending = () => {
    if (!active) return
    const text = pendingInterim.trim()
    pendingInterim = ''
    if (!text) return
    options.onFinal(text)
    // End this recognition session so the browser cannot emit the same utterance again.
    try {
      rec.abort()
    } catch {
      // ignore
    }
  }

  rec.onresult = (event) => {
    if (!active) return
    noSpeechCount = 0
    if (phase !== 'listening') {
      if (startTimer !== null) {
        window.clearTimeout(startTimer)
        startTimer = null
      }
      setPhase('listening')
    }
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
    const finalTrim = finalText.trim()
    if (finalTrim) {
      pendingInterim = ''
      if (silenceTimer !== null) {
        window.clearTimeout(silenceTimer)
        silenceTimer = null
      }
      options.onFinal(finalTrim)
    }
    if (interimTrim) {
      pendingInterim = interimTrim
      scheduleCommit()
      options.onInterim(interimTrim)
    }
  }
  rec.onerror = (event) => {
    const code = event?.error || 'unknown'
    if (!active) return
    if (
      code === 'not-allowed' ||
      code === 'service-not-allowed' ||
      code === 'audio-capture' ||
      code === 'language-not-supported' ||
      code === 'network'
    ) {
      fail(code)
      return
    }
    if (code === 'no-speech') {
      noSpeechCount++
      // Stop quietly after repeated silence instead of looping on "listening" forever.
      if (noSpeechCount >= 3) fail('no-speech')
      return
    }
    if (code !== 'aborted') fail(code)
  }
  rec.onend = () => {
    if (!active) {
      setPhase('idle')
      return
    }
    if (startTimer !== null) {
      window.clearTimeout(startTimer)
      startTimer = null
    }
    if (silenceTimer !== null) {
      window.clearTimeout(silenceTimer)
      silenceTimer = null
    }
    // Browser ended while showing only interim text: submit it before restarting.
    const pending = pendingInterim.trim()
    pendingInterim = ''
    if (pending) options.onFinal(pending)
    // Continuous full-duplex listening: restart after the browser's idle end.
    setPhase('starting')
    if (restartTimer === null) {
      restartTimer = window.setTimeout(() => {
        restartTimer = null
        start()
      }, RESTART_DELAY_MS)
    }
  }

  setPhase('starting')
  // Defer first start so callers can attach the controller before any sync failure callback.
  window.setTimeout(start, 0)

  const stopInternal = (abort: boolean) => {
    if (!active) return
    active = false
    pendingInterim = ''
    clearTimers()
    try {
      if (abort) rec.abort()
      else rec.stop()
    } catch {
      // ignore
    }
    setPhase('idle')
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
