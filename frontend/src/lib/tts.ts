export interface TtsAudio {
  audio: Float32Array<ArrayBuffer>
  sampleRate: number
}

interface TtsJob {
  resolve: (result: TtsAudio | null) => void
  reject: (err: Error) => void
}

let ttsWorker: Worker | null = null
let nextTtsId = 1
const ttsJobs = new Map<number, TtsJob>()

function appRootUrl(): string {
  return new URL('./', window.location.href).href
}

/** 绿豆 TTS ships inside the app as two small WASM modules (about 130 KB total). */
export function isLocalTtsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof Worker !== 'undefined' &&
    typeof WebAssembly !== 'undefined'
  )
}

/** Assets are bundled; synthesis failures still fall back to browser speech. */
export function isLocalTtsReady(): boolean {
  return isLocalTtsSupported()
}

/** 绿豆 TTS is Chinese-only; English replies use the browser voice instead. */
export function isLocalTtsLocaleSupported(lang = 'zh'): boolean {
  return lang.startsWith('zh')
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
      const audio = new Float32Array(msg.audio)
      job.resolve(audio.length ? { audio, sampleRate: msg.sampleRate || 24000 } : null)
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

export function synthesizeSpeech(text: string): Promise<TtsAudio | null> {
  if (!isLocalTtsSupported()) return Promise.resolve(null)
  const w = ensureTtsWorker()
  const id = nextTtsId++
  return new Promise<TtsAudio | null>((resolve, reject) => {
    ttsJobs.set(id, { resolve, reject })
    w.postMessage({
      type: 'speak',
      id,
      rootUrl: appRootUrl(),
      text,
      speed: 1,
    })
  })
}

/** Drop queued synthesis immediately; a sentence already running may finish ignored. */
export function cancelTts(): void {
  if (ttsJobs.size === 0) return
  const ids = Array.from(ttsJobs.keys())
  for (const job of ttsJobs.values()) job.resolve(null)
  ttsJobs.clear()
  ttsWorker?.postMessage({ type: 'cancel', ids })
}
