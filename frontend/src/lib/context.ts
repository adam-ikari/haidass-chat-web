import { LANG, type Settings } from './config'
import type { TokenEmbedder } from './embedder'
import type { ChatMessage } from './inference'
import { addMessagesToMemory, getMemoryCount, retrieveRelevantMemory } from './memory'
import type { HaidassTokenizer } from './tokenizer'

export interface ContextInput {
  tokenizer: HaidassTokenizer
  embedder: TokenEmbedder | null
  history: ChatMessage[]
  settings: Settings
  maxSeq: number
  systemBlock?: string
  identityBlock?: string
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

function systemTemplate(text: string): string {
  if (!text) return ''
  return `<|im_start|>system\n${text}<|im_end|>\n`
}

function composeSystem(
  systemBlock: string,
  identityBlock: string,
  memoryBlock: string,
): string {
  const parts: string[] = []
  if (systemBlock.trim()) parts.push(systemBlock.trim())
  if (identityBlock.trim()) parts.push(identityBlock.trim())
  if (memoryBlock.trim()) {
    parts.push(
      LANG === 'zh'
        ? `你记得之前聊过的内容：\n${memoryBlock.trim()}`
        : `You remember these notes from earlier conversations:\n${memoryBlock.trim()}`,
    )
  }
  return parts.join('\n')
}

function renderPrompt(
  tokenizer: HaidassTokenizer,
  history: ChatMessage[],
  systemText: string,
): number[] {
  let text = systemTemplate(systemText)
  for (const m of history) text += messageTemplate(m)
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
 * Builds a prompt within the context window using the model's native chat
 * format (system + user/assistant turns, no synthetic acknowledgment turns):
 * - reserves the requested generation window instead of a fixed small cap
 * - keeps newest turns verbatim and moves evicted turns into vector memory
 * - injects identity and retrieved memory in a single hidden system message
 */
export async function buildContext(input: ContextInput): Promise<ContextResult> {
  const { tokenizer: tok, history: rawHistory, settings, maxSeq } = input
  const systemBlock = input.systemBlock ?? ''
  const identityBlock = input.identityBlock ?? ''
  const history = rawHistory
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
  const memoryBudget = Math.min(480, Math.floor(promptBudget * 0.25))
  const assistantHeader = tok.encode('<|im_start|>assistant\n').length
  const userTemplateCost = tok.encode('<|im_start|>user\n<|im_end|>\n').length

  const lastIndex = history.length - 1
  const lastMessage = history[lastIndex]
  const query = lastMessage.role === 'user' ? lastMessage.content.trim() : ''
  const countTokens = (text: string) => tok.encode(text).length
  const baseCosts = history.map((m) => countTokens(messageTemplate(m)))
  const systemCost = (memoryBlock: string) =>
    countTokens(systemTemplate(composeSystem(systemBlock, identityBlock, memoryBlock)))

  const fitKeepFrom = (memoryBlock: string): number => {
    let total = assistantHeader + systemCost(memoryBlock) + baseCosts[lastIndex]
    if (total > promptBudget) return lastIndex
    for (let i = lastIndex - 1; i >= 0; i--) {
      total += baseCosts[i]
      if (total > promptBudget) return i + 1
    }
    return 0
  }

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
  let systemText = composeSystem(systemBlock, identityBlock, memory.text)
  let ids = renderPrompt(tok, kept, systemText)

  while (ids.length > promptBudget && kept.length > 1) {
    await addMessagesToMemory(kept.slice(0, 1))
    compressedMessages++
    keepFrom++
    kept = history.slice(keepFrom)
    systemText = composeSystem(systemBlock, identityBlock, memory.text)
    ids = renderPrompt(tok, kept, systemText)
  }

  if (ids.length > promptBudget && kept.length === 1) {
    let block = memory.text
    const prefixCost = (memoryBlock: string) =>
      systemCost(memoryBlock) + userTemplateCost + assistantHeader
    let overhead = prefixCost(block)
    if (promptBudget - overhead < 16 && block) {
      block = ''
      memory = { text: '', count: 0, tokens: 0 }
      overhead = prefixCost(block)
    }
    let budget = Math.max(8, promptBudget - overhead)
    for (let attempt = 0; attempt < 5; attempt++) {
      const content = truncateContent(tok, lastMessage.content, budget)
      ids = renderPrompt(
        tok,
        [{ ...lastMessage, content }],
        composeSystem(systemBlock, identityBlock, block),
      )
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
