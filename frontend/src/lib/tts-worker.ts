import { env } from '@huggingface/transformers'
import { KokoroTTS } from '@uzen/kokoro-js'
import { openModelCache } from './cache'
import { remoteModelUrl } from './small-model'
import { KOKORO_TTS_MODEL } from './tts-spec'

interface TtsRequest {
  type: 'init' | 'speak' | 'cancel'
  id?: number
  ids?: number[]
  rootUrl?: string
  text?: string
  voice?: string
  speed?: number
}

interface TtsResponse {
  type: 'ready' | 'audio' | 'cancelled' | 'error'
  id: number
  audio?: ArrayBuffer
  sampleRate?: number
  message?: string
}

let configuredRoot = ''
let ttsPromise: Promise<KokoroTTS> | null = null
let queue = Promise.resolve()
const cancelled = new Set<number>()

function setOrtPaths(rootUrl: string, device: 'webgpu' | 'wasm'): void {
  const wasm = env.backends.onnx.wasm as unknown as { wasmPaths?: Record<string, string> }
  const name =
    device === 'webgpu'
      ? 'ort-wasm-simd-threaded.asyncify'
      : 'ort-wasm-simd-threaded'
  wasm.wasmPaths = {
    wasm: new URL(`./ort/${name}.wasm`, rootUrl).href,
    mjs: new URL(`./ort/${name}.mjs`, rootUrl).href,
  }
}

function configure(rootUrl: string): void {
  if (configuredRoot === rootUrl) return
  configuredRoot = rootUrl
  ttsPromise = null
  env.allowLocalModels = true
  env.localModelPath = rootUrl
  env.allowRemoteModels = false
  env.useBrowserCache = false
  env.useCustomCache = true
  env.useWasmCache = false
  setOrtPaths(rootUrl, 'wasm')
  env.customCache = {
    match: async (request: string | Request) => {
      const cache = await openModelCache()
      if (!cache) return undefined
      const requestUrl = typeof request === 'string' ? request : request.url
      const pathname = requestUrl.split(/[?#]/)[0]
      const file = KOKORO_TTS_MODEL.files.find((entry) =>
        pathname.endsWith(`/${entry.path}`),
      )
      if (file) {
        return cache.match(remoteModelUrl(KOKORO_TTS_MODEL, file.path)).catch(() => undefined)
      }
      return cache.match(requestUrl).catch(() => undefined)
    },
    put: async (request: string | Request, response: Response) => {
      const cache = await openModelCache()
      if (!cache) return
      const requestUrl = typeof request === 'string' ? request : request.url
      const pathname = requestUrl.split(/[?#]/)[0]
      const file = KOKORO_TTS_MODEL.files.find((entry) =>
        pathname.endsWith(`/${entry.path}`),
      )
      if (!file) return
      await cache.put(remoteModelUrl(KOKORO_TTS_MODEL, file.path), response).catch(() => {})
    },
  }
}

async function loadTts(rootUrl: string): Promise<KokoroTTS> {
  configure(rootUrl)
  if (!ttsPromise) {
    ttsPromise = (async () => {
      const voicePath = remoteModelUrl(KOKORO_TTS_MODEL, 'voices')
      let attempts: Array<'webgpu' | 'wasm'> = ['wasm']
      if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
        try {
          const adapter = await navigator.gpu?.requestAdapter()
          if (adapter) attempts = ['webgpu', 'wasm']
        } catch {
          // no WebGPU adapter: stay on WASM
        }
      }
      let lastError: unknown = null
      for (const device of attempts) {
        try {
          setOrtPaths(rootUrl, device)
          return await KokoroTTS.from_pretrained(KOKORO_TTS_MODEL.repo, {
            // transformers.js supports int8/uint8; kokoro-js types stop at q8.
            dtype: KOKORO_TTS_MODEL.dtype as 'q8',
            device,
            voicePath,
          })
        } catch (err) {
          lastError = err
          ttsPromise = null
        }
      }
      throw lastError instanceof Error ? lastError : new Error('Kokoro TTS failed to load')
    })().catch((err) => {
      ttsPromise = null
      throw err
    })
  }
  return ttsPromise
}

type KokoroVoice = NonNullable<Parameters<KokoroTTS['generate']>[1]>['voice']

const scope = self as unknown as {
  postMessage(message: TtsResponse, transfer?: Transferable[]): void
}

function post(message: TtsResponse, transfer?: Transferable[]): void {
  scope.postMessage(message, transfer ?? [])
}

async function handleSpeak(msg: TtsRequest): Promise<void> {
  const id = msg.id ?? 0
  if (cancelled.delete(id)) {
    post({ type: 'cancelled', id })
    return
  }
  try {
    const tts = await loadTts(msg.rootUrl ?? '')
    if (cancelled.delete(id)) {
      post({ type: 'cancelled', id })
      return
    }
    const audio = await tts.generate(msg.text ?? '', {
      voice: (msg.voice ?? 'zf_001') as KokoroVoice,
      speed: msg.speed ?? 1,
    })
    if (cancelled.delete(id)) {
      post({ type: 'cancelled', id })
      return
    }
    const samples = audio.data
    const pcm = samples instanceof Float32Array
      ? samples
      : new Float32Array(samples as unknown as ArrayLike<number>)
    const buffer = pcm.slice().buffer as ArrayBuffer
    post(
      { type: 'audio', id, audio: buffer, sampleRate: audio.sampling_rate },
      [buffer],
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    post({ type: 'error', id, message })
  }
}

self.onmessage = (event: MessageEvent<TtsRequest>) => {
  const msg = event.data
  if (!msg || typeof msg !== 'object') return
  if (msg.type === 'cancel') {
    for (const id of msg.ids ?? []) cancelled.add(id)
    return
  }
  if (msg.type === 'init') {
    const id = msg.id ?? 0
    queue = queue
      .then(async () => {
        try {
          await loadTts(msg.rootUrl ?? '')
          post({ type: 'ready', id })
        } catch (err) {
          post({
            type: 'error',
            id,
            message: err instanceof Error ? err.message : String(err),
          })
        }
      })
      .catch(() => {})
    return
  }
  if (msg.type === 'speak') {
    queue = queue.then(() => handleSpeak(msg)).catch(() => {})
  }
}
