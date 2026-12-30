import { MODEL_KEY } from './config'
import { PROMPTS, renderStoryReplyPrompt } from './prompt-config'

export type TurnIntent =
  | 'greeting'
  | 'question'
  | 'negative'
  | 'positive'
  | 'correction'
  | 'identity_probe'
  | 'farewell'
  | 'request'
  | 'share'
  | 'other'

export interface ConversationState {
  topic: string
  intent: TurnIntent
  turn: number
  lastUser: string
  lastAssistant: string
  innerThought: string
  innerThoughts: string[]
  pendingThoughts: string[]
  prediction: string
  predictionReply: string
  backgroundThought: string
  updatedAt: number
}

const STORAGE_KEY = `hd-convo-${MODEL_KEY}`
const INNER_MAP_KEY = `hd-inner-${MODEL_KEY}`
const MAX_PENDING = 5
const MAX_INNER = 5
const MAX_INNER_MAP = 100

function emptyState(): ConversationState {
  return {
    topic: '',
    intent: 'other',
    turn: 0,
    lastUser: '',
    lastAssistant: '',
    innerThought: '',
    innerThoughts: [],
    pendingThoughts: [],
    prediction: '',
    predictionReply: '',
    backgroundThought: '',
    updatedAt: Date.now(),
  }
}

function clip(value: string, max: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
}

function clipList(value: unknown, max: number, count: number): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((x): x is string => typeof x === 'string')
    .map((x) => clip(x, max))
    .filter(Boolean)
    .slice(-count)
}

export function loadConversationState(): ConversationState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyState()
    const parsed = JSON.parse(raw) as Partial<ConversationState>
    const intents: TurnIntent[] = [
      'greeting',
      'question',
      'negative',
      'positive',
      'correction',
      'identity_probe',
      'farewell',
      'request',
      'share',
      'other',
    ]
    return {
      topic: typeof parsed.topic === 'string' ? clip(parsed.topic, 40) : '',
      intent: intents.includes(parsed.intent as TurnIntent)
        ? (parsed.intent as TurnIntent)
        : 'other',
      turn: typeof parsed.turn === 'number' ? Math.max(0, Math.floor(parsed.turn)) : 0,
      lastUser: typeof parsed.lastUser === 'string' ? clip(parsed.lastUser, 160) : '',
      lastAssistant:
        typeof parsed.lastAssistant === 'string' ? clip(parsed.lastAssistant, 160) : '',
      innerThought: typeof parsed.innerThought === 'string' ? clip(parsed.innerThought, 240) : '',
      innerThoughts: clipList(parsed.innerThoughts, 240, MAX_INNER),
      pendingThoughts: clipList(parsed.pendingThoughts, 120, MAX_PENDING),
      prediction: typeof parsed.prediction === 'string' ? clip(parsed.prediction, 160) : '',
      predictionReply:
        typeof parsed.predictionReply === 'string' ? clip(parsed.predictionReply, 240) : '',
      backgroundThought:
        typeof parsed.backgroundThought === 'string' ? clip(parsed.backgroundThought, 240) : '',
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    }
  } catch {
    return emptyState()
  }
}

function saveConversationState(state: ConversationState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // storage disabled: state stays in memory for this turn
  }
}

export function resetConversationState(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}

export function clearConversationThoughts(): void {
  const state = loadConversationState()
  saveConversationState({
    ...state,
    innerThought: '',
    innerThoughts: [],
    pendingThoughts: [],
    prediction: '',
    predictionReply: '',
    backgroundThought: '',
    updatedAt: Date.now(),
  })
}

export function clearInnerActivity(): void {
  try {
    localStorage.removeItem(INNER_MAP_KEY)
  } catch {
    // ignore
  }
}

/** Debug-only timeline map: assistant message id -> private inner activity. */
export function loadInnerActivityMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(INNER_MAP_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const entries = Object.entries(parsed as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].length > 0,
    )
    return Object.fromEntries(entries.slice(-MAX_INNER_MAP))
  } catch {
    return {}
  }
}

export function saveInnerActivity(messageId: string, thought: string): void {
  const clean = clip(thought, 240)
  if (!messageId || !clean) return
  try {
    const map = loadInnerActivityMap()
    map[messageId] = clean
    const trimmed = Object.fromEntries(Object.entries(map).slice(-MAX_INNER_MAP))
    localStorage.setItem(INNER_MAP_KEY, JSON.stringify(trimmed))
  } catch {
    // debug metadata unavailable; current-session map still updates in store
  }
}

function guessTopic(text: string): string {
  const cleaned = text
    .replace(
      /^(你好|嗨|hi|hello|在吗|早上好|下午好|晚上好|今天|我|最近|其实|就是|那个|嗯|啊|哦)[，,。.!！?？\s]*/i,
      '',
    )
    .replace(/[。.!！?？~～\s]+$/g, '')
    .trim()
  const firstClause = cleaned.split(/[，,。.!！?？；;\n]/)[0]?.trim() ?? ''
  return clip(firstClause || cleaned, 20)
}

