import { create } from 'zustand'
import {
  LANG,
  MODEL_KEY,
  clampSettings,
  defaultSettings,
  loadSavedMessages,
  loadSavedSettings,
  saveMessages,
  saveSettings,
  type Manifest,
  type Settings,
} from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { MODEL_PROMPT_PROFILE, PROMPTS, type ModePlan } from '@/lib/prompt-config'
import { compileTurnPlan, type TurnPlan } from '@/lib/turn-plan'
import {
  disposeAgentRuntime,
  getAgentRuntime,
  type AgentAction,
  type AgentEvent,
  type AgentGenerateRequest,
  type AgentRuntimeClient,
} from '@/lib/agent-runtime'
import {
  appendMindTrace,
  clearMindTrace,
  clearThoughtTrace,
  loadMindTrace,
  loadThoughtTraceMap,
  makeThoughtTraceEntry,
  saveThoughtTrace,
  type ThoughtTraceEntry,
} from '@/lib/thought-trace'
import { deleteModelWeightsFromCache, estimateCacheBytes, getModelCacheState } from '@/lib/cache'
import { loadRuntime } from '@/lib/loader'
import { HaidassTokenizer } from '@/lib/tokenizer'
import type { BackendKind } from '@/lib/engine/types'
import { ChatClient } from '@/lib/chat-client'
import type { GenerationHandle, GenerationLane } from '@/lib/stream-protocol'
import type { TokenEmbedder } from '@/lib/embedder'
import { newMessageId, type ChatMessage } from '@/lib/inference'
import { initialTurn, transitionTurn, type TurnEvent, type TurnPhase, type TurnState } from '@/lib/turn-state'
import { commitTurn } from '@/lib/turn-commit'
import { inputSession } from '@/lib/input-session'
import { StableTextStream } from '@/lib/stable-stream'
import { getStreamMetrics, type StreamMetric } from '@/lib/stream-metrics'
import { buildContext, composeSystem } from '@/lib/context'
import { buildCalculationBlock, evaluateMathRequest } from '@/lib/calculator'
import {
  decideProactive,
  decideTurn,
  judgeAnswer,
  verifyAnswer,
  type AnswerDecision,
} from '@/lib/decision'
import {
  buildKnowledgeBlock,
  hasEnabledKnowledgePacks,
  installEssentialKnowledgePacks,
  refreshKnowledgeEmbeddings,
  retrieveKnowledge,
} from '@/lib/knowledge'
import {
  CALC_MODEL,
  buildSmallCalcFact,
  downloadSmallModel,
  getSmallModelStatus,
  runOneOffCalculation,
} from '@/lib/small-model'
import { downloadVisionModel, getVisionStatus, observeImage } from '@/lib/vision'
import { cancelSlowReply, disposeSlowModel, generateSlowReply, isSlowModelCached } from '@/lib/slow-model'
import { getOutdatedModelSignature } from '@/lib/model-updates'
import {
  STORY_MODEL,
  disposeStoryModel,
  generateStoryPart,
  isStoryModelCached,
} from '@/lib/story-model'
import {
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  clearAttachments,
  deleteAttachment,
  loadAttachmentBlob,
  saveAttachment,
  type AttachmentMeta,
} from '@/lib/attachments'
import { disposeMemoryEmbedder, loadMemoryEmbedder, type MemoryEmbedder } from '@/lib/embed-model'
import { hasSeenOnboarding, markOnboardingSeen } from '@/lib/onboarding'
import {
  sanitizeAssistantReply,
  sanitizeProactiveReply,
  sanitizeStoryOutline,
} from '@/lib/dialogue'
import {
  buildReplySystem,
  clearBackgroundThought,
  clearInnerActivity,
  loadConversationState,
  loadInnerActivityMap,
  observeAssistantTurn,
  observeBackgroundThought,
  observeInnerThought,
  observePrediction,
  observeUserTurn,
  resetConversationState,
  saveInnerActivity,
} from '@/lib/conversation'
import { buildIdentityBlock, loadIdentity, saveIdentity } from '@/lib/identity'
import type { LegalDocId } from '@/lib/legal'
import {
  addMessagesToMemory,
  clearMemory as clearMemoryStore,
  disposeMemoryRuntime,
  getMemoryCount,
  initMemory,
  retrieveRelevantMemory,
} from '@/lib/memory'
import {
  ENERGY_DECISION_COST,
  ENERGY_PROFILES,
  ENERGY_SPEAK_COST,
  ENERGY_STIMULUS_INPUT,
  ENERGY_THINK_COST,
  energyAfterUserMessage,
  energyTier,
  nextMindDelay,
  relaxEnergy,
  spendEnergy,
  stimulateEnergy,
} from '@/lib/energy'
import {
  isDuplicateThought,
  loadNotifyEnabled,
  loadProactiveEnabled,
  loadProactiveFrequency,
  notificationSupport,
  requestNotificationPermission,
  saveNotifyEnabled,
  saveProactiveEnabled,
  saveProactiveFrequency,
  showBrowserNotification,
  type NotificationPermissionState,
  type ProactiveFrequency,
} from '@/lib/proactive'
import {
  createSpeechStream,
  loadAutoSpeak,
  requestMicrophonePermission,
  saveAutoSpeak,
  stopAllSpeech,
  type SpeechStream,
} from '@/lib/speech'

const copy = COPY[LANG]
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

let chatClient: ChatClient | null = null
let tokenizer: HaidassTokenizer | null = null
let embedder: TokenEmbedder | null = null
let speechStream: SpeechStream | null = null
let conversationEpoch = 0

/** Cancellation belongs to one foreground turn, never to a shared global. */
interface TurnRun {
  halt: boolean
  detached: boolean
  epoch: number
}

let activeRun: TurnRun | null = null

function beginTurnRun(): TurnRun {
  const run: TurnRun = { halt: false, detached: false, epoch: conversationEpoch }
  activeRun = run
  return run
}

/** Stop the current turn but keep its ownership so it can commit a partial reply. */
function stopActiveRun(): void {
  if (activeRun) activeRun.halt = true
}

/** Supersede the current turn so every pending async path becomes inert. */
function detachActiveRun(): void {
  if (!activeRun) return
  activeRun.detached = true
  activeRun = null
}

function releaseTurnRun(run: TurnRun): void {
  if (activeRun === run) activeRun = null
}
let initPromise: Promise<void> | null = null
let lastActivityAt = Date.now()
let modelUpdateDepth = 0
let activeTurn: TurnState = initialTurn('')
let draftWarmTimer: number | null = null
let draftWarmEpoch = 0
let mindEnergy = ENERGY_PROFILES[loadProactiveFrequency()].target
let mindEnergyAt = Date.now()

function quickReplyNote(): string {
  return PROMPTS.quick_reply_note
}

function cancelDraftWarm(): void {
  draftWarmEpoch += 1
  if (draftWarmTimer !== null) {
    window.clearTimeout(draftWarmTimer)
    draftWarmTimer = null
  }
  chatClient?.cancelDraft()
}

async function warmDraftPrefix(value: string, epoch: number): Promise<void> {
  const state = useChatStore.getState()
  const text = value.trim()
  if (
    epoch !== draftWarmEpoch ||
    !text ||
    state.phase !== 'ready' ||
    state.busy ||
    state.modelUpdating ||
    state.onboardOpen ||
    !chatClient ||
    !tokenizer ||
    !state.manifest
  )
    return
  const draftMessage: ChatMessage = { id: 'draft', role: 'user', content: text }
  try {
    const ctx = await buildContext({
      tokenizer,
      embedder,
      history: [...state.messages, draftMessage],
      settings: { ...state.settings, maxNew: Math.min(state.settings.maxNew, 28) },
      maxSeq: state.manifest.maxSeq || 2048,
      systemBlock: `${buildReplySystem()}\n${quickReplyNote()}`,
      identityBlock: buildIdentityBlock(loadIdentity()),
      readOnly: true,
    })
    const now = useChatStore.getState()
    if (
      epoch !== draftWarmEpoch ||
      now.busy ||
      now.phase !== 'ready' ||
      now.modelUpdating ||
      now.input.trim() !== text ||
      ctx.ids.length < 2
    )
      return
    chatClient?.prefetchDraft(ctx.ids)
  } catch (err) {
    console.warn('draft prefix warm failed', err)
  }
}

function scheduleDraftWarm(value: string): void {
  if (draftWarmTimer !== null) {
    window.clearTimeout(draftWarmTimer)
    draftWarmTimer = null
  }
  const epoch = ++draftWarmEpoch
  if (!value.trim()) {
    chatClient?.cancelDraft()
    return
  }
  draftWarmTimer = window.setTimeout(() => {
    draftWarmTimer = null
    void warmDraftPrefix(value, epoch)
  }, 600)
}

interface MainGenerationOptions {
  ids: number[]
  settings: Settings
  maxNew: number
  lane?: GenerationLane
  stopAtSentence?: boolean
  onToken?: (text: string, tokens: number) => void
  shouldStop?: () => boolean
}

/** Stream one request through the worker lane; cancellation stops the worker loop. */
async function runMainTokens(opts: MainGenerationOptions): Promise<{ text: string; tokens: number; stopped: boolean }> {
  const client = chatClient
  const tok = tokenizer
  if (!client || !tok) throw new Error('main engine not ready')
  if (opts.shouldStop?.()) return { text: '', tokens: 0, stopped: true }
  return await new Promise((resolve, reject) => {
    const gen: number[] = []
    let stopped = false
    let handle: GenerationHandle | null = null
    handle = client.generate(
      {
        lane: opts.lane ?? 'chat',
        inputIds: opts.ids,
        maxNewTokens: opts.maxNew,
        temperature: opts.settings.temperature,
        topP: opts.settings.topP,
        repPenalty: opts.settings.repPenalty,
        stopAtSentence: opts.stopAtSentence,
      },
      {
        onToken: (ev) => {
          if (ev.tokenId !== undefined) gen.push(ev.tokenId)
          const text = tok.decode(gen)
          opts.onToken?.(text, gen.length)
          if (opts.shouldStop?.()) {
            stopped = true
            handle?.cancel()
          }
          if (opts.stopAtSentence && gen.length >= 4) {
            const trimmed = text.trim()
            if (trimmed && /[。！？!?]\s*$/.test(trimmed)) return false
          }
          return undefined
        },
        onDone: () => {
          resolve({ text: tok.decode(gen), tokens: gen.length, stopped })
        },
        onCancelled: (ev) => {
          const ids = ev.tokenIds ?? gen
          resolve({ text: tok.decode(ids), tokens: ids.length, stopped: stopped || !!opts.shouldStop?.() })
        },
        onError: (err) => reject(err),
      },
    )
  })
}

async function runMainReply(opts: {
  system: string
  user: string
  settings: Settings
  maxNew: number
  lane?: GenerationLane
  onToken?: (text: string, tokens: number) => void
  shouldStop?: () => boolean
}): Promise<{ text: string; tokens: number; stopped: boolean }> {
  const tok = tokenizer
  if (!tok) throw new Error('main tokenizer not ready')
  const prompt =
    `<|im_start|>system\n${opts.system}<|im_end|>\n` +
    `<|im_start|>user\n${opts.user}<|im_end|>\n` +
    `<|im_start|>assistant\n`
  return runMainTokens({
    ids: tok.encode(prompt),
    settings: opts.settings,
    maxNew: opts.maxNew,
    lane: opts.lane,
    onToken: opts.onToken,
    shouldStop: opts.shouldStop,
  })
}

let continuousTimer: number | null = null
let continuousEpoch = 0
let activeContinuousRun = 0
let nextContinuousRunId = 0
let continuousFailures = 0
let outdatedSignature = ''
let storyDownloadResolver: ((ok: boolean) => void) | null = null
function askStoryDownloadConfirm(): Promise<boolean> {
  return new Promise((resolve) => {
    storyDownloadResolver?.(false)
    storyDownloadResolver = resolve
    useChatStore.setState({ alert: 'storyDownload' })
  })
}
function dismissedUpdateKey(): string {
  return `hd-model-update-dismissed-${MODEL_KEY}`
}
function loadDismissedUpdate(): string {
  try {
    return localStorage.getItem(dismissedUpdateKey()) ?? ''
  } catch {
    return ''
  }
}
function saveDismissedUpdate(signature: string): void {
  try {
    localStorage.setItem(dismissedUpdateKey(), signature)
  } catch {
    // storage disabled
  }
}
const initialContinuous = loadConversationState()
let predictedInput = initialContinuous.prediction
let predictedReply = initialContinuous.predictionReply

function normalizedSpeech(value: string): string {
  return value.replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase()
}

