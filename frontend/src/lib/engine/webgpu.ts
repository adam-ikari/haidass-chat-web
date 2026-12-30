// WebGPU compute backend for Haidass-Chat-2.0-146M.
// Custom kernel port of engine/src/lib.rs using WGSL compute shaders.
// Weights stay packed as int8 with per-row f32 scales; KV cache is packed bf16.

import { V } from '../config'
import type { InferenceEngine } from './types'
import { ARCH, parseWeights, type ParsedWeights, type QMatOffsets } from './weights'

const ACT = {
  H: 0,
  XN: 512,
  QKV_RAW: 1024,
  QKV_EFF: 2560,
  V: 4096,
  VFIRST: 4608,
  O: 5120,
  MLP_GU: 5632,
  MLP_ACT: 8960,
  NGRAM_VEC: 10624,
  NGRAM_OUT: 10688,
  GATES: 11200,
  LOGITS: 11216,
  HIST: 48080,
  TOTAL: 48080 + ARCH.L * 2 * ARCH.C,
} as const

const UNPACK = `
fn unpack_i8(wv: u32, k: u32) -> f32 {
  let b = (wv >> (k * 8u)) & 0xffu;
  return select(f32(b), f32(b) - 256.0, b >= 128u);
}
`

const STATE = `
struct State {
  d0: vec4<u32>,
  d1: vec4<u32>,
  d2: vec4<f32>,
};
`

const EMBED_WGSL = `
${STATE}
struct P { dataOff: u32, scalesOff: u32, outOff: u32, pad: u32 };
@group(0) @binding(0) var<uniform> st: State;
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@group(0) @binding(3) var<storage, read> w: array<u32>;
${UNPACK}
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let j = gid.x;
  if (j >= 512u) { return; }
  let tok = st.d0.x;
  let scale = bitcast<f32>(w[p.scalesOff + tok]);
  let idx = tok * 512u + j;
  let word = w[p.dataOff + idx / 4u];
  act[p.outOff + j] = unpack_i8(word, idx & 3u) * scale;
}
`

const RMSNORM_WGSL = `
struct P { xOff: u32, wOff: u32, outOff: u32, n: u32 };
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@group(0) @binding(3) var<storage, read> w: array<u32>;
var<workgroup> sh: array<f32, 256>;
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid: vec3<u32>) {
  let tid = lid.x;
  var ss = 0.0;
  var i = tid;
  loop {
    if (i >= p.n) { break; }
    let x = act[p.xOff + i];
    ss = ss + x * x;
    i = i + 256u;
  }
  sh[tid] = ss;
  workgroupBarrier();
  for (var s = 128u; s > 0u; s = s >> 1u) {
    if (tid < s) { sh[tid] = sh[tid] + sh[tid + s]; }
    workgroupBarrier();
  }
  let inv = inverseSqrt(sh[0] / f32(p.n) + 1e-5);
  var j = tid;
  loop {
    if (j >= p.n) { break; }
    let wt = bitcast<f32>(w[p.wOff + j]);
    act[p.outOff + j] = act[p.xOff + j] * inv * wt;
    j = j + 256u;
  }
}
`

const MATMUL_WGSL = `
struct P { xOff: u32, yOff: u32, scalesOff: u32, dataOff: u32, rows: u32, cols: u32, pad0: u32, pad1: u32 };
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@group(0) @binding(3) var<storage, read> w: array<u32>;
var<workgroup> sh: array<f32, 64>;
${UNPACK}
@compute @workgroup_size(64)
fn main(@builtin(local_invocation_id) lid: vec3<u32>, @builtin(workgroup_id) wid: vec3<u32>) {
  let row = wid.x;
  let tid = lid.x;
  if (row >= p.rows) { return; }
  var acc = 0.0;
  var i = tid;
  let rowBase = p.dataOff + (row * p.cols) / 4u;
  loop {
    if (i >= p.cols) { break; }
    let word = w[rowBase + i / 4u];
    acc = acc + unpack_i8(word, i & 3u) * act[p.xOff + i];
    i = i + 64u;
  }
  sh[tid] = acc;
  workgroupBarrier();
  for (var s = 32u; s > 0u; s = s >> 1u) {
    if (tid < s) { sh[tid] = sh[tid] + sh[tid + s]; }
    workgroupBarrier();
  }
  if (tid == 0u) {
    let scale = bitcast<f32>(w[p.scalesOff + row]);
    act[p.yOff + row] = sh[0] * scale;
  }
}
`

