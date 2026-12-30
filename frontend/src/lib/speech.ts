import { LANG, MODEL_KEY } from './config'
import { deleteSmallModel, downloadSmallModel, getSmallModelStatus } from './small-model'
import { SPEECH_MODEL } from './speech-spec'

export { SPEECH_MODEL } from './speech-spec'

// Fully local streaming speech recognition with a quantized Whisper model
// (Transformers.js, WASM/WebGPU capable; no browser SpeechRecognition API and
// no cloud fallback). Microphone audio is captured with echo cancellation,
// segmented by lightweight VAD, transcribed into interim results while the
// user speaks, and finalized after a short silence.

export type RecognitionPhase = 'idle' | 'starting' | 'listening'

export interface RecognitionOptions {
  lang?: string
  onInterim: (text: string) => void
  onFinal: (text: string) => void
  /** Only reports 'listening' after the microphone and model are ready. */
  onState?: (phase: RecognitionPhase) => void
  onError?: (error: string) => void
}

export interface RecognitionController {
  stop(): void
  abort(): void
}

type LocalSpeechState = 'available' | 'downloadable' | 'downloading' | 'unavailable'

let asrDownloading = false

export function speechLocale(): string {
  return LANG === 'zh' ? 'zh-CN' : 'en-US'
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  if (!navigator.mediaDevices?.getUserMedia) return false
  const w = window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown }
  return typeof w.AudioContext !== 'undefined' || typeof w.webkitAudioContext !== 'undefined'
}

export type MicrophonePermissionState = 'granted' | 'denied' | 'unsupported'

/** Ask for microphone access during an explicit user gesture, then release it. */
export async function requestMicrophonePermission(): Promise<MicrophonePermissionState> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported'
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    for (const track of stream.getTracks()) track.stop()
    return 'granted'
  } catch {
    return 'denied'
  }
}

export async function getLocalSpeechState(): Promise<LocalSpeechState> {
  if (!isSpeechRecognitionSupported()) return 'unavailable'
  if (asrDownloading) return 'downloading'
  try {
    const status = await getSmallModelStatus(SPEECH_MODEL)
    return status.cached ? 'available' : 'downloadable'
  } catch {
    return 'unavailable'
  }
}

/** Download the local speech recognition model after explicit user confirmation. */
export async function installLocalSpeech(
  onProgress?: (got: number, total: number) => void,
): Promise<boolean> {
  if (asrDownloading) return false
  asrDownloading = true
  try {
    await downloadSmallModel(SPEECH_MODEL, { onProgress })
    return true
  } catch (err) {
    console.warn('speech model download failed', err)
    return false
  } finally {
    asrDownloading = false
  }
}

export async function deleteLocalSpeech(): Promise<void> {
  await deleteSmallModel(SPEECH_MODEL)
}

interface SpeechJob {
  resolve: (text: string) => void
  reject: (err: Error) => void
}

let speechWorker: Worker | null = null
let nextSpeechId = 1
const speechJobs = new Map<number, SpeechJob>()
let speechReadyPromise: Promise<void> | null = null

function failSpeechJobs(err: Error): void {
  for (const job of speechJobs.values()) job.reject(err)
  speechJobs.clear()
  speechReadyPromise = null
}

function ensureSpeechWorker(): Worker {
  if (speechWorker) return speechWorker
  const w = new Worker(new URL('./speech-worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (event: MessageEvent) => {
    const msg = event.data as
      | { type: 'ready'; id: number }
      | { type: 'result'; id: number; text: string }
      | { type: 'error'; id: number; message: string }
    if (!msg || typeof msg !== 'object') return
    const job = speechJobs.get(msg.id)
    if (!job) return
    speechJobs.delete(msg.id)
    if (msg.type === 'error') job.reject(new Error(msg.message))
    else job.resolve(msg.type === 'result' ? msg.text : '')
  }
  w.onerror = (event) => {
    failSpeechJobs(new Error(event.message || 'speech worker failed'))
    w.terminate()
    speechWorker = null
  }
  speechWorker = w
  return w
}

function speechRootUrl(): string {
  return new URL('./', window.location.href).href
}

function prepareSpeechWorker(): Promise<void> {
  if (speechReadyPromise) return speechReadyPromise
  const w = ensureSpeechWorker()
  const id = nextSpeechId++
  speechReadyPromise = new Promise<void>((resolve, reject) => {
    speechJobs.set(id, {
      resolve: () => resolve(),
      reject: (err) => {
        speechReadyPromise = null
        reject(err)
      },
    })
    w.postMessage({ type: 'init', id, rootUrl: speechRootUrl() })
  })
  return speechReadyPromise
}

function transcribeAudio(audio: Float32Array): Promise<string> {
  const w = ensureSpeechWorker()
  const id = nextSpeechId++
  return new Promise<string>((resolve, reject) => {
    speechJobs.set(id, { resolve, reject })
    const payload = audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength)
    w.postMessage(
      {
        type: 'transcribe',
        id,
        rootUrl: speechRootUrl(),
        audio: payload,
        language: LANG === 'zh' ? 'chinese' : 'english',
      },
      [payload],
    )
  })
}

