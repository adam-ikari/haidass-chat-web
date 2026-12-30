import { deleteSmallModel, getSmallModelStatus, type SmallModelStatus } from './small-model'
import { STORY_MODEL } from './story-spec'

export { STORY_MODEL }

export function getStoryModelStatus(): Promise<SmallModelStatus> {
  return getSmallModelStatus(STORY_MODEL)
}

export async function isStoryModelCached(): Promise<boolean> {
  return (await getStoryModelStatus()).cached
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
  finished: boolean
}

interface PendingJob {
  onToken?: (cumulative: string) => void
  shouldStop?: () => boolean
  resolve: (result: StoryPartResult) => void
  reject: (err: Error) => void
  timer: number
}

let worker: Worker | null = null
let nextJobId = 1
const jobs = new Map<number, PendingJob>()

function terminateWorker(): void {
  if (!worker) return
  worker.terminate()
  worker = null
  for (const [id, job] of jobs) {
    window.clearInterval(job.timer)
    jobs.delete(id)
    job.reject(new Error('story worker stopped'))
  }
}

function ensureWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./story-worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (event: MessageEvent) => {
    const msg = event.data as
      | { type: 'token'; id: number; cumulative: string; tokens: number }
      | { type: 'done'; id: number; text: string; tokens: number; finished: boolean }
      | { type: 'error'; id: number; message: string }
    if (!msg || typeof msg !== 'object' || !('id' in msg)) return
    const job = jobs.get(msg.id)
    if (!job) return
    if (job.shouldStop?.()) {
      window.clearInterval(job.timer)
      jobs.delete(msg.id)
      terminateWorker()
      job.reject(new Error('story generation stopped'))
      return
    }
    if (msg.type === 'token') {
      job.onToken?.(msg.cumulative)
    } else if (msg.type === 'done') {
      window.clearInterval(job.timer)
      jobs.delete(msg.id)
      job.resolve({ text: msg.text, tokens: msg.tokens, finished: msg.finished })
    } else if (msg.type === 'error') {
      window.clearInterval(job.timer)
      jobs.delete(msg.id)
      job.reject(new Error(msg.message))
    }
  }
  w.onerror = (event) => {
    const err = new Error(event.message || 'story worker failed')
    for (const [id, job] of jobs) {
      window.clearInterval(job.timer)
      jobs.delete(id)
      job.reject(err)
    }
    terminateWorker()
  }
  worker = w
  return w
}

export async function disposeStoryModel(): Promise<void> {
  terminateWorker()
}

export async function deleteStoryModel(): Promise<void> {
  terminateWorker()
  await deleteSmallModel(STORY_MODEL)
}

/** Generate one streamed part of a story in a Web Worker so UI/audio stay responsive. */
export function generateStoryPart(opts: StoryPartOptions): Promise<StoryPartResult> {
  if (opts.shouldStop?.()) return Promise.resolve({ text: '', tokens: 0, finished: false })
  const w = ensureWorker()
  const id = nextJobId++
  const rootUrl = new URL('./', window.location.href).href
  return new Promise<StoryPartResult>((resolve, reject) => {
    const timer = window.setInterval(() => {
      if (!opts.shouldStop?.()) return
      const job = jobs.get(id)
      if (!job) return
      window.clearInterval(job.timer)
      jobs.delete(id)
      terminateWorker()
      reject(new Error('story generation stopped'))
    }, 100)
    jobs.set(id, {
      onToken: opts.onToken,
      shouldStop: opts.shouldStop,
      resolve,
      reject,
      timer,
    })
    w.postMessage({
      type: 'generate',
      id,
      rootUrl,
      prompt: opts.prompt,
      maxNewTokens: opts.maxNewTokens ?? STORY_MODEL.maxNewTokens,
      temperature: opts.temperature ?? 0.8,
      topP: opts.topP ?? 0.95,
      repetitionPenalty: opts.repetitionPenalty ?? 1.12,
    })
  })
}