const CANON_WGSL = `
${STATE}
struct P { rawOff: u32, effOff: u32, cwOff: u32, hOldOff: u32, hNewOff: u32, n: u32, pad0: u32, pad1: u32 };
@group(0) @binding(0) var<uniform> st: State;
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@group(0) @binding(3) var<storage, read> w: array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= p.n) { return; }
  let raw = act[p.rawOff + i];
  let c1 = bitcast<f32>(w[p.cwOff + i * 3u]);
  let c2 = bitcast<f32>(w[p.cwOff + i * 3u + 1u]);
  let c3 = bitcast<f32>(w[p.cwOff + i * 3u + 2u]);
  let hn = act[p.hNewOff + i];
  let ho = act[p.hOldOff + i];
  act[p.effOff + i] = raw * (1.0 + c1) + hn * st.d2.x * c2 + ho * st.d2.y * c3;
  act[p.hOldOff + i] = hn;
  act[p.hNewOff + i] = raw;
}
`

const VALUEMIX_WGSL = `
struct P { srcOff: u32, outOff: u32, firstOff: u32, mixOff: u32, isFirst: u32, n: u32, pad0: u32, pad1: u32 };
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@group(0) @binding(3) var<storage, read> w: array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= p.n) { return; }
  let src = act[p.srcOff + i];
  if (p.isFirst == 1u) {
    act[p.outOff + i] = src;
  } else {
    let m0 = bitcast<f32>(w[p.mixOff]);
    let m1 = bitcast<f32>(w[p.mixOff + 1u]);
    act[p.outOff + i] = m0 * src + m1 * act[p.firstOff + i];
  }
}
`

const QKROPE_WGSL = `
${STATE}
struct P { qkOff: u32, qwOff: u32, kwOff: u32, pad: u32 };
@group(0) @binding(0) var<uniform> st: State;
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@group(0) @binding(3) var<storage, read> w: array<u32>;
var<workgroup> tmp: array<f32, 128>;
var<workgroup> red: array<f32, 64>;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let head = wid.x;
  if (head >= 8u) { return; }
  let tid = lid.x;
  let qBase = p.qkOff + head * 64u;
  let kBase = p.qkOff + 512u + head * 64u;
  tmp[tid] = act[qBase + tid];
  tmp[64u + tid] = act[kBase + tid];
  workgroupBarrier();
  red[tid] = tmp[tid] * tmp[tid];
  workgroupBarrier();
  for (var s = 32u; s > 0u; s = s >> 1u) {
    if (tid < s) { red[tid] = red[tid] + red[tid + s]; }
    workgroupBarrier();
  }
  let invQ = inverseSqrt(red[0] / 64.0 + 1e-5);
  workgroupBarrier();
  red[tid] = tmp[64u + tid] * tmp[64u + tid];
  workgroupBarrier();
  for (var s = 32u; s > 0u; s = s >> 1u) {
    if (tid < s) { red[tid] = red[tid] + red[tid + s]; }
    workgroupBarrier();
  }
  let invK = inverseSqrt(red[0] / 64.0 + 1e-5);
  tmp[tid] = tmp[tid] * invQ * bitcast<f32>(w[p.qwOff + tid]);
  tmp[64u + tid] = tmp[64u + tid] * invK * bitcast<f32>(w[p.kwOff + tid]);
  workgroupBarrier();
  if (tid < 16u) {
    let freq = 1.0 / pow(10000.0, f32(2u * tid) / 32.0);
    let angle = f32(st.d0.z) * freq;
    let c = cos(angle);
    let s = sin(angle);
    let qa = tmp[tid];
    let qb = tmp[tid + 16u];
    tmp[tid] = qa * c - qb * s;
    tmp[tid + 16u] = qa * s + qb * c;
    let ka = tmp[64u + tid];
    let kb = tmp[64u + tid + 16u];
    tmp[64u + tid] = ka * c - kb * s;
    tmp[64u + tid + 16u] = ka * s + kb * c;
  }
  workgroupBarrier();
  act[qBase + tid] = tmp[tid];
  act[kBase + tid] = tmp[64u + tid];
}
`

