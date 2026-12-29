import { env, pipeline } from '@huggingface/transformers'
import { openModelCache } from './cache'
import { remoteModelUrl } from './small-model'
import { SPEECH_MODEL } from './speech-spec'

type AsrPipe = ((
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<{ text?: string } | Array<{ text?: string }>>) & {
  dispose?: () => Promise<unknown>
}

interface SpeechWorkerMessage {
  type: 'init' | 'transcribe'
  id: number
  rootUrl: string
  audio?: ArrayBuffer
  language?: 'chinese' | 'english'
}

let configuredRoot = ''
let pipePromise: Promise<AsrPipe> | null = null
let queue = Promise.resolve()

function configure(rootUrl: string): void {
  if (configuredRoot === rootUrl) return
  configuredRoot = rootUrl
  pipePromise = null
  env.allowLocalModels = true
  env.localModelPath = rootUrl
  env.allowRemoteModels = false
  env.useBrowserCache = false
  env.useCustomCache = true
  env.customCache = {
    match: async (request: string | Request) => {
      const cache = await openModelCache()
      if (!cache) return undefined
      const requestUrl = typeof request === 'string' ? request : request.url
      const direct = await cache.match(requestUrl).catch(() => undefined)
      if (direct) return direct
      const file = SPEECH_MODEL.files.find((entry) => requestUrl.endsWith(`/${entry.path}`))
      if (!file) return undefined
      return cache.match(remoteModelUrl(SPEECH_MODEL, file.path)).catch(() => undefined)
    },
    put: async (request: string | Request, response: Response) => {
      const cache = await openModelCache()
      if (cache) await cache.put(typeof request === 'string' ? request : request.url, response)
    },
  }
  env.useWasmCache = false
}

async function loadPipe(rootUrl: string): Promise<AsrPipe> {
  configure(rootUrl)
  if (!pipePromise) {
    pipePromise = (async () => {
      // q8 int8 kernels are reliable in WASM across desktop and mobile GPUs.
      return (await pipeline(SPEECH_MODEL.task, SPEECH_MODEL.repo, {
        dtype: SPEECH_MODEL.dtype,
        device: 'wasm',
      })) as unknown as AsrPipe
    })().catch((err) => {
      pipePromise = null
      throw err
    })
  }
  return pipePromise
}

async function transcribe(
  pipe: AsrPipe,
  audio: Float32Array,
  language: 'chinese' | 'english',
): Promise<string> {
  const out = await pipe(audio, {
    language,
    task: 'transcribe',
    temperature: 0,
    do_sample: false,
  })
  const first = Array.isArray(out) ? out[0] : out
  return (first?.text ?? '').trim()
}

self.onmessage = (event: MessageEvent<SpeechWorkerMessage>) => {
  const msg = event.data
  if (!msg || typeof msg !== 'object') return
  queue = queue.then(async () => {
    try {
      const pipe = await loadPipe(msg.rootUrl || `${location.origin}/`)
      if (msg.type === 'init') {
        self.postMessage({ type: 'ready', id: msg.id })
        return
      }
      if (msg.type !== 'transcribe' || !msg.audio) return
      const audio = new Float32Array(msg.audio)
      const text = await transcribe(pipe, audio, msg.language ?? 'chinese')
      self.postMessage({ type: 'result', id: msg.id, text })
    } catch (err) {
      self.postMessage({
        type: 'error',
        id: msg.id,
        message: err instanceof Error ? err.message : String(err),
      })
    }
  })
}
