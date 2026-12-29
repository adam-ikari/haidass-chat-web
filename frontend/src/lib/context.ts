import { LANG, type Settings } from './config'
import type { TokenEmbedder } from './embedder'
import { isEmojiOnly } from './expression'
import type { ChatMessage } from './inference'
import { addMessagesToMemory, getMemoryCount, retrieveRelevantMemory } from './memory'
import type { HaidassTokenizer } from './tokenizer'

export interface ContextInput {
  tokenizer: HaidassTokenizer
  embedder: TokenEmbedder | null
  history: ChatMessage[]
  settings: Settings
  maxSeq: number
  identityBlock?: string
  replyGuide?: string
}

export interface ContextResult {
  ids: number[]
  maxNew: number
  promptTokens: number
  keptMessages: number
  compressedMessages: number
  memoryUsed: number
  memoryCount: number
}

function messageTemplate(m: ChatMessage): string {
  return `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`
}

function memoryTemplate(memoryBlock: string): string {
  if (!memoryBlock) return ''
  const ack = LANG === 'zh' ? '好的，我记得这些内容。' : 'Got it, I remember.'
  return `<|im_start|>user\n${memoryBlock}<|im_end|>\n<|im_start|>assistant\n${ack}<|im_end|>\n`
}

function identityTemplate(identityBlock: string): string {
  if (!identityBlock) return ''
  const ack = LANG === 'zh' ? '好的，我会记住。' : 'Got it.'
  return `<|im_start|>user\n${identityBlock}<|im_end|>\n<|im_start|>assistant\n${ack}<|im_end|>\n`
}

function guideTemplate(guide: string): string {
  if (!guide) return ''
  const ack = LANG === 'zh' ? '好的。' : 'Okay.'
  return `<|im_start|>user\n${guide}<|im_end|>\n<|im_start|>assistant\n${ack}<|im_end|>\n`
}

function renderPrompt(
  tokenizer: HaidassTokenizer,
  history: ChatMessage[],
  memoryBlock: string,
  identityBlock: string,
  replyGuide: string,
): number[] {
  let text = identityTemplate(identityBlock) + memoryTemplate(memoryBlock)
  const guide = guideTemplate(replyGuide)
  if (guide) {
    for (const m of history.slice(0, -1)) {
      text += `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`
    }
    text += guide
    const last = history[history.length - 1]
    if (last) text += `<|im_start|>${last.role}\n${last.content}<|im_end|>\n`
  } else {
    for (const m of history) {
      text += `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`
    }
  }
  text += '<|im_start|>assistant\n'
  return tokenizer.encode(text)
}

function truncateContent(
  tokenizer: HaidassTokenizer,
  content: string,
  maxTokens: number,
): string {
  const ids = tokenizer.encode(content)
  if (ids.length <= maxTokens) return content
  if (maxTokens <= 4) return tokenizer.decode(ids.slice(ids.length - maxTokens))
  const marker = '…'
  const markerLen = tokenizer.encode(marker).length
  const usable = Math.max(0, maxTokens - markerLen)
  const head = Math.floor(usable * 0.65)
  const tail = usable - head
  const headIds = ids.slice(0, head)
  const tailIds = tail > 0 ? ids.slice(ids.length - tail) : []
  return tokenizer.decode(headIds) + marker + tokenizer.decode(tailIds)
}

/**
 * Builds a prompt within the context window:
 * - reserves the requested generation window instead of a fixed 64 tokens
 * - keeps the newest turns verbatim
 * - converts evicted turns into embedded chunks in the LangChain vector store
 * - injects top-k related memory chunks within a bounded memory budget
 * - never slices role/template markers; only the oversized newest message is
 *   trimmed (head + tail) if it alone exceeds the prompt budget
 */
