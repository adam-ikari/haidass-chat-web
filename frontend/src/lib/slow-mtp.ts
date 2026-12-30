import * as ort from 'onnxruntime-web/webgpu'
import { openModelCache } from './cache'
import { getSmallModelStatus, remoteModelUrl } from './small-model'
import { SLOW_MTP_MODEL } from './slow-spec'

const HIDDEN_OUTPUT_TENSOR = '/model/layers.24/final_norm_layernorm/output_0'
const HIDDEN_SIZE = 1024
const KV_HEADS = 2
const HEAD_DIM = 256
const MAX_CACHE_LEN = 256

interface ProtoField {
  field: number
  wire: number
  rawStart: number
  rawEnd: number
  valStart: number
  valEnd: number
}

function readVarint(buf: Uint8Array, start: number): [number, number] {
  let value = 0
  let shift = 0
  let pos = start
  while (pos < buf.length && shift < 35) {
    const byte = buf[pos++]
    value += (byte & 0x7f) * 2 ** shift
    if ((byte & 0x80) === 0) return [value, pos]
    shift += 7
  }
  throw new Error('invalid protobuf varint')
}

function writeVarint(value: number): number[] {
  const out: number[] = []
  let next = value >>> 0
  while (next >= 0x80) {
    out.push((next & 0x7f) | 0x80)
    next >>>= 7
  }
  out.push(next)
  return out
}

function parseFields(buf: Uint8Array, start = 0, end = buf.length): ProtoField[] {
  const fields: ProtoField[] = []
  let pos = start
  while (pos < end) {
    const rawStart = pos
    const [tag, afterTag] = readVarint(buf, pos)
    pos = afterTag
    const field = Math.floor(tag / 8)
    const wire = tag & 7
    let valStart = pos
    let valEnd = pos
    if (wire === 0) {
      const [, after] = readVarint(buf, pos)
      pos = after
      valStart = pos
      valEnd = pos
    } else if (wire === 1) {
      pos += 8
      valStart = pos
      valEnd = pos
    } else if (wire === 2) {
      const [len, after] = readVarint(buf, pos)
      pos = after + len
      valStart = after
      valEnd = pos
    } else if (wire === 5) {
      pos += 4
      valStart = pos
      valEnd = pos
    } else {
      throw new Error(`unsupported protobuf wire type ${wire}`)
    }
    if (pos < 0 || pos > end) throw new Error('truncated protobuf field')
    fields.push({ field, wire, rawStart, rawEnd: pos, valStart, valEnd })
  }
  return fields
}

function fieldName(buf: Uint8Array, valueStart: number, valueEnd: number): string | null {
  for (const nested of parseFields(buf, valueStart, valueEnd)) {
    if (nested.field === 1 && nested.wire === 2) {
      return new TextDecoder().decode(buf.subarray(nested.valStart, nested.valEnd))
    }
  }
  return null
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of chunks) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/**
 * Add the post-final-norm hidden state tensor as an extra graph output.
 * The stock ONNX graph only exposes logits and KV tensors, so the MTP head
 * cannot run without this one-line graph output addition.
 */
export function addHiddenOutputToOnnx(input: Uint8Array): Uint8Array | null {
  const modelFields = parseFields(input)
  const graphField = modelFields.find((field) => field.field === 7 && field.wire === 2)
  if (!graphField) return null
  const graph = input.subarray(graphField.valStart, graphField.valEnd)
  const graphFields = parseFields(graph)
  const existingOutput = graphFields.some(
    (field) =>
      field.field === 12 &&
      field.wire === 2 &&
      fieldName(graph, field.valStart, field.valEnd) === HIDDEN_OUTPUT_TENSOR,
  )
  if (existingOutput) return input

  const hiddenInfo = graphFields.find(
    (field) =>
      field.field === 13 &&
      field.wire === 2 &&
      fieldName(graph, field.valStart, field.valEnd) === HIDDEN_OUTPUT_TENSOR,
  )
  if (!hiddenInfo) return null
  const hiddenValue = graph.subarray(hiddenInfo.valStart, hiddenInfo.valEnd)
  const outputTag = concatChunks([new Uint8Array([0x62]), new Uint8Array(writeVarint(hiddenValue.length))])
  const updatedGraph = concatChunks([graph, outputTag, hiddenValue])

  const graphTag = concatChunks([new Uint8Array([0x3a]), new Uint8Array(writeVarint(updatedGraph.length))])
  const parts: Uint8Array[] = []
  for (const field of modelFields) {
    if (field.field === 7 && field.wire === 2) {
      parts.push(graphTag, updatedGraph)
    } else {
      parts.push(input.subarray(field.rawStart, field.rawEnd))
    }
  }
  return concatChunks(parts)
}

