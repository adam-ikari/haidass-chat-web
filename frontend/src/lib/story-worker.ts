import { env, pipeline, TextStreamer } from '@huggingface/transformers'
import { CACHE_NAME } from './config'
import { STORY_MODEL } from './story-spec'

interface GenerateMessage {
  type: 'generate'
  id: number
  rootUrl: string
  prompt: string
  maxNewTokens: number
  temperature: number
  topP: number
  repetitionPenalty: number
}

let configuredRoot = ''
let pipePromise: Promise<unknown> | null = null

function configure(rootUrl: string): void {
  if (configuredRoot === rootUrl) return
  configuredRoot = rootUrl
  pipePromise = null
  env.allowLocalModels = true
  env.localModelPath = `${rootUrl}__offline-models__/`
  env.allowRemoteModels = false
  env.remoteHost = rootUrl
  env.remotePathTemplate = '{model}/'
  env.useBrowserCache = false
  env.useCustomCache = true
  env.customCache = {
    match: async (request: string | Request) => {
      if (typeof caches === 'undefined') return undefined
      const cache = await caches.open(CACHE_NAME).catch(() => null)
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
      for (let index = 0; index < parts.length; index++) {
        const part = parts[index]
        const res = await cache.match(base + part.path).catch(() => undefined)
        if (!res) return undefined
        const buf = new Uint8Array(await res.arrayBuffer())
        if (buf.byteLength !== part.bytes) return undefined
        buffers.push(buf)
        total += buf.byteLength
      }
      if (buffers.length !== parts.length) return undefined
      const expected = parts.reduce((sum, part) => sum + part.bytes, 0)
      if (total !== expected) return undefined
      const merged = new Uint8Array(total)
      let offset = 0
      for (const buf of buffers) {
        merged.set(buf, offset)
        offset += buf.byteLength
      }
      return new Response(merged, { status: 200, headers: { 'content-length': String(total) } })
    },
    put: async (request: string | Request, response: Response) => {
      if (typeof caches === 'undefined') return
      const cache = await caches.open(CACHE_NAME).catch(() => null)
      if (cache) await cache.put(typeof request === 'string' ? request : request.url, response)
    },
  }
  env.useWasmCache = false
}

async function loadPipe(rootUrl: string): Promise<any> {
  configure(rootUrl)
  if (!pipePromise) {
    pipePromise = pipeline(STORY_MODEL.task, STORY_MODEL.repo, {
      dtype: STORY_MODEL.dtype,
      device: 'wasm',
    }).catch((err) => {
      pipePromise = null
      throw err
    })
  }
  return pipePromise
}

self.onmessage = async (event: MessageEvent<GenerateMessage>) => {
  const msg = event.data
  if (msg.type !== 'generate') return
  let tokens = 0
  let finished = false
  try {
    const pipe = await loadPipe(msg.rootUrl)
    const eosValues = [pipe.model?.generation_config?.eos_token_id, pipe.tokenizer?.eos_token_id]
      .flatMap((value) => (Array.isArray(value) ? value : value == null ? [] : [value]))
      .map(Number)
    const eosIds = new Set(eosValues)
    let raw = ''
    const streamer = new TextStreamer(pipe.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      token_callback_function: (ids: bigint[]) => {
        for (const id of ids) {
          tokens++
          if (eosIds.has(Number(id))) finished = true
        }
      },
      callback_function: (token: string) => {
        raw += token
        self.postMessage({ type: 'token', id: msg.id, cumulative: raw, tokens })
      },
    })
    await pipe(msg.prompt, {
      max_new_tokens: Math.max(1, Math.min(msg.maxNewTokens, 220)),
      do_sample: true,
      temperature: msg.temperature,
      top_p: msg.topP,
      repetition_penalty: msg.repetitionPenalty,
      streamer,
    })
    self.postMessage({ type: 'done', id: msg.id, text: raw.trim(), tokens, finished })
  } catch (err) {
    self.postMessage({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) })
  }
}
