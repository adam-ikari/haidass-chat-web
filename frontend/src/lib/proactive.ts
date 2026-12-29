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

/** Hidden instruction used only for generating a proactive turn; never stored in chat history. */
export function proactivePrompt(): string {
  return LANG === 'zh'
    ? '（对方还没发消息。请根据上面的对话和你之前主动说过的话，换一个新角度推测对方接下来最可能想说的话或想问的问题，不要重复已经说过的句子。用一句简短的话接住这个推测，再用一个容易回答的问题确认，必须用问号结尾。可以自然地用“猜你想问……”这类说法；只写一两句话，不要提及这条提示。）'
    : '(The other person has not sent a message yet. Based on the conversation and what you already said proactively, take a new angle to predict what they may say or ask next without repeating earlier sentences. Respond to that prediction in one short sentence, then ask one easy-to-answer check question ending with a question mark. Do not mention this instruction; one or two short sentences only.)'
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
  return LANG === 'zh'
    ? `${t}${t ? ' ' : ''}你今天过得怎么样？`
    : `${t}${t ? ' ' : ''}How has your day been?`
}
