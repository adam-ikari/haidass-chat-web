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

export function loadDebugTraceMap(): Record<string, DebugTraceEntry[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, DebugTraceEntry[]> = {}
    for (const [messageId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!messageId || !Array.isArray(value)) continue
      const entries = value.filter(
        (item): item is DebugTraceEntry =>
          !!item &&
          typeof item === 'object' &&
          typeof (item as DebugTraceEntry).id === 'string' &&
          typeof (item as DebugTraceEntry).kind === 'string' &&
          typeof (item as DebugTraceEntry).label === 'string' &&
          typeof (item as DebugTraceEntry).text === 'string',
      )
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
