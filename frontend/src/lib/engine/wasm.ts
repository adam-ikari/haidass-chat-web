import { V } from '../config'
import type { InferenceEngine } from './types'

interface WasmExports {
  memory: WebAssembly.Memory
  haidass_alloc(size: number): number
  haidass_init(ptr: number, len: number, maxSeq: number): number
  haidass_reset(): void
  haidass_forward(token: number): number
  haidass_logits_ptr(): number
  haidass_session_new(ptr: number, len: number, maxSeq: number): number
  haidass_session_reset(session: number): void
  haidass_session_forward(session: number, token: number): number
  haidass_session_logits_ptr(session: number): number
  haidass_session_checkpoint_save(session: number, slot: number): number
  haidass_session_checkpoint_restore(session: number, slot: number): number
}

export async function loadWasmExports(wasmUrl = 'haidass_engine.wasm'): Promise<WasmExports> {
  const res = await fetch(wasmUrl)
  if (!res.ok) throw new Error(`haidass_engine.wasm: HTTP ${res.status}`)
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {})
  return instance.exports as unknown as WasmExports
}

export class WasmModel {
  private wasm: WasmExports
  private wptr: number
  private wlen: number
  private maxSeq: number
  private initialized = false

  private constructor(wasm: WasmExports, wptr: number, wlen: number, maxSeq: number) {
    this.wasm = wasm
    this.wptr = wptr
    this.wlen = wlen
    this.maxSeq = maxSeq
  }

  static async create(
    wlen: number,
    maxSeq: number,
    wasmUrl?: string,
  ): Promise<{ model: WasmModel; writeWeights: (bytes: Uint8Array, offset: number) => void }> {
    const wasm = await loadWasmExports(wasmUrl)
    const wptr = wasm.haidass_alloc(wlen)
    if (!wptr) throw new Error('WASM memory allocation failed')
    const model = new WasmModel(wasm, wptr, wlen, maxSeq)
    const writeWeights = (bytes: Uint8Array, offset: number) => {
      new Uint8Array(wasm.memory.buffer, wptr + offset, bytes.length).set(bytes)
    }
    return { model, writeWeights }
  }

  /** Parse weights once and create session 0. Call after writeWeights completes. */
  finishInit(): void {
    const rc = this.wasm.haidass_init(this.wptr, this.wlen, this.maxSeq)
    if (rc !== 0) throw new Error(`engine init failed (code ${rc})`)
    this.initialized = true
  }

  /** Create another KV/scratch session pointing at the same weight region. */
  createSession(maxSeq: number): WasmEngine {
    if (!this.initialized) throw new Error('WASM model not initialized')
    const id = this.wasm.haidass_session_new(this.wptr, this.wlen, maxSeq)
    if (id < 0) throw new Error(`WASM session create failed (code ${id})`)
    return new WasmEngine(this.wasm, id)
  }

  firstSession(): WasmEngine {
    return new WasmEngine(this.wasm, 0)
  }
}

export class WasmEngine implements InferenceEngine {
  readonly kind = 'wasm' as const
  private wasm: WasmExports
  private mem: WebAssembly.Memory
  private sessionId: number
  private model: WasmModel | null = null

  constructor(wasm: WasmExports, sessionId: number) {
    this.wasm = wasm
    this.mem = wasm.memory
    this.sessionId = sessionId
  }

  /** Back-compat loader entry; session 0 is the shared-weight primary session. */
  static async create(
    wlen: number,
    maxSeq: number,
    wasmUrl?: string,
  ): Promise<{ engine: WasmEngine; writeWeights: (bytes: Uint8Array, offset: number) => void }> {
    const { model, writeWeights } = await WasmModel.create(wlen, maxSeq, wasmUrl)
    const engine = model.firstSession()
    engine.model = model
    return { engine, writeWeights }
  }

  finishInit(): void {
    if (!this.model) throw new Error('WASM model unavailable')
    this.model.finishInit()
  }

  private forwardRaw(token: number): void {
    const rc = this.wasm.haidass_session_forward(this.sessionId, token)
    if (rc < 0) throw new Error(`forward failed (code ${rc})`)
  }

  private readLogits(): Float32Array {
    const ptr = this.wasm.haidass_session_logits_ptr(this.sessionId)
    return new Float32Array(new Float32Array(this.mem.buffer, ptr, V))
  }

  async step(token: number): Promise<Float32Array> {
    this.forwardRaw(token)
    return this.readLogits()
  }

  async prefill(
    tokens: number[],
    shouldStop?: () => boolean,
    onToken?: (index: number) => void,
  ): Promise<Float32Array | null> {
    for (let i = 0; i < tokens.length; i++) {
      if (shouldStop?.()) return null
      this.forwardRaw(tokens[i])
      onToken?.(i)
      if ((i & 7) === 7) await new Promise((r) => setTimeout(r, 0))
    }
    return this.readLogits()
  }

  async reset(): Promise<void> {
    this.wasm.haidass_session_reset(this.sessionId)
  }

  saveCheckpoint(slot: number): void {
    this.wasm.haidass_session_checkpoint_save(this.sessionId, slot)
  }

  restoreCheckpoint(slot: number): boolean {
    return this.wasm.haidass_session_checkpoint_restore(this.sessionId, slot) === 1
  }
}
