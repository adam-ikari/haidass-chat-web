import { LANG, MODEL_KEY } from './config'
import { openModelCache } from './cache'
import {
  deleteSmallModel,
  downloadSmallModel,
  getSmallModelStatus,
  remoteModelUrl,
  type SmallModelStatus,
} from './small-model'
import {
  KOKORO_TTS_MODEL,
  KOKORO_TTS_VOICES,
  KOKORO_VOICE_CACHE,
} from './tts-spec'

export type LocalTtsState = 'available' | 'downloadable' | 'downloading' | 'unavailable'

export interface TtsAudio {
  audio: Float32Array<ArrayBuffer>
  sampleRate: number
}

interface TtsJob {
  resolve: (result: TtsAudio | null) => void
  reject: (err: Error) => void
}

let ttsDownloading = false
let ttsWorker: Worker | null = null
let nextTtsId = 1
const ttsJobs = new Map<number, TtsJob>()

function readyStorageKey(): string {
  return `hd-tts-ready-${MODEL_KEY}`
}

function readReadyFlag(): boolean {
  try {
    return localStorage.getItem(readyStorageKey()) === '1'
  } catch {
    return false
  }
}

function writeReadyFlag(ready: boolean): void {
  try {
    if (ready) localStorage.setItem(readyStorageKey(), '1')
    else localStorage.removeItem(readyStorageKey())
  } catch {
    // storage disabled
  }
}

function appRootUrl(): string {
  return new URL('./', window.location.href).href
}

export function isLocalTtsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof Worker !== 'undefined' &&
    typeof caches !== 'undefined' &&
    globalThis.isSecureContext
  )
}

/** Synchronous hint for choosing the local playback path; failures still fall back. */
export function isLocalTtsReady(): boolean {
  // Single-threaded ORT Web WASM produces NaN for the q8 Kokoro model; only
  // opt into the local path when the page is cross-origin isolated.
  return isLocalTtsSupported() && globalThis.crossOriginIsolated === true && readReadyFlag()
}

function failTtsJobs(err: Error): void {
  for (const job of ttsJobs.values()) job.reject(err)
  ttsJobs.clear()
}

function ensureTtsWorker(): Worker {
  if (ttsWorker) return ttsWorker
  const w = new Worker(new URL('./tts-worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (event: MessageEvent) => {
    const msg = event.data as
      | { type: 'ready'; id: number }
      | { type: 'audio'; id: number; audio: ArrayBuffer; sampleRate: number }
      | { type: 'cancelled'; id: number }
      | { type: 'error'; id: number; message: string }
    if (!msg || typeof msg !== 'object') return
    const job = ttsJobs.get(msg.id)
    if (!job) return
    ttsJobs.delete(msg.id)
    if (msg.type === 'error') {
      job.reject(new Error(msg.message || 'local TTS failed'))
    } else if (msg.type === 'audio') {
      job.resolve({
        audio: new Float32Array(msg.audio),
        sampleRate: msg.sampleRate || 24000,
      })
    } else {
      job.resolve(null)
    }
  }
  w.onerror = (event) => {
    failTtsJobs(new Error(event.message || 'tts worker failed'))
    w.terminate()
    ttsWorker = null
  }
  ttsWorker = w
  return w
}

export function voiceForLocale(lang = LANG): string {
  return lang === 'zh' ? 'zf_001' : 'af_maple'
}

export function synthesizeSpeech(
  text: string,
  voice = voiceForLocale(),
): Promise<TtsAudio | null> {
  if (!isLocalTtsSupported() || globalThis.crossOriginIsolated !== true) {
    return Promise.resolve(null)
  }
  const w = ensureTtsWorker()
  const id = nextTtsId++
  return new Promise<TtsAudio | null>((resolve, reject) => {
    ttsJobs.set(id, { resolve, reject })
    w.postMessage({
      type: 'speak',
      id,
      rootUrl: appRootUrl(),
      text,
      voice,
      speed: 1,
    })
  })
}

/** Drop queued synthesis immediately; an ONNX call already running may finish ignored. */
export function cancelTts(): void {
  if (ttsJobs.size === 0) return
  const ids = Array.from(ttsJobs.keys())
  for (const job of ttsJobs.values()) job.resolve(null)
  ttsJobs.clear()
  ttsWorker?.postMessage({ type: 'cancel', ids })
}

async function syncVoiceCache(): Promise<void> {
  const cache = await openModelCache()
  if (!cache || typeof caches === 'undefined') return
  const voices = await caches.open(KOKORO_VOICE_CACHE)
  for (const voice of KOKORO_TTS_VOICES) {
    const url = remoteModelUrl(KOKORO_TTS_MODEL, `voices/${voice}.bin`)
    const hit = await cache.match(url)
    if (!hit) throw new Error(`${voice}: cached voice missing`)
    await voices.put(url, hit)
  }
}

export async function getLocalTtsState(): Promise<LocalTtsState> {
  if (!isLocalTtsSupported()) return 'unavailable'
  if (ttsDownloading) return 'downloading'
  try {
    const status = await getLocalTtsStatus()
    return status.cached && !status.outdated ? 'available' : 'downloadable'
  } catch {
    return 'unavailable'
  }
}

export async function getLocalTtsStatus(): Promise<SmallModelStatus> {
  const status = await getSmallModelStatus(KOKORO_TTS_MODEL)
  writeReadyFlag(status.cached && !status.outdated)
  return status
}

/** Download Kokoro after an explicit user confirmation. */
export async function installLocalTts(
  onProgress?: (got: number, total: number) => void,
): Promise<boolean> {
  if (ttsDownloading) return false
  ttsDownloading = true
  try {
    await downloadSmallModel(KOKORO_TTS_MODEL, { onProgress })
    await syncVoiceCache()
    writeReadyFlag(true)
    return true
  } catch (err) {
    console.warn('TTS model download failed', err)
    writeReadyFlag(false)
    return false
  } finally {
    ttsDownloading = false
  }
}

export async function deleteLocalTts(): Promise<void> {
  cancelTts()
  writeReadyFlag(false)
  await deleteSmallModel(KOKORO_TTS_MODEL)
  if (typeof caches !== 'undefined') {
    try {
      const voices = await caches.open(KOKORO_VOICE_CACHE)
      for (const voice of KOKORO_TTS_VOICES) {
        await voices
          .delete(remoteModelUrl(KOKORO_TTS_MODEL, `voices/${voice}.bin`))
          .catch(() => {})
      }
      for (const voice of KOKORO_TTS_VOICES) {
        await voices.delete(`/kokoro/voices/${voice}.bin`).catch(() => {})
      }
    } catch {
      // ignore
    }
  }
}
