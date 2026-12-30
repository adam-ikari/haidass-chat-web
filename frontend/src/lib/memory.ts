import { Document } from '@langchain/core/documents'
import type { Embeddings } from '@langchain/core/embeddings'
import { MemoryVectorStore } from '@langchain/classic/vectorstores/memory'
import { z } from 'zod'
import { LANG, MODEL_KEY } from './config'
import type { MemoryEmbedder } from './embed-model'
import { HaidassEmbeddings } from './embeddings'
import type { TokenEmbedder } from './embedder'
import type { ChatMessage } from './inference'
import type { HaidassTokenizer } from './tokenizer'

const MEMORY_VERSION = 2
const FALLBACK_EMBEDDER = 'haidass-token-v1'
const MAX_ITEMS = 240
const MAX_CHUNK_CHARS = 220
const MAX_SELECTED = 5
const MIN_SCORE = 0.45
const FALLBACK_MIN_SCORE = 0.18

const StoredMemoryItemSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  ts: z.number(),
  vec: z.string(),
})

const StoredMemorySchema = z.object({
  version: z.literal(MEMORY_VERSION),
  embedder: z.string(),
  dim: z.number().int().positive(),
  items: z.array(StoredMemoryItemSchema),
})

type StoredMemoryItem = z.infer<typeof StoredMemoryItemSchema>

export interface RetrievedMemory {
  text: string
  count: number
  tokens: number
}

export interface MemoryItem {
  id: string
  role: 'user' | 'assistant'
  content: string
  ts: number
}

export interface MemoryInfo {
  count: number
  embedderId: string
  dim: number
  fallback: boolean
}

export interface MemorySearchHit {
  item: MemoryItem
  score: number
}

export function memoryStorageKey(): string {
  return `hd-memory-${MODEL_KEY}`
}

let tokenizerRef: HaidassTokenizer | null = null
let embeddings: Embeddings | null = null
let embedderId = FALLBACK_EMBEDDER
let embedderDim = 0
let vectorStore: MemoryVectorStore | null = null

function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ')
}

