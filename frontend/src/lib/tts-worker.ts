// Local Chinese TTS using 绿豆 TTS (lvdou-tts): 89 KB neural model plus a
// 10 KB G2P model, both plain WebAssembly with no external runtime.

interface TtsRequest {
  type: 'speak' | 'cancel'
  id?: number
  ids?: number[]
  rootUrl?: string
  text?: string
  speed?: number
}

interface TtsResponse {
  type: 'audio' | 'cancelled' | 'error'
  id: number
  audio?: ArrayBuffer
  sampleRate?: number
  message?: string
}

interface BaseExports {
  memory: WebAssembly.Memory
  wasm_reset_all: () => void
  wasm_reset: () => void
  wasm_alloc: (n: number) => number
}

interface LvdouExports extends BaseExports {
  tts_load: (ptr: number, len: number) => number
  tts_synth: (ptr: number, speed: number) => number
  tts_pcm_ptr: () => number
}

interface G2pExports extends BaseExports {
  g2p_load: (ptr: number, len: number) => number
  g2p_convert: (ptr: number) => number
  g2p_out_ptr: () => number
}

const SAMPLE_RATE = 24000
const GAIN = 1.7
const GAP_SAMPLES = Math.round(SAMPLE_RATE * 0.18)
const encoder = new TextEncoder()
const decoder = new TextDecoder()

const cancelled = new Set<number>()
const engines = new Map<string, Promise<unknown>>()
let queue = Promise.resolve()

const scope = self as unknown as {
  postMessage(message: TtsResponse, transfer?: Transferable[]): void
}

function post(message: TtsResponse, transfer?: Transferable[]): void {
  scope.postMessage(message, transfer ?? [])
}

function fetchBytes(url: string): Promise<Uint8Array> {
  return fetch(url).then(async (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`)
    return new Uint8Array(await res.arrayBuffer())
  })
}

function getEngine<T extends BaseExports>(
  rootUrl: string,
  wasmPath: string,
  modelPath: string,
  loadExport: 'tts_load' | 'g2p_load',
): Promise<T> {
  const wasmUrl = new URL(wasmPath, rootUrl).href
  const modelUrl = new URL(modelPath, rootUrl).href
  const key = `${wasmUrl}|${modelUrl}`
  const existing = engines.get(key)
  if (existing) return existing as Promise<T>
  const job = Promise.all([fetchBytes(wasmUrl), fetchBytes(modelUrl)]).then(
    async ([code, bytes]) => {
      const instance = await WebAssembly.instantiate(code, {})
      const ex = instance.instance.exports as unknown as T
      ex.wasm_reset_all()
      const ptr = ex.wasm_alloc(bytes.length)
      new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes)
      const load = (ex as unknown as Record<string, (p: number, n: number) => number>)[loadExport]
      const loaded = load(ptr, bytes.length)
      if (!loaded) throw new Error(`failed to load ${wasmPath}`)
      return ex
    },
  )
  job.catch(() => engines.delete(key))
  engines.set(key, job)
  return job
}

function passText(ex: BaseExports, text: string): number {
  ex.wasm_reset()
  const u8 = encoder.encode(`${text}\0`)
  const ptr = ex.wasm_alloc(u8.length)
  new Uint8Array(ex.memory.buffer, ptr, u8.length).set(u8)
  return ptr
}

function splitSentences(text: string): string[] {
  return text.match(/[^\n。！？!?]+[。！？!?]*/g) ?? [text]
}

function toReading(g2p: G2pExports, text: string): string {
  const readings: string[] = []
  for (const sentence of splitSentences(text)) {
    const len = g2p.g2p_convert(passText(g2p, sentence))
    if (len <= 0) continue
    const reading = decoder
      .decode(new Uint8Array(g2p.memory.buffer, g2p.g2p_out_ptr(), len))
      .trim()
    if (/[a-z]/i.test(reading)) readings.push(reading)
  }
  return readings.join('\n')
}

function synthesizePcm(tts: LvdouExports, reading: string, speed: number, id: number): Float32Array | null {
  const parts: Float32Array[] = []
  for (const line of reading.split(/\n+/)) {
    const text = line.trim()
    if (!text) continue
    if (cancelled.has(id)) return null
    const n = tts.tts_synth(passText(tts, text), speed)
    if (n <= 0) continue
    const raw = new Float32Array(tts.memory.buffer, tts.tts_pcm_ptr(), n)
    const pcm = new Float32Array(n)
    for (let i = 0; i < n; i++) pcm[i] = Math.tanh(raw[i] * GAIN)
    parts.push(pcm)
  }
  if (!parts.length) return null
  let total = GAP_SAMPLES * (parts.length - 1)
  for (const part of parts) total += part.length
  const out = new Float32Array(total)
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length + GAP_SAMPLES
  }
  return out
}

async function handleSpeak(msg: TtsRequest): Promise<void> {
  const id = msg.id ?? 0
  if (cancelled.delete(id)) {
    post({ type: 'cancelled', id })
    return
  }
  try {
    const rootUrl = msg.rootUrl ?? new URL('./', self.location.href).href
    const [tts, g2p] = await Promise.all([
      getEngine<LvdouExports>(rootUrl, './lvdou/lvdou.wasm', './lvdou/lvdou.lvd', 'tts_load'),
      getEngine<G2pExports>(rootUrl, './lvdou/g2p.wasm', './lvdou/g2p.zg2u', 'g2p_load'),
    ])
    if (cancelled.delete(id)) {
      post({ type: 'cancelled', id })
      return
    }
    const text = (msg.text ?? '').trim()
    if (!text) {
      post({ type: 'audio', id, audio: new ArrayBuffer(0), sampleRate: SAMPLE_RATE })
      return
    }
    const reading = toReading(g2p, text)
    if (!reading) {
      post({ type: 'audio', id, audio: new ArrayBuffer(0), sampleRate: SAMPLE_RATE })
      return
    }
    const pcm = synthesizePcm(tts, reading, msg.speed ?? 1, id)
    if (cancelled.delete(id) || !pcm) {
      post({ type: 'cancelled', id })
      return
    }
    const buffer = pcm.buffer as ArrayBuffer
    post({ type: 'audio', id, audio: buffer, sampleRate: SAMPLE_RATE }, [buffer])
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    post({ type: 'error', id, message })
  }
}

self.onmessage = (event: MessageEvent<TtsRequest>) => {
  const msg = event.data
  if (!msg || typeof msg !== 'object') return
  if (msg.type === 'cancel') {
    for (const id of msg.ids ?? []) cancelled.add(id)
    return
  }
  if (msg.type === 'speak') {
    queue = queue.then(() => handleSpeak(msg)).catch(() => {})
  }
}
