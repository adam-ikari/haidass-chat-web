import { CACHE_NAME, EMBED_BASE, MODEL_BASE, type Manifest } from './config'

let cachePromise: Promise<Cache | null> | null = null

export function weightsBaseUrl(): string {
  return new URL(`${MODEL_BASE}weights.bin`, window.location.href).href
}

export function embedBaseUrl(): string {
  return new URL(EMBED_BASE, window.location.href).href
}

export function embedMetaUrl(): string {
  return new URL(`${EMBED_BASE}__embed_meta__`, window.location.href).href
}

/** Fetch immutable model metadata, preferring the network and falling back to cache offline. */
export async function fetchModelJson<T>(url: string, cacheMode?: RequestCache): Promise<T> {
  const cache = await openModelCache()
  try {
    const res = await fetch(url, cacheMode ? { cache: cacheMode } : undefined)
    if (res.ok) {
      const copy = res.clone()
      if (cache) await cache.put(new Request(url), copy).catch(() => {})
      return (await res.json()) as T
    }
  } catch {
    // offline or network failure: fall back to cached metadata
  }
  if (cache) {
    const hit = await cache.match(url)
    if (hit) return (await hit.json()) as T
  }
  throw new Error(`${url}: unavailable offline`)
}

export async function openModelCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined' || !globalThis.isSecureContext) return null
  if (!cachePromise) {
    cachePromise = caches.open(CACHE_NAME).catch(() => null)
  }
  return cachePromise
}

export type ModelCacheState = 'cached' | 'outdated' | 'not-cached'

/** Chunk size for resumable first-run downloads. Completed chunks survive interruption. */
export const RESUME_CHUNK_BYTES = 8 * 1024 * 1024

export class RangeUnsupportedError extends Error {}

export function resumableChunkCount(totalBytes: number): number {
  return Math.max(0, Math.ceil(totalBytes / RESUME_CHUNK_BYTES))
}

export function resumableChunkKey(cacheKey: string, index: number): string {
  return `${cacheKey}${cacheKey.includes('?') ? '&' : '?'}chunk=${index}`
}

export async function responseMatchesBytes(hit: Response, expectedBytes: number): Promise<boolean> {
  const len = hit.headers.get('content-length')
  if (len && !hit.headers.get('content-encoding')) return Number(len) === expectedBytes
  if (expectedBytes > 16 * 1024 * 1024) return true
  try {
    return (await hit.clone().arrayBuffer()).byteLength === expectedBytes
  } catch {
    return false
  }
}

export interface ResumableChunkState {
  totalBytes: number
  count: number
  cachedBytes: number
  missingIndices: number[]
  allCached: boolean
}

export async function inspectResumableChunks(
  cache: Cache,
  cacheKey: string,
  totalBytes: number,
): Promise<ResumableChunkState> {
  const count = resumableChunkCount(totalBytes)
  const missingIndices: number[] = []
  let cachedBytes = 0
  for (let index = 0; index < count; index++) {
    const expected = Math.min(RESUME_CHUNK_BYTES, totalBytes - index * RESUME_CHUNK_BYTES)
    const key = resumableChunkKey(cacheKey, index)
    const hit = await cache.match(key).catch(() => undefined)
    if (hit && (await responseMatchesBytes(hit, expected))) {
      cachedBytes += expected
    } else {
      if (hit) await cache.delete(key).catch(() => false)
      missingIndices.push(index)
    }
  }
  return { totalBytes, count, cachedBytes, missingIndices, allCached: missingIndices.length === 0 }
}

export async function deleteResumableChunks(
  cache: Cache,
  cacheKey: string,
  totalBytes: number,
): Promise<void> {
  for (let index = 0; index < resumableChunkCount(totalBytes); index++) {
    await cache.delete(resumableChunkKey(cacheKey, index)).catch(() => false)
  }
}

