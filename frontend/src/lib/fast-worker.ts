import { CACHE_NAME, type Manifest, type Settings } from './config'
import { probeWebGpu, WebGpuEngine } from './engine/webgpu'
import { WasmEngine } from './engine/wasm'
import type { InferenceEngine } from './engine/types'
import { isStopToken, sampleNext } from './inference'
import { HaidassTokenizer, type TokenizerFile } from './tokenizer'

interface InitMessage {
  type: 'init'
  rootUrl: string
  modelBase: string
}

interface GenerateMessage {
  type: 'generate'
  id: number
  system?: string
  user?: string
  ids?: number[]
  stream: boolean
  settings: Settings
  maxNew: number
}

interface CancelMessage {
  type: 'cancel'
  id: number
}

type FastWorkerMessage = InitMessage | GenerateMessage | CancelMessage

let rootUrl = ''
let modelBase = ''
let readyPromise: Promise<{
  engine: InferenceEngine
  tokenizer: HaidassTokenizer
  maxSeq: number
}> | null = null
const cancelled = new Set<number>()

async function loadCachedJson<T>(cache: Cache | null, url: string): Promise<T> {
  if (cache) {
    const hit = await cache.match(url).catch(() => undefined)
    if (hit) {
      try {
        return (await hit.json()) as T
      } catch {
        // fall through to network
      }
    }
  }
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  if (cache) {
    const copy = res.clone()
    void cache.put(url, copy).catch(() => {})
  }
  return (await res.json()) as T
}

async function loadFastRuntime(): Promise<{
  engine: InferenceEngine
  tokenizer: HaidassTokenizer
  maxSeq: number
}> {
  if (!rootUrl || !modelBase) throw new Error('fast worker not initialized')
  const cache = await caches.open(CACHE_NAME).catch(() => null)
  const base = new URL(modelBase, rootUrl).href
  const [manifest, tokenizerJson] = await Promise.all([
    loadCachedJson<Manifest>(cache, `${base}manifest.json`),
    loadCachedJson<TokenizerFile>(cache, `${base}tokenizer.json`),
  ])
  const tokenizer = new HaidassTokenizer(tokenizerJson)
  const weightsUrl = `${base}weights.bin`
  const cacheKey = manifest.weightsId ? `${weightsUrl}?v=${manifest.weightsId}` : weightsUrl
  const maxSeq = manifest.maxSeq || 2048
  const openWeights = async (): Promise<Response> => {
    const cached = cache ? await cache.match(cacheKey).catch(() => undefined) : undefined
    if (!cached?.body) throw new Error('main model weights unavailable in cache')
    return cached
  }
  const probe = await Promise.race([
    probeWebGpu(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
  ])
  if (probe) {
    try {
      const res = await openWeights()
      const weights = new Uint8Array(manifest.weightsBytes)
      const reader = res.body!.getReader()
      let offset = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (offset + value.byteLength > weights.byteLength) {
          throw new Error('main model weights larger than declared')
        }
        weights.set(value, offset)
        offset += value.byteLength
      }
      if (offset !== manifest.weightsBytes) throw new Error('main model weights incomplete')
      const engine = await WebGpuEngine.create(probe.device, weights, maxSeq)
      self.postMessage({ type: 'ready', backend: 'webgpu' })
      return { engine, tokenizer, maxSeq }
    } catch (err) {
      console.warn('fast worker WebGPU init failed; falling back to WASM', err)
      try {
        probe.device.destroy()
      } catch {
        // ignore
      }
    }
  }
  const cached = await openWeights()
  const wasmBundle = await WasmEngine.create(
    manifest.weightsBytes,
    maxSeq,
    new URL('haidass_engine.wasm', rootUrl).href,
  )
  const reader = cached.body!.getReader()
  let offset = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    wasmBundle.writeWeights(value, offset)
    offset += value.byteLength
  }
  if (offset !== manifest.weightsBytes) throw new Error('main model weights incomplete')
  wasmBundle.engine.finishInit()
  self.postMessage({ type: 'ready', backend: 'wasm' })
  return { engine: wasmBundle.engine, tokenizer, maxSeq }
}

function ensureReady() {
  if (!readyPromise) {
    readyPromise = loadFastRuntime().catch((err) => {
      readyPromise = null
      throw err
    })
  }
  return readyPromise
}

async function handleGenerate(msg: GenerateMessage): Promise<void> {
  const id = msg.id
  try {
    const { engine, tokenizer, maxSeq } = await ensureReady()
    if (cancelled.has(id)) {
      cancelled.delete(id)
      self.postMessage({ type: 'done', id, text: '', tokens: 0, cancelled: true })
      return
    }
    let ids = msg.ids
    if (!ids) {
      const prompt =
        `<|im_start|>system\n${msg.system ?? ''}<|im_end|>\n` +
        `<|im_start|>user\n${msg.user ?? ''}<|im_end|>\n` +
        `<|im_start|>assistant\n`
      ids = tokenizer.encode(prompt)
    }
    const maxPrompt = Math.max(32, maxSeq - msg.maxNew - 8)
    if (ids.length > maxPrompt) ids = ids.slice(ids.length - maxPrompt)
    await engine.reset()
    let logits = await engine.prefill(ids)
    const gen: number[] = []
    let text = ''
    for (let step = 0; step < msg.maxNew; step++) {
      if (cancelled.has(id)) break
      const next = sampleNext(logits, gen, { ...msg.settings, maxNew: msg.maxNew })
      if (isStopToken(next)) break
      gen.push(next)
      const partial = tokenizer.decode(gen).trim()
      if (partial && partial !== text) {
        text = partial
        if (msg.stream) self.postMessage({ type: 'token', id, text: partial, tokens: gen.length })
      }
      if (step + 1 >= msg.maxNew) break
      logits = await engine.step(next)
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    const stopped = cancelled.has(id)
    cancelled.delete(id)
    self.postMessage({
      type: 'done',
      id,
      text: tokenizer.decode(gen).trim(),
      tokens: gen.length,
      cancelled: stopped,
    })
  } catch (err) {
    cancelled.delete(id)
    self.postMessage({
      type: 'error',
      id,
      message: err instanceof Error ? err.message : String(err),
    })
  }
}

self.onmessage = (event: MessageEvent<FastWorkerMessage>) => {
  const msg = event.data
  if (!msg || typeof msg !== 'object') return
  if (msg.type === 'init') {
    if (msg.rootUrl !== rootUrl || msg.modelBase !== modelBase) {
      rootUrl = msg.rootUrl
      modelBase = msg.modelBase
      readyPromise = null
    }
    void ensureReady().catch((err) => {
      self.postMessage({
        type: 'preload-error',
        message: err instanceof Error ? err.message : String(err),
      })
    })
  } else if (msg.type === 'cancel') {
    cancelled.add(msg.id)
  } else if (msg.type === 'generate') {
    void handleGenerate(msg)
  }
}
