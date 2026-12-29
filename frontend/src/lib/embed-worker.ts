import { env, pipeline } from '@huggingface/transformers'
import { openModelCache } from './cache'

interface EmbedWorkerMessage {
  type: 'embed'
  id: number
  rootUrl: string
  modelId: string
  texts: string[]
}

type Extractor = (
  text: string,
  options: { pooling: 'cls'; normalize: boolean },
) => Promise<{ data: Float32Array }>

let configuredRoot = ''
let extractorPromise: Promise<Extractor> | null = null
let queue = Promise.resolve()

function configure(rootUrl: string): void {
  if (configuredRoot === rootUrl) return
  configuredRoot = rootUrl
  extractorPromise = null
  env.allowLocalModels = true
  env.allowRemoteModels = false
  env.localModelPath = rootUrl
  env.useBrowserCache = false
  env.useCustomCache = true
  env.customCache = {
    match: async (request: string) => {
      const cache = await openModelCache()
      return cache ? ((await cache.match(request)) ?? undefined) : undefined
    },
    put: async (request: string, response: Response) => {
      const cache = await openModelCache()
      if (cache) await cache.put(request, response)
    },
  }
  env.useWasmCache = false
  const wasm = env.backends.onnx.wasm as unknown as { wasmPaths?: Record<string, string> }
  wasm.wasmPaths = {
    wasm: new URL('./ort/ort-wasm-simd-threaded.asyncify.wasm', rootUrl).href,
    mjs: new URL('./ort/ort-wasm-simd-threaded.asyncify.mjs', rootUrl).href,
  }
}

async function loadExtractor(modelId: string): Promise<Extractor> {
  if (!extractorPromise) {
    extractorPromise = pipeline('feature-extraction', modelId, {
      dtype: 'q8',
      device: 'wasm',
    }) as unknown as Promise<Extractor>
    extractorPromise.catch(() => {
      extractorPromise = null
    })
  }
  return extractorPromise
}

self.onmessage = (event: MessageEvent<EmbedWorkerMessage>) => {
  const msg = event.data
  if (!msg || msg.type !== 'embed') return
  queue = queue.then(async () => {
    const { id, rootUrl, modelId, texts } = msg
    try {
      configure(rootUrl)
      const extractor = await loadExtractor(modelId)
      const vectors: number[][] = []
      for (const text of texts) {
        const tensor = await extractor(text, { pooling: 'cls', normalize: true })
        vectors.push(Array.from(tensor.data))
      }
      self.postMessage({ type: 'result', id, vectors })
    } catch (err) {
      self.postMessage({
        type: 'error',
        id,
        message: err instanceof Error ? err.message : String(err),
      })
    }
  })
}
