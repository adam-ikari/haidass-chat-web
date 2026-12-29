import { Embeddings } from '@langchain/core/embeddings'
import { env, pipeline } from '@huggingface/transformers'
import { z } from 'zod'
import { EMBED_BASE } from './config'
import { fetchModelJson, openModelCache } from './cache'

export interface EmbedManifest {
  version: number
  key: string
  modelId: string
  sourceId: string
  repo: string
  dim: number
  queryPrefix: string
  dtype: string
  files: { path: string; bytes: number }[]
  totalBytes: number
}

export interface MemoryEmbedder {
  id: string
  dim: number
  embeddings: Embeddings
}

export interface EmbedCallbacks {
  onStart: (fromCache: boolean, total: number) => void
  onProgress: (got: number, total: number, fromCache: boolean) => void
}

const EmbedManifestSchema = z.object({
  version: z.number(),
  key: z.string(),
  modelId: z.string(),
  sourceId: z.string(),
  repo: z.string(),
  dim: z.number().int().positive(),
  queryPrefix: z.string(),
  dtype: z.string(),
  files: z.array(z.object({ path: z.string(), bytes: z.number().nonnegative() })),
  totalBytes: z.number().nonnegative(),
})

interface Extractor {
  (text: string, options: { pooling: 'cls'; normalize: boolean }): Promise<{ data: Float32Array }>
}

function fileUrl(path: string): string {
  return new URL(`${EMBED_BASE}${path}`, window.location.href).href
}

export async function fetchEmbedManifest(): Promise<EmbedManifest> {
  const json = await fetchModelJson<unknown>(`${EMBED_BASE}manifest.json`)
  return EmbedManifestSchema.parse(json) as EmbedManifest
}

function configureEnv(): void {
  env.allowLocalModels = true
  env.allowRemoteModels = false
  env.localModelPath = new URL('./', window.location.href).href
  env.useBrowserCache = false
  env.useCustomCache = true
  env.customCache = {
    match: async (request: string) => {
      const cache = await openModelCache()
      return cache ? (await cache.match(request)) ?? undefined : undefined
    },
    put: async (request: string, response: Response) => {
      const cache = await openModelCache()
      if (cache) await cache.put(request, response)
    },
  }
  env.useWasmCache = false
  const wasm = env.backends.onnx.wasm as unknown as { wasmPaths?: Record<string, string> }
  wasm.wasmPaths = {
    wasm: new URL('./ort/ort-wasm-simd-threaded.asyncify.wasm', document.baseURI).href,
    mjs: new URL('./ort/ort-wasm-simd-threaded.asyncify.mjs', document.baseURI).href,
  }
}

class BgeEmbeddings extends Embeddings {
  readonly dim: number
  private readonly manifest: EmbedManifest
  private extractorPromise: Promise<Extractor> | null = null

  constructor(manifest: EmbedManifest) {
    super({})
    this.manifest = manifest
    this.dim = manifest.dim
  }

  private async extractor(): Promise<Extractor> {
    if (!this.extractorPromise) {
      this.extractorPromise = (async () => {
        configureEnv()
        const pipe = await pipeline('feature-extraction', this.manifest.modelId, {
          dtype: 'q8',
          device: 'wasm',
        })
        return pipe as unknown as Extractor
      })()
      this.extractorPromise.catch(() => {
        this.extractorPromise = null
      })
    }
    return this.extractorPromise
  }

  private async embed(texts: string[]): Promise<number[][]> {
    const extractor = await this.extractor()
    const out: number[][] = []
    for (const text of texts) {
      const tensor = await extractor(text, { pooling: 'cls', normalize: true })
      out.push(Array.from(tensor.data))
    }
    return out
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    return this.embed(texts)
  }

  async embedQuery(text: string): Promise<number[]> {
    const [vector] = await this.embed([`${this.manifest.queryPrefix}${text}`])
    return vector ?? []
  }
}

/** Download/cache the embedding files and return a lazy Transformers.js embedder. */
export async function loadMemoryEmbedder(
  cb?: EmbedCallbacks,
): Promise<MemoryEmbedder | null> {
  const manifest = await fetchEmbedManifest()
  const cache = await openModelCache()
  const urls = manifest.files.map((f) => fileUrl(f.path))
  let missing: number[] = []
  if (cache) {
    for (let i = 0; i < urls.length; i++) {
      const hit = await cache.match(urls[i]).catch(() => undefined)
      if (!hit) missing.push(i)
    }
  } else {
    missing = urls.map((_, i) => i)
  }

  const total = manifest.totalBytes || manifest.files.reduce((n, f) => n + f.bytes, 0)
  const fromCache = missing.length === 0
  cb?.onStart(fromCache, total)
  if (fromCache) {
    cb?.onProgress(total, total, true)
  } else {
    let done = 0
    for (const i of missing) {
      const file = manifest.files[i]
      const res = await fetch(urls[i])
      if (!res.ok) throw new Error(`${file.path}: HTTP ${res.status}`)
      if (!res.body) throw new Error(`${file.path}: streaming response unavailable`)
      const [streamA, streamB] = res.body.tee()
      const putPromise = cache
        ? cache
            .put(
              new Request(urls[i]),
              new Response(streamB, { headers: { 'Content-Type': 'application/octet-stream' } }),
            )
            .catch((err) => console.warn('embedding cache put failed', err))
        : Promise.resolve()
      const reader = streamA.getReader()
      let fileGot = 0
      for (;;) {
        const { done: end, value } = await reader.read()
        if (end) break
        fileGot += value.length
        cb?.onProgress(done + fileGot, total, false)
      }
      if (fileGot !== file.bytes) {
        throw new Error(`${file.path} incomplete (${fileGot}/${file.bytes})`)
      }
      await putPromise
      done += fileGot
      cb?.onProgress(done, total, false)
    }
    void navigator.storage?.persist?.().catch(() => {})
  }

  return {
    id: manifest.sourceId,
    dim: manifest.dim,
    embeddings: new BgeEmbeddings(manifest),
  }
}