export async function patchSlowModelGraph(response: Response): Promise<Response> {
  try {
    const bytes = new Uint8Array(await response.arrayBuffer())
    const patched = addHiddenOutputToOnnx(bytes)
    const body = new Uint8Array(patched ?? bytes).buffer
    const headers = new Headers(response.headers)
    headers.set('content-length', String(body.byteLength))
    return new Response(body, { status: response.status, headers })
  } catch {
    return response
  }
}

type OrtTensor = {
  data: Float32Array | Uint16Array | Int32Array | BigInt64Array
  dims: readonly number[]
  dispose?: () => void
}

type OrtSession = {
  inputNames: readonly string[]
  outputNames: readonly string[]
  run: (feeds: Record<string, unknown>) => Promise<Record<string, OrtTensor>>
}

function loadOrt(rootUrl: string): typeof ort {
  const wasm = ort.env.wasm as unknown as {
    numThreads?: number
    wasmPaths?: Record<string, string>
  }
  wasm.numThreads = 1
  wasm.wasmPaths = {
    wasm: new URL('./ort/ort-wasm-simd-threaded.asyncify.wasm', rootUrl).href,
    mjs: new URL('./ort/ort-wasm-simd-threaded.asyncify.mjs', rootUrl).href,
  }
  return ort
}

async function readCachedFile(path: string): Promise<Uint8Array | null> {
  const cache = await openModelCache()
  if (!cache) return null
  const url = remoteModelUrl(SLOW_MTP_MODEL, path)
  const hit = await cache.match(url).catch(() => undefined)
  if (!hit) return null
  return new Uint8Array(await hit.arrayBuffer())
}

export interface MtpDraft {
  token: number
  hidden: Uint16Array
}

export class MtpDrafter {
  private ort: typeof ort
  private session: OrtSession
  private pastKey: unknown
  private pastValue: unknown
  private kvLen = 0

  private constructor(ortModule: typeof ort, session: OrtSession, pastKey: unknown, pastValue: unknown) {
    this.ort = ortModule
    this.session = session
    this.pastKey = pastKey
    this.pastValue = pastValue
  }

  static async load(rootUrl: string): Promise<MtpDrafter | null> {
    const status = await getSmallModelStatus(SLOW_MTP_MODEL).catch(() => null)
    if (!status?.cached) return null
    const [metaBytes, graphBytes, dataBytes] = await Promise.all([
      readCachedFile('mtp.json'),
      readCachedFile('model.onnx'),
      readCachedFile('model.onnx.data'),
    ])
    if (!metaBytes || !graphBytes || !dataBytes) return null
    try {
      JSON.parse(new TextDecoder().decode(metaBytes))
    } catch {
      return null
    }
    const ortModule = loadOrt(rootUrl)
    const session = (await ortModule.InferenceSession.create(graphBytes, {
      executionProviders: ['webgpu'],
      externalData: [{ path: 'model.onnx.data', data: dataBytes }],
    })) as unknown as OrtSession
    const key = new ortModule.Tensor('float16', new Uint16Array(KV_HEADS * MAX_CACHE_LEN * HEAD_DIM), [
      1,
      KV_HEADS,
      MAX_CACHE_LEN,
      HEAD_DIM,
    ])
    const value = new ortModule.Tensor('float16', new Uint16Array(KV_HEADS * MAX_CACHE_LEN * HEAD_DIM), [
      1,
      KV_HEADS,
      MAX_CACHE_LEN,
      HEAD_DIM,
    ])
    return new MtpDrafter(ortModule, session, key, value)
  }

  get contextLength(): number {
    return this.kvLen
  }

