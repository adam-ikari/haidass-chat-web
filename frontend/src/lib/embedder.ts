import { ARCH } from './engine/weights'

// The embedding matrix is the first tensor in weights.bin:
// v1 header (64 bytes) + QMat scales (V * f32) + QMat int8 data (V * H).
export const EMBED_PREFIX_BYTES = 64 + ARCH.V * 4 + ARCH.V * ARCH.H

export interface TokenEmbedder {
  readonly dim: number
  /** Mean-pool token embeddings into a unit-length vector. */
  embedTokens(ids: number[]): Float32Array
}

export function createTokenEmbedder(prefix: Uint8Array): TokenEmbedder {
  if (prefix.byteLength < EMBED_PREFIX_BYTES) {
    throw new Error('embedding prefix incomplete')
  }
  const view = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength)
  if (view.getUint32(0, true) !== ARCH.MAGIC || view.getUint32(4, true) !== ARCH.VERSION) {
    throw new Error('embedding header mismatch')
  }

  const { V, H } = ARCH
  const scales = new Float32Array(V)
  const scalesOff = 64
  for (let i = 0; i < V; i++) scales[i] = view.getFloat32(scalesOff + i * 4, true)
  const data = prefix.slice(scalesOff + V * 4, scalesOff + V * 4 + V * H)

  return {
    dim: H,
    embedTokens(ids: number[]): Float32Array {
      const out = new Float32Array(H)
      let count = 0
      for (const id of ids) {
        if (!Number.isInteger(id) || id < 0 || id >= V) continue
        const scale = scales[id]
        const base = id * H
        for (let j = 0; j < H; j++) {
          const raw = data[base + j]
          out[j] += (raw >= 128 ? raw - 256 : raw) * scale
        }
        count++
      }
      if (!count) return out
      let norm = 0
      for (let j = 0; j < H; j++) {
        out[j] /= count
        norm += out[j] * out[j]
      }
      norm = Math.sqrt(norm)
      if (norm > 1e-8) {
        for (let j = 0; j < H; j++) out[j] /= norm
      }
      return out
    },
  }
}
