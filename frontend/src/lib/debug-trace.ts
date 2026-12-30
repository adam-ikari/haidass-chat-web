import { MODEL_KEY } from './config'

export type DebugTraceKind = 'jev' | 'thought' | 'verify' | 'mind'

export interface DebugTraceEntry {
  id: string
  kind: DebugTraceKind
  label: string
  text: string
  meta?: string
}

const STORAGE_KEY = `hd-debug-trace-${MODEL_KEY}`
const MIND_STORAGE_KEY = `hd-mind-trace-${MODEL_KEY}`
const MAX_MIND_TRACE = 80

export type MindTraceEntry = DebugTraceEntry

let sequence = 0

export function makeTraceEntry(
  kind: DebugTraceKind,
  label: string,
  text: string,
  meta?: string,
): DebugTraceEntry {
  sequence += 1
  return {
    id: `trace-${Date.now()}-${sequence}`,
    kind,
    label,
    text,
    meta,
  }
}

function parseEntries(value: unknown): DebugTraceEntry[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is DebugTraceEntry =>
      !!item &&
      typeof item === 'object' &&
      typeof (item as DebugTraceEntry).id === 'string' &&
      typeof (item as DebugTraceEntry).kind === 'string' &&
      typeof (item as DebugTraceEntry).label === 'string' &&
      typeof (item as DebugTraceEntry).text === 'string',
  )
}

export function loadDebugTraceMap(): Record<string, DebugTraceEntry[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, DebugTraceEntry[]> = {}
    for (const [messageId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!messageId || !Array.isArray(value)) continue
      const entries = parseEntries(value)
      if (entries.length > 0) result[messageId] = entries
    }
    return result
  } catch {
    return {}
  }
}

export function saveDebugTrace(
  messageId: string,
  entries: DebugTraceEntry[],
  baseMap: Record<string, DebugTraceEntry[]> = {},
): Record<string, DebugTraceEntry[]> {
  // Keep entries already held in memory even when storage is disabled or
  // full, so a failed write cannot drop earlier turns on the next save.
  const map = { ...loadDebugTraceMap(), ...baseMap }
  if (!messageId || entries.length === 0) return map
  map[messageId] = entries
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // storage disabled; map still updates in store
  }
  return map
}
export function clearDebugTrace(): Record<string, DebugTraceEntry[]> {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // storage disabled
  }
  return {}
}
export function loadMindTrace(): DebugTraceEntry[] {
  try {
    const raw = localStorage.getItem(MIND_STORAGE_KEY)
    if (!raw) return []
    return parseEntries(JSON.parse(raw))
  } catch {
    return []
  }
}

export function appendMindTrace(
  entry: DebugTraceEntry,
  current: DebugTraceEntry[] = [],
): DebugTraceEntry[] {
  const next = [...current, entry].slice(-MAX_MIND_TRACE)
  try {
    localStorage.setItem(MIND_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // storage disabled; keep the in-memory timeline
  }
  return next
}

export function clearMindTrace(): DebugTraceEntry[] {
  try {
    localStorage.removeItem(MIND_STORAGE_KEY)
  } catch {
    // storage disabled
  }
  return []
}