  private disposeTensor(tensor: unknown): void {
    const candidate = tensor as { dispose?: () => void } | null
    candidate?.dispose?.()
  }

  reset(): void {
    this.disposeTensor(this.pastKey)
    this.disposeTensor(this.pastValue)
    this.pastKey = new this.ort.Tensor(
      'float16',
      new Uint16Array(KV_HEADS * MAX_CACHE_LEN * HEAD_DIM),
      [1, KV_HEADS, MAX_CACHE_LEN, HEAD_DIM],
    )
    this.pastValue = new this.ort.Tensor(
      'float16',
      new Uint16Array(KV_HEADS * MAX_CACHE_LEN * HEAD_DIM),
      [1, KV_HEADS, MAX_CACHE_LEN, HEAD_DIM],
    )
    this.kvLen = 0
  }

  private makeInputs(
    tokens: number[],
    hidden: Uint16Array,
    positions: number[],
    last: number,
    seqlens: number,
  ): Record<string, unknown> {
    const count = tokens.length
    const ids = new BigInt64Array(count)
    const pos = new BigInt64Array(count)
    for (let i = 0; i < count; i++) {
      ids[i] = BigInt(tokens[i])
      pos[i] = BigInt(positions[i])
    }
    return {
      input_ids: new this.ort.Tensor('int64', ids, [1, count]),
      hidden: new this.ort.Tensor('float16', hidden, [1, count, HIDDEN_SIZE]),
      position_ids: new this.ort.Tensor('int64', pos, [1, count]),
      last: new this.ort.Tensor('int64', BigInt64Array.from([BigInt(last)]), [1]),
      seqlens_k: new this.ort.Tensor('int32', Int32Array.from([seqlens]), [1]),
      total_sequence_length: new this.ort.Tensor('int32', Int32Array.from([seqlens + count]), []),
      'past_key_values.0.key': this.pastKey,
      'past_key_values.0.value': this.pastValue,
    }
  }

  private updateCache(outputs: Record<string, OrtTensor>): void {
    const key = outputs['present.0.key']
    const value = outputs['present.0.value']
    if (key && value) {
      if (key !== this.pastKey) this.disposeTensor(this.pastKey)
      if (value !== this.pastValue) this.disposeTensor(this.pastValue)
      this.pastKey = key
      this.pastValue = value
    }
  }

  /** Prime the MTP cache with recent (hidden_t, token_{t+1}) context rows. */
  async prime(hiddenRows: Uint16Array, tokens: number[], positions: number[]): Promise<boolean> {
    const count = tokens.length
    if (count === 0) {
      this.reset()
      return true
    }
    if (count >= MAX_CACHE_LEN) return false
    if (hiddenRows.length !== count * HIDDEN_SIZE) return false
    this.reset()
    const outputs = await this.session.run(
      this.makeInputs(tokens, hiddenRows, positions, count - 1, 0),
    )
    this.updateCache(outputs)
    this.kvLen = count
    return true
  }

  /** Draft the next token from hidden at position-1 and the current token at position. */
  async draft(hidden: Uint16Array, token: number, position: number): Promise<MtpDraft | null> {
    if (hidden.length !== HIDDEN_SIZE) return null
    if (this.kvLen >= MAX_CACHE_LEN - 1) return null
    const outputs = await this.session.run(
      this.makeInputs([token], hidden, [position], 0, this.kvLen),
    )
    this.updateCache(outputs)
    this.kvLen += 1
    const tokenOut = outputs.token
    const hiddenOut = outputs.hidden_out
    if (!tokenOut || !hiddenOut) return null
    const guessed = Number(tokenOut.data[0])
    if (!Number.isFinite(guessed) || guessed < 0 || guessed >= 32768) return null
    return {
      token: guessed,
      hidden: new Uint16Array(hiddenOut.data as Uint16Array),
    }
  }
}

let drafterPromise: Promise<MtpDrafter | null> | null = null

export function loadMtpDrafter(rootUrl: string): Promise<MtpDrafter | null> {
  if (!drafterPromise) {
    drafterPromise = MtpDrafter.load(rootUrl).catch(() => null)
  }
  return drafterPromise
}
