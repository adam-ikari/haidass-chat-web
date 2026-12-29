import { LANG, MODEL_KEY } from './config'

export type ProactiveFrequency = 'high' | 'medium' | 'low'
export type NotificationPermissionState = NotificationPermission | 'unsupported'

/** Silence before the model starts a conversation, and minimum gap between proactive turns. */
export const PROACTIVE_FREQ_MS: Record<ProactiveFrequency, number> = {
  high: 30_000,
  medium: 120_000,
  low: 600_000,
}

const NOTIFY_KEY = `hd-notify-${MODEL_KEY}`
const PROACTIVE_KEY = `hd-proactive-${LANG}`
const FREQ_KEY = `hd-proactive-freq-${LANG}`

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeFlag(key: string, enabled: boolean): void {
  try {
    localStorage.setItem(key, enabled ? '1' : '0')
  } catch {
    // storage disabled
  }
}

export function loadNotifyEnabled(): boolean {
  return readFlag(NOTIFY_KEY)
}

export function saveNotifyEnabled(enabled: boolean): void {
  writeFlag(NOTIFY_KEY, enabled)
}

export function loadProactiveEnabled(): boolean {
  return readFlag(PROACTIVE_KEY)
}

export function saveProactiveEnabled(enabled: boolean): void {
  writeFlag(PROACTIVE_KEY, enabled)
}

export function loadProactiveFrequency(): ProactiveFrequency {
  try {
    const raw = localStorage.getItem(FREQ_KEY)
    if (raw === 'high' || raw === 'medium' || raw === 'low') return raw
  } catch {
    // ignore
  }
  return 'medium'
}

export function saveProactiveFrequency(frequency: ProactiveFrequency): void {
  try {
    localStorage.setItem(FREQ_KEY, frequency)
  } catch {
    // ignore
  }
}

export function notificationSupport(): NotificationPermissionState {
  if (typeof Notification === 'undefined' || !window.isSecureContext) return 'unsupported'
  return Notification.permission
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof Notification === 'undefined' || !window.isSecureContext) return 'unsupported'
  if (Notification.permission !== 'default') return Notification.permission
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

export async function showBrowserNotification(title: string, body: string): Promise<void> {
  if (notificationSupport() !== 'granted') return
  const options: NotificationOptions = {
    body: body.length > 140 ? `${body.slice(0, 139)}…` : body,
    icon: new URL('./icons/icon-192.png', document.baseURI).href,
    tag: 'haidass-chat',
  }
  try {
    const notification = new Notification(title, options)
    notification.onclick = () => {
      window.focus()
      notification.close()
    }
    return
  } catch {
    // Android Chrome only allows notifications through the service worker.
  }
  try {
    const registration = await navigator.serviceWorker?.getRegistration?.()
    if (registration) await registration.showNotification(title, options)
  } catch {
    // notification unavailable
  }
}

const EMOJI_RE = /\p{Extended_Pictographic}/gu

/** Compare thoughts without punctuation, symbols, whitespace or emoji. */
export function isDuplicateThought(text: string, previous: string[]): boolean {
  const normalize = (value: string) =>
    value.replace(EMOJI_RE, '').replace(/[\s\p{P}\p{S}]/gu, '')
  const current = normalize(text)
  if (current.length < 4) return false
  return previous.some((item) => normalize(item) === current)
}

/** Guarantee a proactive turn actually asks the other person something. */
export function ensureQuestion(text: string): string {
  const t = text.trim()
  if (/[?？]/.test(t)) return t
  const zh = ['你今天过得怎么样？', '你那边现在怎么样？', '最近有什么新鲜事吗？', '今天还顺利吗？']
  const en = ['How has your day been?', 'What is going on with you right now?', 'Anything new lately?', 'How is your day going?']
  const options = LANG === 'zh' ? zh : en
  const seed = [...t].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)
  const fallback = options[seed % options.length]
  return `${t}${t ? ' ' : ''}${fallback}`
}