const TARGET_RATE = 16000
const SILENCE_MS = 750
const INTERIM_INTERVAL_MS = 900
const MAX_UTTERANCE_SEC = 12

export function startRecognition(options: RecognitionOptions): RecognitionController | null {
  if (!isSpeechRecognitionSupported()) {
    options.onError?.('unavailable')
    return null
  }
  let active = true
  let phase: RecognitionPhase = 'idle'
  let stream: MediaStream | null = null
  let ctx: AudioContext | null = null
  let source: MediaStreamAudioSourceNode | null = null
  let processor: ScriptProcessorNode | null = null
  let asrReady = false
  let sampleRate = TARGET_RATE
  let buffer: number[] = []
  let preRoll: number[] = []
  let speaking = false
  let silenceSamples = 0
  let noiseFloor = 0.006
  let lastInterimAt = 0
  let busy = false
  let transcribingInterim = false
  let lastInterimText = ''

  const setPhase = (next: RecognitionPhase) => {
    if (phase === next) return
    phase = next
    options.onState?.(next)
  }

  const cleanup = () => {
    if (processor) {
      processor.disconnect()
      processor.onaudioprocess = null
      processor = null
    }
    source?.disconnect()
    source = null
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
    if (ctx) {
      void ctx.close().catch(() => {})
      ctx = null
    }
  }

  const fail = (code: string) => {
    if (!active) return
    active = false
    cleanup()
    setPhase('idle')
    options.onError?.(code)
  }

  const emitInterim = async () => {
    if (!active || !asrReady || busy || transcribingInterim) return
    if (buffer.length < TARGET_RATE * 0.5) return
    const now = performance.now()
    if (now - lastInterimAt < INTERIM_INTERVAL_MS) return
    lastInterimAt = now
    transcribingInterim = true
    const snapshot = Float32Array.from(buffer)
    try {
      const text = await transcribeAudio(snapshot)
      if (active && text && text !== lastInterimText) {
        lastInterimText = text
        options.onInterim(text)
      }
    } catch {
      // interim failures are non-fatal; final pass retries
    } finally {
      transcribingInterim = false
    }
  }

  const finalize = async () => {
    if (!active || !asrReady || busy) return
    const snapshot = Float32Array.from(buffer)
    buffer = []
    preRoll = []
    speaking = false
    silenceSamples = 0
    lastInterimAt = 0
    if (snapshot.length < TARGET_RATE * 0.25) {
      if (lastInterimText) {
        lastInterimText = ''
        options.onInterim('')
      }
      return
    }
    busy = true
    try {
      const text = await transcribeAudio(snapshot)
      if (!active) return
      lastInterimText = ''
      if (text) options.onFinal(text)
      else options.onInterim('')
    } catch (err) {
      console.warn('speech final transcription failed', err)
    } finally {
      busy = false
    }
  }

  const resampleChunk = (input: Float32Array, fromRate: number): Float32Array => {
    if (fromRate === TARGET_RATE) return input
    const ratio = fromRate / TARGET_RATE
    const length = Math.max(1, Math.floor(input.length / ratio))
    const out = new Float32Array(length)
    for (let i = 0; i < length; i++) {
      const pos = i * ratio
      const i0 = Math.floor(pos)
      const i1 = Math.min(input.length - 1, i0 + 1)
      const frac = pos - i0
      out[i] = input[i0] * (1 - frac) + input[i1] * frac
    }
    return out
  }

  const handleChunk = (raw: Float32Array) => {
    if (!active) return
    const chunk = resampleChunk(raw, sampleRate)
    let sum = 0
    for (let i = 0; i < chunk.length; i++) sum += chunk[i] * chunk[i]
    const rms = Math.sqrt(sum / Math.max(1, chunk.length))
    const threshold = Math.max(0.012, noiseFloor * 2.4)
    const isSpeech = rms > threshold

    if (isSpeech) {
      if (!speaking) {
        speaking = true
        if (preRoll.length) buffer.push(...preRoll)
        preRoll = []
      }
      silenceSamples = 0
      for (let i = 0; i < chunk.length; i++) buffer.push(chunk[i])
      void emitInterim()
    } else if (speaking) {
      for (let i = 0; i < chunk.length; i++) buffer.push(chunk[i])
      silenceSamples += chunk.length
      if (silenceSamples >= (TARGET_RATE * SILENCE_MS) / 1000) {
        void finalize()
      }
    } else {
      noiseFloor = noiseFloor * 0.96 + rms * 0.04
      for (let i = 0; i < chunk.length; i++) preRoll.push(chunk[i])
      const maxPreRoll = Math.floor(TARGET_RATE * 0.25)
      if (preRoll.length > maxPreRoll) preRoll = preRoll.slice(-maxPreRoll)
    }
    if (speaking && buffer.length >= TARGET_RATE * MAX_UTTERANCE_SEC) {
      void finalize()
    }
  }

  const start = async () => {
    setPhase('starting')
    try {
      const w = window as unknown as {
        AudioContext?: typeof AudioContext
        webkitAudioContext?: typeof AudioContext
      }
      const Ctx = w.AudioContext ?? w.webkitAudioContext
      if (!Ctx) throw new Error('audio-context-unavailable')
      // Create and resume the context synchronously while the user gesture is active.
      ctx = new Ctx()
      void ctx.resume().catch(() => {})
      sampleRate = ctx.sampleRate || TARGET_RATE
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      })
      if (!active) {
        cleanup()
        return
      }
      await prepareSpeechWorker()
      asrReady = true
      if (!active) {
        cleanup()
        return
      }
      await ctx.resume().catch(() => {})
      source = ctx.createMediaStreamSource(stream)
      processor = ctx.createScriptProcessor(4096, 1, 1)
      processor.onaudioprocess = (event) => {
        const data = event.inputBuffer.getChannelData(0)
        handleChunk(new Float32Array(data))
      }
      source.connect(processor)
      processor.connect(ctx.destination)
      if (!active) {
        cleanup()
        return
      }
      setPhase('listening')
    } catch (err) {
      if (!active) return
      fail(err instanceof Error ? err.message : 'start-failed')
    }
  }

  void start()

  const stopInternal = (abort: boolean) => {
    if (!active) return
    active = false
    if (!abort && buffer.length >= TARGET_RATE * 0.25 && asrReady) {
      const snapshot = Float32Array.from(buffer)
      buffer = []
      void transcribeAudio(snapshot)
        .then((text) => {
          if (text) options.onFinal(text)
        })
        .catch(() => {})
    }
    buffer = []
    preRoll = []
    cleanup()
    setPhase('idle')
  }

  return {
    stop: () => stopInternal(false),
    abort: () => stopInternal(true),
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

export interface SpeechStream {
  /** Feed incremental assistant text; completed sentences are spoken immediately. */
  push(delta: string): void
  /** Flush the remaining buffered text when generation completes. */
  flush(): void
  cancel(): void
  readonly cancelled: boolean
  /** Utterances dropped because the bounded TTS queue was full. */
  readonly dropped: number
}

let speechEpoch = 0
let activeSpeechText = ''
let lastSpokenText = ''
let lastSpokenAt = 0

/** Current spoken text plus recently finished speech, used to reject mic echo during full-duplex listening. */
export function getSpokenEchoSource(): string {
  if (!activeSpeechText && performance.now() - lastSpokenAt > 1800) return ''
  return activeSpeechText || lastSpokenText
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
  if (activeSpeechText) lastSpokenText = activeSpeechText
  activeSpeechText = ''
  lastSpokenAt = performance.now()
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

const MAX_QUEUED_UTTERANCES = 3

export function createSpeechStream(lang = speechLocale()): SpeechStream {
  const epoch = speechEpoch
  let cancelled = false
  let buffer = ''
  let speaking = false
  const queue: string[] = []
  let dropped = 0
  activeSpeechText = ''
  lastSpokenText = ''

  const alive = () => !cancelled && epoch === speechEpoch

  const speak = (text: string) => {
    if (!alive() || !text.trim() || !isSpeechSynthesisSupported()) return
    speaking = true
    activeSpeechText = `${activeSpeechText}${text}`
    lastSpokenText = activeSpeechText
    lastSpokenAt = performance.now()
    let done = false
    let watchdog = 0
    const finish = () => {
      if (done) return
      done = true
      window.clearTimeout(watchdog)
      speaking = false
      pump()
    }
    try {
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = lang
      utterance.rate = 1
      utterance.onend = finish
      utterance.onerror = finish
      if (window.speechSynthesis.paused) window.speechSynthesis.resume()
      window.speechSynthesis.speak(utterance)
      watchdog = window.setTimeout(finish, Math.max(3000, text.length * 180))
    } catch {
      speaking = false
    }
  }

  const pump = () => {
    if (!alive() || speaking) return
    const next = queue.shift()
    if (next) speak(next)
  }

  const enqueue = (text: string) => {
    if (!alive() || !text.trim()) return
    if (queue.length >= MAX_QUEUED_UTTERANCES) {
      queue.shift()
      dropped += 1
    }
    queue.push(text)
    pump()
  }

  return {
    get cancelled() {
      return !alive()
    },
    get dropped() {
      return dropped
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
      if (activeSpeechText) lastSpokenText = activeSpeechText
      activeSpeechText = ''
      stopAllSpeech()
    },
  }
}
