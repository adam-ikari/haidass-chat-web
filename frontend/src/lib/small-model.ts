import { env, pipeline } from '@huggingface/transformers'
import { openModelCache } from './cache'
import { runLuaSandbox } from './lua-sandbox'

export interface SmallModelFile {
  path: string
  bytes: number
}

export interface SmallModelSpec {
  id: string
  repo: string
  displayName: string
  license: string
  task: 'text-generation' | 'automatic-speech-recognition'
  /** Same-origin directory (relative to the app root) for locally hosted assets. */
  localBase?: string
  /** Optional mirror root serving the same relative file paths (e.g. a mainland CDN). */
  downloadBase?: string
  /** Download large files from downloadBase in Range chunks for resumable, low-memory transfers. */
  rangeChunkBytes?: number
  dtype: 'q8' | 'q4f16'
  files: SmallModelFile[]
  totalBytes: number
  maxNewTokens: number
  timeoutMs: number
}

export const MODEL_HOST = 'https://hf-mirror.com/'

/**
 * Lightweight model for one-off calculations only: SmolLM2-135M-Instruct
 * (int8 ONNX, ~139 MB including tokenizer, Apache-2.0), below the 151 MB main
 * model. It writes a tiny Lua program that runs in the local Lua 5.4 WASM
 * sandbox (wasmoon, ~423 KB); both runtime and pipeline are released after the
 * single call. Browser-WASM compatibility decided the choice: LaMini-T5-77M
 * failed to produce Lua, Falcon-H1-Tiny-Coder-90M q4/q4f16 failed in ORT Web
 * WASM (GatherBlockQuantized / fp16 kernels), while SmolLM2 int8 uses standard
 * ops. If the generated Lua is wrong or fails, the deterministic local
 * evaluator supplies the verified result.
 */
export const CALC_MODEL: SmallModelSpec = {
  id: 'smollm2-135m-instruct-q8',
  repo: 'HuggingFaceTB/SmolLM2-135M-Instruct',
  displayName: 'SmolLM2-135M-Instruct',
  license: 'Apache-2.0',
  task: 'text-generation',
  dtype: 'q8',
  files: [
    { path: 'config.json', bytes: 861 },
    { path: 'generation_config.json', bytes: 132 },
    { path: 'tokenizer.json', bytes: 2104556 },
    { path: 'tokenizer_config.json', bytes: 3764 },
    { path: 'special_tokens_map.json', bytes: 655 },
    { path: 'onnx/model_quantized.onnx', bytes: 137147981 },
  ],
  totalBytes: 861 + 132 + 2104556 + 3764 + 655 + 137147981,
  maxNewTokens: 24,
  timeoutMs: 20000,
}

export function remoteModelUrl(spec: SmallModelSpec, filePath: string): string {
  if (spec.localBase) {
    const base = typeof window !== 'undefined' ? window.location.href : 'http://localhost/'
    return new URL(`${spec.localBase}${filePath}`, base).href
  }
  return `${MODEL_HOST}${spec.repo}/resolve/main/${filePath}`
}

export interface SmallModelDownloadCallbacks {
  onProgress?: (got: number, total: number) => void
}

export interface SmallModelStatus {
  cached: boolean
  cachedFiles: number
  totalFiles: number
  totalBytes: number
}

export interface ChunkPlan {
  count: number
  chunkBytes: number
}

export function chunkPlanFor(spec: SmallModelSpec, filePath: string): ChunkPlan | null {
  if (!spec.rangeChunkBytes || !spec.downloadBase || spec.localBase) return null
  const file = spec.files.find((entry) => entry.path === filePath)
  if (!file || file.bytes < spec.rangeChunkBytes) return null
  return {
    count: Math.ceil(file.bytes / spec.rangeChunkBytes),
    chunkBytes: spec.rangeChunkBytes,
  }
}

export function chunkCacheKey(url: string, index: number): string {
  return `${url}?hf-chunk=${index}`
}

