import { V } from '../config'
import type { InferenceEngine } from './types'

interface WasmExports {
  memory: WebAssembly.Memory
  haidass_alloc(size: number): number
  haidass_init(ptr: number, len: number, maxSeq: number): number
  haidass_reset(): void
  haidass_forward(token: number): number
  haidass_logits_ptr(): number
}

export async function loadWasmExports(wasmUrl = 'haidass_engine.wasm'): Promise<WasmExports> {
  const res = await fetch(wasmUrl)
  if (!res.ok) throw new Error(`haidass_engine.wasm: HTTP ${res.status}`)
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {})
  return instance.exports as unknown as WasmExports
}

export class WasmEngine implements InferenceEngine {
  readonly kind = 'wasm' as const
  private wasm: WasmExports
  private mem: WebAssembly.Memory

  private constructor(wasm: WasmExports) {
    this.wasm = wasm
    this.mem = wasm.memory
  }

  /** Instantiate wasm and allocate the weights region; caller fills it via writeChunk. */
  static async create(wlen: number, maxSeq: number, wasmUrl?: string): Promise<{ engine: WasmEngine; writeWeights: (bytes: Uint8Array, offset: number) => void }> {
    const wasm = await loadWasmExports(wasmUrl)
    const wptr = wasm.haidass_alloc(wlen)
    if (!wptr) throw new Error('WASM memory allocation failed')
    const engine = new WasmEngine(wasm)
    const writeWeights = (bytes: Uint8Array, offset: number) => {
      new Uint8Array(wasm.memory.buffer, wptr + offset, bytes.length).set(bytes)
    }
    engine.wptr = wptr
    engine.wlen = wlen
    engine.maxSeq = maxSeq
    return { engine, writeWeights }
  }

  private wptr = 0
  private wlen = 0
  private maxSeq = 0

  finishInit(): void {
    const rc = this.wasm.haidass_init(this.wptr, this.wlen, this.maxSeq)
    if (rc !== 0) throw new Error(`engine init failed (code ${rc})`)
  }

  private forwardRaw(token: number): void {
    const rc = this.wasm.haidass_forward(token)
    if (rc < 0) throw new Error(`forward failed (code ${rc})`)
  }

  private readLogits(): Float32Array {
    const ptr = this.wasm.haidass_logits_ptr()
    return new Float32Array(new Float32Array(this.mem.buffer, ptr, V))
  }

  async step(token: number): Promise<Float32Array> {
    this.forwardRaw(token)
    return this.readLogits()
  }

  async prefill(tokens: number[]): Promise<Float32Array> {
    for (const t of tokens) this.forwardRaw(t)
    return this.readLogits()
  }

  async reset(): Promise<void> {
    this.wasm.haidass_reset()
  }
}
