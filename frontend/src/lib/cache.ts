import { CACHE_NAME, MODEL_BASE } from './config'

let cachePromise: Promise<Cache | null> | null = null

export function weightsBaseUrl(): string {
  return new URL(`${MODEL_BASE}weights.bin`, window.location.href).href
}

export async function openModelCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined' || !window.isSecureContext) return null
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
    const keys = await cache.keys()
    return keys.some((req) => req.url === base || req.url.startsWith(`${base}?`))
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
    for (const req of await cache.keys()) {
      if (req.url === base || req.url.startsWith(`${base}?`)) {
        await cache.delete(req)
        removed = true
      }
    }
  } catch {
    // ignore cache access failures
  }
  return removed
}
