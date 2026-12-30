import { probeWebGpu, WebGpuModel } from './webgpu'
import { WasmModel } from './wasm'
import type { BackendKind, InferenceEngine } from './types'

export interface EngineModel {
  readonly kind: BackendKind
  createSession(maxSeq: number): Promise<InferenceEngine>
}

export interface EngineBackend {
  readonly kind: BackendKind
  load(weights: Uint8Array, maxSeq: number, options: EngineLoadOptions): Promise<EngineModel>
}

export interface EngineLoadOptions {
  wasmUrl?: string
}

export interface LoadedEngine {
  model: EngineModel
  kind: BackendKind
  fallbackReason: string | null
}

class BackendUnavailable extends Error {}

const webgpuBackend: EngineBackend = {
  kind: 'webgpu',
  async load(weights) {
    const probe = await probeWebGpu()
    if (!probe) throw new BackendUnavailable()
    try {
      const model = await WebGpuModel.create(probe.device, weights)
      return {
        kind: 'webgpu',
        createSession: (maxSeq) => model.createSession(maxSeq),
      }
    } catch (err) {
      probe.device.destroy()
      throw err
    }
  },
}

const wasmBackend: EngineBackend = {
  kind: 'wasm',
  async load(weights, maxSeq, options) {
    const { model, writeWeights } = await WasmModel.create(weights.byteLength, maxSeq, options.wasmUrl)
    writeWeights(weights, 0)
    model.finishInit()
    let first = true
    return {
      kind: 'wasm',
      createSession: async (sessionMaxSeq) => {
        if (first) {
          first = false
          return model.firstSession()
        }
        return model.createSession(sessionMaxSeq)
      },
    }
  },
}

export class EngineRegistry {
  private backends: EngineBackend[]

  constructor(backends: EngineBackend[]) {
    this.backends = [...backends]
  }

  async load(weights: Uint8Array, maxSeq: number, options: EngineLoadOptions = {}): Promise<LoadedEngine> {
    let fallbackReason: string | null = null
    let lastError: unknown = null
    for (const backend of this.backends) {
      try {
        const model = await backend.load(weights, maxSeq, options)
        return { model, kind: backend.kind, fallbackReason }
      } catch (err) {
        lastError = err
        if (!(err instanceof BackendUnavailable)) {
          fallbackReason = err instanceof Error ? err.message : String(err)
        }
      }
    }
    if (lastError instanceof Error) throw lastError
    throw new Error('no engine backend available')
  }
}

export const engineRegistry = new EngineRegistry([webgpuBackend, wasmBackend])
