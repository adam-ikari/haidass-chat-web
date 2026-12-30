import type { Embeddings } from '@langchain/core/embeddings'
import { getActiveEmbeddings } from './memory'
import { DECISION_PROTOTYPE_TEXTS, DECISION_VECTORS } from './decision-vectors'

export type Route = 'chat' | 'calc' | 'story' | 'code_calc'
export type ImageAction = 'observe' | 'skip'
export type OrchestrationMode =
  | 'quick_only'
  | 'quick_then_full'
  | 'full_direct'
  | 'story_serial'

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
  orchestration: OrchestrationMode
  orchestrationQuestion: CategoricalDecision<OrchestrationMode>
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
      orchestration: 'quick_then_full',
      orchestrationQuestion: {
        choice: 'quick_then_full',
        scores: { quick_only: 0, quick_then_full: 1, full_direct: 0, story_serial: 0 },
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

  const [routeResult, knowledgeResult, imageResult, orchestrationResult] = await Promise.all([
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
    askCategorical<OrchestrationMode>(embeddings, embedderId, 'orchestration', queryVec),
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
  // Threshold calibrated for the bundled BGE base embeddings; below it a
  // specialized route is too weak and arbitrates back to chat.
  if (route !== 'chat' && (topRaw < 0.57 || topRaw - secondRaw < 0.02)) {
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

  // Dynamic orchestration: decide how much model work this turn needs. Low
  // confidence falls back to a fast draft followed by the complete reply; a
  // story needs its private outline phase first, so it always takes the full
  // path directly.
  const orchestrationRanked = Object.entries(orchestrationResult.raw).sort(
    (a, b) => b[1] - a[1],
  )
  const orchestrationMargin =
    (orchestrationRanked[0]?.[1] ?? 0) - (orchestrationRanked[1]?.[1] ?? 0)
  let orchestration: OrchestrationMode =
    orchestrationResult.confidence >= 0.55 && orchestrationMargin >= 0.02
      ? orchestrationResult.choice
      : 'quick_then_full'
  if (route === 'story') {
    orchestration = 'story_serial'
  } else if (route === 'calc') {
    // Deterministic calculation is settled before any draft; a quick guess
    // followed by a full reply would be two generations for one fact.
    orchestration = 'full_direct'
  } else if (orchestration === 'story_serial') {
    orchestration = 'full_direct'
  } else if (orchestration === 'full_direct' && (useKnowledge || imageAction === 'observe')) {
    // Knowledge retrieval and image observation run in the background while a
    // fast answer is shown first. Deterministic calculation keeps full_direct:
    // a draft before the verified result is ready is just a guess.
    orchestration = 'quick_then_full'
  }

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
    orchestration,
    orchestrationQuestion: {
      choice: orchestration,
      scores: orchestrationResult.scores as Record<OrchestrationMode, number>,
      confidence: orchestrationResult.confidence,
      margin: orchestrationMargin,
    },
    complexity,
    complexityScores: complexityProbs as Record<number, number>,
    arbitrated,
    source: 'semantic-decision-model',
  }
}

export type ProactiveAction = 'speak' | 'wait'

export interface ProactiveDecision {
  action: ProactiveAction
  speak: boolean
  scores: Record<ProactiveAction, number>
  raw: Record<ProactiveAction, number>
  confidence: number
  margin: number
  reason: ProactiveAction | 'uncertain' | 'unavailable'
  source: 'semantic-decision-model' | 'unavailable'
}

/**
 * Jev-style gate for proactive conversation: decide whether the latest
 * background inner activity is a good enough reason to initiate a message.
 * A missing embedder or uncertain verdict stays silent instead of interrupting.
 */
export async function decideProactive(
  thought: string,
  recent: Array<{ role: string; content: string }> = [],
): Promise<ProactiveDecision> {
  const fallback = (reason: ProactiveDecision['reason']): ProactiveDecision => ({
    action: 'wait',
    speak: false,
    scores: { speak: 0, wait: 1 },
    raw: { speak: 0, wait: 1 },
    confidence: 1,
    margin: 0,
    reason,
    source: reason === 'unavailable' ? 'unavailable' : 'semantic-decision-model',
  })
  const active = getActiveEmbeddings()
  const cleanThought = thought.trim()
  if (!active || !cleanThought) return fallback('unavailable')
  try {
    const embeddings = active.embeddings
    const embedderId = active.id
    const isEn = embedderId.includes('-en-')
    const recentText = recent
      .slice(-4)
      .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.content.replace(/\s+/g, ' ').slice(0, 120)}`)
      .join('\n')
    const payload = isEn
      ? `Recent chat:\n${recentText || '(none)'}\nBackground inner activity: ${cleanThought}`
      : `最近的聊天：\n${recentText || '（还没有聊天）'}\n后台内心活动：${cleanThought}`
    const [rawQuery] = await embeddings.embedDocuments([payload])
    const queryVec = normalize(rawQuery ?? [])
    const result = await askCategorical<ProactiveAction>(
      embeddings,
      embedderId,
      'proactive',
      queryVec,
    )
    const confident =
      result.choice === 'speak' && result.confidence >= 0.5 && result.margin >= 0.015
    const action: ProactiveAction = confident ? 'speak' : 'wait'
    return {
      action,
      speak: action !== 'wait',
      scores: result.scores as Record<ProactiveAction, number>,
      raw: result.raw as Record<ProactiveAction, number>,
      confidence: result.confidence,
      margin: result.margin,
      reason: action !== 'wait' ? action : result.choice === 'wait' ? 'wait' : 'uncertain',
      source: 'semantic-decision-model',
    }
  } catch (err) {
    console.warn('proactive decision unavailable', err)
    return fallback('unavailable')
  }
}

export type AnswerVerdict = 'accept' | 'revise' | 'leak'

export interface AnswerDecision {
  choice: AnswerVerdict
  scores: Record<AnswerVerdict, number>
  raw: Record<AnswerVerdict, number>
  confidence: number
  margin: number
  accepted: boolean
  reason: 'accepted' | 'revise' | 'leak' | 'uncertain' | 'unavailable'
  source: 'semantic-decision-model' | 'unavailable'
}

/**
 * Jev-style post-generation adjudication of a candidate reply.
 *
 * The same local semantic decision model evaluates the (user request, candidate
 * reply) pair for adequacy/coherence and for exposure of hidden notes, outlines
 * or system prompts. It returns a structured verdict with scores/confidence;
 * the caller regenerates once when the verdict rejects the candidate. No regex
 * or keyword matching is used here (the existing deterministic sanitizer stays
 * as a separate safety net).
 */
export async function judgeAnswer(userText: string, replyText: string): Promise<AnswerDecision> {
  const fallback = (reason: AnswerDecision['reason']): AnswerDecision => ({
    choice: 'accept',
    scores: { accept: 1, revise: 0, leak: 0 },
    raw: { accept: 1, revise: 0, leak: 0 },
    confidence: 1,
    margin: 0,
    accepted: reason === 'accepted' || reason === 'unavailable',
    reason,
    source: reason === 'unavailable' ? 'unavailable' : 'semantic-decision-model',
  })
  const active = getActiveEmbeddings()
  if (!active || !userText.trim() || !replyText.trim()) return fallback('unavailable')
  try {
    const embeddings = active.embeddings
    const embedderId = active.id
    const isEn = embedderId.includes('-en-')
    const pair = isEn
      ? `User question: ${userText.trim()}\nCandidate answer: ${replyText.trim().slice(0, 900)}`
      : `用户问题：${userText.trim()}\n候选回答：${replyText.trim().slice(0, 900)}`
    const [rawQuery] = await embeddings.embedDocuments([pair])
    const queryVec = normalize(rawQuery ?? [])
    const result = await askCategorical<AnswerVerdict>(embeddings, embedderId, 'answer', queryVec)
    const leakRaw = result.raw.leak ?? 0
    const acceptRaw = result.raw.accept ?? 0
    const reviseRaw = result.raw.revise ?? 0
    const leak = leakRaw >= 0.78 && leakRaw - Math.max(acceptRaw, reviseRaw) >= 0.02
    const accepted =
      !leak && result.choice === 'accept' && result.confidence >= 0.5 && result.margin >= 0.012
    const reason: AnswerDecision['reason'] = leak
      ? 'leak'
      : accepted
        ? 'accepted'
        : result.choice === 'revise'
          ? 'revise'
          : 'uncertain'
    return {
      choice: leak ? 'leak' : result.choice,
      scores: result.scores as Record<AnswerVerdict, number>,
      raw: result.raw as Record<AnswerVerdict, number>,
      confidence: result.confidence,
      margin: result.margin,
      accepted,
      reason,
      source: 'semantic-decision-model',
    }
  } catch (err) {
    console.warn('answer adjudication unavailable', err)
    return fallback('unavailable')
  }
}

export interface AnswerVerification {
  correct: boolean
  choice: 'correct' | 'incorrect'
  scores: Record<'correct' | 'incorrect', number>
  raw: Record<'correct' | 'incorrect', number>
  confidence: number
  margin: number
  reason: 'correct' | 'incorrect' | 'uncertain' | 'unavailable'
  source: 'semantic-decision-model' | 'unavailable'
}

/**
 * Jev-style post-answer correctness check against the user question, the
 * hidden verified facts/knowledge/observation, and the model's own reply.
 * Only a confident "incorrect" verdict requests a follow-up correction turn;
 * uncertain cases keep the answer to avoid churn.
 */
export async function verifyAnswer(
  userText: string,
  answerText: string,
  referenceText = '',
): Promise<AnswerVerification> {
  const fallback = (reason: AnswerVerification['reason']): AnswerVerification => ({
    correct: true,
    choice: 'correct',
    scores: { correct: 1, incorrect: 0 },
    raw: { correct: 1, incorrect: 0 },
    confidence: 1,
    margin: 0,
    reason,
    source: reason === 'unavailable' ? 'unavailable' : 'semantic-decision-model',
  })
  const active = getActiveEmbeddings()
  if (!active || !userText.trim() || !answerText.trim()) return fallback('unavailable')
  try {
    const embeddings = active.embeddings
    const embedderId = active.id
    const isEn = embedderId.includes('-en-')
    const reference = referenceText.trim() || (isEn ? 'none' : '无')
    const payload = isEn
      ? `User question: ${userText.trim()}\nReference: ${reference.slice(0, 700)}\nAnswer: ${answerText.trim().slice(0, 900)}`
      : `用户问题：${userText.trim()}\n参考事实：${reference.slice(0, 700)}\n回答：${answerText.trim().slice(0, 900)}`
    const [rawQuery] = await embeddings.embedDocuments([payload])
    const queryVec = normalize(rawQuery ?? [])
    const result = await askCategorical<'correct' | 'incorrect'>(
      embeddings,
      embedderId,
      'verify',
      queryVec,
    )
    // Numeric contradiction guard for verified calculation facts (for
    // example `68-19 = 49`): if the reply states different numbers and omits
    // the verified result, treat it as incorrect even when semantic scores
    // cannot distinguish similar digits.
    const refNumbers = referenceText.match(/=\s*(-?\d+(?:\.\d+)?)/g) ?? []
    const lastRef = refNumbers.at(-1)
    const expected = lastRef ? Number(lastRef.replace(/^=\s*/, '')) : null
    const answerNumbers = (answerText.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
    const numericMismatch =
      expected !== null &&
      Number.isFinite(expected) &&
      answerNumbers.length > 0 &&
      !answerNumbers.some((n) => Math.abs(n - expected) < 1e-9)
    const incorrect =
      numericMismatch ||
      (result.choice === 'incorrect' && result.confidence >= 0.6 && result.margin >= 0.025)
    return {
      correct: !incorrect,
      choice: result.choice,
      scores: result.scores as Record<'correct' | 'incorrect', number>,
      raw: result.raw as Record<'correct' | 'incorrect', number>,
      confidence: result.confidence,
      margin: result.margin,
      reason: incorrect ? 'incorrect' : result.choice === 'correct' ? 'correct' : 'uncertain',
      source: 'semantic-decision-model',
    }
  } catch (err) {
    console.warn('answer verification unavailable', err)
    return fallback('unavailable')
  }
}