function vectorToBase64(vector: number[]): string {
  const floats = new Float32Array(vector)
  const bytes = new Uint8Array(floats.buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

function base64ToVector(encoded: string): number[] | null {
  try {
    const binary = atob(encoded)
    if (binary.length % 4 !== 0) return null
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return Array.from(new Float32Array(bytes.buffer))
  } catch {
    return null
  }
}

function loadStored(): {
  embedder: string
  dim: number
  items: StoredMemoryItem[]
} | null {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(memoryStorageKey())
  } catch {
    return null
  }
  if (!raw) return null
  try {
    const parsed = StoredMemorySchema.safeParse(JSON.parse(raw))
    if (!parsed.success) return null
    return {
      embedder: parsed.data.embedder,
      dim: parsed.data.dim,
      items: parsed.data.items.sort((a, b) => a.ts - b.ts).slice(-MAX_ITEMS),
    }
  } catch {
    return null
  }
}

function persistMemory(): void {
  if (!vectorStore || !embedderDim || !embedderId) return
  const items: StoredMemoryItem[] = vectorStore.memoryVectors.map((v, index) => ({
    id: v.id ?? `mem-${index}`,
    role: v.metadata.role === 'assistant' ? 'assistant' : 'user',
    content: v.content,
    ts: typeof v.metadata.ts === 'number' ? v.metadata.ts : 0,
    vec: vectorToBase64(v.embedding),
  }))
  try {
    localStorage.setItem(
      memoryStorageKey(),
      JSON.stringify({
        version: MEMORY_VERSION,
        embedder: embedderId,
        dim: embedderDim,
        items,
      }),
    )
  } catch {
    // storage full or disabled: keep the in-memory vector store
  }
}

/** Initialize the LangChain vector store from persisted embeddings for this model. */
export async function initMemory(
  tokenizer: HaidassTokenizer,
  tokenEmbedder: TokenEmbedder,
  memoryEmbedder: MemoryEmbedder | null,
): Promise<number> {
  tokenizerRef = tokenizer
  if (memoryEmbedder) {
    embeddings = memoryEmbedder.embeddings
    embedderId = memoryEmbedder.id
    embedderDim = memoryEmbedder.dim
  } else {
    embeddings = new HaidassEmbeddings(tokenizer, tokenEmbedder)
    embedderId = FALLBACK_EMBEDDER
    embedderDim = tokenEmbedder.dim
  }
  vectorStore = new MemoryVectorStore(embeddings)
 
  const stored = loadStored()
  if (stored?.items.length) {
    const vectors: number[][] = []
    const docs: Document[] = []
    let migrated = false
    const sameEmbedder = stored.embedder === embedderId && stored.dim === embedderDim
    if (sameEmbedder) {
      for (const item of stored.items) {
        const vector = base64ToVector(item.vec)
        if (!vector || vector.length !== embedderDim) continue
        vectors.push(vector)
        docs.push(
          new Document({
            pageContent: item.content,
            metadata: { role: item.role, ts: item.ts },
            id: item.id,
          }),
        )
      }
    } else if (memoryEmbedder) {
      // The embedding model changed: re-embed saved text so existing memories
      // remain usable instead of silently disappearing after an upgrade.
      const fresh = await memoryEmbedder.embeddings.embedDocuments(
        stored.items.map((item) => item.content),
      )
      stored.items.forEach((item, index) => {
        const vector = fresh[index]
        if (!Array.isArray(vector) || vector.length !== embedderDim) return
        vectors.push(vector)
        docs.push(
          new Document({
            pageContent: item.content,
            metadata: { role: item.role, ts: item.ts },
            id: item.id,
          }),
        )
      })
      migrated = vectors.length > 0
    }
    if (vectors.length) {
      await vectorStore.addVectors(vectors, docs)
      if (migrated) persistMemory()
    }
  }
  return vectorStore.memoryVectors.length
}

export function getMemoryCount(): number {
  return vectorStore?.memoryVectors.length ?? 0
}

function memoryItemFromVector(item: {
  id?: string
  content: string
  metadata?: Record<string, unknown>
}, index = 0): MemoryItem {
  return {
    id: item.id ?? `mem-${index}`,
    role: item.metadata?.role === 'assistant' ? 'assistant' : 'user',
    content: item.content,
    ts: typeof item.metadata?.ts === 'number' ? item.metadata.ts : 0,
  }
}

/** Return persisted chunks currently loaded into the local vector store. */
export function listMemoryItems(): MemoryItem[] {
  if (!vectorStore) return []
  return vectorStore.memoryVectors
    .map((item, index) => memoryItemFromVector(item, index))
    .sort((a, b) => b.ts - a.ts)
}

/** Describe how the current memory vectors are produced. */
export function getMemoryInfo(): MemoryInfo {
  return {
    count: vectorStore?.memoryVectors.length ?? 0,
    embedderId,
    dim: embedderDim,
    fallback: embedderId === FALLBACK_EMBEDDER,
  }
}

/** Run the same semantic similarity search used for prompt memory retrieval. */
export async function searchMemoryItems(query: string, limit = 20): Promise<MemorySearchHit[]> {
  if (!vectorStore || !embeddings || !query.trim()) return []
  const total = vectorStore.memoryVectors.length
  if (!total) return []
  const hits = await vectorStore.similaritySearchWithScore(
    query,
    Math.min(Math.max(1, limit), total),
  )
  return hits
    .map(([doc, score]) => ({
      item: memoryItemFromVector({
        id: doc.id,
        content: doc.pageContent,
        metadata: doc.metadata,
      }),
      score,
    }))
    .sort((a, b) => b.score - a.score)
}

export function disposeMemoryRuntime(): void {
  tokenizerRef = null
  embeddings = null
  embedderId = FALLBACK_EMBEDDER
  embedderDim = 0
  vectorStore = null
}

export interface ActiveEmbeddings {
  embeddings: Embeddings
  id: string
  dim: number
}

/** Shared local embedding runtime (BGE when available) used by memory and knowledge packs. */
export function getActiveEmbeddings(): ActiveEmbeddings | null {
  if (!embeddings || !embedderId || !embedderDim) return null
  return { embeddings, id: embedderId, dim: embedderDim }
}

export function clearMemory(): void {
  if (vectorStore) vectorStore.memoryVectors = []
  try {
    localStorage.removeItem(memoryStorageKey())
  } catch {
    // ignore
  }
}

const segmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(LANG === 'zh' ? 'zh' : 'en', { granularity: 'sentence' })
    : null

/** Split into sentences, then merge adjacent short sentences into cohesive chunks. */
function chunkText(text: string): string[] {
  const cleaned = text.replace(/\r/g, '').trim()
  if (!cleaned) return []
  let parts: string[]
  if (segmenter) {
    parts = Array.from(segmenter.segment(cleaned), (part) => part.segment)
  } else {
    parts = cleaned.split(/(?<=[。！？!?.])\s*|\n+/)
  }
  const out: string[] = []
  let buffer = ''
  const flush = () => {
    const chunk = buffer.trim()
    if (chunk && /[\p{L}\p{N}]/u.test(chunk) && chunk.length >= 2) out.push(chunk)
    buffer = ''
  }
  const joiner = LANG === 'zh' ? '' : ' '
  for (const part of parts) {
    const sentence = part.trim()
    if (!sentence || !/[\p{L}\p{N}]/u.test(sentence)) continue
    if (sentence.length > MAX_CHUNK_CHARS) {
      flush()
      for (let i = 0; i < sentence.length; i += MAX_CHUNK_CHARS) {
        const piece = sentence.slice(i, i + MAX_CHUNK_CHARS).trim()
        if (piece && /[\p{L}\p{N}]/u.test(piece)) out.push(piece)
      }
      continue
    }
    if (!buffer) {
      buffer = sentence
    } else if (buffer.length + joiner.length + sentence.length <= MAX_CHUNK_CHARS) {
      buffer += joiner + sentence
    } else {
      flush()
      buffer = sentence
    }
  }
  flush()
  return out
}

/**
 * Evicted conversation turns become embedded chunks in the vector store.
 * No text summary is generated; retrieval is nearest-neighbour over embeddings.
 */
export async function addMessagesToMemory(messages: ChatMessage[]): Promise<number> {
  if (!vectorStore || !embeddings) return 0
  const existing = new Set(vectorStore.memoryVectors.map((v) => normalize(v.content)))
  const docs: Document[] = []
  const now = Date.now()

  messages.forEach((message, index) => {
    const ts = now - (messages.length - index) * 1000
    for (const chunk of chunkText(message.content)) {
      const key = normalize(chunk)
      if (key.length < 2 || existing.has(key)) continue
      existing.add(key)
      docs.push(
        new Document({
          pageContent: chunk,
          metadata: { role: message.role, ts },
          id: `${message.id}:${docs.length}`,
        }),
      )
    }
  })
  if (!docs.length) return 0

  const vectors = await embeddings.embedDocuments(docs.map((doc) => doc.pageContent))
  await vectorStore.addVectors(vectors, docs)

  if (vectorStore.memoryVectors.length > MAX_ITEMS) {
    const sorted = [...vectorStore.memoryVectors].sort(
      (a, b) => Number(a.metadata.ts || 0) - Number(b.metadata.ts || 0),
    )
    const drop = new Set(sorted.slice(0, vectorStore.memoryVectors.length - MAX_ITEMS))
    vectorStore.memoryVectors = vectorStore.memoryVectors.filter((v) => !drop.has(v))
  }
  persistMemory()
  return docs.length
}

function formatMemoryBlock(items: Document[]): string {
  if (!items.length) return ''
  const zh = LANG === 'zh'
  const lines: string[] = []
  for (const doc of items) {
    const role =
      doc.metadata.role === 'assistant' ? (zh ? '你' : 'You') : zh ? '对方' : 'They'
    lines.push(zh ? `- ${role}：${doc.pageContent}` : `- ${role}: ${doc.pageContent}`)
  }
  return `${lines.join('\n')}\n`
}

/** Retrieve top-k relevant embedded chunks within the token budget. */
export async function retrieveRelevantMemory(
  query: string,
  tokenBudget: number,
  countTokens: (text: string) => number,
): Promise<RetrievedMemory> {
  if (!vectorStore || !embeddings || !tokenizerRef || !query.trim() || tokenBudget <= 0) {
    return { text: '', count: 0, tokens: 0 }
  }
  const total = vectorStore.memoryVectors.length
  if (!total) return { text: '', count: 0, tokens: 0 }

  const hits = await vectorStore.similaritySearchWithScore(query, Math.min(20, total))
  hits.sort((a, b) => b[1] - a[1])
  const threshold = embedderId === FALLBACK_EMBEDDER ? FALLBACK_MIN_SCORE : MIN_SCORE

  const selected: Document[] = []
  let text = ''
  let tokens = 0
  for (const [doc, score] of hits) {
    if (selected.length >= MAX_SELECTED) break
    if (score < threshold) break
    const candidate = formatMemoryBlock([...selected, doc])
    const candidateTokens = countTokens(candidate)
    if (candidateTokens > tokenBudget) continue
    selected.push(doc)
    text = candidate
    tokens = candidateTokens
  }
  return { text, count: selected.length, tokens }
}
