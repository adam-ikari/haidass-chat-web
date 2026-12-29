import { LANG } from './config'

export interface IdentitySettings {
  ai: string
  user: string
}

const AI_KEY = `hd-identity-${LANG}`
const USER_KEY = `hd-user-${LANG}`
const MAX_AI_CHARS = 120
const MAX_USER_CHARS = 40

function clean(value: string, max: number): string {
  return value.replace(/[\r\n]+/g, ' ').trim().slice(0, max)
}

export function loadIdentity(): IdentitySettings {
  try {
    return {
      ai: clean(localStorage.getItem(AI_KEY) ?? '', MAX_AI_CHARS),
      user: clean(localStorage.getItem(USER_KEY) ?? '', MAX_USER_CHARS),
    }
  } catch {
    return { ai: '', user: '' }
  }
}

const IDENTITY_EVENT = 'hd-identity-changed'

export function saveIdentity(settings: IdentitySettings): IdentitySettings {
  const next = {
    ai: clean(settings.ai, MAX_AI_CHARS),
    user: clean(settings.user, MAX_USER_CHARS),
  }
  try {
    if (next.ai) localStorage.setItem(AI_KEY, next.ai)
    else localStorage.removeItem(AI_KEY)
    if (next.user) localStorage.setItem(USER_KEY, next.user)
    else localStorage.removeItem(USER_KEY)
  } catch {
    // storage disabled
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(IDENTITY_EVENT))
  return next
}

export function onIdentityChange(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(IDENTITY_EVENT, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(IDENTITY_EVENT, listener)
    window.removeEventListener('storage', listener)
  }
}

/** Build the hidden instruction turn that gives the assistant an identity. */
export function buildIdentityBlock(settings: IdentitySettings): string {
  const { ai, user } = settings
  if (!ai && !user) return ''
  if (LANG === 'zh') {
    const parts: string[] = []
    if (ai) parts.push(`你是${ai}。请始终以这个身份和口吻说话。`)
    if (user) parts.push(`请称呼对方为“${user}”。`)
    return `（${parts.join('')}）\n`
  }
  const parts: string[] = []
  if (ai) parts.push(`You are ${ai}. Always speak in this character.`)
  if (user) parts.push(`Call the other person "${user}".`)
  return `(${parts.join(' ')})\n`
}
