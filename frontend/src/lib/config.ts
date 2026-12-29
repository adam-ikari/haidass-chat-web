export type ModelKey = 'en' | 'zh'
export type Lang = 'en' | 'zh'

export const V = 36864
export const IM_START = 36800
export const IM_END = 36801
export const STOP_IDS = new Set([0, IM_END])
export const CACHE_NAME = 'haidass-model-v1'

export function detectModelKey(): ModelKey {
  if (typeof window !== 'undefined') {
    const q = new URLSearchParams(window.location.search).get('model')
    if (q === 'en' || q === 'zh') return q
    const lang = (navigator.language || '').toLowerCase()
    return lang.startsWith('zh') ? 'zh' : 'en'
  }
  return 'en'
}

export const MODEL_KEY: ModelKey = detectModelKey()
export const LANG: Lang = MODEL_KEY
export const MODEL_BASE = MODEL_KEY === 'zh' ? 'model-zh/' : 'model/'
export const EMBED_BASE = MODEL_KEY === 'zh' ? 'model-embed-zh/' : 'model-embed-en/'
export const EMBED_APPROX_MB = MODEL_KEY === 'zh' ? 103 : 111
export const APPROX_MODEL_MB = 151 + EMBED_APPROX_MB

export interface Manifest {
  key: string
  name: string
  repo: string
  language: string
  description: string
  placeholder: string
  defaults: {
    temperature: number
    topP: number
    maxNew: number
    repPenalty: number
  }
  examples: string[]
  quantization: string
  layoutVersion: number
  weightsBytes: number
  weightsId: string
  maxSeq: number
}

export interface Settings {
  temperature: number
  topP: number
  maxNew: number
  repPenalty: number
  debugShowInner: boolean
}

export function defaultSettings(manifest?: Manifest | null): Settings {
  const d = manifest?.defaults
  return {
    temperature: d?.temperature ?? (MODEL_KEY === 'zh' ? 0.3 : 0.4),
    topP: d?.topP ?? 0.9,
    maxNew: d?.maxNew ?? 512,
    repPenalty: d?.repPenalty ?? 1.05,
    debugShowInner: false,
  }
}

export function clampSettings(s: Partial<Settings>, fallback: Settings): Settings {
  const n = (v: unknown, def: number, min: number, max: number) => {
    const x = typeof v === 'number' ? v : Number(v)
    if (!Number.isFinite(x)) return def
    return Math.min(max, Math.max(min, x))
  }
  return {
    temperature: n(s.temperature, fallback.temperature, 0, 2),
    topP: n(s.topP, fallback.topP, 0.05, 1),
    maxNew: Math.round(n(s.maxNew, fallback.maxNew, 8, 1024)),
    repPenalty: n(s.repPenalty, fallback.repPenalty, 1, 2),
    debugShowInner:
      typeof s.debugShowInner === 'boolean' ? s.debugShowInner : fallback.debugShowInner,
  }
}

export function settingsStorageKey(): string {
  return `hd-settings-${MODEL_KEY}`
}

export function loadSavedSettings(): Partial<Settings> | null {
  try {
    const raw = localStorage.getItem(settingsStorageKey())
    return raw ? (JSON.parse(raw) as Partial<Settings>) : null
  } catch {
    return null
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(settingsStorageKey(), JSON.stringify(s))
  } catch {
    // private mode / storage disabled: settings remain in memory
  }
}

export interface StoredMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  attachments?: { id: string; name: string; type: string; size: number; createdAt?: number }[]
}

function messagesStorageKey(): string {
  return `hd-messages-${MODEL_KEY}`
}

export function loadSavedMessages(): StoredMessage[] {
  try {
    const raw = localStorage.getItem(messagesStorageKey())
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (m): m is StoredMessage =>
          !!m &&
          typeof m === 'object' &&
          typeof (m as StoredMessage).id === 'string' &&
          ((m as StoredMessage).role === 'user' || (m as StoredMessage).role === 'assistant') &&
          typeof (m as StoredMessage).content === 'string',
      )
      .map((m) => {
        const raw = m as unknown as { attachments?: unknown }
        if (!Array.isArray(raw.attachments)) return { ...m, attachments: undefined }
        const attachments = raw.attachments
          .filter(
            (a): a is { id: string; name: string; type: string; size: number; createdAt?: number } =>
              !!a &&
              typeof a === 'object' &&
              typeof (a as { id?: unknown }).id === 'string' &&
              typeof (a as { name?: unknown }).name === 'string' &&
              typeof (a as { type?: unknown }).type === 'string' &&
              typeof (a as { size?: unknown }).size === 'number',
          )
          .slice(0, 4)
        return { ...m, attachments: attachments.length ? attachments : undefined }
      })
      .slice(-100)
  } catch {
    return []
  }
}

export function saveMessages(messages: StoredMessage[]): void {
  try {
    localStorage.setItem(messagesStorageKey(), JSON.stringify(messages.slice(-100)))
  } catch {
    // storage full or disabled: keep history in memory
  }
}
