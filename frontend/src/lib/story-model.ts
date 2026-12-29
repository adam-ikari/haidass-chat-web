import { env, pipeline, TextStreamer } from '@huggingface/transformers'
import { openModelCache } from './cache'
import {
  deleteSmallModel,
  getSmallModelStatus,
  type SmallModelSpec,
  type SmallModelStatus,
} from './small-model'

/**
 * Dedicated small story expert: TinyStoriesAdv_92M, a Chinese children's
 * story model (92M parameters, local int8 ONNX, served from the app's own
 * static assets). Completely separate from the conversational slow model.
 */
const STORY_MODEL_FILES = [
  { path: 'config.json', bytes: 722 },
  { path: 'generation_config.json', bytes: 111 },
  { path: 'tokenizer.json', bytes: 112274 },
  { path: 'tokenizer_config.json', bytes: 1130 },
  { path: 'special_tokens_map.json', bytes: 692 },
  { path: 'onnx/model_quantized.onnx.part00', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part01', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part02', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part03', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part04', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part05', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part06', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part07', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part08', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part09', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part10', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part11', bytes: 4160338 },
]

export const STORY_MODEL: SmallModelSpec = {
  id: 'tinystories-adv-92m-q8',
  repo: 'model-story',
  localBase: 'model-story/',
  displayName: 'TinyStoriesAdv-92M',
  license: 'cc',
  task: 'text-generation',
  dtype: 'q8',
  files: STORY_MODEL_FILES,
  totalBytes: STORY_MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0),
  maxNewTokens: 150,
  timeoutMs: 45000,
}

export function getStoryModelStatus(): Promise<SmallModelStatus> {
  return getSmallModelStatus(STORY_MODEL)
}

export async function isStoryModelCached(): Promise<boolean> {
  return (await getStoryModelStatus()).cached
}

export async function deleteStoryModel(): Promise<void> {
  await disposeStoryModel()
  await deleteSmallModel(STORY_MODEL)
}

function configureStoryEnv(): void {
  // Keep local loading enabled only so Cache Storage hits are consulted first;
  // point local lookup at a non-existent directory so uncached files never
  // bypass the explicit download/consent step.
  env.allowLocalModels = true
  env.localModelPath = new URL('./__offline-models__/', window.location.href).href
  env.allowRemoteModels = false
  env.remoteHost = new URL('./', window.location.href).href
  env.remotePathTemplate = '{model}/'
  env.useBrowserCache = false
  env.useCustomCache = true
  env.customCache = {
    match: async (request: string | Request) => {
      const cache = await openModelCache()
      if (!cache) return undefined
      const url = typeof request === 'string' ? request : request.url
      const hit = await cache.match(url).catch(() => undefined)
      if (hit) return hit
      const clean = url.split('?')[0]
      const modelSuffix = 'onnx/model_quantized.onnx'
      if (!clean.endsWith(`/model-story/${modelSuffix}`)) return undefined
      const base = clean.slice(0, -modelSuffix.length)
      const parts = STORY_MODEL.files.filter((file) => file.path.includes('model_quantized.onnx.part'))
      const buffers: Uint8Array[] = []
      let total = 0
      for (const part of parts) {
        const res = await cache.match(base + part.path).catch(() => undefined)
        if (!res) return undefined
        const buf = new Uint8Array(await res.arrayBuffer())
        buffers.push(buf)
        total += buf.byteLength
      }
      if (buffers.length !== parts.length) return undefined
      const merged = new Uint8Array(total)
      let offset = 0
      for (const buf of buffers) {
        merged.set(buf, offset)
        offset += buf.byteLength
      }
      return new Response(merged, {
        status: 200,
        headers: { 'content-length': String(total) },
      })
    },
    put: async (request: string | Request, response: Response) => {
      const cache = await openModelCache()
      if (cache) await cache.put(typeof request === 'string' ? request : request.url, response)
    },
  }
  env.useWasmCache = false
}

interface StoryPipe {
  tokenizer: {
    encode?: (text: string) => number[] | { length: number }
  }
  (input: string, options?: Record<string, unknown>): Promise<unknown>
  dispose?: () => Promise<unknown>
}

let loadedPipe: StoryPipe | null = null
let pipePromise: Promise<StoryPipe> | null = null

export async function disposeStoryModel(): Promise<void> {
  const pipe = loadedPipe
  loadedPipe = null
  pipePromise = null
  try {
    await pipe?.dispose?.()
  } catch {
    // ignore dispose failures
  }
}

async function loadStoryPipe(): Promise<StoryPipe> {
  if (loadedPipe) return loadedPipe
  if (pipePromise) return pipePromise
  configureStoryEnv()
  pipePromise = (async () => {
    const pipe = (await pipeline(STORY_MODEL.task, STORY_MODEL.repo, {
      dtype: STORY_MODEL.dtype,
      device: 'wasm',
    })) as unknown as StoryPipe
    loadedPipe = pipe
    return pipe
  })().catch((err) => {
    pipePromise = null
    loadedPipe = null
    throw err
  })
  return pipePromise
}

export interface StoryPartOptions {
  prompt: string
  maxNewTokens?: number
  temperature?: number
  topP?: number
  repetitionPenalty?: number
  shouldStop?: () => boolean
  onToken?: (cumulative: string) => void
}

export interface StoryPartResult {
  text: string
  tokens: number
}

/** Generate one streamed part of a story. The caller keeps the story history. */
export async function generateStoryPart(opts: StoryPartOptions): Promise<StoryPartResult> {
  if (opts.shouldStop?.()) return { text: '', tokens: 0 }
  const pipe = await loadStoryPipe()
  let raw = ''
  const streamer = new TextStreamer(pipe.tokenizer as never, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (token: string) => {
      if (opts.shouldStop?.()) throw new Error('story generation stopped')
      raw += token
      opts.onToken?.(raw)
    },
  })
  const maxTokens = Math.max(1, Math.min(opts.maxNewTokens ?? STORY_MODEL.maxNewTokens, 220))
  await pipe(opts.prompt, {
    max_new_tokens: maxTokens,
    do_sample: true,
    temperature: opts.temperature ?? 0.8,
    top_p: opts.topP ?? 0.95,
    repetition_penalty: opts.repetitionPenalty ?? 1.12,
    streamer,
  })
  let tokens = 0
  try {
    const encoded = pipe.tokenizer.encode?.(raw)
    tokens = Array.isArray(encoded) ? encoded.length : (encoded?.length ?? 0)
  } catch {
    tokens = Math.max(1, Math.ceil(raw.length / 1.5))
  }
  return { text: raw.trim(), tokens }
}
