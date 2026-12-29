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
    const embed = new URL('onnx/model_quantized.onnx', embedBaseUrl()).href
    const keys = await cache.keys()
    const weightKeys = keys.filter((req) => req.url === base || req.url.startsWith(`${base}?`))
    const hasEmbed = keys.some((req) => req.url === embed)
    if (!weightKeys.length && !hasEmbed) return 'not-cached'
    if (!weightKeys.length || !hasEmbed) return 'outdated'
    const manifest = await fetchJsonForCheck<Manifest>(`${MODEL_BASE}manifest.json`)
    if (manifest?.weightsId) {
      const expected = `${base}?v=${manifest.weightsId}`
      if (!weightKeys.some((req) => req.url === expected)) return 'outdated'
    }
    const embedManifest = await fetchJsonForCheck<{
      sourceId?: string
      files?: { path: string }[]
    }>(`${EMBED_BASE}manifest.json`)
    if (embedManifest?.files?.length) {
      const cached = new Set(keys.map((req) => req.url))
      const missing = embedManifest.files.some(
        (file) => !cached.has(new URL(`${EMBED_BASE}${file.path}`, window.location.href).href),
      )
      if (missing) return 'outdated'
      if (embedManifest.sourceId) {
        const metaHit = await cache.match(embedMetaUrl()).catch(() => undefined)
        const meta = metaHit?.ok
          ? ((await metaHit.json().catch(() => null)) as { sourceId?: string } | null)
          : null
        if (meta?.sourceId !== embedManifest.sourceId) return 'outdated'
      }
    }
    return 'cached'
  } catch {
    return 'not-cached'
  }
}

export async function deleteModelWeightsFromCache(): Promise<boolean> {
  const cache = await openModelCache()
  if (!cache) return false
  let removed = false
  try {
    const base = weightsBaseUrl()
    const embed = embedBaseUrl()
    const modelBase = new URL(MODEL_BASE, window.location.href).href
    for (const req of await cache.keys()) {
      if (
        req.url === base ||
        req.url.startsWith(`${base}?`) ||
        req.url.startsWith(modelBase) ||
        req.url.startsWith(embed) ||
        req.url.startsWith('https://huggingface.co/') || req.url.startsWith('https://hf-mirror.com/')
      ) {
        await cache.delete(req)
        removed = true
      }
    }
  } catch {
    // ignore cache access failures
  }
  return removed
}
