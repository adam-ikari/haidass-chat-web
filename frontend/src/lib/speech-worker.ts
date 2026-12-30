import { env, pipeline, Tensor } from '@huggingface/transformers'
import { openModelCache } from './cache'
import { remoteModelUrl } from './small-model'
import { SPEECH_MODEL } from './speech-spec'

interface WhisperGenerationConfig {
  decoder_start_token_id?: number
  no_timestamps_token_id?: number
  lang_to_id?: Record<string, number>
  task_to_id?: Record<string, number>
}

type AsrPipe = ((
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<{ text?: string } | Array<{ text?: string }>>) & {
  dispose?: () => Promise<unknown>
  tokenizer?: {
    encode: (text: string, options?: { add_special_tokens?: boolean }) => number[] | BigInt64Array
  }
  model?: { generation_config?: WhisperGenerationConfig }
}

const ZH_PROMPT_TEXT = '以下是普通话的句子，请使用简体中文。'
const ZH_PROMPT_PREFIX = /^以下是普通话的句子[，,。.]?\s*(请使用简体中文[。.]?\s*)?/
let zhPromptPromise: Promise<Tensor | null> | null = null
let zhPromptPipe: AsrPipe | null = null

interface SpeechWorkerMessage {
  type: 'init' | 'transcribe'
  id: number
  rootUrl: string
  audio?: ArrayBuffer
  language?: 'chinese' | 'english'
}

let configuredRoot = ''
let pipePromise: Promise<AsrPipe> | null = null
let queue = Promise.resolve()

function configure(rootUrl: string): void {
  if (configuredRoot === rootUrl) return
  configuredRoot = rootUrl
  pipePromise = null
  zhPromptPromise = null
  zhPromptPipe = null
  env.allowLocalModels = true
  env.localModelPath = rootUrl
  env.allowRemoteModels = false
  env.useBrowserCache = false
  env.useCustomCache = true
  env.customCache = {
    match: async (request: string | Request) => {
      const cache = await openModelCache()
      if (!cache) return undefined
      const requestUrl = typeof request === 'string' ? request : request.url
      const direct = await cache.match(requestUrl).catch(() => undefined)
      if (direct) return direct
      const file = SPEECH_MODEL.files.find((entry) => requestUrl.endsWith(`/${entry.path}`))
      if (!file) return undefined
      return cache.match(remoteModelUrl(SPEECH_MODEL, file.path)).catch(() => undefined)
    },
    put: async (request: string | Request, response: Response) => {
      const cache = await openModelCache()
      if (cache) await cache.put(typeof request === 'string' ? request : request.url, response)
    },
  }
  env.useWasmCache = false
}

async function loadPipe(rootUrl: string): Promise<AsrPipe> {
  configure(rootUrl)
  if (!pipePromise) {
    pipePromise = (async () => {
      // q8 int8 kernels are reliable in WASM across desktop and mobile GPUs.
      return (await pipeline(SPEECH_MODEL.task, SPEECH_MODEL.repo, {
        dtype: SPEECH_MODEL.dtype,
        device: 'wasm',
      })) as unknown as AsrPipe
    })().catch((err) => {
      pipePromise = null
      throw err
    })
  }
  return pipePromise
}

function chinesePrompt(pipe: AsrPipe): Promise<Tensor | null> {
  if (zhPromptPipe !== pipe) {
    zhPromptPipe = pipe
    zhPromptPromise = buildChinesePrompt(pipe)
  }
  return zhPromptPromise ?? Promise.resolve(null)
}

async function buildChinesePrompt(pipe: AsrPipe): Promise<Tensor | null> {
  const tokenizer = pipe.tokenizer
  const config = pipe.model?.generation_config
  if (!tokenizer?.encode || !config) return null
  const start = config.decoder_start_token_id
  const lang = config.lang_to_id?.['<|zh|>']
  const task = config.task_to_id?.transcribe
  const noTimestamps = config.no_timestamps_token_id
  if (
    typeof start !== 'number' ||
    typeof lang !== 'number' ||
    typeof task !== 'number' ||
    typeof noTimestamps !== 'number'
  ) {
    return null
  }
  const encoded = tokenizer.encode(ZH_PROMPT_TEXT, { add_special_tokens: false })
  const promptIds: number[] = []
  for (let index = 0; index < encoded.length; index += 1) {
    const token = Number(encoded[index])
    if (Number.isFinite(token)) promptIds.push(token)
  }
  if (promptIds.length === 0) return null
  const ids = [start, lang, task, noTimestamps, ...promptIds]
  return new Tensor('int64', BigInt64Array.from(ids, (value) => BigInt(value)), [1, ids.length])
}

function cleanTranscript(text: string, hasPrompt: boolean, chinese: boolean): string {
  const trimmed = hasPrompt ? text.trim().replace(ZH_PROMPT_PREFIX, '').trim() : text.trim()
  if (!chinese) return trimmed
  return trimmed
    .replace(/([\u4e00-\u9fff])\s*,\s*/g, '$1，')
    .replace(/([\u4e00-\u9fff])\s*\?/g, '$1？')
    .replace(/([\u4e00-\u9fff])\s*!/g, '$1！')
}

async function transcribe(
  pipe: AsrPipe,
  audio: Float32Array,
  language: 'chinese' | 'english',
): Promise<string> {
  const prompt = language === 'chinese' ? await chinesePrompt(pipe) : null
  const out = await pipe(audio, {
    language,
    task: 'transcribe',
    temperature: 0,
    do_sample: false,
    // Greedy Whisper can loop on noisy short clips; cap repeated n-grams.
    no_repeat_ngram_size: 4,
    ...(prompt ? { decoder_input_ids: prompt } : {}),
  })
  const first = Array.isArray(out) ? out[0] : out
  return cleanTranscript(first?.text ?? '', prompt !== null, language === 'chinese')
}

self.onmessage = (event: MessageEvent<SpeechWorkerMessage>) => {
  const msg = event.data
  if (!msg || typeof msg !== 'object') return
  queue = queue.then(async () => {
    try {
      const pipe = await loadPipe(msg.rootUrl || `${location.origin}/`)
      if (msg.type === 'init') {
        self.postMessage({ type: 'ready', id: msg.id })
        return
      }
      if (msg.type !== 'transcribe' || !msg.audio) return
      const audio = new Float32Array(msg.audio)
      const text = await transcribe(pipe, audio, msg.language ?? 'chinese')
      self.postMessage({ type: 'result', id: msg.id, text })
    } catch (err) {
      self.postMessage({
        type: 'error',
        id: msg.id,
        message: err instanceof Error ? err.message : String(err),
      })
    }
  })
}