export async function buildContext(input: ContextInput): Promise<ContextResult> {
  const { tokenizer: tok, history: rawHistory, settings, maxSeq } = input
  const identityBlock = input.identityBlock ?? ''
  const replyGuide = input.replyGuide ?? ''
  const history = rawHistory.filter((m) => !(m.role === 'assistant' && isEmojiOnly(m.content)))
  if (!history.length) {
    return {
      ids: [],
      maxNew: Math.max(1, settings.maxNew),
      promptTokens: 0,
      keptMessages: 0,
      compressedMessages: 0,
      memoryUsed: 0,
      memoryCount: getMemoryCount(),
    }
  }

  const wanted = Math.max(1, Math.round(settings.maxNew))
  const reserve = Math.min(Math.max(64, wanted), Math.max(64, maxSeq - 128))
  const promptBudget = Math.max(128, maxSeq - reserve)
  const memoryBudget = Math.min(280, Math.floor(promptBudget * 0.2))
  const assistantHeader = tok.encode('<|im_start|>assistant\n').length

  const lastIndex = history.length - 1
  const lastMessage = history[lastIndex]
  const query = lastMessage.role === 'user' ? lastMessage.content.trim() : ''
  const countTokens = (text: string) => tok.encode(text).length
  const baseCosts = history.map((m) => countTokens(messageTemplate(m)))
  const memoryCost = (memoryBlock: string) =>
    memoryBlock ? countTokens(memoryTemplate(memoryBlock)) : 0
  const identityCost = identityBlock ? countTokens(identityTemplate(identityBlock)) : 0
  const guideCost = replyGuide ? countTokens(guideTemplate(replyGuide)) : 0
 
  const fitKeepFrom = (memoryBlock: string): number => {
    let total =
      assistantHeader + identityCost + guideCost + memoryCost(memoryBlock) + baseCosts[lastIndex]
    if (total > promptBudget) return lastIndex
    for (let i = lastIndex - 1; i >= 0; i--) {
      total += baseCosts[i]
      if (total > promptBudget) return i + 1
    }
    return 0
  }

  // Initial retrieval from the existing vector store; fall back to '' if unavailable.
  let memory = await retrieveRelevantMemory(query, memoryBudget, countTokens)
  let keepFrom = fitKeepFrom(memory.text)
  let addedUpTo = 0
  let compressedMessages = 0

  for (let pass = 0; pass < 3 && keepFrom > 0; pass++) {
    if (keepFrom > addedUpTo) {
      const evicted = history.slice(addedUpTo, keepFrom)
      await addMessagesToMemory(evicted)
      compressedMessages += evicted.length
      addedUpTo = keepFrom
      memory = await retrieveRelevantMemory(query, memoryBudget, countTokens)
    }
    const nextKeep = fitKeepFrom(memory.text)
    if (nextKeep === keepFrom) break
    keepFrom = nextKeep
  }

  let kept = history.slice(keepFrom)
  let ids = renderPrompt(tok, kept, memory.text, identityBlock, replyGuide)

  // Exact-token safety net: drop oldest kept messages if template boundaries differ.
  while (ids.length > promptBudget && kept.length > 1) {
    await addMessagesToMemory(kept.slice(0, 1))
    compressedMessages++
    keepFrom++
    kept = history.slice(keepFrom)
    ids = renderPrompt(tok, kept, memory.text, identityBlock, replyGuide)
  }

  // The newest message alone is too large: trim only its content, keeping template tags.
  if (ids.length > promptBudget && kept.length === 1) {
    let block = memory.text
    const prefixCost = (memoryBlock: string) =>
      identityCost +
      guideCost +
      memoryCost(memoryBlock) +
      countTokens('<|im_start|>user\n<|im_end|>\n') +
      assistantHeader
    let overhead = prefixCost(block)
    if (promptBudget - overhead < 16 && block) {
      block = ''
      memory = { text: '', count: 0, tokens: 0 }
      overhead = prefixCost(block)
    }
    let budget = Math.max(8, promptBudget - overhead)
    for (let attempt = 0; attempt < 5; attempt++) {
      const content = truncateContent(tok, lastMessage.content, budget)
      ids = renderPrompt(tok, [{ ...lastMessage, content }], block, identityBlock, replyGuide)
      if (ids.length <= promptBudget) break
      budget -= ids.length - promptBudget + 2
    }
  }

  const maxNew = Math.min(wanted, Math.max(1, maxSeq - ids.length))
  return {
    ids,
    maxNew,
    promptTokens: ids.length,
    keptMessages: kept.length,
    compressedMessages,
    memoryUsed: memory.count,
    memoryCount: getMemoryCount(),
  }
}
