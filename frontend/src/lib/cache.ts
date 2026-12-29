import { CACHE_NAME, EMBED_BASE, MODEL_BASE } from './config'

let cachePromise: Promise<Cache | null> | null = null

export function weightsBaseUrl(): string {
  return new URL(`${MODEL_BASE}weights.bin`, window.location.href).href
}

export function embedBaseUrl(): string {
  return new URL(EMBED_BASE, window.location.href).href
}

/** Fetch immutable model metadata, preferring the network and falling back to cache offline. */
export async function fetchModelJson<T>(url: string): Promise<T> {
  const cache = await openModelCache()
  try {
    const res = await fetch(url)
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

export async function isModelCached(): Promise<boolean> {
  const cache = await openModelCache()
  if (!cache) return false
  try {
    const base = weightsBaseUrl()
    const embed = new URL('onnx/model_quantized.onnx', embedBaseUrl()).href
    const keys = await cache.keys()
    return (
      keys.some((req) => req.url === base || req.url.startsWith(`${base}?`)) &&
      keys.some((req) => req.url === embed)
    )
  } catch {
    return false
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