export async function downloadResumableChunk(
  url: string,
  cacheKey: string,
  cache: Cache,
  index: number,
  totalBytes: number,
): Promise<Uint8Array> {
  const start = index * RESUME_CHUNK_BYTES
  const expected = Math.min(RESUME_CHUNK_BYTES, totalBytes - start)
  const res = await fetch(url, {
    headers: { Range: `bytes=${start}-${start + expected - 1}` },
    cache: 'no-store',
  })
  if (res.status !== 206) {
    await res.body?.cancel().catch(() => {})
    throw new RangeUnsupportedError(`range not supported (${res.status})`)
  }
  const buf = new Uint8Array(await res.arrayBuffer())
  if (buf.byteLength !== expected) {
    throw new Error(`range chunk ${index} mismatch (${buf.byteLength} != ${expected})`)
  }
  await cache.put(
    resumableChunkKey(cacheKey, index),
    new Response(buf, {
      status: 200,
      headers: {
        'content-length': String(expected),
        'content-type': 'application/octet-stream',
      },
    }),
  )
  return buf
}

export function createChunkedStream(
  cache: Cache,
  cacheKey: string,
  totalBytes: number,
): ReadableStream<Uint8Array> {
  const count = resumableChunkCount(totalBytes)
  let index = 0
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (index >= count) {
        controller.close()
        return
      }
      const expected = Math.min(RESUME_CHUNK_BYTES, totalBytes - index * RESUME_CHUNK_BYTES)
      const hit = await cache.match(resumableChunkKey(cacheKey, index)).catch(() => undefined)
      if (!hit) {
        controller.error(new Error(`cached chunk ${index} unavailable`))
        return
      }
      const buf = new Uint8Array(await hit.arrayBuffer())
      if (buf.byteLength !== expected) {
        controller.error(new Error(`cached chunk ${index} incomplete`))
        return
      }
      controller.enqueue(buf)
      index++
    },
  })
}

/** Copy a completed resumable chunk set into one cache entry, then drop the chunks. */
export async function materializeResumableChunks(
  cache: Cache,
  cacheKey: string,
  totalBytes: number,
): Promise<void> {
  const headers = {
    'content-length': String(totalBytes),
    'content-type': 'application/octet-stream',
  }
  try {
    await cache.put(
      cacheKey,
      new Response(createChunkedStream(cache, cacheKey, totalBytes), { status: 200, headers }),
    )
  } catch {
    const parts: Uint8Array[] = []
    for (let index = 0; index < resumableChunkCount(totalBytes); index++) {
      const hit = await cache.match(resumableChunkKey(cacheKey, index))
      if (!hit) throw new Error(`cached chunk ${index} unavailable`)
      parts.push(new Uint8Array(await hit.arrayBuffer()))
    }
    await cache.put(
      cacheKey,
      new Response(new Blob(parts as unknown as BlobPart[]), { status: 200, headers }),
    )
  }
  await deleteResumableChunks(cache, cacheKey, totalBytes)
}

export async function purgeOtherModelEntries(
  cache: Cache,
  url: string,
  cacheKey: string,
  totalBytes: number,
): Promise<void> {
  const keep = new Set<string>([cacheKey])
  for (let index = 0; index < resumableChunkCount(totalBytes); index++) {
    keep.add(resumableChunkKey(cacheKey, index))
  }
  for (const req of await cache.keys().catch(() => [] as Request[])) {
    if ((req.url === url || req.url.startsWith(`${url}?`)) && !keep.has(req.url)) {
      await cache.delete(req).catch(() => false)
    }
  }
}

async function fetchJsonForCheck<T>(path: string): Promise<T | null> {
  const url = new URL(path, window.location.href).href
  try {
    const res = await fetch(url, { cache: 'no-store' })
    if (res.ok) return (await res.json()) as T
  } catch {
    // fall back to cached metadata when offline
  }
  const cache = await openModelCache()
  if (cache) {
    try {
      const hit = await cache.match(url)
      if (hit) return (await hit.json()) as T
    } catch {
      // ignore corrupt cache metadata
    }
  }
  return null
}

