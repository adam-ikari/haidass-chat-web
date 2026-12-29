import type { Embeddings } from '@langchain/core/embeddings'
import { getActiveEmbeddings } from './memory'
import { DECISION_PROTOTYPE_TEXTS, DECISION_VECTORS } from './decision-vectors'

export type Route = 'chat' | 'calc' | 'story' | 'code_calc'
export type ImageAction = 'observe' | 'skip'

export interface CategoricalDecision<T extends string> {
  choice: T
  scores: Record<T, number>
  confidence: number
  margin: number
}

export interface TurnDecision {
  route: Route
  routeQuestion: CategoricalDecision<Route>
  useKnowledge: boolean
  knowledgeQuestion: CategoricalDecision<'use' | 'skip'>
  imageAction: ImageAction
  imageQuestion: CategoricalDecision<ImageAction>
  complexity: number
  complexityScores: Record<number, number>
  arbitrated: boolean
  source: 'semantic-decision-model' | 'unavailable'
}

export interface DecisionState {
  hasImage: boolean
  knowledgeEnabled: boolean
}

/**
 * Local Jev-style semantic decision model.
 *
 * It evaluates several typed questions in one pass (categorical route,
 * boolean knowledge use, categorical image action, ordinal complexity) with
 * scores and confidence, then arbitrates close calls. The model reuses the
 * bundled BGE embedding model: prototype sentences are embedded offline from
 * the same local model (quantized int8 vectors in decision-vectors.ts), and
 * only the user's message is embedded at runtime. No regex/keyword routing,
 * no cloud calls and no extra model download.
 */

type VectorGroups = Record<string, number[][]>

const decodedCache = new Map<string, VectorGroups>()
const runtimeCache = new Map<string, VectorGroups>()

function decodeBase64Vector(base64: string): number[] {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const out = new Array<number>(bytes.length)
  for (let i = 0; i < bytes.length; i++) {
    const signed = bytes[i] > 127 ? bytes[i] - 256 : bytes[i]
    out[i] = signed / 127
  }
  return out
}

function cosine(a: number[], b: number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (!na || !nb) return 0
  return dot / Math.sqrt(na * nb)
}

function normalize(v: number[]): number[] {
  let norm = 0
  for (const x of v) norm += x * x
  if (!norm) return v
  const inv = 1 / Math.sqrt(norm)
  return v.map((x) => x * inv)
}

async function getPrototypeGroups(
  embeddings: Embeddings,
  embedderId: string,
  questionKey: string,
): Promise<VectorGroups> {
  const cacheKey = `${embedderId}:${questionKey}`
  const decoded = decodedCache.get(cacheKey)
  if (decoded) return decoded
  const precomputed = DECISION_VECTORS[embedderId]?.groups[questionKey]
  if (precomputed) {
    const groups: VectorGroups = {}
    for (const [label, vectors] of Object.entries(precomputed)) {
      groups[label] = vectors.map(decodeBase64Vector)
    }
    decodedCache.set(cacheKey, groups)
    return groups
  }
  // Fallback for the token-embedding path when BGE is unavailable.
  const runtime = runtimeCache.get(cacheKey)
  if (runtime) return runtime
  const texts = DECISION_PROTOTYPE_TEXTS[questionKey] ?? {}
  const labels = Object.keys(texts)
  const flat = labels.flatMap((label) => texts[label])
  const vectors = await embeddings.embedDocuments(flat)
  const groups: VectorGroups = {}
  let offset = 0
  for (const label of labels) {
    const count = texts[label].length
    groups[label] = vectors.slice(offset, offset + count).map(normalize)
    offset += count
  }
  runtimeCache.set(cacheKey, groups)
  return groups
}

function softmax(raw: Record<string, number>, temperature: number): Record<string, number> {
  const entries = Object.entries(raw).map(([k, v]) => [k, Math.exp(v / temperature)] as const)
  const sum = entries.reduce((acc, [, v]) => acc + v, 0) || 1
  return Object.fromEntries(entries.map(([k, v]) => [k, v / sum]))
}

interface QuestionResult<T extends string> {
  choice: T
  scores: Record<string, number>
  confidence: number
  margin: number
  raw: Record<string, number>
}

async function askCategorical<T extends string>(
  embeddings: Embeddings,
  embedderId: string,
  questionKey: string,
  queryVec: number[],
  temperature = 0.06,
): Promise<QuestionResult<T>> {
  const groups = await getPrototypeGroups(embeddings, embedderId, questionKey)
  const raw: Record<string, number> = {}
  for (const [label, vectors] of Object.entries(groups)) {
    let best = -Infinity
    for (const v of vectors) best = Math.max(best, cosine(queryVec, v))
    raw[label] = Number.isFinite(best) ? best : 0
  }
  const probs = softmax(raw, temperature)
  const ranked = Object.entries(probs).sort((a, b) => b[1] - a[1])
  const rawRanked = Object.entries(raw).sort((a, b) => b[1] - a[1])
  return {
    choice: ranked[0][0] as T,
    scores: probs,
    confidence: ranked[0][1],
    margin: (rawRanked[0]?.[1] ?? 0) - (rawRanked[1]?.[1] ?? 0),
    raw,
  }
}