async function findCachedResponse(cache: Cache, url: string): Promise<Response | undefined> {
  const hit = await cache.match(url).catch(() => undefined)
  return hit ?? undefined
}

async function cachedResponseMatches(hit: Response, expectedBytes: number): Promise<boolean> {
  const len = hit.headers.get('content-length')
  if (len) return Number(len) === expectedBytes
  if (expectedBytes > 16 * 1024 * 1024) return true
  try {
    return (await hit.clone().arrayBuffer()).byteLength === expectedBytes
  } catch {
    return false
  }
}

interface CachedFileState {
  complete: boolean
  bytes: number
  chunksDone: number
  chunksTotal: number
}

async function inspectCachedFile(
  cache: Cache,
  spec: SmallModelSpec,
  file: SmallModelFile,
): Promise<CachedFileState> {
  const url = remoteModelUrl(spec, file.path)
  const plan = chunkPlanFor(spec, file.path)
  if (!plan) {
    const hit = await findCachedResponse(cache, url)
    if (hit && (await cachedResponseMatches(hit, file.bytes))) {
      return { complete: true, bytes: file.bytes, chunksDone: 1, chunksTotal: 1 }
    }
    if (hit) await cache.delete(url).catch(() => {})
    return { complete: false, bytes: 0, chunksDone: 0, chunksTotal: 1 }
  }
  const monolithic = await findCachedResponse(cache, url)
  if (monolithic) {
    if (await cachedResponseMatches(monolithic, file.bytes)) {
      return { complete: true, bytes: file.bytes, chunksDone: plan.count, chunksTotal: plan.count }
    }
    await cache.delete(url).catch(() => {})
  }
  let chunksDone = 0
  let bytes = 0
  let complete = true
  for (let index = 0; index < plan.count; index++) {
    const expected = Math.min(plan.chunkBytes, file.bytes - index * plan.chunkBytes)
    const key = chunkCacheKey(url, index)
    const hit = await findCachedResponse(cache, key)
    if (hit && (await cachedResponseMatches(hit, expected))) {
      chunksDone++
      bytes += expected
    } else {
      if (hit) await cache.delete(key).catch(() => {})
      complete = false
    }
  }
  return { complete, bytes, chunksDone, chunksTotal: plan.count }
}

export async function getSmallModelStatus(spec: SmallModelSpec): Promise<SmallModelStatus> {
  const cache = await openModelCache()
  const totalFiles = spec.files.reduce((sum, file) => sum + (chunkPlanFor(spec, file.path)?.count ?? 1), 0)
  if (!cache) {
    return { cached: false, cachedFiles: 0, totalFiles, totalBytes: spec.totalBytes }
  }
  let cachedFiles = 0
  for (const file of spec.files) {
    const state = await inspectCachedFile(cache, spec, file)
    cachedFiles += state.chunksDone
  }
  return {
    cached: cachedFiles === totalFiles,
    cachedFiles,
    totalFiles,
    totalBytes: spec.totalBytes,
  }
}

function downloadCandidates(spec: SmallModelSpec, file: SmallModelFile, url: string): string[] {
  const candidates: string[] = []
  if (spec.downloadBase) candidates.push(new URL(file.path, spec.downloadBase).href)
  if (!candidates.includes(url)) candidates.push(url)
  if (!spec.localBase) {
    const alt = `https://huggingface.co/${spec.repo}/resolve/main/${file.path}`
    if (!candidates.includes(alt)) candidates.push(alt)
  }
  return candidates
}

async function fetchValidatedFile(
  spec: SmallModelSpec,
  file: SmallModelFile,
  url: string,
  reload: boolean,
): Promise<Response> {
  let lastError: unknown = null
  for (const candidate of downloadCandidates(spec, file, url)) {
    try {
      const response = await fetch(candidate, reload ? { cache: 'reload' } : undefined)
      if (!response.ok) throw new Error(`${file.path}: HTTP ${response.status}`)
      const len = response.headers.get('content-length')
      if (len && Number(len) !== file.bytes) {
        await response.body?.cancel().catch(() => {})
        throw new Error(`${file.path}: size header mismatch (${len} != ${file.bytes})`)
      }
      return response
    } catch (err) {
      lastError = err
    }
  }
  throw lastError ?? new Error(`${file.path}: download failed`)
}

