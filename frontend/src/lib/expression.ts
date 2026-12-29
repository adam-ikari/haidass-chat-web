import { LANG } from './config'

const STICKERS = ['😂', '🤔', '😎', '🥰', '😭', '🎉', '👍', '🤗', '😴', '🙏'] as const

const EMOJI_RE =
  /^(?=\p{Extended_Pictographic})(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f|\u20e3)+$/u

export function isEmojiOnly(text: string): boolean {
  const t = text.trim()
  if (!t || t.length > 16) return false
  return EMOJI_RE.test(t)
}

export function wantsSticker(text: string): boolean {
  return /表情包|表情|emoji|斗图|贴纸|sticker/i.test(text)
}

/** Hidden hint so the reply does not claim it cannot send a sticker. */
export function stickerPromptHint(): string {
  return LANG === 'zh'
    ? '（对方想要一个表情包或 emoji。请用一句简短的话回应，不要说无法发送，也不要把 emoji 写进文字；合适的表情包会随回复一起显示。）\n'
    : '(The other person wants a sticker or emoji. Reply with one short sentence; do not say you cannot send one and do not type an emoji; a matching sticker is attached to your reply.)\n'
}

function pickSticker(text: string): string {
  const t = text.toLowerCase()
  if (/哈哈|笑|开心|太好了|哈哈|haha|lol|funny|yay/.test(t)) return '😂'
  if (/难过|伤心|哭|委屈|sad|cry|sorry/.test(t)) return '😭'
  if (/谢谢|感谢|thank/.test(t)) return '🙏'
  if (/喜欢|爱|想你|love|miss/.test(t)) return '🥰'
  if (/加油|努力|厉害|酷|awesome|cool|great/.test(t)) return '👍'
  if (/晚安|睡觉|困|累|sleep|tired|night/.test(t)) return '😴'
  if (/恭喜|生日|庆祝|成功|congrat|birthday|celebrat/.test(t)) return '🎉'
  if (/[?？]|吗|什么|怎么|为什么|why|what|how/.test(t)) return '🤔'
  let sum = 0
  for (let i = 0; i < text.length; i++) sum = (sum + text.charCodeAt(i)) % STICKERS.length
  return STICKERS[sum]
}

/** Pick an inline mood emoji for a reply, or nothing when it would feel forced. */
function pickInlineEmoji(userText: string, reply: string, proactive: boolean): string {
  if (/\p{Extended_Pictographic}/u.test(reply)) return ''
  const t = `${userText} ${reply}`.toLowerCase()
  if (/晚安|睡觉|困了|累了|good night|sleep|tired/.test(t)) return '😴'
  if (/哈哈|笑死|好笑|开心|太好了|恭喜|生日|耶|haha|lol|funny|great|congrat|yay/.test(t)) return '😂'
  if (/难过|伤心|哭|委屈|sad|cry|upset/.test(t)) return '🥺'
  if (/谢谢|感谢|thank/.test(t)) return '😊'
  if (/喜欢|爱你|想你|love you|miss you/.test(t)) return '🥰'
  if (/加油|努力|没问题|厉害|酷|awesome|cool|good job/.test(t)) return '👍'
  if (/你好|嗨|早上好|晚上好|hello|hi there|morning|evening/.test(t)) return '👋'
  if (proactive) return '😊'
  return ''
}

export interface DecoratedReply {
  text: string
  sticker: string
}

/** Let the assistant react with a popular sticker or a natural inline emoji. */
export function decorateReply(userText: string, reply: string, proactive = false): DecoratedReply {
  if (wantsSticker(userText)) {
    return { text: reply, sticker: pickSticker(`${userText} ${reply}`) }
  }
  const emoji = pickInlineEmoji(userText, reply, proactive)
  if (!emoji) return { text: reply, sticker: '' }
  return { text: `${reply} ${emoji}`, sticker: '' }
}
