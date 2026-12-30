import { MODEL_KEY } from './config'

export type ThoughtTraceKind =
  | 'duplex'
  | 'fast'
  | 'slow'
  | 'jev'
  | 'thought'
  | 'verify'
  | 'mind'

export type ThoughtTraceStatus = 'running' | 'done' | 'skipped' | 'error'

export interface ThoughtTraceEntry {
  id: string
  kind: ThoughtTraceKind
  label: string
  text: string
  meta?: string
  parallel?: boolean
  durationMs?: number
  status?: ThoughtTraceStatus
}

const STORAGE_KEY = `hd-thought-trace-${MODEL_KEY}`
const LEGACY_STORAGE_KEY = `hd-debug-trace-${MODEL_KEY}`
const MIND_STORAGE_KEY = `hd-mind-trace-${MODEL_KEY}`
const MAX_MIND_TRACE = 80

let sequence = 0

export function makeThoughtTraceEntry(
  kind: ThoughtTraceKind,
  label: string,
  text: string,
  meta?: string,
  extra?: Pick<ThoughtTraceEntry, 'parallel' | 'durationMs' | 'status'>,
): ThoughtTraceEntry {
  sequence += 1
  return {
    id: `trace-${Date.now()}-${sequence}`,
    kind,
    label,
    text,
    meta,
    ...extra,
  }
}

function parseEntries(value: unknown): ThoughtTraceEntry[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is ThoughtTraceEntry =>
      !!item &&
      typeof item === 'object' &&
      typeof (item as ThoughtTraceEntry).id === 'string' &&
      typeof (item as ThoughtTraceEntry).kind === 'string' &&
      typeof (item as ThoughtTraceEntry).label === 'string' &&
      typeof (item as ThoughtTraceEntry).text === 'string',
  )
}

export function loadThoughtTraceMap(): Record<string, ThoughtTraceEntry[]> {
  try {
    let raw = localStorage.getItem(STORAGE_KEY)
    let legacy = false
    if (!raw) {
      raw = localStorage.getItem(LEGACY_STORAGE_KEY)
      legacy = !!raw
    }
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, ThoughtTraceEntry[]> = {}
    for (const [messageId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!messageId || !Array.isArray(value)) continue
      const entries = parseEntries(value)
      if (entries.length > 0) result[messageId] = entries
    }
    if (legacy) {
      try {
        localStorage.setItem(STORAGE_KEY, raw)
        localStorage.removeItem(LEGACY_STORAGE_KEY)
      } catch {
        // storage disabled; still return the migrated map
      }
    }
    return result
  } catch {
    return {}
  }
}

export function saveThoughtTrace(
  messageId: string,
  entries: ThoughtTraceEntry[],
  baseMap: Record<string, ThoughtTraceEntry[]> = {},
): Record<string, ThoughtTraceEntry[]> {
  // Keep entries already held in memory even when storage is disabled or
  // full, so a failed write cannot drop earlier turns on the next save.
  const map = { ...loadThoughtTraceMap(), ...baseMap }
  if (!messageId || entries.length === 0) return map
  map[messageId] = entries
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // storage disabled; map still updates in store
  }
  return map
}

export function clearThoughtTrace(): Record<string, ThoughtTraceEntry[]> {
  try {
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem(LEGACY_STORAGE_KEY)
  } catch {
    // storage disabled
  }
  return {}
}

export function loadMindTrace(): ThoughtTraceEntry[] {
  try {
    const raw = localStorage.getItem(MIND_STORAGE_KEY)
    if (!raw) return []
    return parseEntries(JSON.parse(raw))
  } catch {
    return []
  }
}

export function appendMindTrace(
  entry: ThoughtTraceEntry,
  current: ThoughtTraceEntry[] = [],
): ThoughtTraceEntry[] {
  const next = [...current, entry].slice(-MAX_MIND_TRACE)
  try {
    localStorage.setItem(MIND_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // storage disabled; keep the in-memory timeline
  }
  return next
}

export function clearMindTrace(): ThoughtTraceEntry[] {
  try {
    localStorage.removeItem(MIND_STORAGE_KEY)
  } catch {
    // storage disabled
  }
  return []
}