async function downloadChunkedFile(
  spec: SmallModelSpec,
  file: SmallModelFile,
  url: string,
  plan: ChunkPlan,
  cache: Cache,
  onBytes: (bytes: number) => void,
): Promise<void> {
  const candidates = downloadCandidates(spec, file, url).filter(
    (candidate) => candidate !== url,
  )
  if (candidates.length === 0) candidates.push(url)
  for (let index = 0; index < plan.count; index++) {
    const start = index * plan.chunkBytes
    const expected = Math.min(plan.chunkBytes, file.bytes - start)
    const key = chunkCacheKey(url, index)
    const existing = await findCachedResponse(cache, key)
    if (existing && (await cachedResponseMatches(existing, expected))) continue
    if (existing) await cache.delete(key).catch(() => {})
    let saved = false
    let lastError: unknown = null
    for (let attempt = 0; attempt < 2 && !saved; attempt++) {
      for (const candidate of candidates) {
        try {
          const response = await fetch(candidate, {
            headers: { Range: `bytes=${start}-${start + expected - 1}` },
            cache: attempt > 0 ? 'reload' : 'default',
          })
          if (response.status !== 206) {
            await response.body?.cancel().catch(() => {})
            throw new Error(`${file.path}: range not supported (${response.status})`)
          }
          const buf = new Uint8Array(await response.arrayBuffer())
          if (buf.byteLength !== expected) {
            throw new Error(`${file.path}: chunk mismatch (${buf.byteLength} != ${expected})`)
          }
          await cache.put(
            key,
            new Response(buf, {
              status: 200,
              headers: {
                'content-length': String(expected),
                'content-type': 'application/octet-stream',
              },
            }),
          )
          onBytes(expected)
          saved = true
          break
        } catch (err) {
          lastError = err
        }
      }
    }
    if (!saved) {
      throw lastError instanceof Error ? lastError : new Error(`${file.path}: chunk ${index} failed`)
    }
  }
}

/** Download all files into Cache Storage after an explicit user action. */
export async function downloadSmallModel(
  spec: SmallModelSpec,
  callbacks?: SmallModelDownloadCallbacks,
): Promise<void> {
  const cache = await openModelCache()
  if (!cache) throw new Error('model cache unavailable')
  const total = spec.totalBytes
  let done = 0
  const missing: SmallModelFile[] = []
  for (const file of spec.files) {
    const state = await inspectCachedFile(cache, spec, file)
    if (state.complete) done += file.bytes
    else {
      done += state.bytes
      missing.push(file)
    }
  }
  callbacks?.onProgress?.(done, total)
  for (const file of missing) {
    const url = remoteModelUrl(spec, file.path)
    const plan = chunkPlanFor(spec, file.path)
    if (plan) {
      await downloadChunkedFile(spec, file, url, plan, cache, (bytes) => {
        done += bytes
        callbacks?.onProgress?.(done, total)
      })
      callbacks?.onProgress?.(done, total)
      continue
    }
    let finished = false
    let lastError: unknown = null
    for (let attempt = 0; attempt < 2 && !finished; attempt++) {
      try {
        const res = await fetchValidatedFile(spec, file, url, attempt > 0)
        if (attempt === 0) {
          // Streaming into Cache Storage is memory-light; supported by modern browsers.
          if (!res.body) throw new Error(`${file.path}: streaming response unavailable`)
          const [streamA, streamB] = res.body.tee()
          const copy = new Response(streamB, { status: res.status, headers: res.headers })
          const putPromise = cache.put(url, copy)
          const reader = streamA.getReader()
          let fileGot = 0
          for (;;) {
            const { done: streamDone, value } = await reader.read()
            if (streamDone) break
            fileGot += value.byteLength
            callbacks?.onProgress?.(done + fileGot, total)
          }
          await putPromise
          if (file.bytes && fileGot !== file.bytes) {
            throw new Error(`${file.path}: size mismatch (${fileGot} != ${file.bytes})`)
          }
          done += fileGot
        } else {
          // Fallback for browsers that reject streamed cache entries: read fully
          // then store a materialized response.
          const reader = res.body?.getReader()
          const chunks: Uint8Array[] = []
          let fileGot = 0
          if (reader) {
            for (;;) {
              const { done: streamDone, value } = await reader.read()
              if (streamDone) break
              chunks.push(value)
              fileGot += value.byteLength
              callbacks?.onProgress?.(done + fileGot, total)
            }
          } else {
            const buf = new Uint8Array(await res.arrayBuffer())
            chunks.push(buf)
            fileGot = buf.byteLength
          }
          if (file.bytes && fileGot !== file.bytes) {
            throw new Error(`${file.path}: size mismatch (${fileGot} != ${file.bytes})`)
          }
          const headers = new Headers(res.headers)
          headers.set('content-length', String(fileGot))
          const blob = new Blob(chunks as unknown as BlobPart[], {
            type: headers.get('content-type') || 'application/octet-stream',
          })
          await cache.put(url, new Response(blob, { status: 200, headers }))
          done += fileGot
        }
        callbacks?.onProgress?.(done, total)
        finished = true
      } catch (err) {
        lastError = err
        await cache.delete(url).catch(() => {})
        callbacks?.onProgress?.(done, total)
      }
    }
    if (!finished) throw lastError instanceof Error ? lastError : new Error(`${file.path}: download failed`)
  }
  callbacks?.onProgress?.(total, total)
}

