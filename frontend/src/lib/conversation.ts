import { LANG, MODEL_KEY } from './config'
import { isEmojiOnly } from './expression'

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
  pendingThoughts: string[]
  updatedAt: number
}

const STORAGE_KEY = `hd-convo-${MODEL_KEY}`
const MAX_PENDING = 5

function emptyState(): ConversationState {
  return {
    topic: '',
    intent: 'other',
    turn: 0,
    lastUser: '',
    lastAssistant: '',
    pendingThoughts: [],
    updatedAt: Date.now(),
  }
}

function clip(value: string, max: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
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
      pendingThoughts: Array.isArray(parsed.pendingThoughts)
        ? parsed.pendingThoughts
            .filter((x): x is string => typeof x === 'string')
            .map((x) => clip(x, 120))
            .slice(-MAX_PENDING)
        : [],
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

function guessTopic(text: string): string {
  // Keep a short surface topic from the user's latest turn; no external model call.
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

function quoted(text: string, max = 72): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

function pick<T>(items: T[], turn: number): T {
  return items[Math.abs(turn) % items.length]
}

/** Deterministic social replies so greetings/deflections never depend on model luck. */
const EMOJI_REPLY_MAP: Array<[RegExp, string[]]> = [
  [/[\u{1F62D}\u{1F622}\u{1F97A}]/u, ['🫂', '🥺', '😢']],
  [/[\u{1F602}\u{1F923}\u{1F604}\u{1F601}]/u, ['😂', '😄', '🤣']],
  [/[\u2764\u{1F495}\u{1F970}\u{1F60D}]/u, ['🥰', '❤️']],
  [/[\u{1F44D}\u{1F44C}\u{1F64F}]/u, ['👍', '😊']],
  [/[\u{1F634}\u{1F62A}]/u, ['😴', '😪']],
  [/[\u{1F389}\u{1F973}\u{1F382}]/u, ['🎉', '🥳']],
  [/[\u{1F914}\u{1F9D0}]/u, ['🤔', '👀']],
  [/[\u{1F621}\u{1F620}]/u, ['😤', '😠']],
]

function emojiReplyFor(text: string, turn: number): string {
  for (const [pattern, replies] of EMOJI_REPLY_MAP) {
    if (pattern.test(text)) return pick(replies, turn)
  }
  return pick(['😊', '🙂', '👋'], turn)
}

export function fixedReplyFor(text: string, state: ConversationState, preferredName = ''): string | null {
  if (isEmojiOnly(text)) return emojiReplyFor(text, state.turn)
  const intent = classifyUserTurn(text)
  const zh = LANG === 'zh'
  const name = preferredName.trim()
  if (intent === 'greeting') {
    if (zh) {
      const options = name
        ? [`${name}，来啦。今天想聊点什么？`, `${name}，嗨。今天过得怎么样？`]
        : ['嗨，我在。今天过得怎么样？', '嗨，来啦。今天想聊点什么？', '在呢，今天怎么样？']
      return pick(options, state.turn)
    }
    const options = name
      ? [`Hi ${name}. What's on your mind today?`, `Hey ${name}. How's your day going?`]
      : ["Hey, I'm here. How's your day going?", 'Hi there. What would you like to talk about?', 'Hey. How are you doing?']
    return pick(options, state.turn)
  }
  if (intent === 'farewell') {
    const goodNight = /(晚安|good night)/i.test(text)
    const bye = /(拜拜|bye|goodbye)/i.test(text)
    if (zh) {
      if (goodNight) return '晚安，好好休息。'
      if (bye) return '拜拜，下次再聊。'
      return pick(['好，回头再聊。', '行，下次再聊。'], state.turn)
    }
    if (goodNight) return 'Good night. Rest well.'
    if (bye) return 'Bye for now.'
    return pick(['Okay, talk to you later.', 'Sure, let us talk again soon.'], state.turn)
  }
  if (intent === 'identity_probe') {
    if (zh) {
      return pick(['怎么突然这么问？', '你猜呢，怎么想起问这个？', '怎么，看着不像吗？'], state.turn)
    }
    return pick(['Why do you ask?', 'What makes you wonder?', 'What do you think?'], state.turn)
  }
  return null
}

/** Short action guide for the current turn, quoting the user's own words. */
export function buildReplyGuide(text: string): string {
  const intent = classifyUserTurn(text)
  const q = quoted(text)
  const zh = LANG === 'zh'
  if (zh) {
    switch (intent) {
      case 'question':
        return `（对方刚才问：“${q}”。先直接回答，再自然补一句；不确定就说不确定。）`
      case 'negative':
        return `（对方刚才说：“${q}”，在说累或纠结。先回应他的感受，再问一句具体发生了什么。）`
      case 'positive':
        return `（对方刚才说：“${q}”，这是件顺心的小事。先顺着其中的具体细节一起高兴，语气轻松。）`
      case 'correction':
        return `（对方刚才说：“${q}”，在纠正你。先承认刚才理解偏了，再按对方的意思重新回应。）`
      case 'request':
        return `（对方刚才请求：“${q}”。直接按要求做，语气自然。）`
      case 'share':
        return `（对方刚才说：“${q}”。先抓住话里的具体细节回应，再自然追问一个细节；语气像朋友闲聊。）`
      default:
        return `（对方刚才说：“${q}”。像朋友聊天一样先回应这句话的意思，一次一两句。）`
    }
  }
  switch (intent) {
    case 'question':
      return `(They just asked: "${q}". Answer it directly first, then add a short natural line; say when you are unsure.)`
    case 'negative':
      return `(They just said: "${q}", telling you they feel tired or torn. Respond to their feeling first, then ask one concrete question.)`
    case 'positive':
      return `(They just said: "${q}", sharing a small good thing. Share that specific moment with them in a light tone.)`
    case 'correction':
      return `(They just said: "${q}", correcting you. Acknowledge the misread first, then respond to what they actually meant.)`
    case 'request':
      return `(They just asked: "${q}". Do the task directly in a natural tone.)`
    case 'share':
      return `(They just said: "${q}". Pick up one specific detail first, then ask one natural follow-up detail; keep it like a casual chat between friends.)`
    default:
      return `(They just said: "${q}". Reply like a friend, reacting to this meaning first in one or two sentences.)`
  }
}

export { STORAGE_KEY as CONVERSATION_STORAGE_KEY }