const KVSTORE_WGSL = `
${STATE}
struct P { kOff: u32, vOff: u32, maxSeq: u32, kvWords: u32 };
@group(0) @binding(0) var<uniform> st: State;
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@group(0) @binding(4) var<storage, read_write> kv: array<u32>;
fn to_bf16_bits(x: f32) -> u32 {
  let b = bitcast<u32>(x);
  let lsb = (b >> 16u) & 1u;
  return (b + 0x7fffu + lsb) >> 16u;
}
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let widx = gid.x;
  if (widx >= 256u) { return; }
  let elem = widx * 2u;
  let head = elem / 64u;
  let d = elem % 64u;
  let p0 = st.d0.w;
  let idx0 = (head * p.maxSeq + p0) * 64u + d;
  let wordIdx = idx0 >> 1u;
  let k0 = to_bf16_bits(act[p.kOff + elem]);
  let k1 = to_bf16_bits(act[p.kOff + elem + 1u]);
  kv[wordIdx] = (k0 & 0xffffu) | (k1 << 16u);
  let v0 = to_bf16_bits(act[p.vOff + elem]);
  let v1 = to_bf16_bits(act[p.vOff + elem + 1u]);
  kv[p.kvWords + wordIdx] = (v0 & 0xffffu) | (v1 << 16u);
}
`

const ATTN_SCORES_WGSL = `
${STATE}
struct P { qOff: u32, maxSeq: u32, kvWords: u32, pad: u32 };
@group(0) @binding(0) var<uniform> st: State;
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@group(0) @binding(4) var<storage, read> kv: array<u32>;
@group(0) @binding(5) var<storage, read_write> scores: array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let head = wid.x;
  let j = wid.y * 64u + lid.x;
  let nKeys = st.d1.y;
  if (head >= 8u || j >= nKeys) { return; }
  let segStart = st.d1.x;
  let pos = segStart + j;
  var acc = 0.0;
  for (var d = 0u; d < 64u; d = d + 1u) {
    let elem = (head * p.maxSeq + pos) * 64u + d;
    let word = kv[elem >> 1u];
    let bits = (word >> ((elem & 1u) * 16u)) & 0xffffu;
    let kval = bitcast<f32>(bits << 16u);
    acc = acc + act[p.qOff + head * 64u + d] * kval;
  }
  scores[head * p.maxSeq + pos] = acc * 0.125;
}
`

const ATTN_SOFTMAX_WGSL = `
${STATE}
struct P { maxSeq: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<uniform> st: State;
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(5) var<storage, read_write> scores: array<f32>;
var<workgroup> red: array<f32, 64>;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let head = wid.x;
  if (head >= 8u) { return; }
  let tid = lid.x;
  let segStart = st.d1.x;
  let last = st.d0.w;
  let base = head * p.maxSeq;
  var m = -1e30;
  var idx = segStart + tid;
  loop {
    if (idx > last) { break; }
    m = max(m, scores[base + idx]);
    idx = idx + 64u;
  }
  red[tid] = m;
  workgroupBarrier();
  for (var s = 32u; s > 0u; s = s >> 1u) {
    if (tid < s) { red[tid] = max(red[tid], red[tid + s]); }
    workgroupBarrier();
  }
  let maxVal = red[0];
  workgroupBarrier();
  var sum = 0.0;
  var idx2 = segStart + tid;
  loop {
    if (idx2 > last) { break; }
    let e = exp(scores[base + idx2] - maxVal);
    scores[base + idx2] = e;
    sum = sum + e;
    idx2 = idx2 + 64u;
  }
  red[tid] = sum;
  workgroupBarrier();
  for (var s = 32u; s > 0u; s = s >> 1u) {
    if (tid < s) { red[tid] = red[tid] + red[tid + s]; }
    workgroupBarrier();
  }
  let invSum = 1.0 / red[0];
  var idx3 = segStart + tid;
  loop {
    if (idx3 > last) { break; }
    scores[base + idx3] = scores[base + idx3] * invSum;
    idx3 = idx3 + 64u;
  }
}
`

const ATTN_VALUES_WGSL = `
${STATE}
struct P { outOff: u32, maxSeq: u32, kvWords: u32, gateOff: u32 };
@group(0) @binding(0) var<uniform> st: State;
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@group(0) @binding(4) var<storage, read> kv: array<u32>;
@group(0) @binding(5) var<storage, read> scores: array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let head = wid.x;
  let d = lid.x;
  if (head >= 8u) { return; }
  let segStart = st.d1.x;
  let last = st.d0.w;
  var acc = 0.0;
  var pos = segStart;
  loop {
    if (pos > last) { break; }
    let wgt = scores[head * p.maxSeq + pos];
    let elem = (head * p.maxSeq + pos) * 64u + d;
    let word = kv[p.kvWords + (elem >> 1u)];
    let bits = (word >> ((elem & 1u) * 16u)) & 0xffffu;
    let vval = bitcast<f32>(bits << 16u);
    acc = acc + wgt * vval;
    pos = pos + 1u;
  }
  let gz = act[p.gateOff + head];
  let gate = 1.0 / (1.0 + exp(-gz));
  act[p.outOff + head * 64u + d] = acc * gate;
}
`