export async function deleteSmallModel(spec: SmallModelSpec): Promise<void> {
  const cache = await openModelCache()
  if (!cache) return
  for (const file of spec.files) {
    const url = remoteModelUrl(spec, file.path)
    await cache.delete(url).catch(() => {})
    const plan = chunkPlanFor(spec, file.path)
    if (plan) {
      for (let index = 0; index < plan.count; index++) {
        await cache.delete(chunkCacheKey(url, index)).catch(() => {})
      }
    }
  }
}

function configureSmallModelEnv(): void {
  env.allowLocalModels = true
  env.localModelPath = new URL('./', window.location.href).href
  env.allowRemoteModels = false
  env.remoteHost = MODEL_HOST
  env.useBrowserCache = false
  env.useCustomCache = true
  env.customCache = {
    match: async (request: string | Request) => {
      const cache = await openModelCache()
      return cache
        ? findCachedResponse(cache, typeof request === 'string' ? request : request.url)
        : undefined
    },
    put: async (request: string | Request, response: Response) => {
      const cache = await openModelCache()
      if (cache) await cache.put(typeof request === 'string' ? request : request.url, response)
    },
  }
  env.useWasmCache = false
}

type TextGenerationPipe = ((
  input: string,
  options?: Record<string, unknown>,
) => Promise<Array<{ generated_text: string }>>) & {
  dispose?: () => Promise<unknown>
}

export interface OneOffCalcOutcome {
  output: string | null
  error?: 'not-cached' | 'timeout' | 'sandbox' | 'failed'
}

const LUA_FEW_SHOT = `-- Lua calculator. Print the final numeric answer.
-- Problem: 12 + 8
print(12 + 8)
-- Problem: 9 * 4
print(9 * 4)
-- Problem: (5 + 7) * 3
print((5 + 7) * 3)
-- Problem: 2 + 3 * 4
print(2 + 3 * 4)
-- Problem: `

