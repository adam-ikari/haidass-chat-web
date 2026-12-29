import { env, pipeline } from '@huggingface/transformers'
import { openModelCache } from './cache'

interface CalcWorkerMessage {
  type: 'generate'
  prompt: string
  rootUrl: string
  task: string
  repo: string
  dtype: string
  maxNewTokens: number
  files: { path: string; bytes: number }[]
}

type CalcPipe = ((
  input: string,
  options?: Record<string, unknown>,
) => Promise<Array<{ generated_text: string }>>) & {
  dispose?: () => Promise<unknown>
}

let files: { path: string; bytes: number }[] = []
let repo = ''

function configure(rootUrl: string, modelRepo: string, modelFiles: { path: string; bytes: number }[]): void {
  files = modelFiles
  repo = modelRepo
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
      const file = files.find((entry) => requestUrl.endsWith(`/${entry.path}`))
      if (!file) return undefined
      const remote = `https://hf-mirror.com/${repo}/resolve/main/${file.path}`
      return cache.match(remote).catch(() => undefined)
    },
    put: async (request: string | Request, response: Response) => {
      const cache = await openModelCache()
      if (cache) await cache.put(typeof request === 'string' ? request : request.url, response)
    },
  }
  env.useWasmCache = false
}

async function run(msg: CalcWorkerMessage): Promise<string> {
  configure(msg.rootUrl, msg.repo, msg.files)
  let pipe: CalcPipe | null = null
  const make = async (device: 'webgpu' | 'wasm') => {
    pipe = (await pipeline('text-generation', msg.repo, {
      dtype: msg.dtype as 'q8' | 'q4f16',
      device,
    })) as unknown as CalcPipe
  }
  const dispose = async () => {
    try {
      await pipe?.dispose?.()
    } catch {
      // ignore dispose failures
    }
    pipe = null
  }
  try {
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      try {
        await make('webgpu')
      } catch {
        await dispose()
        await make('wasm')
      }
    } else {
      await make('wasm')
    }
    const out = await pipe!(msg.prompt, {
      max_new_tokens: msg.maxNewTokens,
      do_sample: false,
      repetition_penalty: 1.05,
    })
    return out?.[0]?.generated_text ?? ''
  } finally {
    await dispose()
  }
}

self.onmessage = async (event: MessageEvent<CalcWorkerMessage>) => {
  const msg = event.data
  if (!msg || msg.type !== 'generate') return
  try {
    const generated = await run(msg)
    self.postMessage({ type: 'done', generated })
  } catch (err) {
    self.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    })
  }
}
