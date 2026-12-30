export interface StreamMetric {
  turnId: string
  lane: 'chat' | 'stage'
  firstTokenMs: number | null
  totalMs: number
  cancelAckMs: number | null
  queueWaitMs: number
  concurrent: boolean
  heapMB: number | null
  droppedTokens: number
  reusedTokens: number
}

const MAX_METRICS = 100

interface MetricsState {
  recent: StreamMetric[]
  droppedTokens: number
  active: Map<
    string,
    { startedAt: number; firstTokenAt: number | null; queueWaitMs: number; reusedTokens: number }
  >
}

const state: MetricsState = {
  recent: [],
  droppedTokens: 0,
  active: new Map(),
}

let inFlight = 0

export function markRequestQueued(id: string, queuedAt: number, startedAt: number): void {
  state.active.set(id, {
    startedAt,
    firstTokenAt: null,
    queueWaitMs: Math.max(0, startedAt - queuedAt),
    reusedTokens: 0,
  })
}

export function markRequestStarted(id: string, queuedAt: number, reusedTokens = 0): void {
  const entry = state.active.get(id)
  if (entry) {
    entry.queueWaitMs = Math.max(0, performance.now() - queuedAt)
    entry.reusedTokens = reusedTokens
  }
}

export function markFirstToken(id: string, at = performance.now()): void {
  const entry = state.active.get(id)
  if (entry && entry.firstTokenAt === null) entry.firstTokenAt = at
}

export function recordDroppedToken(_id: string, count = 1): void {
  state.droppedTokens += count
}

export function finishStreamMetric(args: {
  id: string
  lane: 'chat' | 'stage'
  cancelAckMs?: number | null
  concurrent?: boolean
}): StreamMetric {
  const now = performance.now()
  const entry = state.active.get(args.id)
  state.active.delete(args.id)
  if (inFlight > 0) inFlight -= 1
  const perf = performance as Performance & {
    memory?: { usedJSHeapSize: number }
  }
  const metric: StreamMetric = {
    turnId: args.id,
    lane: args.lane,
    firstTokenMs: entry?.firstTokenAt != null ? Math.max(0, entry.firstTokenAt - entry.startedAt) : null,
    totalMs: entry ? Math.max(0, now - entry.startedAt) : 0,
    cancelAckMs: args.cancelAckMs ?? null,
    queueWaitMs: entry?.queueWaitMs ?? 0,
    concurrent: args.concurrent ?? inFlight > 0,
    heapMB: perf.memory ? perf.memory.usedJSHeapSize / (1024 * 1024) : null,
    droppedTokens: state.droppedTokens,
    reusedTokens: entry?.reusedTokens ?? 0,
  }
  state.recent.push(metric)
  if (state.recent.length > MAX_METRICS) state.recent.shift()
  return metric
}

export function beginInflight(): void {
  inFlight += 1
}

export function getStreamMetrics(): { recent: StreamMetric[]; droppedTokens: number } {
  return { recent: [...state.recent], droppedTokens: state.droppedTokens }
}

declare global {
  interface Window {
    __smallTalkMetrics?: () => { recent: StreamMetric[]; droppedTokens: number }
  }
}

if (typeof window !== 'undefined') {
  window.__smallTalkMetrics = getStreamMetrics
}