const SWIGLU_WGSL = `
struct P { guOff: u32, outOff: u32, n: u32, pad: u32 };
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= p.n) { return; }
  let g = act[p.guOff + i];
  let u = act[p.guOff + p.n + i];
  act[p.outOff + i] = (g / (1.0 + exp(-g))) * u;
}
`

const ADD_WGSL = `
struct P { aOff: u32, bOff: u32, n: u32, pad: u32 };
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= p.n) { return; }
  act[p.aOff + i] = act[p.aOff + i] + act[p.bOff + i];
}
`

const NGRAM_WGSL = `
${STATE}
struct P { dataOff: u32, scalesOff: u32, outOff: u32, pad: u32 };
@group(0) @binding(0) var<uniform> st: State;
@group(0) @binding(1) var<uniform> p: P;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@group(0) @binding(3) var<storage, read> w: array<u32>;
${UNPACK}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let j = gid.x;
  if (j >= 64u) { return; }
  let row = st.d0.y;
  let scale = bitcast<f32>(w[p.scalesOff + row]);
  let idx = row * 64u + j;
  let word = w[p.dataOff + idx / 4u];
  act[p.outOff + j] = unpack_i8(word, idx & 3u) * scale;
}
`

type KernelName =
  | 'embed'
  | 'rmsnorm'
  | 'matmul'
  | 'canon'
  | 'valuemix'
  | 'qkrope'
  | 'kvstore'
  | 'attnScores'
  | 'attnSoftmax'
  | 'attnValues'
  | 'swiglu'
  | 'add'
  | 'ngram'

const KERNEL_CODE: Record<KernelName, string> = {
  embed: EMBED_WGSL,
  rmsnorm: RMSNORM_WGSL,
  matmul: MATMUL_WGSL,
  canon: CANON_WGSL,
  valuemix: VALUEMIX_WGSL,
  qkrope: QKROPE_WGSL,
  kvstore: KVSTORE_WGSL,
  attnScores: ATTN_SCORES_WGSL,
  attnSoftmax: ATTN_SOFTMAX_WGSL,
  attnValues: ATTN_VALUES_WGSL,
  swiglu: SWIGLU_WGSL,
  add: ADD_WGSL,
  ngram: NGRAM_WGSL,
}

interface DispatchOp {
  pipeline: GPUComputePipeline
  bindGroup: GPUBindGroup
  x: number
  y: number
}

export interface WebGpuProbe {
  device: GPUDevice
}

export async function probeWebGpu(): Promise<WebGpuProbe | null> {
  try {
    const gpu = (navigator as Navigator & { gpu?: GPU }).gpu
    if (!gpu) return null
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) return null
    const device = await adapter.requestDevice()
    return { device }
  } catch {
    return null
  }
}