export async function decideTurn(text: string, state: DecisionState): Promise<TurnDecision> {
  const active = getActiveEmbeddings()
  if (!active || !text.trim()) {
    return {
      route: 'chat',
      routeQuestion: {
        choice: 'chat',
        scores: { chat: 1, calc: 0, story: 0, code_calc: 0 },
        confidence: 1,
        margin: 0,
      },
      useKnowledge: false,
      knowledgeQuestion: { choice: 'skip', scores: { use: 0, skip: 1 }, confidence: 1, margin: 0 },
      imageAction: state.hasImage ? 'observe' : 'skip',
      imageQuestion: {
        choice: state.hasImage ? 'observe' : 'skip',
        scores: state.hasImage ? { observe: 0.5, skip: 0.5 } : { observe: 0, skip: 1 },
        confidence: 1,
        margin: 0,
      },
      complexity: 1,
      complexityScores: { 1: 1, 2: 0, 3: 0, 4: 0, 5: 0 },
      arbitrated: false,
      source: 'unavailable',
    }
  }

  const embeddings = active.embeddings
  const embedderId = active.id
  const [rawQuery] = await embeddings.embedDocuments([text])
  const queryVec = normalize(rawQuery ?? [])

  const [routeResult, knowledgeResult, imageResult] = await Promise.all([
    askCategorical<Route>(embeddings, embedderId, 'route', queryVec),
    askCategorical<'use' | 'skip'>(embeddings, embedderId, 'knowledge', queryVec),
    state.hasImage
      ? askCategorical<ImageAction>(embeddings, embedderId, 'image', queryVec)
      : Promise.resolve<QuestionResult<ImageAction>>({
          choice: 'skip',
          scores: { observe: 0, skip: 1 },
          confidence: 1,
          margin: 0,
          raw: { observe: 0, skip: 1 },
        }),
  ])

  const complexityGroups = await getPrototypeGroups(embeddings, embedderId, 'complexity')
  const complexityRaw: Record<number, number> = {}
  for (const [label, vectors] of Object.entries(complexityGroups)) {
    let best = -Infinity
    for (const v of vectors) best = Math.max(best, cosine(queryVec, v))
    complexityRaw[Number(label)] = Number.isFinite(best) ? best : 0
  }
  const complexityProbs = softmax(
    Object.fromEntries(Object.entries(complexityRaw).map(([k, v]) => [k, v])),
    0.06,
  )
  const complexity = Number(
    Object.entries(complexityProbs).sort((a, b) => Number(b[1]) - Number(a[1]))[0]?.[0] ?? 1,
  )

  // Jev-style arbitration: a low-confidence specialized route falls back to
  // the safest cheaper route instead of guessing.
  let route = routeResult.choice
  let arbitrated = false
  const rawRanked = Object.entries(routeResult.raw).sort((a, b) => b[1] - a[1])
  const topRaw = rawRanked[0]?.[1] ?? 0
  const secondRaw = rawRanked[1]?.[1] ?? 0
  if (route !== 'chat' && (topRaw < 0.68 || topRaw - secondRaw < 0.02)) {
    // Too little evidence for a specialized route: arbitrate to the safest route.
    const safer = rawRanked.find(([label]) => label !== route)?.[0] as Route | undefined
    route = safer === 'chat' || !safer ? 'chat' : 'chat'
    arbitrated = true
  }
  if (route !== routeResult.choice) {
    arbitrated = true
  }

  const knowledgeRawRanked = Object.entries(knowledgeResult.raw).sort((a, b) => b[1] - a[1])
  const knowledgeMargin =
    (knowledgeRawRanked[0]?.[1] ?? 0) - (knowledgeRawRanked[1]?.[1] ?? 0)
  const useKnowledge =
    state.knowledgeEnabled &&
    knowledgeResult.choice === 'use' &&
    knowledgeResult.confidence >= 0.65 &&
    knowledgeMargin >= 0.02

  const imageAction: ImageAction =
    state.hasImage && imageResult.choice === 'observe' && imageResult.confidence >= 0.45
      ? 'observe'
      : 'skip'

  return {
    route,
    routeQuestion: {
      choice: route,
      scores: routeResult.scores as Record<Route, number>,
      confidence: routeResult.confidence,
      margin: routeResult.margin,
    },
    useKnowledge,
    knowledgeQuestion: {
      choice: knowledgeResult.choice,
      scores: knowledgeResult.scores as Record<'use' | 'skip', number>,
      confidence: knowledgeResult.confidence,
      margin: knowledgeResult.margin,
    },
    imageAction,
    imageQuestion: {
      choice: imageResult.choice,
      scores: imageResult.scores as Record<ImageAction, number>,
      confidence: imageResult.confidence,
      margin: imageResult.margin,
    },
    complexity,
    complexityScores: complexityProbs as Record<number, number>,
    arbitrated,
    source: 'semantic-decision-model',
  }
}
