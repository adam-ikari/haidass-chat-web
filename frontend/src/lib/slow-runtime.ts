import { env, pipeline, TextStreamer } from '@huggingface/transformers'
import { openModelCache } from './cache'
import {
  MODEL_HOST,
  chunkCacheKey,
  chunkPlanFor,
  remoteModelUrl,
  type SmallModelSpec,
} from './small-model'
import { SLOW_MODEL } from './slow-spec'
import type { ChatMessage } from './inference'

export interface SlowReplyOptions {
  system: string
  history: ChatMessage[]
  maxNewTokens?: number
  temperature?: number
  topP?: number
  repetitionPenalty?: number
  shouldStop?: () => boolean
  onToken?: (cumulative: string) => void
}

export interface SlowReplyResult {
  text: string
  tokens: number
  device: 'webgpu' | 'wasm'
}

type SlowPipe = ((input: string, options?: Record<string, unknown>) => Promise<unknown>) & {
  tokenizer: {
    apply_chat_template?: (
      messages: Array<{ role: string; content: string }>,
      options?: Record<string, unknown>,
    ) => unknown
    encode?: (text: string) => number[] | { length: number }
  }
  dispose?: () => Promise<unknown>
}

let loadedPipe: SlowPipe | null = null
let loadedDevice: 'webgpu' | 'wasm' | null = null
let pipePromise: Promise<{ pipe: SlowPipe; device: 'webgpu' | 'wasm' }> | null = null
let configuredRoot = ''

export function configureSlowModelEnv(rootUrl: string): void {
  if (configuredRoot === rootUrl) return
  configuredRoot = rootUrl
  pipePromise = null
  env.allowLocalModels = true
  env.localModelPath = rootUrl
  env.allowRemoteModels = false
  env.remoteHost = MODEL_HOST
  env.useBrowserCache = false
  env.useCustomCache = true
  env.customCache = {
    match: async (request: string | Request) => {
      const cache = await openModelCache()
      if (!cache) return undefined
      const requestUrl = typeof request === 'string' ? request : request.url
      const direct = await cache.match(requestUrl).catch(() => undefined)
      if (direct) return direct
      const file = SLOW_MODEL.files.find((entry) => requestUrl.endsWith(`/${entry.path}`))
      if (!file) return undefined
      const url = remoteModelUrl(SLOW_MODEL as SmallModelSpec, file.path)
      const remoteHit = await cache.match(url).catch(() => undefined)
      if (remoteHit) return remoteHit
      const plan = chunkPlanFor(SLOW_MODEL as SmallModelSpec, file.path)
      if (!plan) return undefined
      const parts: BlobPart[] = []
      for (let index = 0; index < plan.count; index++) {
        const part = await cache.match(chunkCacheKey(url, index)).catch(() => undefined)
        if (!part) return undefined
        parts.push(await part.arrayBuffer())
      }
      const blob = new Blob(parts, { type: 'application/octet-stream' })
      return new Response(blob, {
        status: 200,
        headers: { 'content-length': String(blob.size), 'content-type': 'application/octet-stream' },
      })
    },
    put: async (request: string | Request, response: Response) => {
      const cache = await openModelCache()
      if (cache) await cache.put(typeof request === 'string' ? request : request.url, response)
    },
  }
  env.useWasmCache = false
}

async function loadSlowPipe(rootUrl: string): Promise<{ pipe: SlowPipe; device: 'webgpu' | 'wasm' }> {
  if (loadedPipe && loadedDevice) return { pipe: loadedPipe, device: loadedDevice }
  if (pipePromise) return pipePromise
  configureSlowModelEnv(rootUrl)
  pipePromise = (async () => {
    const make = (device: 'webgpu' | 'wasm') =>
      pipeline(SLOW_MODEL.task, SLOW_MODEL.repo, {
        dtype: SLOW_MODEL.dtype,
        device,
      }) as unknown as Promise<SlowPipe>
    let pipe: SlowPipe
    let device: 'webgpu' | 'wasm'
    const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator
    if (hasGpu) {
      try {
        pipe = await make('webgpu')
        device = 'webgpu'
      } catch (err) {
        console.warn('slow model webgpu failed, falling back to wasm', err)
        pipe = await make('wasm')
        device = 'wasm'
      }
    } else {
      pipe = await make('wasm')
      device = 'wasm'
    }
    loadedPipe = pipe
    loadedDevice = device
    return { pipe, device }
  })().catch((err) => {
    pipePromise = null
    loadedPipe = null
    loadedDevice = null
    throw err
  })
  return pipePromise
}

function fallbackChatML(messages: Array<{ role: string; content: string }>): string {
  let text = ''
  for (const m of messages) {
    text += `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`
  }
  return `${text}<|im_start|>assistant\n`
}

const MAX_HISTORY_MESSAGES = 10
const MAX_HISTORY_CHARS = 600

export async function runSlowGeneration(
  rootUrl: string,
  opts: SlowReplyOptions,
): Promise<SlowReplyResult & { cancelled: boolean }> {
  const { pipe, device } = await loadSlowPipe(rootUrl)
  const messages = [
    { role: 'system', content: opts.system },
    ...opts.history.slice(-MAX_HISTORY_MESSAGES).map((m) => ({
      role: m.role,
      content:
        m.content.length > MAX_HISTORY_CHARS
          ? m.content.slice(m.content.length - MAX_HISTORY_CHARS)
          : m.content,
    })),
  ]
  let prompt = ''
  try {
    const rendered = await pipe.tokenizer.apply_chat_template?.(messages, {
      tokenize: false,
      add_generation_prompt: true,
      enable_thinking: false,
    })
    prompt = typeof rendered === 'string' ? rendered : ''
  } catch (err) {
    console.warn('slow model chat template failed', err)
  }
  if (!prompt) prompt = fallbackChatML(messages)

  let raw = ''
  let cancelled = false
  const streamer = new TextStreamer(pipe.tokenizer as never, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (token: string) => {
      if (opts.shouldStop?.()) {
        cancelled = true
        throw new Error('slow generation stopped')
      }
      raw += token
      opts.onToken?.(raw)
    },
  })
  const maxTokens = Math.max(1, Math.min(opts.maxNewTokens ?? 256, 512))
  try {
    await pipe(prompt, {
      max_new_tokens: maxTokens,
      do_sample: true,
      temperature: opts.temperature ?? 0.6,
      top_p: opts.topP ?? 0.9,
      top_k: 20,
      repetition_penalty: opts.repetitionPenalty ?? 1.05,
      no_repeat_ngram_size: 4,
      streamer,
    })
  } catch (err) {
    if (!cancelled && !opts.shouldStop?.()) throw err
    cancelled = true
  }
  let tokens = 0
  try {
    const encoded = pipe.tokenizer.encode?.(raw)
    tokens = Array.isArray(encoded) ? encoded.length : (encoded?.length ?? 0)
  } catch {
    tokens = Math.max(1, Math.ceil(raw.length / 2))
  }
  return { text: raw.trim(), tokens, device, cancelled }
}
