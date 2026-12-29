// Parses the weights.bin layout produced by scripts/convert.py.
// Mirrors Weights::parse in engine/src/lib.rs.

export const ARCH = {
  V: 36864,
  H: 512,
  I: 1664,
  L: 31,
  NH: 8,
  HD: 64,
  RD: 32,
  CANON_K: 3,
  C: 1536,
  NGRAM_RANK: 64,
  NGRAM_ROWS: 234376,
  BIGRAM_N: 210938,
  TRIGRAM_N: 23437,
  EOS: 0,
  NGRAM_INSERT: 2,
  EPS: 1e-5,
  ROPE_THETA: 10000,
  MAGIC: 0x44494148,
  VERSION: 1,
} as const

export interface QMatOffsets {
  scales: number
  data: number
  rows: number
  cols: number
}

export interface LayerOffsets {
  inNorm: number
  qNorm: number
  kNorm: number
  canon: number
  wGate: QMatOffsets
  qkv: QMatOffsets
  o: QMatOffsets
  valueMix: number
  postNorm: number
  gateUp: QMatOffsets
  down: QMatOffsets
}

export interface ParsedWeights {
  embed: QMatOffsets
  ngramTable: QMatOffsets
  ngramProj: QMatOffsets
  bigramKeys: Float64Array
  bigramRows: Int32Array
  trigramKeys: Float64Array
  trigramRows: Int32Array
  norm: number
  layers: LayerOffsets[]
  layersStart: number
  layerStride: number
  weightsLen: number
}

class Reader {
  view: DataView
  off = 0
  private len: number

  constructor(bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.len = bytes.byteLength
  }

  take(bytes: number, align: number): number {
    const o = this.off
    if (o + bytes > this.len || o % align !== 0) throw new Error('weights layout mismatch')
    this.off += bytes
    return o
  }

  qmat(rows: number, cols: number): QMatOffsets {
    const scales = this.take(rows * 4, 4)
    const data = this.take(rows * cols, 1)
    return { scales, data, rows, cols }
  }

  f32s(n: number): number {
    return this.take(n * 4, 4)
  }

  i64sAsF64(n: number): Float64Array {
    const o = this.take(n * 8, 8)
    const out = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const lo = this.view.getUint32(o + i * 8, true)
      const hi = this.view.getInt32(o + i * 8 + 4, true)
      out[i] = hi * 4294967296 + lo
    }
    return out
  }

  i32s(n: number): Int32Array {
    const o = this.take(n * 4, 4)
    const out = new Int32Array(n)
    for (let i = 0; i < n; i++) out[i] = this.view.getInt32(o + i * 4, true)
    return out
  }
}

export function parseWeights(bytes: Uint8Array): ParsedWeights {
  const { V, H, I, L, NH, HD, RD, CANON_K, NGRAM_RANK, NGRAM_ROWS, BIGRAM_N, TRIGRAM_N, EOS, MAGIC, VERSION } = ARCH
  if (bytes.byteLength < 64) throw new Error('weights file too small')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u32 = (i: number) => view.getUint32(i * 4, true)
  if (u32(0) !== MAGIC || u32(1) !== VERSION) throw new Error('weights header mismatch')
  const expect = [V, H, I, L, NH, HD, RD, CANON_K, NGRAM_RANK, NGRAM_ROWS, BIGRAM_N, TRIGRAM_N, EOS, 0]
  for (let i = 0; i < expect.length; i++) {
    if (u32(2 + i) !== expect[i]) throw new Error('weights architecture mismatch')
  }
  const r = new Reader(bytes)
  r.off = 64
  const embed = r.qmat(V, H)
  const ngramTable = r.qmat(NGRAM_ROWS, NGRAM_RANK)
  const ngramProj = r.qmat(H, NGRAM_RANK)
  const bigramKeys = r.i64sAsF64(BIGRAM_N)
  const bigramRows = r.i32s(BIGRAM_N)
  const trigramKeys = r.i64sAsF64(TRIGRAM_N)
  const trigramRows = r.i32s(TRIGRAM_N)
  const norm = r.f32s(H)
  const layersStart = r.off
  const layers: LayerOffsets[] = []
  for (let li = 0; li < L; li++) {
    layers.push({
      inNorm: r.f32s(H),
      qNorm: r.f32s(HD),
      kNorm: r.f32s(HD),
      canon: r.f32s(ARCH.C * CANON_K),
      wGate: r.qmat(NH, H),
      qkv: r.qmat(ARCH.C, H),
      o: r.qmat(H, H),
      valueMix: r.f32s(2),
      postNorm: r.f32s(H),
      gateUp: r.qmat(2 * I, H),
      down: r.qmat(H, I),
    })
  }
  if (r.off !== bytes.byteLength) throw new Error('weights size mismatch')
  return {
    embed,
    ngramTable,
    ngramProj,
    bigramKeys,
    bigramRows,
    trigramKeys,
    trigramRows,
    norm,
    layers,
    layersStart,
    layerStride: (r.off - layersStart) / L,
    weightsLen: bytes.byteLength,
  }
}
