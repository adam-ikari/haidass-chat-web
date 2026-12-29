import { MODEL_BASE, type Manifest } from './config'
import { openModelCache, weightsBaseUrl } from './cache'
import { HaidassTokenizer } from './tokenizer'
import { createTokenEmbedder, EMBED_PREFIX_BYTES, type TokenEmbedder } from './embedder'
import { probeWebGpu, WebGpuEngine } from './engine/webgpu'
import { WasmEngine } from './engine/wasm'
import type { InferenceEngine } from './engine/types'

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

export interface Runtime {
  engine: InferenceEngine
  tokenizer: HaidassTokenizer
  manifest: Manifest
  weightSource: 'cache' | 'network'
  cacheStored: boolean
  fallbackReason: string | null
  embedder: TokenEmbedder
}

export interface LoadCallbacks {
  onMeta: () => void
  onWeightsStart: (fromCache: boolean, total: number) => void
  onProgress: (got: number, total: number, fromCache: boolean) => void
  onEngine: () => void
}

export async function loadRuntime(cb: LoadCallbacks): Promise<Runtime> {
  cb.onMeta()
  const manifestRes = await fetch(`${MODEL_BASE}manifest.json`)
  if (!manifestRes.ok) throw new Error(`manifest.json: HTTP ${manifestRes.status}`)
  const manifest = (await manifestRes.json()) as Manifest
  const tokenizerPromise = HaidassTokenizer.load(`${MODEL_BASE}tokenizer.json`)

  const wlen = manifest.weightsBytes
  const url = weightsBaseUrl()
  const cacheKey = manifest.weightsId ? `${url}?v=${manifest.weightsId}` : url
  const cache = await openModelCache()
  let res: Response | undefined
  if (cache) {
    try {
      res = (await cache.match(cacheKey)) ?? undefined
    } catch {
      res = undefined
    }
  }
  const fromCache = !!res
  if (!res) {
    res = await fetch(url)
    if (!res.ok) throw new Error(`weights.bin: HTTP ${res.status}`)
  }
  if (!res.body) throw new Error('streaming response unavailable')

  let stream = res.body
  let storePromise: Promise<boolean> | null = null
  if (!fromCache && cache) {
    try {
      const [a, b] = res.body.tee()
      stream = a
      storePromise = cache
        .put(
          new Request(cacheKey),
          new Response(b, { headers: { 'Content-Type': 'application/octet-stream' } }),
        )
        .then(async () => {
          for (const req of await cache.keys()) {
            if (req.url.startsWith(url) && req.url !== cacheKey) {
              await cache.delete(req).catch(() => {})
            }
          }
          void navigator.storage?.persist?.().catch(() => {})
          return true
        })
        .catch((err) => {
          console.warn('weights cache put failed', err)
          return false
        })
    } catch (err) {
      console.warn('weights cache unavailable', err)
    }
  }

  cb.onWeightsStart(fromCache, wlen)
  const gpuProbe = await probeWebGpu()
  const gpuBytes = gpuProbe ? new Uint8Array(wlen) : null
  const maxSeq = manifest.maxSeq || 2048
  const wasmBundle = gpuProbe ? null : await WasmEngine.create(wlen, maxSeq)
  if (wlen < EMBED_PREFIX_BYTES) throw new Error('weights.bin too small for embeddings')
  const embedPrefix = gpuBytes ? null : new Uint8Array(EMBED_PREFIX_BYTES)
  let embedGot = 0

  const reader = stream.getReader()
  let got = 0
  let lastPct = -1
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (got + value.length > wlen) throw new Error('weights.bin is larger than declared size')
    if (gpuBytes) gpuBytes.set(value, got)
    else wasmBundle!.writeWeights(value, got)
    if (embedPrefix && embedGot < EMBED_PREFIX_BYTES) {
      const take = Math.min(value.length, EMBED_PREFIX_BYTES - embedGot)
      embedPrefix.set(value.subarray(0, take), embedGot)
      embedGot += take
    }
    got += value.length
    const pct = Math.floor((got / wlen) * 100)
    if (pct !== lastPct) {
      lastPct = pct
      cb.onProgress(got, wlen, fromCache)
      await tick()
    }
  }
  if (got !== wlen) throw new Error(`weights.bin incomplete (${got}/${wlen})`)
  if (embedPrefix && embedGot !== EMBED_PREFIX_BYTES) throw new Error('weights.bin incomplete embeddings')
  const embedSource = gpuBytes ? gpuBytes.subarray(0, EMBED_PREFIX_BYTES) : embedPrefix!
  const embedder = createTokenEmbedder(embedSource)
  if (lastPct !== 100) cb.onProgress(got, wlen, fromCache)

  let storeOk = fromCache
  if (storePromise) {
    storeOk = await storePromise
    if (!storeOk && cache) {
      try {
        storeOk = !!(await cache.match(cacheKey))
      } catch {
        storeOk = false
      }
    }
  }

  cb.onEngine()
  await tick()

  if (gpuBytes && gpuProbe) {
    try {
      const engine = await WebGpuEngine.create(gpuProbe.device, gpuBytes, maxSeq)
      const tokenizer = await tokenizerPromise
      return {
        engine,
        tokenizer,
        manifest,
        weightSource: fromCache ? 'cache' : 'network',
        cacheStored: storeOk,
        fallbackReason: null,
        embedder,
      }
    } catch (err) {
      console.warn('WebGPU engine init failed; falling back to WebAssembly', err)
      gpuProbe.device.destroy()
      const fallbackReason = err instanceof Error ? err.message : String(err)
      const fallback = await WasmEngine.create(wlen, maxSeq)
      fallback.writeWeights(gpuBytes, 0)
      fallback.engine.finishInit()
      const tokenizer = await tokenizerPromise
      return {
        engine: fallback.engine,
        tokenizer,
        manifest,
        weightSource: fromCache ? 'cache' : 'network',
        cacheStored: storeOk,
        fallbackReason,
        embedder,
      }
    }
  }

  wasmBundle!.engine.finishInit()
  const tokenizer = await tokenizerPromise
  return {
    engine: wasmBundle!.engine,
    tokenizer,
    manifest,
    weightSource: fromCache ? 'cache' : 'network',
    cacheStored: storeOk,
    fallbackReason: null,
    embedder,
  }
}
