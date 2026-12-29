import { env, pipeline } from '@huggingface/transformers'
import { LANG, MODEL_KEY } from './config'
import { openModelCache } from './cache'
import {
  MODEL_HOST,
  downloadSmallModel,
  getSmallModelStatus,
  type SmallModelSpec,
} from './small-model'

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

const SPEECH_MODEL_FILES = [
  { path: 'config.json', bytes: 2243 },
  { path: 'generation_config.json', bytes: 3772 },
  { path: 'tokenizer.json', bytes: 2480466 },
  { path: 'tokenizer_config.json', bytes: 282683 },
  { path: 'preprocessor_config.json', bytes: 339 },
  { path: 'special_tokens_map.json', bytes: 2194 },
  { path: 'onnx/encoder_model_quantized.onnx', bytes: 10124990 },
  { path: 'onnx/decoder_model_merged_quantized.onnx', bytes: 30719241 },
]

export const SPEECH_MODEL: SmallModelSpec = {
  id: 'whisper-tiny-asr-q8',
  repo: 'onnx-community/whisper-tiny',
  downloadBase: 'https://www.modelscope.cn/models/onnx-community/whisper-tiny/resolve/master/',
  displayName: 'Whisper-Tiny',
  license: 'MIT',
  task: 'automatic-speech-recognition',
  dtype: 'q8',
  files: SPEECH_MODEL_FILES,
  totalBytes: SPEECH_MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0),
  maxNewTokens: 1,
  timeoutMs: 0,
}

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
export async function installLocalSpeech(): Promise<boolean> {
  if (asrDownloading) return false
  asrDownloading = true
  try {
    await downloadSmallModel(SPEECH_MODEL)
    return true
  } catch (err) {
    console.warn('speech model download failed', err)
    return false
  } finally {
    asrDownloading = false
  }
}

type AsrPipe = ((
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<{ text?: string } | Array<{ text?: string }>>) & {
  dispose?: () => Promise<unknown>
}

let asrPipePromise: Promise<AsrPipe> | null = null

function configureAsrEnv(): void {
  env.allowLocalModels = true
  env.localModelPath = new URL('./', window.location.href).href
  env.allowRemoteModels = false
  env.remoteHost = MODEL_HOST
  env.useBrowserCache = false
  env.useCustomCache = true
  env.customCache = {
    match: async (request: string | Request) => {
      const cache = await openModelCache()
      return cache
        ? cache.match(typeof request === 'string' ? request : request.url).catch(() => undefined)
        : undefined
    },
    put: async (request: string | Request, response: Response) => {
      const cache = await openModelCache()
      if (cache) await cache.put(typeof request === 'string' ? request : request.url, response)
    },
  }
  env.useWasmCache = false
}

async function loadAsrPipe(): Promise<AsrPipe> {
  if (asrPipePromise) return asrPipePromise
  configureAsrEnv()
  asrPipePromise = (async () => {
    // q8 int8 kernels are reliable in WASM across desktop and mobile GPUs.
    return (await pipeline(SPEECH_MODEL.task, SPEECH_MODEL.repo, {
      dtype: SPEECH_MODEL.dtype,
      device: 'wasm',
    })) as unknown as AsrPipe
  })().catch((err) => {
    asrPipePromise = null
    throw err
  })
  return asrPipePromise
}

async function transcribeAudio(pipe: AsrPipe, audio: Float32Array): Promise<string> {
  const out = await pipe(audio, {
    language: LANG === 'zh' ? 'chinese' : 'english',
    task: 'transcribe',
    temperature: 0,
    do_sample: false,
  })
  const first = Array.isArray(out) ? out[0] : out
  return (first?.text ?? '').trim()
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
  let pipe: AsrPipe | null = null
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
    if (!active || !pipe || busy || transcribingInterim) return
    if (buffer.length < TARGET_RATE * 0.5) return
    const now = performance.now()
    if (now - lastInterimAt < INTERIM_INTERVAL_MS) return
    lastInterimAt = now
    transcribingInterim = true
    const snapshot = Float32Array.from(buffer)
    try {
      const text = await transcribeAudio(pipe, snapshot)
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
    if (!active || !pipe || busy) return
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
      const text = await transcribeAudio(pipe, snapshot)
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
      pipe = await loadAsrPipe()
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
    if (!abort && buffer.length >= TARGET_RATE * 0.25 && pipe) {
      const snapshot = Float32Array.from(buffer)
      buffer = []
      void transcribeAudio(pipe, snapshot)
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

export function createSpeechStream(lang = speechLocale()): SpeechStream {
  const epoch = speechEpoch
  let cancelled = false
  let buffer = ''
  activeSpeechText = ''
  lastSpokenText = ''

  const alive = () => !cancelled && epoch === speechEpoch

  const speak = (text: string) => {
    if (!alive() || !text.trim() || !isSpeechSynthesisSupported()) return
    activeSpeechText = `${activeSpeechText}${text}`
    lastSpokenText = activeSpeechText
    lastSpokenAt = performance.now()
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
      if (activeSpeechText) lastSpokenText = activeSpeechText
      activeSpeechText = ''
      stopAllSpeech()
    },
  }
}