function cleanPrediction(raw: string): string {
  return raw
    .replace(/<\|[^>]*\|>/g, '')
    .replace(/\uFFFD/g, '')
    .split(/\n+/)[0]
    .replace(/[“”"'「」『』]/g, '')
    .replace(/^(?:我猜|猜你|大概|可能|用户|对方|我|你|助手|user|assistant)\s*[:：，,]?\s*/i, '')
    .replace(/\s*这句.*$/, '')
    .trim()
    .slice(0, 120)
}

const AVAILABLE_MODE_MODELS = ['chat', ...(LANG === 'zh' ? ['story-expert'] : [])]

async function resolveModePlan(route: string): Promise<ModePlan> {
  const modes = MODEL_PROMPT_PROFILE.modes ?? {}
  const runtime = await getAgentRuntime()
  return await runtime.invokeModule<ModePlan>('agent_mode', 'resolve', {
    route,
    modes,
    prompts: PROMPTS,
    available_models: AVAILABLE_MODE_MODELS,
  })
}

function cleanInnerThought(raw: string): string {
  return raw
    .replace(/<\|[^>]*\|>/g, '')
    .replace(/\uFFFD/g, '')
    .split(/\n+/)[0]
    .replace(/^(?:内心|心里|想法|inner|thought)\s*[:：]\s*/i, '')
    .replace(/[“”"'「」『』]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
}

function publishMindEnergy(): number {
  const state = useChatStore.getState()
  const now = Date.now()
  mindEnergy = relaxEnergy(mindEnergy, now - mindEnergyAt, state.proactiveFrequency)
  mindEnergyAt = now
  const rounded = Math.round(mindEnergy)
  if (useChatStore.getState().thoughtEnergy !== rounded) {
    useChatStore.setState({ thoughtEnergy: rounded })
  }
  return mindEnergy
}

function addMindEnergy(amount: number): number {
  const state = useChatStore.getState()
  const now = Date.now()
  const base = relaxEnergy(mindEnergy, now - mindEnergyAt, state.proactiveFrequency)
  mindEnergy = amount >= 0 ? stimulateEnergy(base, amount) : spendEnergy(base, -amount)
  mindEnergyAt = now
  const rounded = Math.round(mindEnergy)
  if (useChatStore.getState().thoughtEnergy !== rounded) {
    useChatStore.setState({ thoughtEnergy: rounded })
  }
  return mindEnergy
}

function resetMindEnergyForMessage(): void {
  const state = useChatStore.getState()
  mindEnergy = energyAfterUserMessage(state.proactiveFrequency)
  mindEnergyAt = Date.now()
  if (useChatStore.getState().thoughtEnergy !== Math.round(mindEnergy)) {
    useChatStore.setState({ thoughtEnergy: Math.round(mindEnergy) })
  }
}

function clearContinuousTimer(): void {
  if (continuousTimer !== null) {
    window.clearTimeout(continuousTimer)
    continuousTimer = null
  }
  continuousEpoch += 1
}

function pauseContinuous(): void {
  clearContinuousTimer()
  if (activeContinuousRun) chatClient?.cancelStage()
}

function recordMindEntry(label: string, text: string, meta?: string): void {
  const entry = makeThoughtTraceEntry('mind', label, text, meta)
  const next = appendMindTrace(entry, useChatStore.getState().mindTrace)
  useChatStore.setState({ mindTrace: next })
}

const MIND_PURPOSE_LABELS: Record<string, string> = {
  predict_input: copy.traceMindPrediction,
  predict_reply: copy.traceMindPrediction,
  summarize: copy.traceMindSummary,
  proactive_candidate: copy.traceMindCandidate,
  reflect: copy.traceMindReflection,
}

function traceBackgroundActions(actions: AgentAction[] | undefined, energy: number): void {
  if (!actions?.length) return
  const tier = energyTier(energy)
  for (const raw of actions) {
    if (raw.type !== 'background_step_finished') continue
    const action = raw as {
      cycle_id?: unknown
      step?: unknown
      purpose?: unknown
      text?: unknown
    }
    const purpose = typeof action.purpose === 'string' ? action.purpose : ''
    const label = MIND_PURPOSE_LABELS[purpose] ?? copy.traceMindCycle
    const text = typeof action.text === 'string' && action.text.trim() ? action.text.trim() : '—'
    recordMindEntry(
      label,
      text,
      `cycle=${String(action.cycle_id ?? '')} · step=${String(action.step ?? '')} · purpose=${purpose} · tier=${tier}`,
    )
  }
}

function scheduleContinuous(minDelay = 0): void {
  if (continuousTimer !== null) {
    window.clearTimeout(continuousTimer)
    continuousTimer = null
  }
  const state = useChatStore.getState()
  if (
    !state.proactiveEnabled ||
    state.phase !== 'ready' ||
    state.busy ||
    state.onboardOpen ||
    state.modelUpdating
  )
    return
  const level = publishMindEnergy()
  const hasCandidate =
    !state.input.trim() && !!loadConversationState().backgroundThought.trim()
  const delay = Math.max(
    minDelay,
    nextMindDelay(level, state.proactiveFrequency, hasCandidate),
  )
  continuousTimer = window.setTimeout(() => {
    continuousTimer = null
    void runMindWake()
  }, delay)
}

async function runMindWake(): Promise<void> {
  if (activeContinuousRun) {
    scheduleContinuous(1_500)
    return
  }
  const state = useChatStore.getState()
  if (
    !state.proactiveEnabled ||
    state.phase !== 'ready' ||
    state.busy ||
    state.onboardOpen ||
    state.modelUpdating
  ) {
    if (state.phase === 'ready' && state.proactiveEnabled) {
      scheduleContinuous(1_500)
    }
    return
  }
  const level = publishMindEnergy()
  const thought = loadConversationState().backgroundThought.trim()
  if (thought && !state.input.trim()) {
    const threshold = ENERGY_PROFILES[state.proactiveFrequency].speakThreshold
    if (level >= threshold) await runProactive()
    else scheduleContinuous()
    return
  }
  await runContinuous()
}

function agentSnapshotKey(session: string): string {
  return `hd-agent-runtime-v1-${session}`
}

function loadAgentSnapshot(session: string): unknown {
  try {
    const raw = localStorage.getItem(agentSnapshotKey(session))
    return raw ? (JSON.parse(raw) as unknown) : undefined
  } catch {
    return undefined
  }
}

function saveAgentSnapshot(session: string, state: unknown): void {
  if (!state) return
  try {
    localStorage.setItem(agentSnapshotKey(session), JSON.stringify(state))
  } catch {
    // storage disabled
  }
}

async function resetAgentRuntimeSession(): Promise<void> {
  const session = `continuous-${MODEL_KEY}`
  try {
    localStorage.removeItem(agentSnapshotKey(session))
  } catch {
    // storage disabled
  }
  try {
    const runtime = await getAgentRuntime()
    await runtime.closeSession(session)
  } catch {
    // runtime not loaded yet
  }
}

async function runContinuous(): Promise<void> {
  if (activeContinuousRun) return
  const state = useChatStore.getState()
  if (
    !state.proactiveEnabled ||
    state.phase !== 'ready' ||
    state.busy ||
    state.onboardOpen ||
    state.modelUpdating
  ) {
    return
  }
  if (!tokenizer || !state.manifest) return
  const epoch = continuousEpoch
  const runId = ++nextContinuousRunId
  activeContinuousRun = runId
  useChatStore.setState({ mindActive: true })
  const shouldStop = () => {
    const now = useChatStore.getState()
    return (
      epoch !== continuousEpoch ||
      now.busy ||
      now.modelUpdating ||
      !now.proactiveEnabled ||
      now.onboardOpen
    )
  }
  const recent = state.messages
    .slice(-4)
    .map((m) => `${m.role === 'user' ? '对方' : '我'}：${m.content.replace(/\s+/g, ' ').slice(0, 160)}`)
    .join('\n')
  const draft = state.input.trim().slice(0, 160)
  const settings = state.settings
  try {
    const runtime = await getAgentRuntime()
    const session = `continuous-${MODEL_KEY}`
    await runtime.ensureSession(
      session,
      MODEL_PROMPT_PROFILE.model_id,
      loadAgentSnapshot(session),
    )
    if (shouldStop()) return
    let response = await runtime.dispatch(session, {
      type: 'background_tick',
      idle_ms: Math.max(0, Date.now() - lastActivityAt),
    })
    for (let stepCount = 0; stepCount < 32; stepCount += 1) {
      const generate = (response.actions ?? []).find(
        (action): action is AgentGenerateRequest =>
          action.type === 'generate' && action.kind === 'Background',
      )
      if (!generate) break
      if (shouldStop()) {
        await runtime.dispatch(session, { type: 'interrupt' })
        return
      }
      const purpose = generate.background_purpose
      const contextParts = [
        recent
          ? LANG === 'zh'
            ? `最近的聊天：\n${recent}`
            : `Recent conversation:\n${recent}`
          : '',
        generate.thought_context
          ? LANG === 'zh'
            ? `上一阶段：\n${generate.thought_context}`
            : `Previous step:\n${generate.thought_context}`
          : '',
        purpose === 'predict_input' && draft
          ? LANG === 'zh'
            ? `对方正在输入：${draft}`
            : `They are typing: ${draft}`
          : '',
      ].filter(Boolean)
      const user = contextParts.join('\n') || (LANG === 'zh' ? '（还没有聊天）' : '(no messages yet)')
      const maxNew = generate.max_new_tokens ?? 48
      let next: typeof response
      try {
        const result = await runMainReply({
          system: generate.system_prompt || '',
          user,
          settings: { ...settings, maxNew },
          maxNew,
          lane: 'stage',
          shouldStop,
        })
        if (shouldStop() || result.stopped) {
          await runtime.dispatch(session, { type: 'interrupt' })
          return
        }
        let text = result.text
        if (purpose === 'predict_input') text = cleanPrediction(text)
        else if (purpose === 'proactive_candidate') text = cleanInnerThought(text)
        else text = sanitizeAssistantReply(text)
        next = await runtime.dispatch(session, {
          type: 'model_done',
          request_id: generate.request_id,
          text,
        })
      } catch (err) {
        next = await runtime.dispatch(session, {
          type: 'model_error',
          request_id: generate.request_id,
          message: err instanceof Error ? err.message : String(err),
        })
      }
      traceBackgroundActions(next.actions, mindEnergy)
      response = next
    }
    if (shouldStop()) return
    const insights = response.insights
    if (insights) {
      recordMindEntry(
        copy.traceMindCycle,
        copy.proactiveEnergyNow.replace('{{energy}}', String(Math.round(publishMindEnergy()))),
        `tier=${energyTier(mindEnergy)} · cycles=${insights.completed_cycles}`,
      )
      const prediction = cleanPrediction(insights.prediction_input ?? '')
      const reply = sanitizeAssistantReply(insights.prediction_reply ?? '')
      if (prediction) {
        predictedInput = prediction
        predictedReply = reply
        observePrediction(prediction, reply)
      }
      const existing = loadConversationState()
      if (insights.reflection) {
        const reflection = cleanInnerThought(insights.reflection)
        if (reflection && !isDuplicateThought(reflection, existing.innerThoughts))
          observeInnerThought(reflection)
      }
      if (insights.proactive_candidate) {
        const candidate = sanitizeProactiveReply(
          cleanInnerThought(insights.proactive_candidate),
        )
        if (
          candidate &&
          !isDuplicateThought(candidate, existing.innerThoughts) &&
          !isDuplicateThought(candidate, [existing.backgroundThought])
        )
          observeBackgroundThought(candidate)
      }
      saveAgentSnapshot(session, await runtime.exportSession(session))
    }
    continuousFailures = 0
    addMindEnergy(-ENERGY_THINK_COST)
  } catch (err) {
    continuousFailures += 1
    addMindEnergy(-4)
    if (continuousFailures === 1) console.warn('continuous background activity failed', err)
  } finally {
    if (activeContinuousRun === runId) {
      activeContinuousRun = 0
      useChatStore.setState({ mindActive: false })
      if (epoch === continuousEpoch) {
        const backoff =
          continuousFailures > 0
            ? Math.min(30_000, 2000 * 2 ** continuousFailures)
            : 0
        scheduleContinuous(backoff)
      }
    }
  }
}

function noteUserActivity(stimulus = 0): void {
  lastActivityAt = Date.now()
  if (activeContinuousRun) pauseContinuous()
  if (stimulus > 0) addMindEnergy(stimulus)
  scheduleContinuous()
}

function cancelSpeech(): void {
  speechStream?.cancel()
  speechStream = null
  stopAllSpeech()
}

export type Phase = 'gate' | 'loading' | 'ready' | 'error' | 'paused'
export type AlertKind = 'newChat' | 'clearCache' | 'clearMemory' | 'storyDownload' | null

export interface ChatState {
  phase: Phase
  manifest: Manifest | null
  settings: Settings
  messages: ChatMessage[]
  innerMap: Record<string, string>
  thoughtTraceMap: Record<string, ThoughtTraceEntry[]>
  pendingTrace: ThoughtTraceEntry[]
  pendingInner: string
  innerActive: boolean
  queuedUserMessages: ChatMessage[]
  mindTrace: ThoughtTraceEntry[]
  mindActive: boolean
  streaming: string
  busy: boolean
  turnPhase: TurnPhase
  turnMetrics: StreamMetric | null
  status: string
  readyStatus: string
  loadText: string
  loadPct: number
  loadDownloading: boolean
  gateCached: boolean
  gateOutdated: boolean
  cacheState: 'cached' | 'not-cached'
  cacheBytes: number
  modelCacheEpoch: number
  modelUpdateAvailable: boolean
  modelUpdatesPending: boolean
  modelUpdating: boolean
  backend: BackendKind | null
  fallbackReason: string | null
  weightSource: 'cache' | 'network' | null
  error: string | null
  errorDetail: string | null
  genError: string | null
  input: string
  settingsOpen: boolean
  settingsTarget: 'update' | null
  settingsTab: 'chat' | 'models' | 'about'
  memoryOpen: boolean
  mobileThoughtOpen: boolean
  infoDoc: LegalDocId | null
  alert: AlertKind
  memoryCount: number
  autoSpeak: boolean
  notifyEnabled: boolean
  notifyPermission: NotificationPermissionState
  proactiveEnabled: boolean
  proactiveFrequency: ProactiveFrequency
  thoughtEnergy: number
  onboardOpen: boolean
  pendingAttachments: AttachmentMeta[]
  attachmentError: string | null
  calcPrompt: string | null
  calcPromptBusy: boolean
  calcPromptPct: number
  calcPromptError: string | null
  visionPrompt: boolean
  visionPromptBusy: boolean
  visionPromptPct: number
  visionPromptError: string | null
 
  init: () => Promise<void>
  loadModel: () => Promise<void>
  pausePage: () => void
  resumePage: () => Promise<void>
  confirmDownload: () => Promise<void>
  retryLoad: () => Promise<void>
  clearCacheAndRetry: () => Promise<void>
  clearCache: () => Promise<void>
  openSettings: (open: boolean, target?: 'update') => void
  openMemory: (open: boolean) => void
  openMobileThought: (open: boolean) => void
  setSettingsTab: (tab: 'chat' | 'models' | 'about') => void
  clearSettingsTarget: () => void
  confirmStoryDownload: () => void
  cancelStoryDownload: () => void
  checkModelUpdates: () => Promise<void>
  dismissModelUpdate: () => void
  beginModelUpdate: () => Promise<void>
  endModelUpdate: () => void
  openInfo: (doc: LegalDocId | null) => void
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void
  resetSettings: () => void
  setInput: (value: string) => void
  attachFiles: (files: File[]) => Promise<void>
  removeAttachment: (id: string) => Promise<void>
  confirmCalcModelDownload: () => Promise<void>
  cancelCalcModelPrompt: () => void
  confirmVisionModelDownload: () => Promise<void>
  cancelVisionPrompt: () => void
  send: (
    textOverride?: string,
    resume?: boolean,
    queuedMessage?: ChatMessage,
    supplementOverride?: string,
    duplexFromActive?: boolean,
  ) => Promise<void>
  bargeIn: () => void
  requestNewChat: () => void
  openAlert: (kind: AlertKind) => void
  confirmNewChat: () => Promise<void>
  clearMemory: () => void
  setAutoSpeak: (enabled: boolean) => void
  setNotifyEnabled: (enabled: boolean) => Promise<void>
  setProactiveEnabled: (enabled: boolean) => void
  setProactiveFrequency: (frequency: ProactiveFrequency) => void
  finishOnboarding: (options: {
    name: string
    proactive: boolean
    frequency: ProactiveFrequency
    notify: boolean
    autoSpeak?: boolean
    voice?: boolean
  }) => Promise<void>
  skipOnboarding: (name?: string) => void
}
 
const initialMessages: ChatMessage[] = loadSavedMessages()
const initialPermission = notificationSupport()
const initialNotifyPref = loadNotifyEnabled()

export const useChatStore = create<ChatState>()((set, get) => ({
  phase: 'gate',
  manifest: null,
  settings: defaultSettings(),
  messages: initialMessages,
  innerMap: loadInnerActivityMap(),
  thoughtTraceMap: loadThoughtTraceMap(),
  pendingTrace: [],
  pendingInner: '',
  innerActive: false,
  queuedUserMessages: [],
  mindTrace: loadMindTrace(),
  mindActive: false,
  streaming: '',
  busy: false,
  turnPhase: 'idle',
  turnMetrics: null,
  status: '',
  readyStatus: '',
  loadText: copy.loadingPreparing,
  loadPct: 0,
  loadDownloading: false,
  gateCached: false,
  gateOutdated: false,
  cacheState: 'not-cached',
  cacheBytes: 0,
  modelCacheEpoch: 0,
  modelUpdateAvailable: false,
  modelUpdatesPending: false,
  modelUpdating: false,
  backend: null,
  fallbackReason: null,
  weightSource: null,
  error: null,
  errorDetail: null,
  genError: null,
  input: '',
  settingsOpen: false,
  settingsTarget: null,
  settingsTab: 'chat',
  memoryOpen: false,
  mobileThoughtOpen: false,
  infoDoc: null,
  alert: null,
  memoryCount: 0,
  autoSpeak: loadAutoSpeak(),
  notifyEnabled: initialNotifyPref && initialPermission === 'granted',
  notifyPermission: initialPermission,
  proactiveEnabled: loadProactiveEnabled(),
  proactiveFrequency: loadProactiveFrequency(),
  thoughtEnergy: mindEnergy,
  onboardOpen: false,
  pendingAttachments: [],
  attachmentError: null,
  calcPrompt: null,
  calcPromptBusy: false,
  calcPromptPct: 0,
  calcPromptError: null,
  visionPrompt: false,
  visionPromptBusy: false,
  visionPromptPct: 0,
  visionPromptError: null,

  init: () => {
    if (initPromise) return initPromise
    initPromise = (async () => {
      const state = await getModelCacheState()
      set({
        gateCached: state === 'cached',
        gateOutdated: state === 'outdated',
        cacheState: state === 'cached' ? 'cached' : 'not-cached',
      })
      void estimateCacheBytes().then((cacheBytes) => set({ cacheBytes }))
      if (state === 'cached') await get().loadModel()
      else set({ phase: 'gate' })
    })()
    return initPromise
  },

  loadModel: async () => {
    chatClient?.dispose()
    chatClient = null
    tokenizer = null
    embedder = null
    cancelSpeech()
    conversationEpoch += 1
    detachActiveRun()
    set({
      phase: 'loading',
      error: null,
      errorDetail: null,
      genError: null,
      streaming: '',
      busy: false,
      queuedUserMessages: [],
      mindActive: false,
      status: '',
      readyStatus: '',
      loadText: copy.loadingPreparing,
      loadPct: 0,
      loadDownloading: false,
    })
    try {
      const runtime = await getAgentRuntime()
      runtime.initialize()
    } catch (err) {
      console.warn('agent runtime unavailable during model load', err)
    }
    try {
      const rt = await loadRuntime({
        onMeta: () => set({ loadText: copy.loadingTokenizer, loadPct: 0 }),
        onWeightsStart: (fromCache, total) =>
          set({
            loadText: copy.loadingWeights(fromCache, 0, total / 1e6),
            loadPct: 0,
            loadDownloading: !fromCache,
          }),
        onProgress: (got, total, fromCache) =>
          set({
            loadText: copy.loadingWeights(fromCache, got / 1e6, total / 1e6),
            loadPct: Math.min(100, Math.round((got / total) * 100)),
            loadDownloading: !fromCache,
          }),
        onEngine: () => set({ loadText: copy.loadingEngine, loadPct: 100 }),
      })
      chatClient = rt.client
      tokenizer = rt.tokenizer
      embedder = rt.embedder
      let memoryCount = 0
      try {
        let memoryEmbedder: MemoryEmbedder | null = null
        try {
          memoryEmbedder = await loadMemoryEmbedder({
            onStart: (fromCache, total) =>
              set({
                loadText: copy.loadingEmbed(fromCache, 0, total / 1e6),
                loadPct: fromCache ? 100 : 0,
                loadDownloading: !fromCache,
              }),
            onProgress: (got, total, fromCache) =>
              set({
                loadText: copy.loadingEmbed(fromCache, got / 1e6, total / 1e6),
                loadPct: Math.min(100, Math.round((got / total) * 100)),
                loadDownloading: !fromCache,
              }),
          })
        } catch (err) {
          console.warn('embedding model unavailable; using token embeddings', err)
        }
        memoryCount = await initMemory(rt.tokenizer, rt.embedder, memoryEmbedder)
      } catch (err) {
        console.warn('memory store init failed', err)
      }
      try {
        await refreshKnowledgeEmbeddings()
      } catch (err) {
        console.warn('knowledge embedding migration failed', err)
      }
      try {
        set({ loadText: copy.loadingKnowledge })
        await installEssentialKnowledgePacks(LANG)
      } catch (err) {
        console.warn('basic knowledge install failed', err)
      }
      const settings = clampSettings(loadSavedSettings() ?? {}, defaultSettings(rt.manifest))
      const readyStatus = copy.statusReady
      const cached = rt.weightSource === 'cache' || rt.cacheStored
      set({
        phase: 'ready',
        manifest: rt.manifest,
        settings,
        backend: rt.kind,
        fallbackReason: rt.fallbackReason,
        weightSource: rt.weightSource,
        cacheState: cached ? 'cached' : 'not-cached',
        gateCached: cached,
        gateOutdated: false,
        readyStatus,
        status: readyStatus,
        loadPct: 100,
        memoryCount,
        onboardOpen: !hasSeenOnboarding(),
      })
      void estimateCacheBytes().then((cacheBytes) => set({ cacheBytes }))
      lastActivityAt = Date.now()
      scheduleContinuous(1200)
      window.setTimeout(() => {
        void get().checkModelUpdates()
      }, 1200)
    } catch (err) {
      console.error(err)
      set({
        phase: 'error',
        error: copy.errorLoadBody,
        errorDetail: err instanceof Error ? err.message : String(err),
        loadText: '',
        loadPct: 0,
        loadDownloading: false,
      })
    }
  },

  pausePage: () => {
    const state = get()
    if (state.phase !== 'ready') return
    cancelSpeech()
    cancelDraftWarm()
    pauseContinuous()
    activeContinuousRun = 0
    conversationEpoch += 1
    detachActiveRun()
    chatClient?.dispose()
    chatClient = null
    tokenizer = null
    embedder = null
    void disposeStoryModel()
    void disposeSlowModel()
    disposeMemoryEmbedder()
    disposeMemoryRuntime()
    disposeAgentRuntime()
    set({
      phase: 'paused',
      settingsOpen: false,
      settingsTarget: null,
      onboardOpen: false,
      alert: null,
      calcPrompt: null,
      calcPromptBusy: false,
      visionPrompt: false,
      busy: false,
      streaming: '',
      queuedUserMessages: [],
      innerActive: false,
      mindActive: false,
      status: '',
      readyStatus: '',
      turnPhase: 'idle',
      turnMetrics: null,
      error: null,
      errorDetail: null,
      genError: null,
    })
  },

  resumePage: async () => {
    if (get().phase !== 'paused') return
    await get().loadModel()
  },

  confirmDownload: async () => {
    await get().loadModel()
  },

  retryLoad: async () => {
    await get().loadModel()
  },

  clearCacheAndRetry: async () => {
    await deleteModelWeightsFromCache()
    set({ modelCacheEpoch: get().modelCacheEpoch + 1 })
    await get().loadModel()
  },

  clearCache: async () => {
    await deleteModelWeightsFromCache()
    set({
      alert: null,
      gateCached: false,
      gateOutdated: false,
      cacheState: 'not-cached',
      cacheBytes: 0,
      modelCacheEpoch: get().modelCacheEpoch + 1,
      status: copy.cacheCleared,
      readyStatus: copy.cacheCleared,
    })
    await get().checkModelUpdates()
  },

  checkModelUpdates: async () => {
    if (get().modelUpdating) return
    outdatedSignature = await getOutdatedModelSignature(get().backend === 'webgpu')
    const pending = !!outdatedSignature
    const available = pending && outdatedSignature !== loadDismissedUpdate()
    set({ modelUpdateAvailable: available, modelUpdatesPending: pending })
  },

  dismissModelUpdate: () => {
    if (outdatedSignature) saveDismissedUpdate(outdatedSignature)
    set({ modelUpdateAvailable: false })
  },

  beginModelUpdate: async () => {
    modelUpdateDepth += 1
    if (modelUpdateDepth > 1) return
    lastActivityAt = Date.now()
    set({ modelUpdating: true })
    pauseContinuous()
    cancelSpeech()
    if (get().busy) {
      stopActiveRun()
      chatClient?.cancelAll()
      for (let i = 0; i < 250 && get().busy; i++) {
        await new Promise((resolve) => window.setTimeout(resolve, 20))
      }
    }
  },

  endModelUpdate: () => {
    if (modelUpdateDepth === 0) return
    modelUpdateDepth -= 1
    if (modelUpdateDepth > 0) return
    set({
      modelUpdating: false,
      status: get().readyStatus || '',
      modelCacheEpoch: get().modelCacheEpoch + 1,
    })
    void estimateCacheBytes().then((cacheBytes) => set({ cacheBytes }))
    scheduleContinuous()
    void get().checkModelUpdates()
  },

  openSettings: (open, target) => {
    if (!open) {
      set({ settingsOpen: false, settingsTarget: null })
      void get().checkModelUpdates()
      return
    }
    const permission = notificationSupport()
    set({
      settingsOpen: true,
      settingsTarget: target ?? null,
      settingsTab: target === 'update' ? 'models' : get().settingsTab,
      notifyPermission: permission,
      notifyEnabled: loadNotifyEnabled() && permission === 'granted',
    })
  },

  openMemory: (open) => {
    if (open) {
      set({ memoryOpen: true, settingsOpen: false, settingsTarget: null, mobileThoughtOpen: false })
      return
    }
    set({ memoryOpen: false })
  },

  openMobileThought: (open) => {
    set({ mobileThoughtOpen: open })
  },

  setSettingsTab: (tab) => set({ settingsTab: tab }),

  clearSettingsTarget: () => set({ settingsTarget: null }),

  confirmStoryDownload: () => {
    const resolve = storyDownloadResolver
    storyDownloadResolver = null
    set({ alert: null })
    resolve?.(true)
  },

  cancelStoryDownload: () => {
    const resolve = storyDownloadResolver
    storyDownloadResolver = null
    set({ alert: null })
    resolve?.(false)
  },

  openInfo: (doc) => {
    set({ infoDoc: doc })
  },

  setSetting: (key, value) => {
    const next = clampSettings({ ...get().settings, [key]: value }, defaultSettings(get().manifest))
    saveSettings(next)
    set({ settings: next })
  },

  resetSettings: () => {
    const next = defaultSettings(get().manifest)
    saveSettings(next)
    set({ settings: next })
  },

  setInput: (value) => {
    inputSession.updateDraft(value)
    set({ input: value, genError: null })
    noteUserActivity(ENERGY_STIMULUS_INPUT)
    scheduleDraftWarm(value)
  },
 
  bargeIn: () => {
    lastActivityAt = Date.now()
    cancelSpeech()
    pauseContinuous()
    if (get().busy) {
      stopActiveRun()
      chatClient?.cancelAll()
      cancelSlowReply()
      set({ status: '' })
    } else {
      scheduleContinuous(2000)
    }
  },

  attachFiles: async (files) => {
    const state = get()
    if (state.phase !== 'ready') return
    const room = MAX_ATTACHMENTS - state.pendingAttachments.length
    if (room <= 0) {
      set({ attachmentError: copy.imageLimitError(MAX_ATTACHMENTS) })
      return
    }
    const images = files.filter((f) => f.type.startsWith('image/')).slice(0, room)
    if (!images.length) {
      set({ attachmentError: copy.imageTypeError })
      return
    }
    const added: AttachmentMeta[] = []
    let error: string | null = null
    for (const file of images) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        error = copy.imageSizeError
        continue
      }
      try {
        added.push(await saveAttachment(file))
      } catch (err) {
        console.warn('attachment save failed', err)
        error = copy.imageSaveError
      }
    }
    set({
      pendingAttachments: [...get().pendingAttachments, ...added].slice(0, MAX_ATTACHMENTS),
      attachmentError: error,
    })
    if (added.length > 0 && !get().visionPrompt && !get().modelUpdating) {
      const vision = await getVisionStatus().catch(() => null)
      if (vision && !vision.cached && get().phase === 'ready' && !get().modelUpdating) {
        await get().beginModelUpdate()
        set({
          visionPrompt: true,
          visionPromptBusy: false,
          visionPromptPct: 0,
          visionPromptError: null,
        })
      }
    }
  },

  removeAttachment: async (id) => {
    await deleteAttachment(id)
    set({
      pendingAttachments: get().pendingAttachments.filter((a) => a.id !== id),
      attachmentError: null,
    })
  },

  cancelCalcModelPrompt: () => {
    set({ calcPrompt: null, calcPromptBusy: false, calcPromptError: null })
  },

  confirmCalcModelDownload: async () => {
    const text = get().calcPrompt
    if (!text || get().calcPromptBusy) return
    set({ calcPromptBusy: true, calcPromptPct: 0, calcPromptError: null })
    await get().beginModelUpdate()
    try {
      await downloadSmallModel(CALC_MODEL, {
        onProgress: (got, total) =>
          set({ calcPromptPct: total ? Math.round((got / total) * 100) : 0 }),
      })
      set({ calcPrompt: null, calcPromptBusy: false, calcPromptPct: 0 })
    } catch (err) {
      console.warn('small model download failed', err)
      set({
        calcPromptBusy: false,
        calcPromptError: copy.modelDownloadError,
      })
      get().endModelUpdate()
      return
    }
    get().endModelUpdate()
    void get().send(text, true)
  },

  confirmVisionModelDownload: async () => {
    if (!get().visionPrompt || get().visionPromptBusy) return
    set({ visionPromptBusy: true, visionPromptPct: 0, visionPromptError: null })
    try {
      await downloadVisionModel((got, total) =>
        set({ visionPromptPct: total ? Math.round((got / total) * 100) : 0 }),
      )
      set({ visionPrompt: false, visionPromptBusy: false, visionPromptPct: 0 })
      get().endModelUpdate()
    } catch (err) {
      console.warn('vision model download failed', err)
      set({ visionPromptBusy: false, visionPromptError: copy.modelDownloadError })
    }
  },

  cancelVisionPrompt: () => {
    if (get().visionPromptBusy) return
    set({ visionPrompt: false, visionPromptError: null })
    get().endModelUpdate()
  },

  send: async (textOverride, resume = false, queuedMessage, supplementOverride, duplexFromActive = false) => {
    const state = get()
    if (state.phase !== 'ready' || state.modelUpdating || !chatClient || !tokenizer || !state.manifest) return
    const pending = queuedMessage
      ? (queuedMessage.attachments ?? [])
      : resume
        ? []
        : state.pendingAttachments.slice(0, MAX_ATTACHMENTS)
    const rawContent = queuedMessage
      ? queuedMessage.content.trim()
      : (textOverride ?? state.input).trim()
    const content = rawContent || (pending.length ? copy.imageMessageFallback : '')
    if (!content) return
    lastActivityAt = Date.now()
    pauseContinuous()
    if (state.busy) {
      const userMsg: ChatMessage = {
        id: newMessageId(),
        role: 'user',
        content,
        attachments: pending.length ? pending : undefined,
      }
      let supplement = ''
      try {
        const runtime = await getAgentRuntime()
        const active = get()
        const plan = await runtime.invokeModule<{ supplement?: string }>(
          'duplex_input',
          'plan_submit',
          {
            active: true,
            partial: active.streaming,
            queued_count: active.queuedUserMessages.length,
          },
        )
        if (typeof plan.supplement === 'string') supplement = plan.supplement
      } catch (err) {
        console.warn('duplex input policy unavailable', err)
      }
      // The old turn may have committed while the async policy call was in
      // flight; always build the preemption snapshot from fresh state.
      const latest = get()
      const partial = latest.busy ? latest.streaming.trim() : ''
      if (!latest.busy) supplement = ''
      const partialId = partial ? newMessageId() : ''
      let nextTraceMap = latest.thoughtTraceMap
      if (partialId && latest.pendingTrace.length) {
        const carried = latest.pendingTrace.map((entry) =>
          entry.status === 'running'
            ? { ...entry, status: 'done' as const }
            : entry,
        )
        carried.push(
          makeThoughtTraceEntry(
            'duplex',
            copy.traceDuplexInterrupted,
            copy.traceDuplexText,
            'source=duplex_input.plan_submit',
            { status: 'done' },
          ),
        )
        nextTraceMap = saveThoughtTrace(partialId, carried, nextTraceMap)
      }
      const keptMessages: ChatMessage[] = partial
        ? [
            ...latest.messages,
            { id: partialId, role: 'assistant' as const, content: partial },
          ]
        : latest.messages
      conversationEpoch += 1
      detachActiveRun()
      saveMessages(keptMessages)
      cancelSpeech()
      set({
        messages: keptMessages,
        thoughtTraceMap: nextTraceMap,
        streaming: '',
        busy: false,
        pendingTrace: [],
        pendingInner: '',
        innerActive: false,
        queuedUserMessages: [],
        input: '',
        pendingAttachments: [],
        attachmentError: null,
        genError: null,
      })
      chatClient?.cancelAll()
      void get().send(undefined, false, userMsg, supplement, true)
      return
    }
    resetMindEnergyForMessage()
    clearBackgroundThought()
    const supplement = supplementOverride ?? ''
    const supplementMode = supplement !== ''
    const tok = tokenizer
    const manifest = state.manifest
    const settings = state.settings
    const maxSeq = manifest.maxSeq || 2048
    const userMsg: ChatMessage = queuedMessage ?? {
      id: newMessageId(),
      role: 'user',
      content,
      attachments: pending.length ? pending : undefined,
    }
    const baseMessages = resume ? state.messages : [...state.messages, userMsg]
    const turnId = userMsg.id
    activeTurn = transitionTurn(initialTurn(''), { type: 'START', id: turnId })
    const advanceTurn = (event: TurnEvent) => {
      activeTurn = transitionTurn(activeTurn, event)
      set({ turnPhase: activeTurn.phase })
    }
    inputSession.clear()
    cancelDraftWarm()

    cancelSpeech()
    const run = beginTurnRun()
    const turnEpoch = run.epoch
    const cancelled = (): boolean =>
      run.halt || run.detached || run.epoch !== conversationEpoch
    const speaker = state.autoSpeak ? createSpeechStream() : null
    speechStream = speaker
    let speechFed = ''
    const feedSpeech = (text: string) => {
      if (!speaker || !text || text === speechFed) return
      if (!text.startsWith(speechFed)) return
      speaker.push(text.slice(speechFed.length))
      speechFed = text
    }
    const visibleStream = new StableTextStream()
    let visibleText = ''
    const setVisible = (full: string, status?: string) => {
      if (turnEpoch !== conversationEpoch) return
      advanceTurn({ type: 'DRAFT_DELTA', text: full })
      const next = visibleStream.push(full)
      if (next !== visibleText) {
        const delta = next.slice(visibleText.length)
        visibleText = next
        if (delta) advanceTurn({ type: 'SEGMENT_STABLE', text: delta })
        if (next) feedSpeech(next)
        set(status === undefined ? { streaming: next } : { streaming: next, status })
      } else if (status !== undefined) {
        set({ status })
      }
    }
    const resetVisible = () => {
      if (turnEpoch !== conversationEpoch) return
      visibleStream.reset()
      visibleText = ''
      speechFed = ''
      set({ streaming: '' })
    }

    let runtimeClient: AgentRuntimeClient | null = null
    let runtimeSession = ''
    let runtimeQueue: Promise<void> = Promise.resolve()
    const turnTrace: ThoughtTraceEntry[] = []
    const recordTrace = (
      kind: ThoughtTraceEntry['kind'],
      label: string,
      text: string,
      meta?: string,
      extra?: Pick<ThoughtTraceEntry, 'parallel' | 'durationMs' | 'status'>,
    ): ThoughtTraceEntry => {
      const entry = makeThoughtTraceEntry(kind, label, text, meta, extra)
      if (turnEpoch !== conversationEpoch) return entry
      turnTrace.push(entry)
      set({ pendingTrace: [...turnTrace] })
      return entry
    }
    const updateTrace = (
      entry: ThoughtTraceEntry,
      patch: Partial<ThoughtTraceEntry>,
    ): void => {
      if (turnEpoch !== conversationEpoch) return
      const target = turnTrace.find((item) => item.id === entry.id)
      if (!target) return
      Object.assign(target, patch)
      set({ pendingTrace: [...turnTrace] })
    }
    const recordJevVerdict = (label: string, verdict: AnswerDecision): void => {
      const decisionLabel = verdict.accepted
        ? copy.traceAccepted
        : verdict.choice === 'leak'
          ? copy.traceLeakRisk
          : copy.traceNeedsRevision
      recordTrace(
        'jev',
        label,
        `${decisionLabel} · choice=${verdict.choice} · ${verdict.reason}`,
        `source=${verdict.source} · confidence=${verdict.confidence.toFixed(2)} · margin=${verdict.margin.toFixed(3)}`,
      )
    }
    const persistTrace = (messageId: string): Record<string, ThoughtTraceEntry[]> => {
      if (turnEpoch !== conversationEpoch) return get().thoughtTraceMap
      const liveThought = get().pendingInner.trim()
      if (liveThought && !turnTrace.some((entry) => entry.kind === 'thought')) {
        turnTrace.push(makeThoughtTraceEntry('thought', copy.tracePrivateThought, liveThought))
      }
      if (turnTrace.length > 0) {
        const nextTraceMap = saveThoughtTrace(messageId, turnTrace, get().thoughtTraceMap)
        set({ thoughtTraceMap: nextTraceMap, pendingTrace: [] })
        return nextTraceMap
      }
      set({ pendingTrace: [] })
      return get().thoughtTraceMap
    }

    set({
      pendingTrace: [],
      busy: true,
      turnPhase: activeTurn.phase,
      input: '',
      genError: null,
      streaming: '',
      messages: baseMessages,
      pendingAttachments: [],
      attachmentError: null,
      status: copy.statusPrefill(0, 0),
    })
    if (duplexFromActive) {
      recordTrace(
        'duplex',
        copy.traceDuplexAccepted,
        copy.traceDuplexText,
        `source=duplex_input.plan_submit · supplement=${supplement ? 'carried' : 'none'}`,
        { status: 'done' },
      )
    }

    try {
      const identity = loadIdentity()
      const identityBlock = buildIdentityBlock(identity)
      const gen: number[] = []
      let finalText = ''
      let memoryUsed = 0
      let memoryCount = get().memoryCount
      const tGen = performance.now()

      // Jev-style local semantic decision model arbitrates the route and tools.
      const knowledgeEnabled = await hasEnabledKnowledgePacks()
      advanceTurn({ type: 'PHASE', phase: 'preparing' })
      const decision = await decideTurn(content, {
        hasImage: pending.length > 0,
        knowledgeEnabled,
      })
      if (turnEpoch !== conversationEpoch) return
      const modePlan = await resolveModePlan(decision.route)
      if (turnEpoch !== conversationEpoch) return
      const localCalc =
        decision.route === 'calc' || decision.route === 'code_calc'
          ? evaluateMathRequest(content)
          : null
      const plan: TurnPlan = await compileTurnPlan({
        route: decision.route,
        modeModel: modePlan.model,
        outputKind: modePlan.output.kind,
        requestedOrchestration: decision.orchestration,
        orchestrationConfidence: decision.orchestrationQuestion.confidence,
        orchestrationMargin: decision.orchestrationQuestion.margin,
        supportsQuickReply: MODEL_PROMPT_PROFILE.supports_quick_reply,
        hasLocalAnswer: decision.route === 'calc' && !!localCalc,
        useKnowledge: decision.useKnowledge,
        imageObserve: decision.imageAction === 'observe',
      })
      if (turnEpoch !== conversationEpoch) return
      recordTrace(
        'jev',
        copy.traceJevTurnDecision,
        copy.traceDecision(
          decision.route,
          plan.orchestration,
          decision.useKnowledge ? copy.traceKnowledgeUse : copy.traceKnowledgeSkip,
          decision.imageAction,
          decision.complexity,
        ),
        `source=${decision.source} · route_conf=${decision.routeQuestion.confidence.toFixed(2)} · orchestration_conf=${decision.orchestrationQuestion.confidence.toFixed(2)}${decision.arbitrated ? ' · arbitrated' : ''}`,
      )
      advanceTurn({ type: 'PHASE', phase: 'drafting' })
      let factsBlock = ''
      let referenceBlock = ''
      let observationBlock = ''
      let localAnswer = ''
      let calcTask: Promise<string> | null = null
      let knowledgeTask: Promise<string> | null = null
      let visionTask: Promise<string> | null = null

      const needsCalcModel =
        decision.route === 'code_calc' || (decision.route === 'calc' && !localCalc)
      if (needsCalcModel) {
        const status = await getSmallModelStatus(CALC_MODEL)
        if (!status.cached) {
          cancelSpeech()
          saveMessages(baseMessages)
          set({
            messages: baseMessages,
            busy: false,
            streaming: '',
            pendingInner: '',
            innerActive: false,
            status: '',
            pendingAttachments: [],
            calcPrompt: content,
            calcPromptBusy: false,
            calcPromptError: null,
          })
          return
        }
        if (localCalc) factsBlock = buildCalculationBlock(localCalc)
        set({ status: copy.thinking })
        // Run the small code model and Lua sandbox in the background; the
        // deterministic evaluator result is available immediately when it can
        // parse the request.
        calcTask = (async () => {
          try {
            const outcome = await runOneOffCalculation(content)
            const local = localCalc ?? evaluateMathRequest(content)
            if (local) return buildCalculationBlock(local)
            return outcome.output ? buildSmallCalcFact(outcome.output) : ''
          } catch (err) {
            console.warn('background calculation failed', err)
            return localCalc ? buildCalculationBlock(localCalc) : ''
          }
        })()
        if (decision.route === 'calc') {
          // Simple calc requests parsed locally answer immediately; natural
          // arithmetic that the parser cannot evaluate must finish the local
          // calculation model before any draft is shown, so drafts and the
          // final reply are grounded in the same verified fact.
          const calcFact = await calcTask
          calcTask = null
          if (calcFact) factsBlock = calcFact
        }
      } else if (decision.route === 'calc') {
        if (localCalc) {
          factsBlock = buildCalculationBlock(localCalc)
          localAnswer = localCalc.result
        }
      }
      if (decision.useKnowledge) {
        // Knowledge retrieval runs in parallel with the fast reply.
        knowledgeTask = retrieveKnowledge(content, 3)
          .then((hits) => buildKnowledgeBlock(hits))
          .catch((err) => {
            console.warn('background knowledge retrieval failed', err)
            return ''
          })
      }
      if (decision.imageAction === 'observe' && pending.length > 0) {
        visionTask = (async () => {
          try {
            const blob = await loadAttachmentBlob(pending[0].id)
            if (!blob) return ''
            set({ status: copy.statusVisionObserving })
            const observation = await observeImage(blob)
            return observation.text || ''
          } catch (err) {
            console.warn('background image observation failed', err)
            return ''
          }
        })()
      }
      observeUserTurn(content)
      const replySystem = (): string => {
        const base = modePlan.reply_system || buildReplySystem()
        return supplementMode && PROMPTS.supplement_note
          ? `${base}\n${PROMPTS.supplement_note}`
          : base
      }
      const buildSlowSystem = async (systemText: string): Promise<string> => {
        const memory = await retrieveRelevantMemory(content, 360, (text) => tok.encode(text).length)
        memoryUsed = memory.tokens
        memoryCount = memory.count
        const groundingNote =
          LANG === 'zh'
            ? '涉及事实、资料或知识时，只依据下面提供的参考、计算结果和对话内容；没有依据就直说不知道，不编造。'
            : 'For facts, references, or knowledge, use only the provided references, computed results, and conversation; say you do not know instead of inventing.'
        return composeSystem(`${systemText}\n${groundingNote}`, identityBlock, {
          facts: factsBlock || undefined,
          reference: referenceBlock || undefined,
          observation: observationBlock || undefined,
          memory: memory.text || undefined,
        })
      }
      const slowSampling = (value: Settings) => ({
        temperature: Math.max(0.6, value.temperature),
        topP: Math.max(0.9, value.topP),
        repetitionPenalty: Math.max(1.05, value.repPenalty),
      })
      let earlySlowPromise: Promise<{
        text: string
        tokens: number
        raw: string
        source: 'slow'
      } | null> | null = null
      const startEarlySlow = (): void => {
        if (
          earlySlowPromise ||
          !plan.quick.enabled ||
          plan.quick.keep_on_accept ||
          localAnswer ||
          modePlan.model !== 'chat' ||
          modePlan.reply_template ||
          chatClient?.kind !== 'webgpu'
        ) {
          return
        }
        earlySlowPromise = (async () => {
          try {
            if (!(await isSlowModelCached()) || cancelled()) return null
            if (calcTask) factsBlock = (await calcTask) || factsBlock
            if (knowledgeTask) referenceBlock = await knowledgeTask
            if (visionTask) observationBlock = await visionTask
            if (cancelled()) return null
            const system = await buildSlowSystem(replySystem())
            set({ memoryCount })
            const res = await generateSlowReply({
              system,
              history: baseMessages,
              maxNewTokens: Math.min(settings.maxNew, 300),
              ...slowSampling(settings),
              shouldStop: () => cancelled(),
            })
            if (cancelled()) return null
            const raw = sanitizeAssistantReply(res.text)
            if (!raw) return null
            return { text: raw, tokens: res.tokens, raw, source: 'slow' as const }
          } catch (err) {
            console.warn('early slow model reply failed, falling back', err)
            return null
          }
        })()
      }

      // Immediate preliminary reply: use the model's pre-generated inner
      // activity and conversation predictions as hidden hints, generate a
      // short candidate first, let the local Jev-style decision model
      // adjudicate it, and show only accepted drafts while background tools,
      // the private inner reaction and the complete answer continue.
      const debugInner = settings.debugShowInner
      let innerThought = ''
      let innerTask: Promise<void> | null = null
      let quickAccepted = false
      let quickAcceptedText = ''
      let quickTokens = 0
      let quickShown = ''
      const runtimeRequests: {
        quick: AgentGenerateRequest | null
        full: AgentGenerateRequest | null
      } = { quick: null, full: null }
      const runtimeCancelled = new Set<string>()
      const pendingThinking: AgentGenerateRequest[] = []
      const takeRuntimeQuick = (): AgentGenerateRequest | null => {
        const quick = runtimeRequests.quick
        runtimeRequests.quick = null
        return quick
      }
      const useRuntime = plan.executor === 'runtime' && !cancelled()

      const queueRuntime = (
        event: AgentEvent,
        onActions?: (actions: AgentAction[]) => void,
      ): Promise<void> => {
        const run = async (): Promise<void> => {
          if (!runtimeClient) return
          try {
            const response = await runtimeClient.dispatch(runtimeSession, event)
            handleRuntimeActions(response.actions)
            onActions?.(response.actions ?? [])
          } catch (err) {
            console.warn('agent runtime foreground event failed', err)
          }
        }
        runtimeQueue = runtimeQueue.then(run, run)
        return runtimeQueue
      }

      const runRuntimeThinking = async (req: AgentGenerateRequest): Promise<void> => {
        if (!runtimeClient) return
        const innerSettings = {
          ...settings,
          maxNew: Math.min(settings.maxNew, req.max_new_tokens ?? 120),
        }
        set({ innerActive: true, pendingInner: '', status: quickKeptTextRef() || copy.thinking })
        let previous = ''
        try {
          const innerCtx = await buildContext({
            tokenizer: tok,
            embedder,
            history: baseMessages,
            settings: innerSettings,
            maxSeq,
            systemBlock: `${modePlan.thinking.system}${req.thought_context ? `\n${req.thought_context}` : ''}`,
            identityBlock,
            factsBlock: factsBlock || undefined,
            referenceBlock: referenceBlock || undefined,
            observationBlock: observationBlock || undefined,
          })
          memoryCount = innerCtx.memoryCount
          memoryUsed = Math.max(memoryUsed, innerCtx.memoryUsed)
          memoryCount = innerCtx.memoryCount
          await tick()
          if (cancelled() || runtimeCancelled.has(req.request_id)) return
          const res = await runMainTokens({
            ids: innerCtx.ids,
            settings: innerSettings,
            maxNew: Math.min(innerCtx.maxNew, req.max_new_tokens ?? innerCtx.maxNew),
            lane: 'stage',
            shouldStop: () => cancelled() || runtimeCancelled.has(req.request_id),
            onToken: debugInner
              ? (text) => {
                  const delta = text.slice(previous.length)
                  previous = text
                  if (delta) {
                    void queueRuntime({
                      type: 'model_delta',
                      request_id: req.request_id,
                      delta,
                    })
                  }
                }
              : undefined,
          })
          if (cancelled() || res.stopped) return
          await queueRuntime({
            type: 'model_done',
            request_id: req.request_id,
            text: res.text.trim(),
          })
        } catch (err) {
          if (cancelled() || runtimeCancelled.has(req.request_id)) return
          console.warn('runtime inner thought failed', err)
          await queueRuntime({
            type: 'model_error',
            request_id: req.request_id,
            message: err instanceof Error ? err.message : String(err),
          })
        }
      }

      function quickKeptTextRef(): string {
        return quickAccepted && quickAcceptedText ? quickAcceptedText : quickShown
      }

      async function awaitThinking(): Promise<void> {
        while (innerTask) {
          const task = innerTask
          await task
          if (innerTask === task) break
        }
      }

      const handleRuntimeActions = (actions: AgentAction[] | undefined): void => {
        if (cancelled()) return
        for (const action of actions ?? []) {
          if (action.type === 'generate') {
            const req = action as AgentGenerateRequest
            if (req.kind === 'Quick') {
              runtimeRequests.quick = req
            } else if (req.kind === 'Full') {
              runtimeRequests.full = req
            } else if (req.kind === 'Thinking') {
              pendingThinking.push(req)
            }
          } else if (action.type === 'cancel') {
            runtimeCancelled.add((action as { request_id: string }).request_id)
          } else if (action.type === 'visible_draft') {
            const text = (action as unknown as { text?: unknown }).text
            if (typeof text === 'string' && text) {
              quickShown = text
              setVisible(text, copy.statusGenerating(0))
            }
          } else if (action.type === 'thought_delta') {
            const text = (action as unknown as { text?: unknown }).text
            if (debugInner && typeof text === 'string') set({ pendingInner: text })
          } else if (action.type === 'thought_finished') {
            const text = (action as unknown as { text?: unknown }).text
            if (typeof text === 'string' && text) {
              innerThought = text
              recordTrace(
                'thought',
                copy.tracePrivateThought,
                text,
                undefined,
                { parallel: true, status: 'done' },
              )
            }
            set({ pendingInner: '', innerActive: false })
          }
        }
      }

      if (useRuntime) {
        try {
          runtimeClient = await getAgentRuntime()
          runtimeSession = `foreground-${MODEL_KEY}-${turnId}`
          await runtimeClient.ensureSession(
            runtimeSession,
            MODEL_PROMPT_PROFILE.model_id,
          )
          const submitted = await runtimeClient.dispatch(runtimeSession, {
            type: 'submit',
            text: content,
          })
          handleRuntimeActions(submitted.actions)
        } catch (err) {
          console.warn('agent runtime foreground init failed, using legacy orchestration', err)
          if (runtimeClient && runtimeSession) {
            const failedSession = runtimeSession
            void runtimeClient.closeSession(failedSession).catch(() => {})
          }
          runtimeClient = null
          runtimeSession = ''
          runtimeRequests.quick = null
          runtimeRequests.full = null
          innerTask = null
          innerThought = ''
        }
      }

      if (runtimeClient) {
        const quickReq = takeRuntimeQuick()
        if (!plan.quick.enabled) {
          if (quickReq) {
            await queueRuntime({
              type: 'model_done',
              request_id: quickReq.request_id,
              text: '',
            })
          }
        } else if (quickReq && !cancelled()) {
          set({ status: copy.thinking })
          const quickSettings = { ...settings, maxNew: Math.min(settings.maxNew, 28) }
          const quickNote = quickReplyNote()
          const specInput = predictedInput
          const specReply = predictedReply
          predictedInput = ''
          predictedReply = ''
          if (
            specInput &&
            specReply &&
            normalizedSpeech(content) === normalizedSpeech(specInput)
          ) {
            const specText = sanitizeAssistantReply(specReply)
            if (specText) {
              recordTrace(
                'fast',
                copy.traceFastReply,
                specText,
                'stage=fast · source=prediction · tokens=0',
                { status: 'done', durationMs: 0 },
              )
              await queueRuntime(
                { type: 'model_delta', request_id: quickReq.request_id, delta: specText },
                () => {},
              )
              await queueRuntime({
                type: 'model_done',
                request_id: quickReq.request_id,
                text: specText,
              })
              quickShown = specText
              startEarlySlow()
              const specVerdict = judgeAnswer(content, specText)
              const verdict = await specVerdict
              recordJevVerdict(
                copy.traceJevQuickVerdict,
                verdict,
              )
              if (!cancelled() && verdict.accepted) {
                quickAccepted = true
                quickAcceptedText = specText
                quickTokens = 0
              }
            }
          }
          if (!quickShown && !cancelled()) {
            resetVisible()
            let previous = ''
            const quickStartedAt = performance.now()
            const fastEntry = recordTrace(
              'fast',
              copy.traceFastReply,
              copy.traceFastStarted,
              'stage=fast · model=chat',
              { status: 'running' },
            )
            try {
              const quickCtx = await buildContext({
                tokenizer: tok,
                embedder,
                history: baseMessages,
                settings: quickSettings,
                maxSeq,
                systemBlock: `${replySystem()}\n${quickNote}`,
                identityBlock,
                factsBlock: factsBlock || undefined,
                referenceBlock: referenceBlock || undefined,
                observationBlock: observationBlock || undefined,
              })
              memoryUsed = quickCtx.memoryUsed
              memoryCount = quickCtx.memoryCount
              await tick()
              const res = await runMainTokens({
                ids: quickCtx.ids,
                settings: quickSettings,
                maxNew: quickCtx.maxNew,
                stopAtSentence: true,
                shouldStop: () => cancelled(),
                onToken: (text) => {
                  const delta = text.slice(previous.length)
                  previous = text
                  if (delta) {
                    void queueRuntime({
                      type: 'model_delta',
                      request_id: quickReq.request_id,
                      delta,
                    })
                    startEarlySlow()
                  }
                },
              })
              const quickText = sanitizeAssistantReply(res.text.trim())
              if (quickText && !res.stopped && !cancelled()) {
                updateTrace(fastEntry, {
                  text: quickText,
                  meta: `stage=fast · model=chat · tokens=${res.tokens}`,
                  durationMs: performance.now() - quickStartedAt,
                  status: 'done',
                })
                await queueRuntime({
                  type: 'model_done',
                  request_id: quickReq.request_id,
                  text: quickText,
                })
                quickShown = quickText
                const verdict = await judgeAnswer(content, quickText)
                recordJevVerdict(
                  copy.traceJevQuickVerdict,
                  verdict,
                )
                if (!cancelled() && verdict.accepted) {
                  quickAccepted = true
                  quickAcceptedText = quickText
                  quickTokens = res.tokens
                }
              } else if (cancelled() || res.stopped) {
                updateTrace(fastEntry, {
                  meta: 'stage=fast · stopped',
                  durationMs: performance.now() - quickStartedAt,
                  status: 'done',
                })
                await queueRuntime({ type: 'interrupt' })
              } else {
                updateTrace(fastEntry, {
                  text: '—',
                  meta: 'stage=fast · empty reply',
                  durationMs: performance.now() - quickStartedAt,
                  status: 'error',
                })
                await queueRuntime({
                  type: 'model_error',
                  request_id: quickReq.request_id,
                  message: 'empty quick reply',
                })
              }
            } catch (err) {
              console.warn('quick draft failed', err)
              updateTrace(fastEntry, {
                text: '—',
                meta: 'stage=fast · error',
                durationMs: performance.now() - quickStartedAt,
                status: 'error',
              })
              await queueRuntime({
                type: 'model_error',
                request_id: quickReq.request_id,
                message: err instanceof Error ? err.message : String(err),
              })
            }
          }
        }
      }

      const quickKeptText = (runtimeClient
        ? quickKeptTextRef()
        : quickAccepted && quickAcceptedText
          ? quickAcceptedText
          : quickShown
      ).trim()

      if (turnEpoch !== conversationEpoch) return
      if (pendingThinking.length && !cancelled()) {
        for (const req of pendingThinking.splice(0)) {
          const start = () => runRuntimeThinking(req)
          innerTask = innerTask ? innerTask.then(start, start) : start()
        }
      }

      let skipSlow = false
      if (localAnswer && !cancelled()) {
        finalText = localAnswer
        skipSlow = true
      } else if (plan.quick.keep_on_accept && quickAccepted && !cancelled()) {
        finalText = quickAcceptedText
        gen.length = quickTokens
        skipSlow = true
        recordTrace(
          'slow',
          copy.traceSlowReply,
          copy.traceSlowSkipped,
          'stage=slow · skipped=quick_only',
          { status: 'skipped' },
        )
      }
      if (!cancelled() && !skipSlow) {
        if (calcTask) factsBlock = (await calcTask) || factsBlock
        if (knowledgeTask) referenceBlock = await knowledgeTask
        if (visionTask) observationBlock = await visionTask
      }

      // Phase 1: private inner reaction (story waits for outline; chat runs in
      // parallel on the stage lane while the visible reply uses the chat lane).
      const runInnerThought = async (): Promise<string> => {
        const innerSettings = {
          ...settings,
          maxNew: Math.min(settings.maxNew, modePlan.thinking.max_new_tokens),
        }
        const innerCtx = await buildContext({
          tokenizer: tok,
          embedder,
          history: baseMessages,
          settings: innerSettings,
          maxSeq,
          systemBlock: modePlan.thinking.system,
          identityBlock,
        })
        memoryCount = innerCtx.memoryCount
        await tick()
        let rawInner = ''
        try {
          const res = await runMainTokens({
            ids: innerCtx.ids,
            settings: innerSettings,
            maxNew: innerCtx.maxNew,
            lane: 'stage',
            shouldStop: () => cancelled(),
            onToken: debugInner
              ? (text) => set({ pendingInner: text.trimStart() })
              : undefined,
          })
          if (!cancelled() && !res.stopped) rawInner = res.text.trim()
        } catch (err) {
          console.warn('inner thought failed', err)
        }
        if (cancelled()) return ''
        const thought =
          modePlan.thinking.kind === 'outline'
            ? sanitizeStoryOutline(rawInner)
            : sanitizeAssistantReply(rawInner)
        if (thought) {
          observeInnerThought(thought)
          recordTrace(
            'thought',
            copy.tracePrivateThought,
            thought,
            undefined,
            { parallel: true, status: 'done' },
          )
        }
        set({
          innerActive: false,
          pendingInner: debugInner && thought ? thought : '',
        })
        return thought
      }
      if (!cancelled()) {
        if (runtimeClient) {
          // Runtime Thinking actions own pendingInner/innerActive transitions.
          set({ status: quickKeptText ? copy.statusGenerating(0) : copy.thinking })
        } else {
          set({
            status: quickKeptText ? copy.statusGenerating(0) : copy.thinking,
            innerActive: !quickKeptText,
            pendingInner: '',
          })
          if (modePlan.thinking.required) {
            innerThought = await runInnerThought()
          } else {
            innerTask = runInnerThought().then((thought) => {
              innerThought = thought
            })
          }
        }
      } else {
        set({ innerActive: false, pendingInner: '' })
      }

      // Dedicated story expert: separate small Chinese story model, delivered
      // as multiple streamed assistant messages. Each part is interruptible.
      const precomputedAssistantMessages: ChatMessage[] = []
      let storySerial = false
      if (!cancelled() && plan.story) {
        let storyReady = await isStoryModelCached()
        if (!storyReady) {
          if (await askStoryDownloadConfirm()) {
            try {
              set({ status: copy.storyModelDownloading(0) })
              await downloadSmallModel(STORY_MODEL, {
                onProgress: (got, total) =>
                  set({
                    status: copy.storyModelDownloading(
                      total ? Math.round((got / total) * 100) : 0,
                    ),
                  }),
              })
              storyReady = true
            } catch (err) {
              console.warn('story model download failed', err)
            }
          }
        }
        if (storyReady) {
        storySerial = true
        let prompt = (supplement ? `${supplement.slice(-650)} ${content}` : innerThought || content)
          .replace(/\s+/g, ' ')
          .trim()
        if (!prompt) prompt = content
        if (!prompt.startsWith('从前')) prompt = `从前，${prompt}`
        let combined = ''
        let storyTokens = 0
        const maxStoryParts = Math.max(1, modePlan.output.max_segments)
        const storyMaxTokens = modePlan.output.segment_tokens || STORY_MODEL.maxNewTokens
        const continuationMaxChars = modePlan.output.continuation_max_chars
        const continuationInterval = modePlan.output.continuation_interval_ms
        let storyRuntime: Awaited<ReturnType<typeof getAgentRuntime>> | null = null
        try {
          storyRuntime = await getAgentRuntime()
        } catch {
          storyRuntime = null
        }
        let segment = 0
        try {
          while (!cancelled()) {
            if (turnEpoch !== conversationEpoch) return
            resetVisible()
            const partResult = await generateStoryPart({
              prompt,
              maxNewTokens: storyMaxTokens,
              temperature: Math.max(0.7, settings.temperature),
              topP: settings.topP,
              repetitionPenalty: 1.12,
              shouldStop: () => cancelled(),
              onToken: (cumulative) => {
                const full = combined ? `${combined}\n\n${cumulative}` : cumulative
                setVisible(
                  cumulative,
                  copy.statusGenerating(Math.ceil(full.length / 1.5)),
                )
              },
            })
            if (turnEpoch !== conversationEpoch) return
            if (cancelled()) break
            let storyPlan = {
              continue: !partResult.finished && segment + 1 < maxStoryParts,
              next_segment: segment + 1,
            }
            if (storyRuntime) {
              try {
                storyPlan = await storyRuntime.invokeModule<{
                  continue: boolean
                  next_segment: number
                }>('segmented_generation', 'plan', {
                  segment,
                  max_segments: maxStoryParts,
                  finished: partResult.finished,
                })
              } catch (err) {
                console.warn('segmented generation policy unavailable', err)
              }
            }
            let text = sanitizeAssistantReply(partResult.text)
            if (text.startsWith(prompt)) text = text.slice(prompt.length).trim()
            // Only trim a token-limited intermediate segment; a natural EOS
            // segment already contains the story's own ending.
            if (storyPlan.continue && text.length > 100) {
              const cut = Math.max(
                text.lastIndexOf('。'),
                text.lastIndexOf('！'),
                text.lastIndexOf('？'),
                text.lastIndexOf('\n'),
              )
              if (cut >= text.length * 0.55) text = text.slice(0, cut + 1).trim()
            }
            if (!text) break
            precomputedAssistantMessages.push({
              id: newMessageId(),
              role: 'assistant',
              content: text,
            })
            combined += (combined ? '\n\n' : '') + text
            storyTokens += partResult.tokens
            await tick()
            visibleStream.reset()
            visibleText = ''
            speechFed = ''
            if (turnEpoch !== conversationEpoch) break
            set({
              messages: [...baseMessages, ...precomputedAssistantMessages],
              streaming: '',
            })
            if (!storyPlan.continue) break
            if (storyRuntime) {
              try {
                const next = await storyRuntime.invokeModule<{ prompt: string }>(
                  'segmented_generation',
                  'next_prompt',
                  { prompt, segment: text, max_chars: continuationMaxChars },
                )
                prompt = next.prompt
              } catch (err) {
                console.warn('segmented generation prompt policy unavailable', err)
                break
              }
            } else {
              break
            }
            segment = storyPlan.next_segment
            if (!cancelled()) {
              await new Promise((resolve) => window.setTimeout(resolve, continuationInterval))
            }
          }
        } catch (err) {
          if (cancelled()) {
            // keep any completed story parts
          } else {
            console.warn('story model failed, falling back to base engine', err)
            storySerial = precomputedAssistantMessages.length > 0
          }
        }
        if (precomputedAssistantMessages.length > 0) {
          finalText = combined
          gen.length = storyTokens
        } else if (!cancelled()) {
          storySerial = false
          set({ streaming: '' })
        }
        }
      }

      // Phase 2: generate a visible candidate, then let the local semantic
      // decision model adjudicate it; a rejected candidate is regenerated once
      // with a stricter hidden instruction and both candidates are arbitrated.
      const storySupplement =
        supplementMode && PROMPTS.supplement_note ? `\n${PROMPTS.supplement_note}` : ''
      const modeReplySystem =
        modePlan.reply_template && innerThought
          ? modePlan.reply_template.replace('{{outline}}', innerThought)
          : replySystem()
      const baseReplySystem =
        modePlan.reply_template && innerThought
          ? `${modeReplySystem}${storySupplement}`
          : modeReplySystem
      const keepQuickVisible = quickKeptText !== ''
      const continueFrom = quickKeptText
      const joinContinuation = (prefix: string, next: string): string => {
        if (!prefix) return next
        if (!next) return prefix
        const rest = next.startsWith(prefix) ? next.slice(prefix.length).trimStart() : next
        if (!rest) return prefix
        const needsSpace = /[A-Za-z0-9.,!?;:]$/.test(prefix) && /^[A-Za-z0-9]/.test(rest)
        return `${prefix}${needsSpace ? ' ' : ''}${rest}`
      }
      const continueCue = PROMPTS.continue_cue
      const generateVisible = async (
        systemText: string,
        continuationOf = '',
        correctionOf = '',
      ): Promise<{
        text: string
        tokens: number
        raw: string
        source: 'slow' | 'base'
      }> => {
        gen.length = 0
        const history = continuationOf
          ? [
              ...baseMessages,
              { id: newMessageId(), role: 'assistant' as const, content: continuationOf },
              { id: newMessageId(), role: 'user' as const, content: continueCue },
            ]
          : correctionOf
            ? [
                ...baseMessages,
                { id: newMessageId(), role: 'assistant' as const, content: correctionOf },
                { id: newMessageId(), role: 'user' as const, content: PROMPTS.quick_correction_cue },
              ]
            : baseMessages
        const compose = (part: string): string => {
          if (!continuationOf) return part
          let rest = part.trimStart()
          while (rest.startsWith(continuationOf)) {
            rest = rest.slice(continuationOf.length).trimStart()
          }
          return joinContinuation(continuationOf, rest)
        }
        if (!keepQuickVisible && !correctionOf) resetVisible()
        const streamVisible = (part: string, status: string) => {
          if (keepQuickVisible && !continuationOf && !correctionOf) return
          const visible = compose(part)
          if (!visible) return
          setVisible(visible, status)
        }
        if (!cancelled() && modePlan.model === 'chat' && chatClient?.kind === 'webgpu' && (await isSlowModelCached())) {
          try {
            if (!keepQuickVisible && !correctionOf) set({ status: copy.thinking })
            await tick()
            const system = await buildSlowSystem(systemText)
            set({ memoryCount })
            const res = await generateSlowReply({
              system,
              history,
              maxNewTokens: Math.min(settings.maxNew, 300),
              ...slowSampling(settings),
              shouldStop: () => cancelled(),
              onToken: (cumulative) => {
                streamVisible(
                  cumulative,
                  copy.statusGenerating(Math.ceil(compose(cumulative).length / 2)),
                )
              },
            })
            if (cancelled()) return { text: '', tokens: 0, raw: '', source: 'slow' }
            gen.length = res.tokens
            const raw = sanitizeAssistantReply(res.text)
            return {
              text: compose(raw),
              tokens: res.tokens,
              raw,
              source: 'slow',
            }
          } catch (err) {
            if (cancelled()) return { text: '', tokens: 0, raw: '', source: 'slow' }
            console.warn('slow model reply failed, falling back to base engine', err)
            gen.length = 0
          }
        }
        const ctx = await buildContext({
          tokenizer: tok,
          embedder,
          history,
          settings,
          maxSeq,
          systemBlock: systemText,
          identityBlock,
          factsBlock: factsBlock || undefined,
          referenceBlock: referenceBlock || undefined,
          observationBlock: observationBlock || undefined,
        })
        const { ids, maxNew } = ctx
        memoryUsed = ctx.memoryUsed
        memoryCount = ctx.memoryCount
        set({ memoryCount, status: copy.statusPrefill(ids.length, ids.length) })
        await tick()
        try {
          const res = await runMainTokens({
            ids,
            settings,
            maxNew,
            shouldStop: () => cancelled(),
            onToken: (reply, tokens) => {
              gen.length = tokens
              streamVisible(reply.trimStart(), copy.statusGenerating(tokens))
            },
          })
          if (cancelled() || res.stopped) {
            return { text: '', tokens: 0, raw: '', source: 'base' }
          }
          gen.length = res.tokens
          const raw = sanitizeAssistantReply(res.text.trim())
          return {
            text: compose(raw),
            tokens: res.tokens,
            raw,
            source: 'base',
          }
        } catch (err) {
          if (cancelled()) return { text: '', tokens: 0, raw: '', source: 'base' }
          console.warn('main engine reply failed', err)
          return { text: '', tokens: 0, raw: '', source: 'base' }
        }
      }
      const revisionNote = (decision: AnswerDecision): string =>
        decision.reason === 'leak' ? PROMPTS.revision_note_leak : PROMPTS.revision_note_revise
      let slowReplacedQuick = false
      if (!cancelled() && !skipSlow && !storySerial) {
        const slowParallel = innerTask !== null
        const slowStartedAt = performance.now()
        const slowEntry = recordTrace(
          'slow',
          copy.traceSlowReply,
          copy.traceSlowStarted,
          `stage=slow · ${quickKeptText ? 'check and complete fast reply' : 'generate full reply'}${slowParallel ? ' · parallel=inner' : ''}`,
          { status: 'running', parallel: slowParallel },
        )
        const early = earlySlowPromise ? await earlySlowPromise : null
        const first = early ?? await generateVisible(baseReplySystem, continueFrom)
        if (early && quickKeptText && first.text) slowReplacedQuick = true
        updateTrace(slowEntry, {
          label: quickKeptText && first.source === 'slow' && !early
            ? copy.traceSlowSupplement
            : copy.traceSlowReply,
          text: first.text || '—',
          meta: `stage=slow · model=${first.source} · tokens=${first.tokens}${quickKeptText ? ` · fast=${early ? 'replaced' : 'kept'}` : ''}`,
          durationMs: performance.now() - slowStartedAt,
          status: first.text ? 'done' : 'skipped',
          parallel: slowParallel,
        })
        let chosenText = first.text
        let chosenTokens = first.tokens
        if (!cancelled()) {
          const firstVerdict: AnswerDecision = first.text
            ? await judgeAnswer(content, first.text)
            : {
                choice: 'revise',
                scores: { accept: 0, revise: 1, leak: 0 },
                raw: { accept: 0, revise: 1, leak: 0 },
                confidence: 1,
                margin: 1,
                accepted: false,
                reason: 'revise',
                source: 'semantic-decision-model',
              }
          recordJevVerdict(
            copy.traceJevFullVerdict,
            firstVerdict,
          )
          if (!firstVerdict.accepted && !cancelled()) {
            set({ status: copy.thinking })
            await tick()
            cancelSpeech()
            const correctionStartedAt = performance.now()
            const second = quickKeptText
              ? await generateVisible(
                  `${baseReplySystem}\n${revisionNote(firstVerdict)}`,
                  '',
                  quickKeptText,
                )
              : await generateVisible(
                  `${baseReplySystem}\n${revisionNote(firstVerdict)}`,
                )
            let useSecond = second.text !== ''
            if (second.text) {
              const secondVerdict = await judgeAnswer(content, second.text)
              recordJevVerdict(
                copy.traceJevRevisionVerdict,
                secondVerdict,
              )
              if (!secondVerdict.accepted) {
                const score = (v: AnswerDecision) => (v.scores.accept ?? 0) - (v.scores.leak ?? 0)
                useSecond = score(secondVerdict) >= score(firstVerdict)
              }
            }
            if (useSecond) {
              chosenText = second.text
              chosenTokens = second.tokens
              if (quickKeptText) {
                slowReplacedQuick = true
                recordTrace(
                  'slow',
                  second.source === 'slow' ? copy.traceSlowCorrected : copy.traceSlowReply,
                  second.text,
                  `stage=slow · model=${second.source} · tokens=${second.tokens} · action=correct-fast`,
                  {
                    status: 'done',
                    durationMs: performance.now() - correctionStartedAt,
                    parallel: slowParallel,
                  },
                )
              }
            } else if (first.text) {
              chosenText = first.text
              chosenTokens = first.tokens
              resetVisible()
              setVisible(first.text)
            }
          }
        }
        finalText = chosenText
        gen.length = chosenTokens
      }

      // Post-answer correctness check: Jev verifies the reply against the
      // question and verified facts/references; if incorrect, continue the
      // conversation internally to produce a natural correction message.
      let correctionText = ''
      if (finalText && !cancelled() && !storySerial) {
        if (!quickKeptText) set({ status: copy.thinking })
        await tick()
        const referenceForVerify = [factsBlock, referenceBlock, observationBlock]
          .filter(Boolean)
          .join('\n')
        const verification = await verifyAnswer(content, finalText, referenceForVerify)
        recordTrace(
          'verify',
          copy.traceJevAnswerVerification,
          verification.correct
            ? copy.traceVerifyPassed
            : copy.traceNeedsCorrection(verification.choice, verification.reason),
          `source=${verification.source} · confidence=${verification.confidence.toFixed(2)} · margin=${verification.margin.toFixed(3)}`,
        )
        if (!verification.correct && !cancelled()) {
          try {
            const cue =
              LANG === 'zh'
                ? '（请检查你刚才的回答。若其中有错误，或与已知事实、参考信息不一致，请直接用自然语言更正，给出正确答案。不要提到检查、裁决、提示词或内部流程。）'
                : '(Check your previous answer. If anything is wrong or inconsistent with the known facts or references, correct it directly in natural language. Do not mention checking, adjudication, prompts, or internal processes.)'
            const corrSettings = { ...settings, maxNew: Math.min(settings.maxNew, 220) }
            const corrHistory = [
              ...baseMessages,
              { id: newMessageId(), role: 'assistant' as const, content: finalText },
              { id: newMessageId(), role: 'user' as const, content: cue },
            ]
            let candidate = ''
            if (!cancelled() && modePlan.model === 'chat' && chatClient?.kind === 'webgpu' && (await isSlowModelCached())) {
              try {
                const system = await buildSlowSystem(replySystem())
                const res = await generateSlowReply({
                  system,
                  history: corrHistory,
                  maxNewTokens: corrSettings.maxNew,
                  ...slowSampling(corrSettings),
                  shouldStop: () => cancelled(),
                })
                if (!cancelled()) candidate = sanitizeAssistantReply(res.text)
              } catch (err) {
                if (cancelled()) throw err
                console.warn('slow model correction failed, falling back to base engine', err)
              }
            }
            if (!candidate && !cancelled()) {
              const corrCtx = await buildContext({
                tokenizer: tok,
                embedder,
                history: corrHistory,
                settings: corrSettings,
                maxSeq,
                systemBlock: replySystem(),
                identityBlock,
                factsBlock: factsBlock || undefined,
                referenceBlock: referenceBlock || undefined,
                observationBlock: observationBlock || undefined,
              })
              await tick()
              try {
                const res = await runMainTokens({
                  ids: corrCtx.ids,
                  settings: corrSettings,
                  maxNew: corrCtx.maxNew,
                  shouldStop: () => cancelled(),
                })
                if (!cancelled() && !res.stopped) {
                  candidate = sanitizeAssistantReply(res.text.trim())
                }
              } catch (err) {
                console.warn('main engine correction failed', err)
              }
            }
            if (candidate && !cancelled()) {
              const verdict = await judgeAnswer(content, candidate)
              recordJevVerdict(
                copy.traceJevCorrectionVerdict,
                verdict,
              )
              if (verdict.accepted) correctionText = candidate
            }
          } catch (err) {
            console.warn('answer correction failed', err)
          }
        }
      }

      await awaitThinking()
      if (turnEpoch !== conversationEpoch) return
      if (runtimeClient) {
        if (cancelled()) {
          await queueRuntime({ type: 'interrupt' })
        } else if (runtimeRequests.full) {
          const fullReq = runtimeRequests.full
          runtimeRequests.full = null
          await queueRuntime({
            type: 'model_done',
            request_id: fullReq.request_id,
            text: finalText || quickKeptTextRef(),
          })
        } else {
          await queueRuntime({ type: 'interrupt' })
        }
      }
      await awaitThinking()
      if (turnEpoch !== conversationEpoch) return
      const stopped = cancelled()
      if (stopped) advanceTurn({ type: 'CANCEL' })
      else advanceTurn({ type: 'PHASE', phase: 'verifying' })
      if (turnEpoch !== conversationEpoch) return
      if (!finalText && stopped) {
        cancelSpeech()
        const partial = get().streaming.trim()
        const kept = get().messages
        const partialId = newMessageId()
        const nextMessages: ChatMessage[] = partial
          ? [
              ...kept,
              { id: partialId, role: 'assistant' as const, content: partial },
            ]
          : kept
        await commitTurn(turnId, () => {
          if (turnEpoch !== conversationEpoch) return
          saveMessages(nextMessages)
          persistTrace(partialId)
          set({
            messages: nextMessages,
            pendingInner: '',
            innerActive: false,
            streaming: '',
            genError: null,
            status: '',
          })
        })
      } else {
        if (stopped) {
          cancelSpeech()
        } else if (speaker) {
          if (finalText) feedSpeech(finalText)
          speaker.flush()
          if (speechStream === speaker) speechStream = null
        }
        const assistantId = precomputedAssistantMessages[0]?.id ?? newMessageId()
        const shownQuick = slowReplacedQuick ? '' : quickKeptText
        const finalTrimmed = finalText.trim()
        const quickMessage = shownQuick
          ? [{ id: assistantId, role: 'assistant' as const, content: finalTrimmed || shownQuick }]
          : []
        const quickCombined = shownQuick && finalTrimmed && finalTrimmed.startsWith(shownQuick)
        const assistantMessages: ChatMessage[] =
          precomputedAssistantMessages.length > 0
            ? precomputedAssistantMessages
            : [
                ...(shownQuick
                  ? quickCombined || !finalTrimmed
                    ? quickMessage
                    : [
                        { id: newMessageId(), role: 'assistant' as const, content: shownQuick },
                        { id: assistantId, role: 'assistant' as const, content: finalText },
                      ]
                  : finalText
                    ? [{ id: assistantId, role: 'assistant' as const, content: finalText }]
                    : []),
                ...(correctionText
                  ? [{ id: newMessageId(), role: 'assistant' as const, content: correctionText }]
                  : []),
              ]
        advanceTurn({ type: 'PHASE', phase: 'committing' })
        const nextMessages = [...baseMessages, ...assistantMessages]
        await commitTurn(turnId, async () => {
          if (turnEpoch !== conversationEpoch) return
          saveMessages(nextMessages)
          for (const part of assistantMessages) observeAssistantTurn(part.content)
          let nextInnerMap = get().innerMap
          if (finalText && innerThought) {
            saveInnerActivity(assistantId, innerThought)
            nextInnerMap = { ...nextInnerMap, [assistantId]: innerThought }
          }
          if (
            innerThought &&
            !turnTrace.some((entry) => entry.kind === 'thought')
          ) {
            turnTrace.push(
              makeThoughtTraceEntry(
                'thought',
                copy.tracePrivateThought,
                innerThought,
              ),
            )
          }
          persistTrace(assistantId)
          if (modePlan.output.kind === 'segmented' && finalText && assistantMessages.length > 0) {
            try {
              await addMessagesToMemory(assistantMessages)
              memoryCount = getMemoryCount()
            } catch (err) {
              console.warn('story memory write failed', err)
            }
          }
          const secs = (performance.now() - tGen) / 1000
          const memoryNote = memoryUsed > 0 ? ` · ${copy.memoryUsedNote(memoryUsed)}` : ''
          set({
            messages: nextMessages,
            innerMap: nextInnerMap,
            pendingTrace: [],
            pendingInner: '',
            innerActive: false,
            streaming: '',
            memoryCount,
            status: stopped ? '' : copy.statusDone(gen.length, secs) + memoryNote,
          })
          const notifyBody = assistantMessages.map((m) => m.content).join('\n')
          if (!stopped && notifyBody && get().notifyEnabled && document.hidden) {
            void showBrowserNotification(copy.notifyTitle, notifyBody)
          }
        })
        if (!stopped) advanceTurn({ type: 'COMMIT' })
      }
    } catch (err) {
      if (turnEpoch !== conversationEpoch) return
      console.error(err)
      if (runtimeClient) {
        try {
          await runtimeQueue
          await runtimeClient.dispatch(runtimeSession, { type: 'interrupt' })
        } catch {
          // best-effort runtime cancel
        }
      }
      cancelSpeech()
      advanceTurn({ type: 'FAIL' })
      const partial = get().streaming.trim()
      const kept = get().messages
      const partialId = newMessageId()
      const nextMessages: ChatMessage[] = partial
        ? [...kept, { id: partialId, role: 'assistant' as const, content: partial }]
        : kept
      await commitTurn(turnId, () => {
        saveMessages(nextMessages)
        persistTrace(partialId)
        set({
          messages: nextMessages,
          pendingInner: '',
          innerActive: false,
          streaming: '',
          genError: copy.errorGenerate,
          status: copy.errorGenerate,
        })
      })
    } finally {
      if (runtimeClient && runtimeSession) {
        try {
          await runtimeQueue
          await runtimeClient.closeSession(runtimeSession)
        } catch {
          // runtime session best-effort cleanup
        }
      }
      releaseTurnRun(run)
      if (!run.detached && turnEpoch === conversationEpoch) {
        const recentMetrics = getStreamMetrics().recent
        set({ turnMetrics: recentMetrics[recentMetrics.length - 1] ?? null })
        const updating = get().modelUpdating
        const pendingQueue = get().queuedUserMessages
        if (pendingQueue.length > 0 && !updating) {
          const [next, ...rest] = pendingQueue
          set({ busy: false, queuedUserMessages: rest })
          void get().send(undefined, false, next)
        } else if (pendingQueue.length > 0 && updating) {
          const [next, ...rest] = pendingQueue
          set({ busy: false, queuedUserMessages: rest, input: next.content })
          scheduleContinuous()
        } else {
          set({ busy: false })
          scheduleContinuous()
        }
      }
    }
  },

  requestNewChat: () => {
    const state = get()
    const hasThoughts =
      state.mindTrace.length > 0 ||
      state.pendingTrace.length > 0 ||
      state.pendingInner.length > 0 ||
      state.innerActive ||
      state.mindActive ||
      Object.keys(state.thoughtTraceMap).length > 0 ||
      Object.keys(state.innerMap).length > 0
    if (
      !state.busy &&
      state.messages.length === 0 &&
      state.queuedUserMessages.length === 0 &&
      !hasThoughts
    )
      return
    set({ alert: 'newChat' })
  },

  openAlert: (kind) => set({ alert: kind }),

  confirmNewChat: async () => {
    const state = get()
    conversationEpoch += 1
    detachActiveRun()
    pauseContinuous()
    cancelSpeech()
    chatClient?.cancelAll()
    clearMemoryStore()
    resetConversationState()
    clearThoughtTrace()
    clearMindTrace()
    clearInnerActivity()
    predictedInput = ''
    predictedReply = ''
    saveMessages([])
    set({
      messages: [],
      pendingAttachments: [],
      attachmentError: null,
      calcPrompt: null,
      calcPromptBusy: false,
      innerMap: {},
      thoughtTraceMap: {},
      mindTrace: [],
      pendingTrace: [],
      pendingInner: '',
      innerActive: false,
      queuedUserMessages: [],
      mindActive: false,
      streaming: '',
      busy: false,
      genError: null,
      alert: null,
      memoryCount: 0,
      status: get().readyStatus || state.status,
    })
    resetMindEnergyForMessage()
    noteUserActivity()
    scheduleContinuous(1500)
    void resetAgentRuntimeSession()
    void clearAttachments()
  },

  clearMemory: () => {
    clearMemoryStore()
    set({ alert: null, memoryCount: 0, status: copy.memoryCleared })
  },

  setAutoSpeak: (enabled) => {
    saveAutoSpeak(enabled)
    if (!enabled) cancelSpeech()
    set({ autoSpeak: enabled })
  },
 
  setNotifyEnabled: async (enabled) => {
    if (!enabled) {
      saveNotifyEnabled(false)
      set({ notifyEnabled: false })
      return
    }
    const permission = await requestNotificationPermission()
    saveNotifyEnabled(permission === 'granted')
    set({
      notifyPermission: permission,
      notifyEnabled: permission === 'granted',
      status:
        permission === 'unsupported'
          ? copy.notifyUnsupported
          : permission === 'denied'
            ? copy.notifyDenied
            : get().status,
    })
  },
 
  setProactiveEnabled: (enabled) => {
    saveProactiveEnabled(enabled)
    set({ proactiveEnabled: enabled })
    if (enabled) {
      noteUserActivity()
      scheduleContinuous(1200)
    } else {
      pauseContinuous()
    }
  },
 
  setProactiveFrequency: (frequency) => {
    saveProactiveFrequency(frequency)
    set({ proactiveFrequency: frequency })
    if (get().proactiveEnabled) noteUserActivity()
  },

  finishOnboarding: async ({ name, proactive, frequency, notify, autoSpeak, voice }) => {
    // Start both permission prompts while the click gesture is still active.
    const micPromise = voice
      ? requestMicrophonePermission()
      : Promise.resolve<'granted' | 'denied' | 'unsupported' | null>(null)
    const notifyPromise = notify
      ? get().setNotifyEnabled(true)
      : Promise.resolve()
    markOnboardingSeen()
    const currentIdentity = loadIdentity()
    const trimmedName = name.trim()
    if (trimmedName) saveIdentity({ ...currentIdentity, ai: trimmedName })
    set({ onboardOpen: false })
    if (autoSpeak !== undefined) get().setAutoSpeak(autoSpeak)
    get().setProactiveEnabled(proactive)
    get().setProactiveFrequency(frequency)
    if (!notify && get().notifyEnabled) await get().setNotifyEnabled(false)
    const [, mic] = await Promise.all([notifyPromise, micPromise])
    if (mic === 'denied') set({ status: copy.onboardMicDenied })
    else if (mic === 'unsupported') set({ status: copy.onboardMicUnsupported })
    scheduleContinuous(1500)
  },

  skipOnboarding: (name) => {
    markOnboardingSeen()
    const trimmedName = (name ?? '').trim()
    if (trimmedName) saveIdentity({ ...loadIdentity(), ai: trimmedName })
    set({ onboardOpen: false })
    scheduleContinuous(1500)
  },
}))

async function runProactive(): Promise<void> {
  if (activeContinuousRun) return
  const state = useChatStore.getState()
  if (
    state.phase !== 'ready' ||
    state.busy ||
    state.modelUpdating ||
    !state.proactiveEnabled ||
    !chatClient ||
    !tokenizer ||
    !state.manifest ||
    state.input.trim()
  ) {
    if (state.phase === 'ready' && state.proactiveEnabled) scheduleContinuous()
    return
  }
  const background = loadConversationState()
  const backgroundThought = background.backgroundThought.trim()
  if (!backgroundThought) {
    scheduleContinuous()
    return
  }
  const epoch = continuousEpoch
  const runId = ++nextContinuousRunId
  activeContinuousRun = runId
  useChatStore.setState({ mindActive: true })
  try {
    const proactiveDecision = await decideProactive(
      backgroundThought,
      state.messages.slice(-4).map((m) => ({ role: m.role, content: m.content })),
    )
    if (epoch !== continuousEpoch) return
    const decisionEntry = makeThoughtTraceEntry(
      'jev',
      copy.traceMindProactiveDecision,
      `action=${proactiveDecision.action} · reason=${proactiveDecision.reason}`,
      `source=${proactiveDecision.source} · confidence=${proactiveDecision.confidence.toFixed(2)} · margin=${proactiveDecision.margin.toFixed(3)}`,
    )
    const nextMindTrace = appendMindTrace(decisionEntry, useChatStore.getState().mindTrace)
    useChatStore.setState({ mindTrace: nextMindTrace })
    const afterDecision = useChatStore.getState()
    if (
      !afterDecision.proactiveEnabled ||
      afterDecision.phase !== 'ready' ||
      afterDecision.busy ||
      afterDecision.modelUpdating ||
      afterDecision.input.trim()
    ) {
      return
    }
    addMindEnergy(-ENERGY_DECISION_COST)
    if (!proactiveDecision.speak) {
      clearBackgroundThought()
      return
    }
    const finalText = sanitizeProactiveReply(backgroundThought)
    const current = useChatStore.getState()
    const duplicate =
      !finalText ||
      isDuplicateThought(
        finalText,
        current.messages.slice(-8).map((m) => m.content),
      )
    if (duplicate) {
      clearBackgroundThought()
      return
    }
    const assistantMessage: ChatMessage = {
      id: newMessageId(),
      role: 'assistant',
      content: finalText,
    }
    const nextMessages = [...current.messages, assistantMessage]
    addMindEnergy(-ENERGY_SPEAK_COST)
    lastActivityAt = Date.now()
    recordMindEntry(copy.traceMindProactiveSent, finalText, `energy=${Math.round(mindEnergy)}`)
    await commitTurn(assistantMessage.id, () => {
      saveMessages(nextMessages)
      observeAssistantTurn(finalText, true)
      useChatStore.setState({ messages: nextMessages, streaming: '', status: copy.statusReady })
      clearBackgroundThought()
      if (useChatStore.getState().autoSpeak) {
        const speaker = createSpeechStream()
        speechStream = speaker
        speaker.push(finalText)
        speaker.flush()
        if (speechStream === speaker) speechStream = null
      }
      if (useChatStore.getState().notifyEnabled && document.hidden) {
        void showBrowserNotification(copy.notifyTitle, finalText)
      }
    })
  } catch (err) {
    addMindEnergy(-4)
    console.warn('proactive decision failed', err)
  } finally {
    if (activeContinuousRun === runId) {
      activeContinuousRun = 0
      useChatStore.setState({ mindActive: false })
      if (epoch === continuousEpoch) {
        scheduleContinuous()
      }
    }
  }
}
