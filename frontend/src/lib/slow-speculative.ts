import { TextStreamer, Tensor } from '@huggingface/transformers'
import type { MtpDrafter } from './slow-mtp'
import type { SlowReplyOptions } from './slow-runtime'

const HIDDEN_SIZE = 1024
const MAX_DRAFTS = 3
const MTP_CONTEXT = 32

interface ModelTensor {
  data: Float32Array | Uint16Array | Int32Array | BigInt64Array
  dims: readonly number[]
  slice?: (...args: unknown[]) => ModelTensor
  to?: (dtype: string) => ModelTensor
  dispose?: () => void
}

interface GenerationConfig {
  max_new_tokens: number
  max_length: number
  do_sample: boolean
  temperature: number
  top_p: number
  top_k: number
  repetition_penalty: number
  no_repeat_ngram_size: number
  eos_token_id: number | number[] | null
  pad_token_id: number | null
}

interface ModelLike {
  config: Record<string, unknown>
  configs?: Record<string, unknown>
  generation_config?: Record<string, unknown> | null
  sessions: Record<string, { inputNames: string[] }>
  _prepare_generation_config: (
    generationConfig: null,
    kwargs: Record<string, unknown>,
  ) => GenerationConfig
  _get_logits_processor: (
    generationConfig: GenerationConfig,
    promptLength: number,
    logitsProcessor: null,
  ) => (inputIds: bigint[][], logits: Tensor) => Tensor
  prepare_inputs_for_generation: (
    inputIds: bigint[][],
    modelInputs: Record<string, unknown>,
    generationConfig: GenerationConfig,
  ) => Record<string, unknown>
  forward: (modelInputs: Record<string, unknown>) => Promise<Record<string, ModelTensor>>
}

interface CacheLike {
  get_seq_length: () => number
  [key: string]: unknown
}

function cacheFromOutputs(outputs: Record<string, ModelTensor>): CacheLike {
  const cache: Record<string, unknown> = {}
  for (const key of Object.keys(outputs)) {
    if (!key.startsWith('present')) continue
    const mapped = key
      .replace('present_ssm', 'past_ssm')
      .replace('present_conv', 'past_conv')
      .replace('present_recurrent', 'past_recurrent')
      .replace('present_compressor', 'past_compressor')
      .replace('present_indexer', 'past_indexer')
      .replace('present', 'past_key_values')
    cache[mapped] = outputs[key]
  }
  Object.defineProperty(cache, 'get_seq_length', {
    enumerable: false,
    value: () => {
      for (const key of Object.keys(cache)) {
        if (!key.startsWith('past_key_values.')) continue
        const tensor = cache[key] as { dims?: readonly number[] }
        const dims = tensor.dims
        if (dims && dims.length >= 2) return Number(dims[dims.length - 2] ?? 0)
      }
      return 0
    },
  })
  return cache as CacheLike
}

function disposeCache(cache: unknown, keep?: unknown): void {
  if (!cache) return
  const kept = new Set<unknown>()
  if (keep) {
    for (const value of Object.values(keep as Record<string, unknown>)) kept.add(value)
  }
  for (const value of Object.values(cache as Record<string, unknown>)) {
    if (kept.has(value)) continue
    const tensor = value as { dispose?: () => void } | null
    tensor?.dispose?.()
  }
}

interface TokenizerLike {
  encode?: (text: string) => number[] | { length: number }
  [key: string]: unknown
}

export interface SpeculativeResult {
  text: string
  tokens: number
  cancelled: boolean
}

function idsTensor(ids: number[]): Tensor {
  const data = new BigInt64Array(ids.length)
  for (let i = 0; i < ids.length; i++) data[i] = BigInt(ids[i])
  return new Tensor('int64', data, [1, ids.length])
}

function maskTensor(length: number): Tensor {
  const data = new BigInt64Array(length)
  data.fill(1n)
  return new Tensor('int64', data, [1, length])
}

function splitHiddenRows(hidden: ModelTensor): Uint16Array[] {
  const count = hidden.dims[1] ?? 0
  if (!(hidden.data instanceof Uint16Array)) {
    throw new Error('hidden output is not float16')
  }
  const rows: Uint16Array[] = []
  for (let i = 0; i < count; i++) {
    rows.push(new Uint16Array(hidden.data.subarray(i * HIDDEN_SIZE, (i + 1) * HIDDEN_SIZE)))
  }
  return rows
}

