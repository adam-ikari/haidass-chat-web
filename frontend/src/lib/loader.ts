import { MODEL_BASE, type Manifest } from './config'
import {
  createChunkedStream,
  deleteResumableChunks,
  downloadResumableChunk,
  fetchModelJson,
  inspectResumableChunks,
  openModelCache,
  purgeOtherModelEntries,
  RangeUnsupportedError,
  responseMatchesBytes,
  resumableChunkCount,
  resumableChunkKey,
  weightsBaseUrl,
} from './cache'
import { HaidassTokenizer, type TokenizerFile } from './tokenizer'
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
  const manifest = await fetchModelJson<Manifest>(`${MODEL_BASE}manifest.json`)
  const tokenizerPromise = fetchModelJson<TokenizerFile>(
    `${MODEL_BASE}tokenizer.json`,
  ).then((json) => new HaidassTokenizer(json))

  const wlen = manifest.weightsBytes
  const url = weightsBaseUrl()
  const cacheKey = manifest.weightsId ? `${url}?v=${manifest.weightsId}` : url
  const cache = await openModelCache()
  let res: Response | undefined
  let mode: 'cache-monolithic' | 'cache-chunks' | 'download-chunks' | 'download-stream' = 'download-stream'
  let chunkState = null as Awaited<ReturnType<typeof inspectResumableChunks>> | null

  if (cache) {
    const hit = await cache.match(cacheKey).catch(() => undefined)
    if (hit && (await responseMatchesBytes(hit, wlen))) {
      res = hit
      mode = 'cache-monolithic'
    } else {
      if (hit) await cache.delete(cacheKey).catch(() => false)
      // Drop chunks from an older weights version before resuming.
      const keep = new Set<string>()
      for (let index = 0; index < resumableChunkCount(wlen); index++) {
        keep.add(resumableChunkKey(cacheKey, index))
      }
      for (const req of await cache.keys().catch(() => [] as Request[])) {
        if (req.url.startsWith(`${url}?`) && !keep.has(req.url)) {
          await cache.delete(req).catch(() => false)
        }
      }
      chunkState = await inspectResumableChunks(cache, cacheKey, wlen)
      mode = chunkState.allCached ? 'cache-chunks' : 'download-chunks'
    }
  }

  let fromCache = mode === 'cache-monolithic' || mode === 'cache-chunks'
  let chunked = mode === 'cache-chunks'
  let cacheStored = chunked || mode === 'cache-monolithic'
  let weightsStarted = false
  const startWeights = (cached: boolean) => {
    if (weightsStarted) return
    weightsStarted = true
    cb.onWeightsStart(cached, wlen)
  }

  if (mode === 'download-chunks' && cache && chunkState) {
    startWeights(false)
    let gotBytes = chunkState.cachedBytes
    if (gotBytes > 0) cb.onProgress(gotBytes, wlen, false)
    let rangeOk = true
    for (const index of chunkState.missingIndices) {
      try {
        const buf = await downloadResumableChunk(url, cacheKey, cache, index, wlen)
        gotBytes += buf.byteLength
        cb.onProgress(gotBytes, wlen, false)
        await tick()
      } catch (err) {
        if (err instanceof RangeUnsupportedError) {
          rangeOk = false
          break
        }
        throw err
      }
    }
    if (rangeOk) {
      chunked = true
      cacheStored = true
      fromCache = false
      cb.onProgress(wlen, wlen, false)
    } else {
      // Static hosts without Range support cannot resume; fall back to a normal stream.
      await deleteResumableChunks(cache, cacheKey, wlen).catch(() => {})
      chunkState = null
      mode = 'download-stream'
    }
  }

  if (chunked && cache) {
    res = new Response(createChunkedStream(cache, cacheKey, wlen))
    startWeights(fromCache)
    if (fromCache) cb.onProgress(wlen, wlen, true)
  } else if (res) {
    startWeights(true)
  } else {
    res = await fetch(url)
    if (!res.ok) throw new Error(`weights.bin: HTTP ${res.status}`)
    startWeights(false)
    if (!chunked) cb.onProgress(0, wlen, false)
  }
  if (!res.body) throw new Error('streaming response unavailable')

  let stream = res.body
  let storePromise: Promise<boolean> | null = null
  if (mode === 'download-stream' && cache) {
    try {
      const [a, b] = res.body.tee()
      stream = a
      storePromise = cache
        .put(
          new Request(cacheKey),
          new Response(b, { headers: { 'Content-Type': 'application/octet-stream' } }),
        )
        .then(async () => {
          await purgeOtherModelEntries(cache, url, cacheKey, wlen)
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
    if (!chunked) {
      const pct = Math.floor((got / wlen) * 100)
      if (pct !== lastPct) {
        lastPct = pct
        cb.onProgress(got, wlen, fromCache)
        await tick()
      }
    }
  }
  if (got !== wlen) throw new Error(`weights.bin incomplete (${got}/${wlen})`)
  if (embedPrefix && embedGot !== EMBED_PREFIX_BYTES) throw new Error('weights.bin incomplete embeddings')
  const embedSource = gpuBytes ? gpuBytes.subarray(0, EMBED_PREFIX_BYTES) : embedPrefix!
  const embedder = createTokenEmbedder(embedSource)
  if (!chunked && lastPct !== 100) cb.onProgress(got, wlen, fromCache)

  let storeOk = cacheStored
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
  if (chunked && cache) {
    await purgeOtherModelEntries(cache, url, cacheKey, wlen).catch(() => {})
    void navigator.storage?.persist?.().catch(() => {})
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
