import { LANG } from './config'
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
  /** Fires after sustained voice activity, before ASR finishes, for barge-in. */
  onSpeechStart?: () => void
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

export {
  autoSpeakStorageKey,
  createSpeechStream,
  getSpokenEchoSource,
  isAssistantSpeaking,
  isSpeechOutputSupported,
  isSpeechSynthesisSupported,
  loadAutoSpeak,
  saveAutoSpeak,
  speechLocale,
  stopAllSpeech,
  type SpeechStream,
} from './speech-output'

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
const SILENCE_MS = 1000
const INTERIM_INTERVAL_MS = 800
const SPEECH_CONFIRM_MS = 180
const MAX_UTTERANCE_SEC = 20
const PRE_ROLL_MS = 400
const CAPTURE_CHUNK_SAMPLES = 4096

// AudioWorklet keeps capture off the main thread, so UI work cannot drop
// microphone chunks; older browsers fall back to ScriptProcessorNode.
const CAPTURE_WORKLET_SOURCE = `
class SpeechCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buf = new Float32Array(${CAPTURE_CHUNK_SAMPLES})
    this.len = 0
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0]
    if (!input) return true
    for (let i = 0; i < input.length; i++) {
      this.buf[this.len++] = input[i]
      if (this.len === this.buf.length) {
        const out = this.buf
        this.buf = new Float32Array(${CAPTURE_CHUNK_SAMPLES})
        this.len = 0
        this.port.postMessage(out, [out.buffer])
      }
    }
    return true
  }
}
registerProcessor('speech-capture', SpeechCaptureProcessor)
`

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
  let workletNode: AudioWorkletNode | null = null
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
  let interimPending = false
  let lastInterimText = ''
  let utteranceEpoch = 0
  let speechStartedAt = 0
  let speechStartNotified = false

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
    if (workletNode) {
      workletNode.port.onmessage = null
      workletNode.disconnect()
      workletNode = null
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

  const runInterim = async (snapshot: Float32Array, epoch: number) => {
    try {
      const text = await transcribeAudio(snapshot)
      if (active && epoch === utteranceEpoch && text && text !== lastInterimText) {
        lastInterimText = text
        options.onInterim(text)
      }
    } catch {
      // interim failures are non-fatal; final pass retries
    } finally {
      if (epoch === utteranceEpoch) {
        transcribingInterim = false
        if (
          active &&
          interimPending &&
          speaking &&
          !busy &&
          buffer.length >= TARGET_RATE * 0.5 &&
          performance.now() - lastInterimAt >= INTERIM_INTERVAL_MS
        ) {
          interimPending = false
          transcribingInterim = true
          lastInterimAt = performance.now()
          const next = Float32Array.from(buffer)
          void runInterim(next, epoch)
        }
      }
    }
  }

  const emitInterim = () => {
    if (!active || !asrReady || busy) return
    if (buffer.length < TARGET_RATE * 0.5) return
    if (transcribingInterim) {
      interimPending = true
      return
    }
    const now = performance.now()
    if (now - lastInterimAt < INTERIM_INTERVAL_MS) return
    interimPending = false
    lastInterimAt = now
    transcribingInterim = true
    void runInterim(Float32Array.from(buffer), utteranceEpoch)
  }

  const finalize = async () => {
    if (!active || !asrReady || busy) return
    utteranceEpoch += 1
    const snapshot = Float32Array.from(buffer)
    buffer = []
    preRoll = []
    speaking = false
    silenceSamples = 0
    lastInterimAt = 0
    transcribingInterim = false
    interimPending = false
    speechStartNotified = false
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
        speechStartedAt = performance.now()
        speechStartNotified = false
        if (preRoll.length) buffer.push(...preRoll)
        preRoll = []
      }
      silenceSamples = 0
      for (let i = 0; i < chunk.length; i++) buffer.push(chunk[i])
      if (!speechStartNotified && performance.now() - speechStartedAt >= SPEECH_CONFIRM_MS) {
        speechStartNotified = true
        options.onSpeechStart?.()
      }
      emitInterim()
    } else if (speaking) {
      for (let i = 0; i < chunk.length; i++) buffer.push(chunk[i])
      silenceSamples += chunk.length
      if (silenceSamples >= (TARGET_RATE * SILENCE_MS) / 1000) {
        void finalize()
      }
    } else {
      noiseFloor = noiseFloor * 0.96 + rms * 0.04
      for (let i = 0; i < chunk.length; i++) preRoll.push(chunk[i])
      const maxPreRoll = Math.floor((TARGET_RATE * PRE_ROLL_MS) / 1000)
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
      let captured = false
      if (ctx.audioWorklet) {
        try {
          const moduleUrl = URL.createObjectURL(
            new Blob([CAPTURE_WORKLET_SOURCE], { type: 'application/javascript' }),
          )
          try {
            await ctx.audioWorklet.addModule(moduleUrl)
          } finally {
            URL.revokeObjectURL(moduleUrl)
          }
          workletNode = new AudioWorkletNode(ctx, 'speech-capture', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            channelCount: 1,
            channelCountMode: 'explicit',
          })
          workletNode.port.onmessage = (event: MessageEvent) => {
            if (event.data instanceof Float32Array) handleChunk(event.data)
          }
          source.connect(workletNode)
          workletNode.connect(ctx.destination)
          captured = true
        } catch (err) {
          workletNode?.disconnect()
          workletNode = null
          console.warn('audio worklet capture unavailable, using script processor', err)
        }
      }
      if (!captured) {
        processor = ctx.createScriptProcessor(CAPTURE_CHUNK_SAMPLES, 1, 1)
        processor.onaudioprocess = (event) => {
          const data = event.inputBuffer.getChannelData(0)
          handleChunk(new Float32Array(data))
        }
        source.connect(processor)
        processor.connect(ctx.destination)
      }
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
    utteranceEpoch += 1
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
    interimPending = false
    transcribingInterim = false
    speechStartNotified = false
    cleanup()
    setPhase('idle')
  }

  return {
    stop: () => stopInternal(false),
    abort: () => stopInternal(true),
  }
}