function hiddenTensor(outputs: Record<string, ModelTensor>): ModelTensor | null {
  for (const key of Object.keys(outputs)) {
    if (key.includes('final_norm_layernorm') && key.includes('output_0')) return outputs[key]
  }
  return null
}

function logitsRow(logits: ModelTensor, index: number): Float32Array {
  const length = logits.dims[1] ?? 0
  const idx = index < 0 ? length + index : index
  if (idx < 0 || idx >= length || !logits.slice) return new Float32Array(0)
  const row = logits.slice(null, idx, null)
  const cpu = row.to ? row.to('float32') : row
  const data = cpu.data instanceof Float32Array ? cpu.data : new Float32Array(cpu.data as ArrayLike<number>)
  return data
}

function maxAndSum(logits: Float32Array, exclude = -1): { max: number; sum: number; argmax: number } {
  let max = -Infinity
  let argmax = 0
  for (let i = 0; i < logits.length; i++) {
    if (i === exclude) continue
    const value = logits[i]
    if (value > max) {
      max = value
      argmax = i
    }
  }
  if (!Number.isFinite(max)) return { max: -Infinity, sum: 0, argmax }
  let sum = 0
  for (let i = 0; i < logits.length; i++) {
    if (i === exclude) continue
    const value = logits[i]
    if (value > -Infinity && value === value) sum += Math.exp(value - max)
  }
  return { max, sum, argmax }
}

export function targetProbability(logits: Float32Array, token: number): number {
  if (token < 0 || token >= logits.length) return 0
  const { max, sum } = maxAndSum(logits)
  if (sum <= 0 || !Number.isFinite(max)) return 0
  const value = logits[token]
  if (!Number.isFinite(value)) return 0
  return Math.exp(value - max) / sum
}

export function sampleToken(logits: Float32Array, exclude = -1): number {
  const { max, sum, argmax } = maxAndSum(logits, exclude)
  if (sum <= 0 || !Number.isFinite(max)) return argmax
  let threshold = Math.random() * sum
  let last = argmax
  for (let i = 0; i < logits.length; i++) {
    if (i === exclude) continue
    const value = logits[i]
    if (!Number.isFinite(value)) continue
    last = i
    threshold -= Math.exp(value - max)
    if (threshold <= 0) return i
  }
  return last
}

function eosIds(config: GenerationConfig): Set<number> {
  const raw = config.eos_token_id
  const values = Array.isArray(raw) ? raw : raw == null ? [] : [raw]
  return new Set(values.map((value) => Number(value)).filter((value) => Number.isFinite(value)))
}