function u32Buf(device: GPUDevice, values: number[]): GPUBuffer {
  const words = new Uint32Array(4 * Math.ceil(values.length / 4))
  values.forEach((v, i) => (words[i] = v >>> 0))
  const buf = device.createBuffer({ size: words.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  device.queue.writeBuffer(buf, 0, words)
  return buf
}

interface WebGpuShared {
  device: GPUDevice
  weightsInfo: ParsedWeights
  split: number
  w0: GPUBuffer
  w1: GPUBuffer
  pipelines: Record<KernelName, GPUComputePipeline>
}

/** Shared weights/pipelines; each session owns its KV, activations and position. */
export class WebGpuModel {
  readonly kind = 'webgpu' as const
  private shared: WebGpuShared

  private constructor(shared: WebGpuShared) {
    this.shared = shared
  }

  static async create(device: GPUDevice, bytes: Uint8Array): Promise<WebGpuModel> {
    const info = parseWeights(bytes)
    const minIdx = Math.max(1, Math.min(ARCH.L - 1, 10))
    const split = info.layersStart + minIdx * info.layerStride
    const limit = device.limits.maxStorageBufferBindingSize
    const part0 = split
    const part1 = bytes.byteLength - split
    if (split % 4 !== 0 || part0 <= 0 || part1 <= 0 || part0 > limit || part1 > limit) {
      throw new Error('weights split exceeds storage buffer binding limit')
    }
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    const w0 = device.createBuffer({ size: split, usage })
    const w1 = device.createBuffer({ size: bytes.byteLength - split, usage })
    const CHUNK = 8 * 1024 * 1024
    for (let off = 0; off < split; off += CHUNK) {
      device.queue.writeBuffer(w0, off, bytes.subarray(off, Math.min(split, off + CHUNK)))
    }
    for (let off = split; off < bytes.byteLength; off += CHUNK) {
      device.queue.writeBuffer(w1, off - split, bytes.subarray(off, Math.min(bytes.byteLength, off + CHUNK)))
    }
    const engine = new WebGpuEngine(
      { device, weightsInfo: info, split, w0, w1, pipelines: {} as Record<KernelName, GPUComputePipeline> },
      64,
    )
    const names = Object.keys(KERNEL_CODE) as KernelName[]
    const created = await Promise.all(names.map((n) => engine.makePipeline(n)))
    const pipelines = Object.fromEntries(names.map((n, i) => [n, created[i]])) as Record<KernelName, GPUComputePipeline>
    return new WebGpuModel({ device, weightsInfo: info, split, w0, w1, pipelines })
  }

  async createSession(maxSeq: number): Promise<WebGpuEngine> {
    const session = new WebGpuEngine(this.shared, maxSeq)
    await session.initSession()
    return session
  }
}

export class WebGpuEngine implements InferenceEngine {
  readonly kind = 'webgpu' as const
  private device: GPUDevice
  private maxSeq: number
  private weightsInfo: ParsedWeights
  private split: number
  private w0: GPUBuffer
  private w1: GPUBuffer
  private act!: GPUBuffer
  private scores!: GPUBuffer
  private readback!: GPUBuffer
  private stateBuf!: GPUBuffer
  private kv: GPUBuffer[] = []
  private kvWords: number
  private pipelines: Record<KernelName, GPUComputePipeline>
  private ops: DispatchOp[] = []
  private seqPos: number = 0
  private segStart: number = 0
  private prevToken: number = ARCH.EOS
  private prev2Token: number = ARCH.EOS
  private checkpoints: Array<{
    seqPos: number
    segStart: number
    prevToken: number
    prev2Token: number
    hist: GPUBuffer
  } | null> = []

  constructor(shared: WebGpuShared, maxSeq: number) {
    this.device = shared.device
    this.weightsInfo = shared.weightsInfo
    this.split = shared.split
    this.w0 = shared.w0
    this.w1 = shared.w1
    this.pipelines = shared.pipelines
    this.maxSeq = maxSeq
    this.kvWords = (ARCH.NH * maxSeq * ARCH.HD) / 2
  }

  static async create(device: GPUDevice, bytes: Uint8Array, maxSeq: number): Promise<WebGpuEngine> {
    const model = await WebGpuModel.create(device, bytes)
    return model.createSession(maxSeq)
  }

  private ref(byteOff: number): { buffer: GPUBuffer; wordOff: number; w1: boolean } {
    if (byteOff % 4 !== 0) throw new Error(`unaligned weights access ${byteOff}`)
    if (byteOff < this.split) return { buffer: this.w0, wordOff: byteOff / 4, w1: false }
    return { buffer: this.w1, wordOff: (byteOff - this.split) / 4, w1: true }
  }

  private qmatRef(q: QMatOffsets): { buffer: GPUBuffer; scalesOff: number; dataOff: number } {
    const s = this.ref(q.scales)
    const d = this.ref(q.data)
    if (s.w1 !== d.w1) throw new Error('qmat crosses weights split')
    return { buffer: s.buffer, scalesOff: s.wordOff, dataOff: d.wordOff }
  }

  async makePipeline(name: KernelName): Promise<GPUComputePipeline> {
    const device = this.device
    const module = device.createShaderModule({ code: KERNEL_CODE[name], label: name })
    const info = await module.getCompilationInfo()
    const errors = info.messages.filter((m) => m.type === 'error')
    if (errors.length) throw new Error(`${name}: ${errors.map((e) => e.message).join('; ')}`)
    device.pushErrorScope('validation')
    const pipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module, entryPoint: 'main' },
    })
    const err = await device.popErrorScope()
    if (err) throw new Error(`${name}: ${err.message}`)
    return pipeline
  }

  private bindGroup(
    pipeline: GPUComputePipeline,
    entries: { binding: number; buffer: GPUBuffer }[],
  ): GPUBindGroup {
    return this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: entries.map((e) => ({ binding: e.binding, resource: { buffer: e.buffer } })),
    })
  }

  private push(
    pipeline: GPUComputePipeline,
    entries: { binding: number; buffer: GPUBuffer }[],
    x: number,
    y = 1,
  ): void {
    this.ops.push({ pipeline, bindGroup: this.bindGroup(pipeline, entries), x, y })
  }

  private addMatmul(xOff: number, yOff: number, q: QMatOffsets): void {
    const w = this.qmatRef(q)
    const buf = u32Buf(this.device, [xOff, yOff, w.scalesOff, w.dataOff, q.rows, q.cols, 0, 0])
    this.push(this.pipelines.matmul, [
      { binding: 1, buffer: buf },
      { binding: 2, buffer: this.act },
      { binding: 3, buffer: w.buffer },
    ], q.rows)
  }

  private addRmsnorm(xOff: number, weightByteOff: number, outOff: number): void {
    const w = this.ref(weightByteOff)
    const buf = u32Buf(this.device, [xOff, w.wordOff, outOff, ARCH.H])
    this.push(this.pipelines.rmsnorm, [
      { binding: 1, buffer: buf },
      { binding: 2, buffer: this.act },
      { binding: 3, buffer: w.buffer },
    ], 1)
  }

  private addAdd(aOff: number, bOff: number, n: number): void {
    const buf = u32Buf(this.device, [aOff, bOff, n, 0])
    this.push(this.pipelines.add, [
      { binding: 1, buffer: buf },
      { binding: 2, buffer: this.act },
    ], Math.ceil(n / 256))
  }

  private buildOps(): void {
    const pw = this.weightsInfo
    const { H, XN, QKV_RAW, QKV_EFF, V: V_OFF, VFIRST, O, MLP_GU, MLP_ACT, NGRAM_VEC, NGRAM_OUT, GATES, LOGITS, HIST } = ACT
    const kvWords = this.kvWords
    const maxSeq = this.maxSeq

    // Embedding lookup
    {
      const w = this.qmatRef(pw.embed)
      const buf = u32Buf(this.device, [w.dataOff, w.scalesOff, H, 0])
      this.push(this.pipelines.embed, [
        { binding: 0, buffer: this.stateBuf },
        { binding: 1, buffer: buf },
        { binding: 2, buffer: this.act },
        { binding: 3, buffer: w.buffer },
      ], 2)
    }

    for (let li = 0; li < ARCH.L; li++) {
      const lw = pw.layers[li]
      if (li === ARCH.NGRAM_INSERT) {
        const tw = this.qmatRef(pw.ngramTable)
        const buf = u32Buf(this.device, [tw.dataOff, tw.scalesOff, NGRAM_VEC, 0])
        this.push(this.pipelines.ngram, [
          { binding: 0, buffer: this.stateBuf },
          { binding: 1, buffer: buf },
          { binding: 2, buffer: this.act },
          { binding: 3, buffer: tw.buffer },
        ], 1)
        this.addMatmul(NGRAM_VEC, NGRAM_OUT, pw.ngramProj)
        this.addAdd(H, NGRAM_OUT, ARCH.H)
      }
      this.addRmsnorm(H, lw.inNorm, XN)
      this.addMatmul(XN, QKV_RAW, lw.qkv)

      const histOld = HIST + li * 2 * ARCH.C
      const histNew = histOld + ARCH.C
      const cw = this.ref(lw.canon)
      {
        const buf = u32Buf(this.device, [QKV_RAW, QKV_EFF, cw.wordOff, histOld, histNew, ARCH.C, 0, 0])
        this.push(this.pipelines.canon, [
          { binding: 0, buffer: this.stateBuf },
          { binding: 1, buffer: buf },
          { binding: 2, buffer: this.act },
          { binding: 3, buffer: cw.buffer },
        ], Math.ceil(ARCH.C / 64))
      }
      {
        const qn = this.ref(lw.qNorm)
        const kn = this.ref(lw.kNorm)
        if (qn.w1 !== kn.w1) throw new Error('qk norm weights split')
        const buf = u32Buf(this.device, [QKV_EFF, qn.wordOff, kn.wordOff, 0])
        this.push(this.pipelines.qkrope, [
          { binding: 0, buffer: this.stateBuf },
          { binding: 1, buffer: buf },
          { binding: 2, buffer: this.act },
          { binding: 3, buffer: qn.buffer },
        ], ARCH.NH)
      }
      {
        const mx = this.ref(lw.valueMix)
        const srcOff = QKV_EFF + 1024
        const isFirst = li === 0 ? 1 : 0
        const outOff = isFirst ? VFIRST : V_OFF
        const buf = u32Buf(this.device, [srcOff, outOff, VFIRST, mx.wordOff, isFirst, ARCH.H, 0, 0])
        this.push(this.pipelines.valuemix, [
          { binding: 1, buffer: buf },
          { binding: 2, buffer: this.act },
          { binding: 3, buffer: mx.buffer },
        ], Math.ceil(ARCH.H / 64))
      }
      {
        const kOff = QKV_EFF + 512
        const vOff = li === 0 ? QKV_EFF + 1024 : V_OFF
        const buf = u32Buf(this.device, [kOff, vOff, maxSeq, kvWords])
        this.push(this.pipelines.kvstore, [
          { binding: 0, buffer: this.stateBuf },
          { binding: 1, buffer: buf },
          { binding: 2, buffer: this.act },
          { binding: 4, buffer: this.kv[li] },
        ], 1)
      }
      this.addMatmul(XN, GATES, lw.wGate)
      {
        const buf = u32Buf(this.device, [QKV_EFF, maxSeq, kvWords, 0])
        this.push(this.pipelines.attnScores, [
          { binding: 0, buffer: this.stateBuf },
          { binding: 1, buffer: buf },
          { binding: 2, buffer: this.act },
          { binding: 4, buffer: this.kv[li] },
          { binding: 5, buffer: this.scores },
        ], ARCH.NH, Math.ceil(maxSeq / 64))
      }
      {
        const buf = u32Buf(this.device, [maxSeq, 0, 0, 0])
        this.push(this.pipelines.attnSoftmax, [
          { binding: 0, buffer: this.stateBuf },
          { binding: 1, buffer: buf },
          { binding: 5, buffer: this.scores },
        ], ARCH.NH)
      }
      {
        const buf = u32Buf(this.device, [O, maxSeq, kvWords, GATES])
        this.push(this.pipelines.attnValues, [
          { binding: 0, buffer: this.stateBuf },
          { binding: 1, buffer: buf },
          { binding: 2, buffer: this.act },
          { binding: 4, buffer: this.kv[li] },
          { binding: 5, buffer: this.scores },
        ], ARCH.NH)
      }
      this.addMatmul(O, XN, lw.o)
      this.addAdd(H, XN, ARCH.H)
      this.addRmsnorm(H, lw.postNorm, XN)
      this.addMatmul(XN, MLP_GU, lw.gateUp)
      {
        const buf = u32Buf(this.device, [MLP_GU, MLP_ACT, ARCH.I, 0])
        this.push(this.pipelines.swiglu, [
          { binding: 1, buffer: buf },
          { binding: 2, buffer: this.act },
        ], Math.ceil(ARCH.I / 256))
      }
      this.addMatmul(MLP_ACT, XN, lw.down)
      this.addAdd(H, XN, ARCH.H)
    }

    this.addRmsnorm(H, pw.norm, XN)
    this.addMatmul(XN, LOGITS, pw.embed)
  }

  async initSession(): Promise<void> {
    const device = this.device
    const { maxSeq } = this
    this.act = device.createBuffer({
      size: ACT.TOTAL * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    })
    this.scores = device.createBuffer({
      size: ARCH.NH * maxSeq * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    })
    this.readback = device.createBuffer({
      size: V * 4,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    })
    this.stateBuf = device.createBuffer({
      size: 48,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    const kvBytes = this.kvWords * 2 * 4
    for (let li = 0; li < ARCH.L; li++) {
      this.kv.push(device.createBuffer({ size: kvBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }))
    }
    this.buildOps()
  }

  private lookup(keys: Float64Array, rows: Int32Array, q: number): number {
    let lo = 0
    let hi = keys.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (keys[mid] < q) lo = mid + 1
      else hi = mid
    }
    const i = lo >= keys.length ? keys.length - 1 : lo
    return keys[i] === q ? rows[i] : 0
  }

  private ngramRow(token: number, boundary: boolean, prevBoundary: boolean): number {
    const p = this.seqPos
    const m1 = p >= 1 && !boundary
    const m2 = p >= 2 && !boundary && !prevBoundary
    let bi = 0
    if (m1) {
      const q = this.prevToken * ARCH.V + token
      bi = this.lookup(this.weightsInfo.bigramKeys, this.weightsInfo.bigramRows, q)
    }
    let tri = 0
    if (m2) {
      const q = (this.prev2Token * ARCH.V + this.prevToken) * ARCH.V + token
      tri = this.lookup(this.weightsInfo.trigramKeys, this.weightsInfo.trigramRows, q)
    }
    return tri !== 0 ? tri : bi
  }

  private runToken(token: number, copyLogits: boolean): Promise<Float32Array> | null {
    const p = this.seqPos
    if (token >= ARCH.V || p >= this.maxSeq) throw new Error('forward failed: context full')
    const boundary = p === 0 || this.prevToken === ARCH.EOS
    const prevBoundary = p >= 1 && (p === 1 || this.prev2Token === ARCH.EOS)
    if (boundary) this.segStart = p
    const posInSeg = p - this.segStart
    const m1 = p >= 1 && !boundary ? 1 : 0
    const m2 = p >= 2 && !boundary && !prevBoundary ? 1 : 0
    const ngRow = this.ngramRow(token, boundary, prevBoundary)
    const nKeys = p - this.segStart + 1

    const st = new ArrayBuffer(48)
    const u32 = new Uint32Array(st)
    const f32 = new Float32Array(st)
    u32[0] = token
    u32[1] = ngRow >>> 0
    u32[2] = posInSeg
    u32[3] = p
    u32[4] = this.segStart
    u32[5] = nKeys
    f32[8] = m1
    f32[9] = m2
    this.device.queue.writeBuffer(this.stateBuf, 0, u32)

    const encoder = this.device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    for (const op of this.ops) {
      pass.setPipeline(op.pipeline)
      pass.setBindGroup(0, op.bindGroup)
      pass.dispatchWorkgroups(op.x, op.y, 1)
    }
    pass.end()
    if (copyLogits) {
      encoder.copyBufferToBuffer(this.act, ACT.LOGITS * 4, this.readback, 0, V * 4)
    }
    this.device.queue.submit([encoder.finish()])

    this.seqPos = p + 1
    this.prev2Token = this.prevToken
    this.prevToken = token
    if (!copyLogits) return null
    return (async () => {
      await this.readback.mapAsync(GPUMapMode.READ)
      const out = new Float32Array(this.readback.getMappedRange().slice(0))
      this.readback.unmap()
      return out
    })()
  }

  async step(token: number): Promise<Float32Array> {
    const res = this.runToken(token, true)
    if (!res) throw new Error('step failed')
    return res
  }

  async prefill(
    tokens: number[],
    shouldStop?: () => boolean,
    onToken?: (index: number) => void,
  ): Promise<Float32Array | null> {
    let res: Promise<Float32Array> | null = null
    for (let i = 0; i < tokens.length; i++) {
      if (shouldStop?.()) return null
      res = this.runToken(tokens[i], i === tokens.length - 1)
      onToken?.(i)
      if ((i & 15) === 15) await new Promise((r) => setTimeout(r, 0))
    }
    if (!res) throw new Error('empty prompt')
    return res
  }

  saveCheckpoint(slot: number): void {
    if (slot < 0 || slot >= 32) return
    const bytes = ARCH.L * 2 * ARCH.C * 4
    let entry = this.checkpoints[slot]
    if (!entry) {
      const hist = this.device.createBuffer({
        size: bytes,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
      })
      entry = { seqPos: 0, segStart: 0, prevToken: ARCH.EOS, prev2Token: ARCH.EOS, hist }
      this.checkpoints[slot] = entry
    }
    entry.seqPos = this.seqPos
    entry.segStart = this.segStart
    entry.prevToken = this.prevToken
    entry.prev2Token = this.prev2Token
    const encoder = this.device.createCommandEncoder()
    encoder.copyBufferToBuffer(this.act, ACT.HIST * 4, entry.hist, 0, bytes)
    this.device.queue.submit([encoder.finish()])
  }

  restoreCheckpoint(slot: number): boolean {
    if (slot < 0 || slot >= 32) return false
    const entry = this.checkpoints[slot]
    if (!entry) return false
    this.seqPos = entry.seqPos
    this.segStart = entry.segStart
    this.prevToken = entry.prevToken
    this.prev2Token = entry.prev2Token
    const bytes = ARCH.L * 2 * ARCH.C * 4
    const encoder = this.device.createCommandEncoder()
    encoder.copyBufferToBuffer(entry.hist, 0, this.act, ACT.HIST * 4, bytes)
    this.device.queue.submit([encoder.finish()])
    for (let i = slot + 1; i < this.checkpoints.length; i++) {
      this.checkpoints[i]?.hist.destroy()
      this.checkpoints[i] = null
    }
    return true
  }

  async reset(): Promise<void> {
    this.seqPos = 0
    this.segStart = 0
    this.prevToken = ARCH.EOS
    this.prev2Token = ARCH.EOS
    for (const entry of this.checkpoints) entry?.hist.destroy()
    this.checkpoints = []
    this.device.queue.writeBuffer(this.act, ACT.HIST * 4, new Float32Array(ARCH.L * 2 * ARCH.C))
  }
}
