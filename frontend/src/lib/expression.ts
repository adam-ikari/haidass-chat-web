const EMOJI_RE =
  /^(?=\p{Extended_Pictographic})(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f|\u20e3)+$/u

export function isEmojiOnly(text: string): boolean {
  const t = text.trim()
  if (!t || t.length > 16) return false
  return EMOJI_RE.test(t)
}
