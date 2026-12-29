import { env, pipeline, TextStreamer } from '@huggingface/transformers'
import { openModelCache } from './cache'
import {
  MODEL_HOST,
  chunkCacheKey,
  chunkPlanFor,
  deleteSmallModel,
  getSmallModelStatus,
  remoteModelUrl,
  type SmallModelSpec,
  type SmallModelStatus,
} from './small-model'
import type { ChatMessage } from './inference'

/**
 * Optional slower chat model for full replies. Qwen2.5-0.5B-Instruct ONNX
 * q4f16 (Apache-2.0, ~490 MB): deliberately small parametric knowledge,
 * Chinese-capable; knowledge packs/references are injected separately.
 * WebGPU first, WASM fallback; never downloaded implicitly.
 */
const SLOW_MODEL_FILES = [
  { path: 'config.json', bytes: 678 },
  { path: 'generation_config.json', bytes: 242 },
  { path: 'tokenizer.json', bytes: 7031673 },
  { path: 'tokenizer_config.json', bytes: 7849 },
  { path: 'onnx/model_q4f16.onnx', bytes: 483003582 },
]

export const SLOW_MODEL: SmallModelSpec = {
  id: 'qwen2.5-0.5b-instruct-onnx-q4f16',
  repo: 'onnx-community/Qwen2.5-0.5B-Instruct',
  downloadBase: 'https://www.modelscope.cn/models/onnx-community/Qwen2.5-0.5B-Instruct/resolve/master/',
  rangeChunkBytes: 8 * 1024 * 1024,
  displayName: 'Qwen2.5-0.5B-Instruct',
  license: 'Apache-2.0',
  task: 'text-generation',
  dtype: 'q4f16',
  files: SLOW_MODEL_FILES,
  totalBytes: SLOW_MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0),
  maxNewTokens: 256,
  timeoutMs: 120000,
}

export function getSlowModelStatus(): Promise<SmallModelStatus> {
  return getSmallModelStatus(SLOW_MODEL)
}

export async function isSlowModelCached(): Promise<boolean> {
  return (await getSlowModelStatus()).cached
}

export async function deleteSlowModel(): Promise<void> {
  await disposeSlowModel()
  await deleteSmallModel(SLOW_MODEL)
}

function configureSlowModelEnv(): void {
  env.allowLocalModels = true
  env.localModelPath = new URL('./', window.location.href).href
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
      const plan = chunkPlanFor(SLOW_MODEL, file.path)
      if (!plan) return undefined
      const url = remoteModelUrl(SLOW_MODEL, file.path)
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

export async function disposeSlowModel(): Promise<void> {
  const pipe = loadedPipe
  loadedPipe = null
  loadedDevice = null
  pipePromise = null
  try {
    await pipe?.dispose?.()
  } catch {
    // ignore dispose failures
  }
}

async function loadSlowPipe(): Promise<{ pipe: SlowPipe; device: 'webgpu' | 'wasm' }> {
  if (loadedPipe && loadedDevice) return { pipe: loadedPipe, device: loadedDevice }
  if (pipePromise) return pipePromise
  configureSlowModelEnv()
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

export async function generateSlowReply(opts: SlowReplyOptions): Promise<SlowReplyResult> {
  const { pipe, device } = await loadSlowPipe()
  const messages = [
    { role: 'system', content: opts.system },
    ...opts.history.map((m) => ({ role: m.role, content: m.content })),
  ]
  let prompt = ''
  try {
    const rendered = await pipe.tokenizer.apply_chat_template?.(messages, {
      tokenize: false,
      add_generation_prompt: true,
    })
    prompt = typeof rendered === 'string' ? rendered : ''
  } catch (err) {
    console.warn('slow model chat template failed', err)
  }
  if (!prompt) prompt = fallbackChatML(messages)

  let raw = ''
  const streamer = new TextStreamer(pipe.tokenizer as never, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (token: string) => {
      if (opts.shouldStop?.()) throw new Error('slow generation stopped')
      raw += token
      opts.onToken?.(raw)
    },
  })
  const maxTokens = Math.max(1, Math.min(opts.maxNewTokens ?? 256, 512))
  await pipe(prompt, {
    max_new_tokens: maxTokens,
    do_sample: true,
    temperature: opts.temperature ?? 0.7,
    top_p: opts.topP ?? 0.9,
    repetition_penalty: opts.repetitionPenalty ?? 1.05,
    streamer,
  })
  let tokens = 0
  try {
    const encoded = pipe.tokenizer.encode?.(raw)
    tokens = Array.isArray(encoded) ? encoded.length : (encoded?.length ?? 0)
  } catch {
    tokens = Math.max(1, Math.ceil(raw.length / 2))
  }
  return { text: raw.trim(), tokens, device }
}