export async function runSpeculativeGeneration(
  pipe: unknown,
  drafter: MtpDrafter,
  prompt: string,
  opts: SlowReplyOptions,
  maxTokens: number,
): Promise<SpeculativeResult | null> {
  const slowPipe = pipe as {
    tokenizer: TokenizerLike
    model?: ModelLike
  }
  const model = slowPipe.model
  if (
    !model ||
    typeof model._prepare_generation_config !== 'function' ||
    typeof model._get_logits_processor !== 'function' ||
    typeof model.prepare_inputs_for_generation !== 'function' ||
    typeof model.forward !== 'function'
  ) {
    return null
  }

  let promptIds: number[] | null = null
  try {
    const encoded = slowPipe.tokenizer.encode?.(prompt)
    if (Array.isArray(encoded) && encoded.length > 0) promptIds = encoded.map(Number)
  } catch {
    promptIds = null
  }
  if (!promptIds || promptIds.length === 0) return null

  const genConfig = model._prepare_generation_config(null, {
    max_new_tokens: maxTokens,
    do_sample: true,
    temperature: opts.temperature ?? 0.6,
    top_p: opts.topP ?? 0.9,
    top_k: 20,
    repetition_penalty: opts.repetitionPenalty ?? 1.05,
    no_repeat_ngram_size: 4,
  })
  genConfig.max_new_tokens = maxTokens
  genConfig.max_length = promptIds.length + maxTokens
  const logitsProcessor = model._get_logits_processor(genConfig, promptIds.length, null)
  const eos = eosIds(genConfig)
  const session =
    model.sessions?.decoder_model_merged ?? model.sessions?.model ?? null
  const supportsLogitsKeep = !!session?.inputNames.includes('num_logits_to_keep')

  const historyIds = [...promptIds]
  let historyHidden: Uint16Array[] = []

  const forward = async (
    fullIds: number[],
    cache: CacheLike | null,
    allLogits: boolean,
  ): Promise<{
    outputs: Record<string, ModelTensor>
    nextCache: CacheLike
    rows: Uint16Array[]
  }> => {
    const modelInputs: Record<string, unknown> = {
      input_ids: idsTensor(fullIds),
      attention_mask: maskTensor(fullIds.length),
      past_key_values: cache,
    }
    const bigIds = fullIds.map((id) => BigInt(id))
    const prepared = model.prepare_inputs_for_generation([bigIds], modelInputs, genConfig)
    if (allLogits && supportsLogitsKeep) {
      // Let decoder_forward fall back to computing all logits.
      delete prepared.num_logits_to_keep
    } else if (supportsLogitsKeep) {
      prepared.num_logits_to_keep = new Tensor('int64', [1n], [])
    }
    const outputs = await model.forward(prepared)
    const nextCache = cacheFromOutputs(outputs)
    const hidden = hiddenTensor(outputs)
    if (!hidden) throw new Error('hidden output missing')
    const rows = splitHiddenRows(hidden)
    hidden.dispose?.()
    return { outputs, nextCache, rows }
  }

  let raw = ''
  const streamer = new TextStreamer(slowPipe.tokenizer as never, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (token: string) => {
      raw += token
      opts.onToken?.(token)
    },
  })
  streamer.put([promptIds.map((id) => BigInt(id))])

  let cancelled = false
  let emitted = 0
  let finished = false
  let currentToken = -1
  let currentHidden: Uint16Array | null = null
  let cache: CacheLike | null = null
  let mtpBroken = false

  const checkStop = (): boolean => {
    if (cancelled || finished) return false
    if (opts.shouldStop?.()) {
      cancelled = true
      return false
    }
    if (emitted >= maxTokens) {
      finished = true
      return false
    }
    return true
  }

  const emit = (token: number): boolean => {
    if (finished || cancelled) return false
    if (eos.has(token)) {
      finished = true
      return false
    }
    if (!checkStop()) return false
    streamer.put([[BigInt(token)]])
    emitted += 1
    if (emitted >= maxTokens) finished = true
    return true
  }

  const applyProcessor = (logits: Float32Array, ids: number[]): Float32Array => {
    const tensor = new Tensor('float32', logits, [1, logits.length])
    const processed = logitsProcessor(
      [ids.map((id) => BigInt(id))],
      tensor,
    )
    const data = processed.data
    return data instanceof Float32Array ? data : new Float32Array(data as ArrayLike<number>)
  }

  const appendHistory = (tokens: number[], hiddenRows: Uint16Array[]): void => {
    historyIds.push(...tokens)
    historyHidden.push(...hiddenRows)
  }

  const primeMtp = async (): Promise<boolean> => {
    if (mtpBroken) return false
    try {
      const ok = await drafter.prime(
        recentHiddenRows(historyHidden, historyIds.length),
        recentNextTokens(historyIds, historyIds.length),
        recentPositions(historyIds.length),
      )
      if (!ok) mtpBroken = true
      return ok
    } catch (err) {
      console.warn('MTP prime failed, falling back to plain decoding', err)
      mtpBroken = true
      return false
    }
  }

  try {
    // Initial prefill: only the last logit is needed, but all hidden rows prime MTP.
    const initial = await forward(promptIds, null, false)
    const initialLogits = logitsRow(initial.outputs.logits, -1)
    const processedInitial = applyProcessor(initialLogits, historyIds)
    currentToken = sampleToken(processedInitial)
    currentHidden = initial.rows.length ? initial.rows[initial.rows.length - 1] : null
    historyHidden = initial.rows
    cache = initial.nextCache
    initial.outputs.logits?.dispose?.()
    await primeMtp()

    if (!emit(currentToken)) {
      return summarize(raw, emitted, cancelled)
    }

    while (!finished && !cancelled) {
      if (opts.shouldStop?.()) {
        cancelled = true
        break
      }
      let drafts: Array<{ token: number; hidden: Uint16Array }> = []
      let mtpCheckpointOk = false
      if (!mtpBroken && currentHidden) {
        try {
          let hidden = currentHidden
          let token = currentToken
          let position = historyIds.length
          const baseLen = drafter.contextLength
          const limit = Math.min(
            MAX_DRAFTS,
            maxTokens - emitted - 1,
            255 - baseLen,
          )
          for (let i = 0; i < limit; i++) {
            const draft = await drafter.draft(hidden, token, position)
            if (!draft) break
            drafts.push(draft)
            hidden = draft.hidden
            token = draft.token
            position += 1
          }
          mtpCheckpointOk = drafts.length > 0
        } catch (err) {
          console.warn('MTP draft failed, continuing without drafts', err)
          mtpBroken = true
          drafts = []
        }
      }
      if (!mtpCheckpointOk && drafts.length === 0 && !mtpBroken) {
        await primeMtp()
      }

      const probe = [currentToken, ...drafts.map((draft) => draft.token)]
      const fullIds = [...historyIds, ...probe]
      const verified = await forward(fullIds, cache, drafts.length > 0)
      const logits = verified.outputs.logits
      if (!logits) throw new Error('logits missing')

      let accepted = 0
      let replacement = -1
      let rejectedIndex = -1
      for (let i = 0; i < drafts.length; i++) {
        const row = logitsRow(logits, i)
        const historyForRow = [...historyIds, ...probe.slice(0, i + 1)]
        const processed = applyProcessor(row, historyForRow)
        const probability = targetProbability(processed, drafts[i].token)
        if (probability >= 1 || Math.random() < probability) {
          accepted = i + 1
          continue
        }
        rejectedIndex = i
        replacement = sampleToken(processed, drafts[i].token)
        break
      }

      const commitCount = rejectedIndex >= 0 ? rejectedIndex + 1 : probe.length
      if (rejectedIndex < 0) {
        // All drafts accepted; sample the bonus token from the final row.
        const lastRow = logitsRow(logits, probe.length - 1)
        const processedLast = applyProcessor(lastRow, [...historyIds, ...probe])
        const bonus = sampleToken(processedLast)
        logits.dispose?.()
        const nextHidden = verified.rows[probe.length - 1] ?? null
        appendHistory(probe, verified.rows.slice(0, probe.length))
        const previousCache = cache
        cache = verified.nextCache
        disposeCache(previousCache, cache)
        for (let i = 0; i < drafts.length; i++) {
          if (!emit(drafts[i].token)) break
        }
        if (!finished && !cancelled) {
          currentToken = bonus
          currentHidden = nextHidden
          if (!emit(currentToken)) break
        }
        await primeMtp()
        continue
      }

      // Draft rejected: keep the verified prefix, repair the main cache to that
      // prefix, and continue from the residual-sampled replacement token.
      logits.dispose?.()
      const commitProbe = probe.slice(0, commitCount)
      const commitIds = [...historyIds, ...commitProbe]
      const repair = await forward(commitIds, cache, false)
      const repairedHidden = repair.rows[commitCount - 1] ?? null
      repair.outputs.logits?.dispose?.()
      appendHistory(commitProbe, repair.rows.slice(0, commitCount))
      const previousCache = cache
      cache = repair.nextCache
      disposeCache(verified.nextCache, cache)
      disposeCache(previousCache, cache)
      for (let i = 0; i < accepted; i++) {
        if (!emit(drafts[i].token)) break
      }
      if (!finished && !cancelled) {
        currentToken = replacement
        currentHidden = repairedHidden
        if (!emit(currentToken)) break
      }
      await primeMtp()
    }
  } finally {
    disposeCache(cache)
    try {
      streamer.end()
    } catch {
      // ignore finalize errors
    }
  }

  return summarize(raw, emitted, cancelled)
}

function recentHiddenRows(historyHidden: Uint16Array[], historyLen: number): Uint16Array {
  const maxRows = MTP_CONTEXT
  const start = Math.max(0, historyLen - 1 - maxRows)
  const end = Math.min(historyHidden.length, historyLen - 1)
  const out = new Uint16Array(Math.max(0, end - start) * HIDDEN_SIZE)
  for (let i = start; i < end; i++) {
    out.set(historyHidden[i], (i - start) * HIDDEN_SIZE)
  }
  return out
}

function recentNextTokens(historyIds: number[], historyLen: number): number[] {
  const start = Math.max(1, historyLen - 1 - MTP_CONTEXT + 1)
  const end = Math.min(historyIds.length, historyLen)
  return historyIds.slice(start, end)
}

function recentPositions(historyLen: number): number[] {
  const end = historyLen - 1
  const start = Math.max(1, end - MTP_CONTEXT + 1)
  const out: number[] = []
  for (let pos = start; pos <= end; pos++) out.push(pos)
  return out
}

function summarize(raw: string, tokens: number, cancelled: boolean): SpeculativeResult {
  return { text: raw.trim(), tokens, cancelled }
}