/** Check whether current model content is cached, outdated, or never downloaded. */
export async function getModelCacheState(): Promise<ModelCacheState> {
  const cache = await openModelCache()
  if (!cache) return 'not-cached'
  try {
    const base = weightsBaseUrl()
    const embedBase = embedBaseUrl()
    const keys = await cache.keys()
    const urls = new Set(keys.map((req) => req.url))
    const manifest = await fetchJsonForCheck<Manifest>(`${MODEL_BASE}manifest.json`)
    const embedManifest = await fetchJsonForCheck<{
      sourceId?: string
      files?: { path: string; bytes?: number }[]
    }>(`${EMBED_BASE}manifest.json`)

    const weightKeys = keys.filter((req) => req.url === base || req.url.startsWith(`${base}?`))
    let weightComplete = false
    let weightOld = false
    let weightPartial = false
    if (manifest?.weightsBytes) {
      const cacheKey = manifest.weightsId ? `${base}?v=${manifest.weightsId}` : base
      const current = weightKeys.filter(
        (req) => req.url === cacheKey || req.url.startsWith(`${cacheKey}&chunk=`),
      )
      if (weightKeys.length && !current.length) {
        weightOld = true
      } else if (urls.has(cacheKey)) {
        weightComplete = true
      } else if (current.length) {
        const count = resumableChunkCount(manifest.weightsBytes)
        let have = 0
        for (let i = 0; i < count; i++) {
          if (urls.has(resumableChunkKey(cacheKey, i))) have++
        }
        if (have === count) weightComplete = true
        else weightPartial = true
      }
    } else if (weightKeys.length) {
      weightComplete = urls.has(base)
    }

    let embedComplete = false
    let embedOld = false
    let embedPartial = false
    let embedPresent = false
    if (embedManifest?.files?.length) {
      const metaHit = await cache.match(embedMetaUrl()).catch(() => undefined)
      const meta = metaHit?.ok
        ? ((await metaHit.json().catch(() => null)) as { sourceId?: string } | null)
        : null
      const sourceOk = !embedManifest.sourceId || meta?.sourceId === embedManifest.sourceId
      embedPresent = keys.some(
        (req) => req.url.startsWith(embedBase) && req.url !== embedMetaUrl(),
      )
      if (embedPresent && !sourceOk) {
        embedOld = true
      } else {
        let all = true
        for (const file of embedManifest.files) {
          const url = new URL(`${EMBED_BASE}${file.path}`, window.location.href).href
          if (urls.has(url)) continue
          const bytes = file.bytes ?? 0
          const count = bytes >= RESUME_CHUNK_BYTES ? resumableChunkCount(bytes) : 0
          let have = 0
          for (let i = 0; i < count; i++) {
            if (urls.has(resumableChunkKey(url, i))) have++
          }
          if (count > 0 && have === count) continue
          all = false
          if (have > 0) embedPartial = true
        }
        embedComplete = all
      }
    } else {
      const embed = new URL('onnx/model_quantized.onnx', embedBase).href
      embedComplete = urls.has(embed)
      embedPresent = urls.has(embed)
    }

    if (!weightKeys.length && !weightComplete && !embedPresent && !embedComplete) {
      return 'not-cached'
    }
    if (weightOld || embedOld) return 'outdated'
    if (weightComplete && embedComplete) return 'cached'
    if (weightPartial || embedPartial) return 'not-cached'
    return 'not-cached'
  } catch {
    return 'not-cached'
  }
}

export async function estimateCacheBytes(): Promise<number> {
  const cache = await openModelCache()
  if (!cache) return 0
  let total = 0
  try {
    for (const req of await cache.keys()) {
      const res = await cache.match(req).catch(() => undefined)
      if (!res) continue
      const len = Number(res.headers.get('content-length'))
      if (Number.isFinite(len) && len > 0) {
        total += len
        continue
      }
      try {
        total += (await res.blob()).size
      } catch {
        // ignore unreadable entry
      }
    }
  } catch {
    return total
  }
  return total
}

export async function deleteModelWeightsFromCache(): Promise<boolean> {
  const cache = await openModelCache()
  if (!cache) return false
  let removed = false
  try {
    // `haidass-model-v1` is a dedicated model cache: main weights, embeddings,
    // optional models, resumable chunks, metadata and external mirror URLs.
    // Clear every entry so cache-clear also covers localBase story assets and
    // all configured download hosts (hf-mirror, Hugging Face, ModelScope).
    for (const req of await cache.keys()) {
      await cache.delete(req)
      removed = true
    }
  } catch {
    // ignore cache access failures
  }
  return removed
}