function extractLuaStatement(generated: string): string {
  const cleaned = generated.replace(/```(?:lua)?/gi, '').replace(/```/g, '')
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const picked: string[] = []
  for (const line of lines) {
    if (line.startsWith('--')) {
      if (picked.length) break
      continue
    }
    if (/^(?:print\s*\(|local\s|for\s|while\s|if\s|return\s|[A-Za-z_]\w*\s*=)/.test(line)) {
      picked.push(line)
      if (/^print\s*\(/.test(line)) break
    }
    if (picked.length >= 6) break
  }
  let code = picked.join('\n').trim()
  if (!code) {
    const firstLine = lines.find((line) => !line.startsWith('--')) ?? ''
    code = firstLine
  }
  code = code.replace(/\*\*/g, '^').replace(/\r/g, '')
  // Balance a truncated closing parenthesis (common when max tokens cut a line).
  let balance = 0
  let inString: string | null = null
  for (let i = 0; i < code.length; i++) {
    const ch = code[i]
    if (inString) {
      if (ch === '\\') i++
      else if (ch === inString) inString = null
      continue
    }
    if (ch === '"' || ch === "'") inString = ch
    else if (ch === '(') balance++
    else if (ch === ')') balance--
  }
  if (balance > 0 && balance < 4) code += ')'.repeat(balance)
  return code.slice(0, 600).trim()
}

/**
 * Run a single constrained calculation turn: the small local code model writes
 * a short Lua program, the program executes in the one-shot Lua WASM sandbox,
 * and its printed result is returned as a fact. Both model and Lua engine are
 * disposed after the call; no user code is executed and no code is run outside
 * the sandbox (no os/io/debug/package/require/JS bridge, instruction cap,
 * output cap, timeout).
 */
export async function runOneOffCalculation(problem: string): Promise<OneOffCalcOutcome> {
  const status = await getSmallModelStatus(CALC_MODEL)
  if (!status.cached) return { output: null, error: 'not-cached' }
  configureSmallModelEnv()

  let disposed = false
  let loadedPipe: TextGenerationPipe | null = null
  const dispose = async () => {
    if (disposed) return
    disposed = true
    try {
      await loadedPipe?.dispose?.()
    } catch {
      // ignore dispose failures
    }
  }

  const runOn = async (device: 'webgpu' | 'wasm'): Promise<string> => {
    const pipe = (await pipeline(CALC_MODEL.task, CALC_MODEL.repo, {
      dtype: CALC_MODEL.dtype,
      device,
    })) as unknown as TextGenerationPipe
    loadedPipe = pipe
    const prompt = `${LUA_FEW_SHOT}${problem.trim()}\n`
    const out = await pipe(prompt, {
      max_new_tokens: CALC_MODEL.maxNewTokens,
      do_sample: false,
      repetition_penalty: 1.05,
    })
    const full = out?.[0]?.generated_text ?? ''
    const generated = full.startsWith(prompt) ? full.slice(prompt.length) : full
    return extractLuaStatement(generated)
  }
  const work = (async () => {
    const gpuAvailable = typeof navigator !== 'undefined' && 'gpu' in navigator
    if (gpuAvailable) {
      try {
        return await runOn('webgpu')
      } catch (err) {
        console.warn('small calculation model webgpu failed, falling back to wasm', err)
        await dispose()
        disposed = false
        loadedPipe = null
      }
    }
    return runOn('wasm')
  })()

  let timer: number | null = null
  try {
    const result = await Promise.race([
      work.then((code) => ({ kind: 'ok' as const, code })),
      new Promise<{ kind: 'timeout' }>((resolve) => {
        timer = window.setTimeout(() => resolve({ kind: 'timeout' }), CALC_MODEL.timeoutMs)
      }),
    ])
    if (result.kind === 'timeout') {
      void work.then(() => dispose()).catch(() => dispose())
      return { output: null, error: 'timeout' }
    }
    const lua = await runLuaSandbox(result.code)
    if (!lua.output) return { output: null, error: 'sandbox' }
    return { output: lua.output }
  } catch (err) {
    console.warn('small calculation model failed', err)
    return { output: null, error: 'failed' }
  } finally {
    if (timer !== null) window.clearTimeout(timer)
    void dispose()
  }
}

export function buildSmallCalcFact(output: string): string {
  return `小型本地计算模型生成 Lua 代码并在本地 Lua 沙箱中单次运行得到的候选结果（请用自然语言说明，不要提到提示词）：${output}`
}
