import { Embeddings } from '@langchain/core/embeddings'
import { z } from 'zod'
import { EMBED_BASE } from './config'
import {
  deleteResumableChunks,
  downloadResumableChunk,
  embedBaseUrl,
  embedMetaUrl,
  fetchModelJson,
  inspectResumableChunks,
  materializeResumableChunks,
  openModelCache,
  RangeUnsupportedError,
  RESUME_CHUNK_BYTES,
  responseMatchesBytes,
} from './cache'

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

export function disposeMemoryEmbedder(): void {
  if (embedWorker) {
    embedWorker.terminate()
    embedWorker = null
  }
  failEmbedJobs(new Error('embedding worker disposed'))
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

async function cacheEmbedFile(
  file: { path: string; bytes: number },
  url: string,
  cache: Cache | null,
  onBytes: (fileGot: number) => void,
): Promise<void> {
  if (cache) {
    const hit = await cache.match(url).catch(() => undefined)
    if (hit && (await responseMatchesBytes(hit, file.bytes))) return
    if (hit) await cache.delete(url).catch(() => false)
    if (file.bytes >= RESUME_CHUNK_BYTES) {
      const state = await inspectResumableChunks(cache, url, file.bytes)
      if (state.allCached) {
        onBytes(state.cachedBytes)
        await materializeResumableChunks(cache, url, file.bytes)
        return
      }
      let fileGot = state.cachedBytes
      if (fileGot > 0) onBytes(fileGot)
      let rangeOk = true
      for (const index of state.missingIndices) {
        try {
          const buf = await downloadResumableChunk(url, url, cache, index, file.bytes)
          fileGot += buf.byteLength
          onBytes(fileGot)
        } catch (err) {
          if (err instanceof RangeUnsupportedError) {
            rangeOk = false
            break
          }
          throw err
        }
      }
      if (rangeOk) {
        await materializeResumableChunks(cache, url, file.bytes)
        return
      }
      await deleteResumableChunks(cache, url, file.bytes).catch(() => {})
    }
  }

  const res = await fetch(url, { cache: 'reload' })
  if (!res.ok) throw new Error(`${file.path}: HTTP ${res.status}`)
  if (!res.body) throw new Error(`${file.path}: streaming response unavailable`)
  const [streamA, streamB] = res.body.tee()
  const putPromise = cache
    ? cache
        .put(
          new Request(url),
          new Response(streamB, { headers: { 'Content-Type': 'application/octet-stream' } }),
        )
        .catch((err) => console.warn('embedding cache put failed', err))
    : Promise.resolve()
  const reader = streamA.getReader()
  let fileGot = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    fileGot += value.length
    onBytes(fileGot)
  }
  if (fileGot !== file.bytes) {
    throw new Error(`${file.path} incomplete (${fileGot}/${file.bytes})`)
  }
  await putPromise
  onBytes(fileGot)
}

/** Download/cache the embedding files and return a lazy Transformers.js embedder. */
export async function loadMemoryEmbedder(
  cb?: EmbedCallbacks,
): Promise<MemoryEmbedder | null> {
  const manifest = await fetchEmbedManifest()
  const cache = await openModelCache()
  const urls = manifest.files.map((f) => fileUrl(f.path))
  if (cache) {
    const base = embedBaseUrl()
    const metaHit = await cache.match(embedMetaUrl()).catch(() => undefined)
    const meta = metaHit?.ok
      ? ((await metaHit.json().catch(() => null)) as { sourceId?: string } | null)
      : null
    const existing = (await cache.keys().catch(() => [] as Request[])).filter(
      (req) => req.url.startsWith(base) && req.url !== embedMetaUrl(),
    )
    const stale =
      meta && typeof meta.sourceId === 'string'
        ? meta.sourceId !== manifest.sourceId
        : !meta && existing.length > 0
    if (stale) {
      for (const req of await cache.keys().catch(() => [] as Request[])) {
        if (req.url.startsWith(base)) await cache.delete(req).catch(() => false)
      }
    }
    // Mark the download as in progress so an interrupted first run keeps its chunks.
    await cache
      .put(
        embedMetaUrl(),
        new Response(JSON.stringify({ sourceId: manifest.sourceId, dim: manifest.dim, partial: true }), {
          headers: { 'content-type': 'application/json' },
        }),
      )
      .catch(() => {})
  }

  const total = manifest.totalBytes || manifest.files.reduce((n, f) => n + f.bytes, 0)
  let fromCache = !!cache
  if (cache) {
    for (let i = 0; i < manifest.files.length; i++) {
      const file = manifest.files[i]
      const hit = await cache.match(urls[i]).catch(() => undefined)
      if (hit && (await responseMatchesBytes(hit, file.bytes))) continue
      if (file.bytes >= RESUME_CHUNK_BYTES) {
        const state = await inspectResumableChunks(cache, urls[i], file.bytes)
        if (state.allCached) continue
      }
      fromCache = false
      break
    }
  } else {
    fromCache = false
  }
  cb?.onStart(fromCache, total)
  if (fromCache) cb?.onProgress(total, total, true)

  let done = 0
  for (let i = 0; i < manifest.files.length; i++) {
    const file = manifest.files[i]
    let fileDone = 0
    await cacheEmbedFile(file, urls[i], cache, (got) => {
      fileDone = got
      cb?.onProgress(done + fileDone, total, fromCache)
    })
    if (fileDone === 0) {
      // Already cached as a complete entry; cacheEmbedFile returned without reporting bytes.
      const hit = cache ? await cache.match(urls[i]).catch(() => undefined) : undefined
      if (hit && (await responseMatchesBytes(hit, file.bytes))) fileDone = file.bytes
    }
    done += fileDone
    cb?.onProgress(done, total, fromCache)
  }

  if (cache) {
    void navigator.storage?.persist?.().catch(() => {})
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
