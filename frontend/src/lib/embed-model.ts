import { Embeddings } from '@langchain/core/embeddings'
import { z } from 'zod'
import { EMBED_BASE } from './config'
import { embedBaseUrl, embedMetaUrl, fetchModelJson, openModelCache } from './cache'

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

interface EmbedJob {
  resolve: (vectors: number[][]) => void
  reject: (err: Error) => void
}

let embedWorker: Worker | null = null
let nextEmbedId = 1
const embedJobs = new Map<number, EmbedJob>()

function failEmbedJobs(err: Error): void {
  for (const job of embedJobs.values()) job.reject(err)
  embedJobs.clear()
}

function ensureEmbedWorker(): Worker {
  if (embedWorker) return embedWorker
  const w = new Worker(new URL('./embed-worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (event: MessageEvent) => {
    const msg = event.data as
      | { type: 'result'; id: number; vectors: number[][] }
      | { type: 'error'; id: number; message: string }
    if (!msg || typeof msg !== 'object') return
    const job = embedJobs.get(msg.id)
    if (!job) return
    embedJobs.delete(msg.id)
    if (msg.type === 'result') job.resolve(msg.vectors)
    else job.reject(new Error(msg.message))
  }
  w.onerror = (event) => {
    failEmbedJobs(new Error(event.message || 'embedding worker failed'))
    w.terminate()
    embedWorker = null
  }
  embedWorker = w
  return w
}

function requestEmbedding(manifest: EmbedManifest, texts: string[]): Promise<number[][]> {
  const w = ensureEmbedWorker()
  const id = nextEmbedId++
  return new Promise<number[][]>((resolve, reject) => {
    embedJobs.set(id, { resolve, reject })
    w.postMessage({
      type: 'embed',
      id,
      rootUrl: new URL('./', window.location.href).href,
      modelId: manifest.modelId,
      texts,
    })
  })
}

function fileUrl(path: string): string {
  return new URL(`${EMBED_BASE}${path}`, window.location.href).href
}

export async function fetchEmbedManifest(): Promise<EmbedManifest> {
  const json = await fetchModelJson<unknown>(`${EMBED_BASE}manifest.json`, 'no-store')
  return EmbedManifestSchema.parse(json) as EmbedManifest
}

class BgeEmbeddings extends Embeddings {
  readonly dim: number
  private readonly manifest: EmbedManifest

  constructor(manifest: EmbedManifest) {
    super({})
    this.manifest = manifest
    this.dim = manifest.dim
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    if (!texts.length) return []
    return requestEmbedding(this.manifest, texts)
  }

  async embedQuery(text: string): Promise<number[]> {
    const [vector] = await requestEmbedding(this.manifest, [
      `${this.manifest.queryPrefix}${text}`,
    ])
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
    let stale = true
    const metaHit = await cache.match(embedMetaUrl()).catch(() => undefined)
    if (metaHit?.ok) {
      const meta = (await metaHit.json().catch(() => null)) as { sourceId?: string } | null
      stale = meta?.sourceId !== manifest.sourceId
    }
    if (stale) {
      const base = embedBaseUrl()
      for (const req of await cache.keys().catch(() => [] as Request[])) {
        if (req.url.startsWith(base)) await cache.delete(req).catch(() => false)
      }
      missing = urls.map((_, i) => i)
    } else {
      for (let i = 0; i < urls.length; i++) {
        const hit = await cache.match(urls[i]).catch(() => undefined)
        if (!hit) missing.push(i)
      }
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
      const res = await fetch(urls[i], { cache: 'reload' })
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

  if (cache) {
    await cache
      .put(
        embedMetaUrl(),
        new Response(JSON.stringify({ sourceId: manifest.sourceId, dim: manifest.dim }), {
          headers: { 'content-type': 'application/json' },
        }),
      )
      .catch(() => {})
  }
  return {
    id: manifest.sourceId,
    dim: manifest.dim,
    embeddings: new BgeEmbeddings(manifest),
  }
}