export function classifyUserTurn(text: string): TurnIntent {
  const t = text.trim()
  if (!t) return 'other'
  if (
    /(你是|你是不是|你该不会|are you)\s*(ai|人工智能|机器人|程序|真人|人类|bot)|你是真人吗|你是机器人吗|你是程序吗/i.test(
      t,
    )
  ) {
    return 'identity_probe'
  }
  if (/(你理解错|理解错了|搞错了|不是那个意思|我说的是|我没说|不要曲解|听错了)/.test(t)) {
    return 'correction'
  }
  if (/^(你好|嗨|hi|hello|在吗|早上好|下午好|晚上好|早|哈喽)[!！。.?？\s]*$/i.test(t)) {
    return 'greeting'
  }
  if (
    /(再见|拜拜|先这样|下次聊|晚安|bye|goodbye|good night|talk later|see you)/i.test(t) &&
    t.length <= 24
  ) {
    return 'farewell'
  }
  if (/(帮我|替我|写一|写个|告诉我|解释|翻译|总结|列一下|算一下|计算|查一下|给我讲讲)/.test(t)) {
    return 'request'
  }
  if (/[?？]|吗[？?。!\s]*$|怎么|为什么|什么|哪里|哪个|谁|多少|如何|能不能|可不可以|是不是/i.test(t)) {
    return 'question'
  }
  if (
    /(累|烦|难过|伤心|焦虑|压力|崩溃|生气|委屈|失眠|不想|纠结|郁闷|糟糕|难受|孤独|害怕|担心|tired|sad|anxious|stressed|upset|angry|worried)/i.test(
      t,
    )
  ) {
    return 'negative'
  }
  if (
    /(开心|高兴|顺利|一路绿灯|早到|惊喜|太棒|成功|拿到|通过|中奖|好运|舒坦|轻松|happy|great|excited|glad|lucky|awesome)/i.test(
      t,
    )
  ) {
    return 'positive'
  }
  if (/(今天|刚才|刚刚|最近|昨天|我|today|yesterday|lately|recently)/i.test(t) || t.length >= 12) {
    return 'share'
  }
  return 'other'
}

export function observeUserTurn(text: string): ConversationState {
  const state = loadConversationState()
  const intent = classifyUserTurn(text)
  const topic = guessTopic(text) || state.topic
  const next: ConversationState = {
    ...state,
    topic,
    intent,
    turn: state.turn + 1,
    lastUser: clip(text, 160),
    updatedAt: Date.now(),
  }
  saveConversationState(next)
  return next
}

export function observeAssistantTurn(text: string, thought = false): void {
  const state = loadConversationState()
  const clean = clip(text, 160)
  if (!clean) return
  const next: ConversationState = {
    ...state,
    lastAssistant: clean,
    pendingThoughts: thought
      ? [...state.pendingThoughts, clip(clean, 120)].slice(-MAX_PENDING)
      : state.pendingThoughts,
    updatedAt: Date.now(),
  }
  saveConversationState(next)
}

/** Store a private, model-generated inner reaction. Never shown in chat. */
export function observeInnerThought(text: string): void {
  const clean = clip(text, 240)
  if (!clean) return
  const state = loadConversationState()
  saveConversationState({
    ...state,
    innerThought: clean,
    innerThoughts: [...state.innerThoughts, clean].slice(-MAX_INNER),
    updatedAt: Date.now(),
  })
}

/** Store the latest predicted next user utterance and prepared short reply. */
export function observePrediction(prediction: string, reply: string): void {
  const state = loadConversationState()
  saveConversationState({
    ...state,
    prediction: clip(prediction, 160),
    predictionReply: reply ? clip(reply, 240) : '',
    updatedAt: Date.now(),
  })
}

/** Store a private thought produced while the conversation is idle. */
export function observeBackgroundThought(text: string): void {
  const clean = clip(text, 240)
  if (!clean) return
  const state = loadConversationState()
  saveConversationState({
    ...state,
    backgroundThought: clean,
    updatedAt: Date.now(),
  })
}

/** Shared conversational style for the local model; no canned replies. */
export function buildChatSystem(): string {
  return PROMPTS.reply_system
}

/** Private inner-activity instruction: the model thinks before replying. */
export function buildInnerSystem(): string {
  return PROMPTS.inner_system
}

/**
 * Visible reply system. The private inner reaction is kept as internal state
 * for reflection/proactive use; small models leak injected thought notes into
 * replies, so the visible prompt stays clean.
 */
export function buildReplySystem(): string {
  return buildChatSystem()
}

/** Jev-routed story phase 1: outline and setting only, shown as inner activity by default hidden. */
export function buildStoryOutlineSystem(): string {
  return PROMPTS.story_outline_system
}

/** Story phase 2: stream the actual story from the private outline. */
export function buildStoryReplySystem(outline: string): string {
  return renderStoryReplyPrompt(outline)
}

/** Background candidate generation: say one natural opening line, no preset scene. */
export function buildProactiveCandidateSystem(): string {
  return PROMPTS.proactive_candidate_system
}

/** Clear the consumed background thought after a proactive message. */
export function clearBackgroundThought(): void {
  const state = loadConversationState()
  if (!state.backgroundThought) return
  saveConversationState({ ...state, backgroundThought: '', updatedAt: Date.now() })
}

export { STORAGE_KEY as CONVERSATION_STORAGE_KEY }
