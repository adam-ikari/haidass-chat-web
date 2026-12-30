import { MODEL_KEY } from './config'

export type DebugTraceKind = 'jev' | 'thought' | 'verify'

export interface DebugTraceEntry {
  id: string
  kind: DebugTraceKind
  label: string
  text: string
  meta?: string
}

const STORAGE_KEY = `hd-debug-trace-${MODEL_KEY}`
const MAX_MESSAGES = 100
const MAX_ENTRIES = 24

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
    text: text.slice(0, 1200),
    meta: meta ? meta.slice(0, 1200) : undefined,
  }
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
      const entries = value
        .filter(
          (item): item is DebugTraceEntry =>
            !!item &&
            typeof item === 'object' &&
            typeof (item as DebugTraceEntry).id === 'string' &&
            typeof (item as DebugTraceEntry).kind === 'string' &&
            typeof (item as DebugTraceEntry).label === 'string' &&
            typeof (item as DebugTraceEntry).text === 'string',
        )
        .slice(-MAX_ENTRIES)
      if (entries.length > 0) result[messageId] = entries
    }
    return Object.fromEntries(Object.entries(result).slice(-MAX_MESSAGES))
  } catch {
    return {}
  }
}

export function saveDebugTrace(
  messageId: string,
  entries: DebugTraceEntry[],
): Record<string, DebugTraceEntry[]> {
  const map = loadDebugTraceMap()
  if (!messageId || entries.length === 0) return map
  map[messageId] = entries.slice(-MAX_ENTRIES)
  const trimmed = Object.fromEntries(Object.entries(map).slice(-MAX_MESSAGES))
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed))
  } catch {
    // storage disabled; map still updates in store
  }
  return trimmed
}

export function clearDebugTraces(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}
