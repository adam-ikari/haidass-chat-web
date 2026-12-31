import { LANG, MODEL_KEY } from './config'
import {
  cancelTts,
  isLocalTtsReady,
  isLocalTtsSupported,
  synthesizeSpeech,
  voiceForLocale,
  type TtsAudio,
} from './tts'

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

/** Browser voice or local neural TTS can produce audible replies. */
export function isSpeechOutputSupported(): boolean {
  return isSpeechSynthesisSupported() || isLocalTtsSupported()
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
let localPlaying = false
let activeLocalSource: AudioBufferSourceNode | null = null
let localAudioContext: AudioContext | null = null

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
  if (localPlaying) return true
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false
  try {
    return window.speechSynthesis.speaking || window.speechSynthesis.pending
  } catch {
    return false
  }
}

function stopLocalAudio(): void {
  const source = activeLocalSource
  activeLocalSource = null
  localPlaying = false
  if (!source) return
  source.onended = null
  try {
    source.stop()
  } catch {
    // already stopped
  }
  try {
    source.disconnect()
  } catch {
    // ignore
  }
}

export function stopAllSpeech(): void {
  speechEpoch++
  if (currentUtteranceText) {
    recentSpokenText = `${recentSpokenText}${currentUtteranceText}`.slice(-ECHO_TAIL_LIMIT)
    lastSpokenAt = performance.now()
    currentUtteranceText = ''
  }
  stopLocalAudio()
  cancelTts()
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

function getLocalAudioContext(): AudioContext {
  if (localAudioContext) return localAudioContext
  const w = window as unknown as {
    AudioContext?: typeof AudioContext
    webkitAudioContext?: typeof AudioContext
  }
  const Ctor = w.AudioContext ?? w.webkitAudioContext
  if (!Ctor) throw new Error('AudioContext unavailable')
  localAudioContext = new Ctor()
  return localAudioContext
}

function playLocalAudio(sample: TtsAudio, text: string, epoch: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const ctx = getLocalAudioContext()
    void ctx.resume().catch(() => {})
    const buffer = ctx.createBuffer(1, sample.audio.length, sample.sampleRate)
    buffer.copyToChannel(sample.audio, 0)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    activeLocalSource = source
    localPlaying = true
    currentUtteranceText = text
    lastSpokenAt = performance.now()
    let done = false
    const finish = () => {
      if (done) return
      done = true
      source.onended = null
      try {
        source.disconnect()
      } catch {
        // ignore
      }
      if (activeLocalSource === source) {
        activeLocalSource = null
        localPlaying = false
      }
      if (epoch === speechEpoch && currentUtteranceText === text) {
        recentSpokenText = `${recentSpokenText}${text}`.slice(-ECHO_TAIL_LIMIT)
        lastSpokenAt = performance.now()
        currentUtteranceText = ''
      }
      resolve()
    }
    source.onended = finish
    try {
      source.start()
    } catch {
      finish()
    }
  })
}

function createBrowserSpeechStream(lang: string, epoch = speechEpoch): SpeechStream {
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

function createLocalSpeechStream(lang: string, epoch: number): SpeechStream {
  let cancelled = false
  let buffer = ''
  let synthesizing = false
  let flushed = false
  let delegated: SpeechStream | null = null
  const queue: string[] = []
  const voice = voiceForLocale(lang.startsWith('en') ? 'en' : 'zh')

  const alive = () => !cancelled && epoch === speechEpoch

  const delegateToBrowser = (first?: string) => {
    if (delegated || !alive()) return
    const rest = queue.splice(0)
    delegated = createBrowserSpeechStream(lang, epoch)
    if (first) delegated.push(first)
    for (const item of rest) delegated.push(item)
    if (buffer) {
      const pending = buffer
      buffer = ''
      delegated.push(pending)
    }
    if (flushed) delegated.flush()
  }

  const enqueue = (text: string) => {
    if (!alive() || !text.trim()) return
    if (queue.length >= MAX_QUEUED_UTTERANCES) {
      queue[queue.length - 1] = `${queue[queue.length - 1]} ${text}`
    } else {
      queue.push(text)
    }
    pump()
  }

  const pump = () => {
    if (!alive() || synthesizing || delegated || queue.length === 0) return
    const text = queue.shift()
    if (!text) return
    synthesizing = true
    void (async () => {
      try {
        const sample = await synthesizeSpeech(text, voice)
        if (!alive()) return
        if (!sample) {
          delegateToBrowser(text)
          return
        }
        await playLocalAudio(sample, text, epoch)
      } catch {
        if (alive()) delegateToBrowser(text)
      } finally {
        synthesizing = false
        if (alive() && !delegated) pump()
      }
    })()
  }

  return {
    get cancelled() {
      return !alive() || !!delegated?.cancelled
    },
    push(delta: string) {
      if (delegated) {
        delegated.push(delta)
        return
      }
      if (!alive() || !delta) return
      buffer += delta
      const { chunks, rest } = extractSpeech(buffer, false)
      buffer = rest
      for (const chunk of chunks) enqueue(chunk)
    },
    flush() {
      if (delegated) {
        delegated.flush()
        return
      }
      if (!alive()) return
      flushed = true
      const { chunks, rest } = extractSpeech(buffer, true)
      buffer = ''
      for (const chunk of chunks) enqueue(chunk)
      if (rest.trim()) enqueue(rest)
    },
    cancel() {
      if (delegated) {
        delegated.cancel()
        return
      }
      if (!alive()) return
      cancelled = true
      buffer = ''
      queue.length = 0
      stopAllSpeech()
    },
  }
}

export function createSpeechStream(lang = speechLocale()): SpeechStream {
  if (isLocalTtsReady()) return createLocalSpeechStream(lang, speechEpoch)
  return createBrowserSpeechStream(lang, speechEpoch)
}
