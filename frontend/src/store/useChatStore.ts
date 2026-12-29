import { create } from 'zustand'
import {
  LANG,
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
import { deleteModelWeightsFromCache, isModelCached } from '@/lib/cache'
import { loadRuntime } from '@/lib/loader'
import { HaidassTokenizer } from '@/lib/tokenizer'
import type { InferenceEngine, BackendKind } from '@/lib/engine/types'
import type { TokenEmbedder } from '@/lib/embedder'
import { isStopToken, newMessageId, sampleNext, type ChatMessage } from '@/lib/inference'
import { buildContext, composeSystem } from '@/lib/context'
import { buildCalculationBlock, evaluateMathRequest } from '@/lib/calculator'
import { decideTurn, judgeAnswer, verifyAnswer, type AnswerDecision } from '@/lib/decision'
import {
  buildKnowledgeBlock,
  hasEnabledKnowledgePacks,
  retrieveKnowledge,
} from '@/lib/knowledge'
import {
  CALC_MODEL,
  buildSmallCalcFact,
  downloadSmallModel,
  getSmallModelStatus,
  runOneOffCalculation,
} from '@/lib/small-model'
import { observeImage } from '@/lib/vision'
import { generateSlowReply, isSlowModelCached } from '@/lib/slow-model'
import { STORY_MODEL, generateStoryPart, isStoryModelCached } from '@/lib/story-model'
import {
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  clearAttachments,
  deleteAttachment,
  loadAttachmentBlob,
  saveAttachment,
  type AttachmentMeta,
} from '@/lib/attachments'
import { loadMemoryEmbedder, type MemoryEmbedder } from '@/lib/embed-model'
import { hasSeenOnboarding, markOnboardingSeen } from '@/lib/onboarding'
import {
  proactiveCue,
  sanitizeAssistantReply,
  sanitizeProactiveReply,
  sanitizeStoryOutline,
} from '@/lib/dialogue'
import {
  buildInnerSystem,
  buildProactiveSystem,
  buildReplySystem,
  buildStoryOutlineSystem,
  buildStoryReplySystem,
  loadInnerActivityMap,
  observeAssistantTurn,
  observeInnerThought,
  observeUserTurn,
  resetConversationState,
  saveInnerActivity,
} from '@/lib/conversation'
import { buildIdentityBlock, loadIdentity, saveIdentity } from '@/lib/identity'
import type { LegalDocId } from '@/lib/legal'
import {
  addMessagesToMemory,
  clearMemory as clearMemoryStore,
  getMemoryCount,
  initMemory,
  retrieveRelevantMemory,
} from '@/lib/memory'
import {
  PROACTIVE_FREQ_MS,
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
  saveAutoSpeak,
  stopAllSpeech,
  type SpeechStream,
} from '@/lib/speech'

const copy = COPY[LANG]
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

let engine: InferenceEngine | null = null
let tokenizer: HaidassTokenizer | null = null
let embedder: TokenEmbedder | null = null
let speechStream: SpeechStream | null = null
let stopRequested = false
let queuedSend: string | null = null
let initPromise: Promise<void> | null = null
let proactiveTimer: number | null = null
let lastActivityAt = Date.now()
let lastProactiveAt = 0

function clearProactiveTimer(): void {
  if (proactiveTimer !== null) {
    window.clearTimeout(proactiveTimer)
    proactiveTimer = null
  }
}

function scheduleProactive(): void {
  clearProactiveTimer()
  const state = useChatStore.getState()
  if (!state.proactiveEnabled || state.phase !== 'ready' || state.busy || state.onboardOpen) return
  const interval = PROACTIVE_FREQ_MS[state.proactiveFrequency]
  const untilIdle = lastActivityAt + interval - Date.now()
  const untilGap = lastProactiveAt ? lastProactiveAt + interval - Date.now() : 0
  const delay = Math.max(0, untilIdle, untilGap)
  proactiveTimer = window.setTimeout(() => {
    proactiveTimer = null
    void runProactive()
  }, delay)
}

function noteUserActivity(): void {
  lastActivityAt = Date.now()
  scheduleProactive()
}

function cancelSpeech(): void {
  speechStream?.cancel()
  speechStream = null
  stopAllSpeech()
}

export type Phase = 'gate' | 'loading' | 'ready' | 'error'
export type AlertKind = 'newChat' | 'clearCache' | 'clearMemory' | null

export interface ChatState {
  phase: Phase
  manifest: Manifest | null
  settings: Settings
  messages: ChatMessage[]
  innerMap: Record<string, string>
  pendingInner: string
  innerActive: boolean
  streaming: string
  busy: boolean
  status: string
  readyStatus: string
  loadText: string
  loadPct: number
  gateCached: boolean
  cacheState: 'cached' | 'not-cached'
  backend: BackendKind | null
  fallbackReason: string | null
  weightSource: 'cache' | 'network' | null
  error: string | null
  errorDetail: string | null
  genError: string | null
  input: string
  settingsOpen: boolean
  infoDoc: LegalDocId | null
  alert: AlertKind
  memoryCount: number
  autoSpeak: boolean
  notifyEnabled: boolean
  notifyPermission: NotificationPermissionState
  proactiveEnabled: boolean
  proactiveFrequency: ProactiveFrequency
  onboardOpen: boolean
  pendingAttachments: AttachmentMeta[]
  attachmentError: string | null
  calcPrompt: string | null
  calcPromptBusy: boolean
  calcPromptPct: number
  calcPromptError: string | null
 
  init: () => Promise<void>
  loadModel: () => Promise<void>
  confirmDownload: () => Promise<void>
  retryLoad: () => Promise<void>
  clearCacheAndRetry: () => Promise<void>
  clearCache: () => Promise<void>
  openSettings: (open: boolean) => void
  openInfo: (doc: LegalDocId | null) => void
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void
  resetSettings: () => void
  setInput: (value: string) => void
  attachFiles: (files: File[]) => Promise<void>
  removeAttachment: (id: string) => Promise<void>
  confirmCalcModelDownload: () => Promise<void>
  cancelCalcModelPrompt: () => void
  send: (textOverride?: string) => Promise<void>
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
  }) => Promise<void>
  skipOnboarding: () => void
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
  pendingInner: '',
  innerActive: false,
  streaming: '',
  busy: false,
  status: '',
  readyStatus: '',
  loadText: copy.loadingPreparing,
  loadPct: 0,
  gateCached: false,
  cacheState: 'not-cached',
  backend: null,
  fallbackReason: null,
  weightSource: null,
  error: null,
  errorDetail: null,
  genError: null,
  input: '',
  settingsOpen: false,
  infoDoc: null,
  alert: null,
  memoryCount: 0,
  autoSpeak: loadAutoSpeak(),
  notifyEnabled: initialNotifyPref && initialPermission === 'granted',
  notifyPermission: initialPermission,
  proactiveEnabled: loadProactiveEnabled(),
  proactiveFrequency: loadProactiveFrequency(),
  onboardOpen: false,
  pendingAttachments: [],
  attachmentError: null,
  calcPrompt: null,
  calcPromptBusy: false,
  calcPromptPct: 0,
  calcPromptError: null,

  init: () => {
    if (initPromise) return initPromise
    initPromise = (async () => {
      const cached = await isModelCached()
      set({ gateCached: cached, cacheState: cached ? 'cached' : 'not-cached' })
      if (cached) await get().loadModel()
      else set({ phase: 'gate' })
    })()
    return initPromise
  },

  loadModel: async () => {
    engine = null
    tokenizer = null
    embedder = null
    cancelSpeech()
    stopRequested = false
    queuedSend = null
    set({
      phase: 'loading',
      error: null,
      errorDetail: null,
      genError: null,
      streaming: '',
      busy: false,
      status: '',
      readyStatus: '',
      loadText: copy.loadingPreparing,
      loadPct: 0,
    })
    try {
      const rt = await loadRuntime({
        onMeta: () => set({ loadText: copy.loadingTokenizer, loadPct: 0 }),
        onWeightsStart: (fromCache, total) =>
          set({ loadText: copy.loadingWeights(fromCache, 0, total / 1e6), loadPct: 0 }),
        onProgress: (got, total, fromCache) =>
          set({
            loadText: copy.loadingWeights(fromCache, got / 1e6, total / 1e6),
            loadPct: Math.min(100, Math.round((got / total) * 100)),
          }),
        onEngine: () => set({ loadText: copy.loadingEngine, loadPct: 100 }),
      })
      engine = rt.engine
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
              }),
            onProgress: (got, total, fromCache) =>
              set({
                loadText: copy.loadingEmbed(fromCache, got / 1e6, total / 1e6),
                loadPct: Math.min(100, Math.round((got / total) * 100)),
              }),
          })
        } catch (err) {
          console.warn('embedding model unavailable; using token embeddings', err)
        }
        memoryCount = await initMemory(rt.tokenizer, rt.embedder, memoryEmbedder)
      } catch (err) {
        console.warn('memory store init failed', err)
      }
      const settings = clampSettings(loadSavedSettings() ?? {}, defaultSettings(rt.manifest))
      const readyStatus = copy.statusReady
      const cached = rt.weightSource === 'cache' || rt.cacheStored
      set({
        phase: 'ready',
        manifest: rt.manifest,
        settings,
        backend: rt.engine.kind,
        fallbackReason: rt.fallbackReason,
        weightSource: rt.weightSource,
        cacheState: cached ? 'cached' : 'not-cached',
        gateCached: cached,
        readyStatus,
        status: readyStatus,
        loadPct: 100,
        memoryCount,
        onboardOpen: !hasSeenOnboarding(),
      })
      lastActivityAt = Date.now()
      scheduleProactive()
    } catch (err) {
      console.error(err)
      set({
        phase: 'error',
        error: copy.errorLoadBody,
        errorDetail: err instanceof Error ? err.message : String(err),
        loadText: '',
        loadPct: 0,
      })
    }
  },

  confirmDownload: async () => {
    await get().loadModel()
  },

  retryLoad: async () => {
    await get().loadModel()
  },

  clearCacheAndRetry: async () => {
    await deleteModelWeightsFromCache()
    await get().loadModel()
  },

  clearCache: async () => {
    await deleteModelWeightsFromCache()
    set({
      alert: null,
      gateCached: false,
      cacheState: 'not-cached',
      status: copy.cacheCleared,
      readyStatus: copy.cacheCleared,
    })
  },

  openSettings: (open) => {
    if (!open) {
      set({ settingsOpen: false })
      return
    }
    const permission = notificationSupport()
    set({
      settingsOpen: true,
      notifyPermission: permission,
      notifyEnabled: loadNotifyEnabled() && permission === 'granted',
    })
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
    noteUserActivity()
    set({ input: value, genError: null })
  },
 
  bargeIn: () => {
    lastActivityAt = Date.now()
    cancelSpeech()
    if (get().busy) stopRequested = true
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
    try {
      await downloadSmallModel(CALC_MODEL, {
        onProgress: (got, total) =>
          set({ calcPromptPct: total ? Math.round((got / total) * 100) : 0 }),
      })
      set({ calcPrompt: null, calcPromptBusy: false, calcPromptPct: 0 })
      void get().send(text)
    } catch (err) {
      console.warn('small model download failed', err)
      set({
        calcPromptBusy: false,
        calcPromptError: copy.modelDownloadError,
      })
    }
  },

  send: async (textOverride) => {
    const state = get()
    if (state.phase !== 'ready' || !engine || !tokenizer || !state.manifest) return
    const pending = state.pendingAttachments.slice(0, MAX_ATTACHMENTS)
    const rawContent = (textOverride ?? state.input).trim()
    const content = rawContent || (pending.length ? copy.imageMessageFallback : '')
    if (!content) return
    lastActivityAt = Date.now()
    clearProactiveTimer()
    if (state.busy) {
      cancelSpeech()
      queuedSend = content
      set({ input: '', genError: null })
      stopRequested = true
      return
    }
    const tok = tokenizer
    const eng = engine
    const manifest = state.manifest
    const settings = state.settings
    const maxSeq = manifest.maxSeq || 2048
    const userMsg: ChatMessage = {
      id: newMessageId(),
      role: 'user',
      content,
      attachments: pending.length ? pending : undefined,
    }
    const baseMessages = [...state.messages, userMsg]

    cancelSpeech()
    stopRequested = false
    const speaker = state.autoSpeak ? createSpeechStream() : null
    speechStream = speaker
    let speechFed = ''
    const feedSpeech = (text: string) => {
      if (!speaker || !text) return
      let common = 0
      const min = Math.min(text.length, speechFed.length)
      while (common < min && text.charCodeAt(common) === speechFed.charCodeAt(common)) common++
      if (text.length > common) speaker.push(text.slice(common))
      speechFed = text
    }

    set({
      busy: true,
      input: '',
      genError: null,
      streaming: '',
      messages: baseMessages,
      pendingAttachments: [],
      attachmentError: null,
      status: copy.statusPrefill(0, 0),
    })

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
      const decision = await decideTurn(content, {
        hasImage: pending.length > 0,
        knowledgeEnabled,
      })
      let factsBlock = ''
      let referenceBlock = ''
      let observationBlock = ''
      let calcTask: Promise<string> | null = null
      let knowledgeTask: Promise<string> | null = null
      let visionTask: Promise<string> | null = null

      const localCalc =
        decision.route === 'calc' || decision.route === 'code_calc'
          ? evaluateMathRequest(content)
          : null
      if (decision.route === 'code_calc') {
        const status = await getSmallModelStatus(CALC_MODEL)
        if (!status.cached) {
          cancelSpeech()
          saveMessages(state.messages)
          set({
            messages: state.messages,
            input: content,
            busy: false,
            streaming: '',
            pendingInner: '',
            innerActive: false,
            status: '',
            pendingAttachments: pending,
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
      } else if (decision.route === 'calc') {
        if (localCalc) factsBlock = buildCalculationBlock(localCalc)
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
      const isStory = decision.route === 'story'
      const orchestration = decision.orchestration

      // Immediate preliminary reply: use the model's pre-generated inner
      // activity and conversation predictions as hidden hints, generate a
      // short candidate first, let the local Jev-style decision model
      // adjudicate it, and show only accepted drafts while background tools,
      // the private inner reaction and the complete answer continue.
      let quickAccepted = false
      let quickAcceptedText = ''
      let quickTokens = 0
      if (!stopRequested && orchestration !== 'full_direct' && orchestration !== 'story_serial') {
        set({ status: copy.thinking })
        try {
          const quickSettings = { ...settings, maxNew: Math.min(settings.maxNew, 28) }
          const quickNote =
            LANG === 'zh'
              ? '只回应用户最后这一句话，给出一到两句简短、直接、自然的回应；不要复述或回应之前的想法，不要提到草稿、初步回答或内部流程。'
              : 'Respond only to the user\'s latest message with one or two short, direct, natural sentences; do not restate or react to earlier thoughts, and do not mention a draft, preliminary reply, or internal process.'
          const quickCtx = await buildContext({
            tokenizer: tok,
            embedder,
            history: baseMessages,
            settings: quickSettings,
            maxSeq,
            systemBlock: `${buildReplySystem()}\n${quickNote}`,
            identityBlock,
            factsBlock: factsBlock || undefined,
            referenceBlock: referenceBlock || undefined,
            observationBlock: observationBlock || undefined,
          })
          memoryUsed = quickCtx.memoryUsed
          memoryCount = quickCtx.memoryCount
          await tick()
          await eng.reset()
          let quickLogits = await eng.prefill(quickCtx.ids)
          const quickGen: number[] = []
          let quickShown = ''
          for (let step = 0; step < quickCtx.maxNew; step++) {
            if (stopRequested) break
            const next = sampleNext(quickLogits, quickGen, quickSettings)
            if (isStopToken(next)) break
            quickGen.push(next)
            const partial = sanitizeAssistantReply(tok.decode(quickGen).trim())
            if (partial && partial !== quickShown) {
              quickShown = partial
              set({ streaming: partial, status: copy.thinking })
            }
            if (partial && step >= 3 && /[。！？!?]\s*$/.test(partial)) break
            if (step + 1 >= quickCtx.maxNew) break
            quickLogits = await eng.step(next)
            await tick()
          }
          const quickText = sanitizeAssistantReply(tok.decode(quickGen).trim())
          if (quickText && !stopRequested) {
            const quickVerdict = await judgeAnswer(content, quickText)
            if (quickVerdict.accepted) {
              quickAccepted = true
              quickAcceptedText = quickText
              quickTokens = quickGen.length
              set({ streaming: quickText, status: copy.thinking })
            } else if (quickShown) {
              set({ streaming: '' })
            }
          } else if (quickShown && !stopRequested) {
            set({ streaming: '' })
          }
        } catch (err) {
          console.warn('quick draft failed', err)
        }
      }

      let skipSlow = false
      if (orchestration === 'quick_only' && quickAccepted && !stopRequested) {
        finalText = quickAcceptedText
        gen.length = quickTokens
        skipSlow = true
      }
      if (!stopRequested && !skipSlow) {
        if (calcTask) factsBlock = (await calcTask) || factsBlock
        if (knowledgeTask) referenceBlock = await knowledgeTask
        if (visionTask) observationBlock = await visionTask
      }

      // Phase 1: private inner reaction (or story outline) generated locally.
      let innerThought = ''
      const debugInner = settings.debugShowInner
      if (!stopRequested && !skipSlow) {
        set({ status: copy.thinking, innerActive: true, pendingInner: '' })
        const innerSettings = {
          ...settings,
          maxNew: Math.min(settings.maxNew, isStory ? 180 : 120),
        }
        const innerCtx = await buildContext({
          tokenizer: tok,
          embedder,
          history: baseMessages,
          settings: innerSettings,
          maxSeq,
          systemBlock: isStory ? buildStoryOutlineSystem() : buildInnerSystem(),
          identityBlock,
        })
        memoryCount = innerCtx.memoryCount
        await tick()
        await eng.reset()
        let innerLogits = await eng.prefill(innerCtx.ids)
        const innerGen: number[] = []
        for (let step = 0; step < innerCtx.maxNew; step++) {
          if (stopRequested) break
          const next = sampleNext(innerLogits, innerGen, innerSettings)
          if (isStopToken(next)) break
          innerGen.push(next)
          if (debugInner) {
            set({ pendingInner: tok.decode(innerGen).trimStart() })
            await tick()
          }
          if (step + 1 >= innerCtx.maxNew) break
          innerLogits = await eng.step(next)
          if (!debugInner && (step & 3) === 0) await tick()
        }
        if (!stopRequested) {
          const rawInner = tok.decode(innerGen).trim()
          innerThought = isStory ? sanitizeStoryOutline(rawInner) : sanitizeAssistantReply(rawInner)
          if (innerThought) observeInnerThought(innerThought)
          set({
            innerActive: false,
            pendingInner: debugInner && innerThought ? innerThought : '',
          })
        } else {
          set({ innerActive: false, pendingInner: '' })
        }
      } else {
        set({ innerActive: false, pendingInner: '' })
      }

      // Dedicated story expert: separate small Chinese story model, delivered
      // as multiple streamed assistant messages. Each part is interruptible.
      const precomputedAssistantMessages: ChatMessage[] = []
      let storySerial = false
      if (!stopRequested && isStory && orchestration === 'story_serial' && LANG === 'zh') {
        let storyReady = await isStoryModelCached()
        if (!storyReady) {
          const mb = `${(STORY_MODEL.totalBytes / 1e6).toFixed(0)} MB`
          if (window.confirm(copy.storyModelDownloadConfirm(mb))) {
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
        let prompt = (innerThought || content).replace(/\s+/g, ' ').trim()
        if (!prompt) prompt = content
        if (!prompt.startsWith('从前')) prompt = `从前，${prompt}`
        let combined = ''
        let storyTokens = 0
        try {
          for (let part = 0; part < 3 && !stopRequested; part++) {
            const partResult = await generateStoryPart({
              prompt,
              maxNewTokens: part === 0 ? 150 : 120,
              temperature: Math.max(0.7, settings.temperature),
              topP: settings.topP,
              repetitionPenalty: 1.12,
              shouldStop: () => stopRequested,
              onToken: (cumulative) => {
                const full = combined ? `${combined}\n\n${cumulative}` : cumulative
                feedSpeech(full)
                set({
                  streaming: cumulative,
                  status: copy.statusGenerating(Math.ceil(full.length / 1.5)),
                })
              },
            })
            if (stopRequested) break
            let text = sanitizeAssistantReply(partResult.text)
            if (text.startsWith(prompt)) text = text.slice(prompt.length).trim()
            if (text.length > 100) {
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
            const nextPrompt = (prompt + text).replace(/\s+/g, ' ')
            prompt = nextPrompt.length > 650 ? nextPrompt.slice(-650) : nextPrompt
            await tick()
            set({
              messages: [...baseMessages, ...precomputedAssistantMessages],
              streaming: '',
            })
            if (part < 2 && !stopRequested) {
              await new Promise((resolve) => window.setTimeout(resolve, 300))
            }
          }
        } catch (err) {
          if (stopRequested) {
            // keep any completed story parts
          } else {
            console.warn('story model failed, falling back to base engine', err)
            storySerial = precomputedAssistantMessages.length > 0
          }
        }
        if (precomputedAssistantMessages.length > 0) {
          finalText = combined
          gen.length = storyTokens
        } else if (!stopRequested) {
          storySerial = false
          set({ streaming: '' })
        }
        }
      }

      // Phase 2: generate a visible candidate, then let the local semantic
      // decision model adjudicate it; a rejected candidate is regenerated once
      // with a stricter hidden instruction and both candidates are arbitrated.
      const baseReplySystem =
        isStory && innerThought ? buildStoryReplySystem(innerThought) : buildReplySystem()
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
      const generateVisible = async (systemText: string): Promise<{ text: string; tokens: number }> => {
        gen.length = 0
        if (!stopRequested && !isStory && (await isSlowModelCached())) {
          try {
            set({ status: copy.thinking })
            await tick()
            const system = await buildSlowSystem(systemText)
            set({ memoryCount })
            const res = await generateSlowReply({
              system,
              history: baseMessages,
              maxNewTokens: Math.min(settings.maxNew, 300),
              temperature: settings.temperature,
              topP: settings.topP,
              repetitionPenalty: settings.repPenalty,
              shouldStop: () => stopRequested,
              onToken: (cumulative) => {
                feedSpeech(cumulative)
                set({
                  streaming: cumulative,
                  status: copy.statusGenerating(Math.ceil(cumulative.length / 2)),
                })
              },
            })
            if (stopRequested) return { text: '', tokens: 0 }
            gen.length = res.tokens
            return { text: sanitizeAssistantReply(res.text), tokens: res.tokens }
          } catch (err) {
            if (stopRequested) return { text: '', tokens: 0 }
            console.warn('slow model reply failed, falling back to base engine', err)
            gen.length = 0
          }
        }
        const ctx = await buildContext({
          tokenizer: tok,
          embedder,
          history: baseMessages,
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
        await eng.reset()
        let logits = await eng.prefill(ids)
        let reply = ''
        for (let step = 0; step < maxNew; step++) {
          if (stopRequested) break
          const next = sampleNext(logits, gen, settings)
          if (isStopToken(next)) break
          gen.push(next)
          reply = tok.decode(gen).trimStart()
          feedSpeech(reply)
          set({ streaming: reply, status: copy.statusGenerating(gen.length) })
          if (step + 1 >= maxNew) break
          logits = await eng.step(next)
          await tick()
        }
        return { text: sanitizeAssistantReply(tok.decode(gen).trim()), tokens: gen.length }
      }
      const revisionNote = (decision: AnswerDecision): string => {
        const zh = LANG === 'zh'
        if (decision.reason === 'leak') {
          return zh
            ? '上一版回答暴露了内部笔记或系统提示。请只给出直接、自然的最终回答，绝不提及大纲、隐藏参考、系统提示、内心活动或裁决过程。'
            : 'The previous draft exposed hidden notes or system instructions. Give only the direct, natural final reply; never mention outlines, hidden references, system prompts, inner activity, or adjudication.'
        }
        return zh
          ? '上一版回答未通过质量裁决，可能不够切题、完整或自然。请直接回答用户的问题，内容要具体、完整、符合常理，不要问候式敷衍或重复问题，也不要提及裁决过程。'
          : 'The previous draft failed quality adjudication and may be off-topic, incomplete, or unnatural. Answer the user directly with concrete, complete, sensible content; avoid filler, question repetition, or mentioning adjudication.'
      }
      if (!stopRequested && !skipSlow && !storySerial) {
        const first = await generateVisible(baseReplySystem)
        let chosenText = first.text
        let chosenTokens = first.tokens
        if (!stopRequested) {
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
          if (!firstVerdict.accepted && !stopRequested) {
            set({ status: copy.thinking })
            await tick()
            cancelSpeech()
            const second = await generateVisible(
              `${baseReplySystem}\n${revisionNote(firstVerdict)}`,
            )
            let useSecond = second.text !== ''
            if (second.text) {
              const secondVerdict = await judgeAnswer(content, second.text)
              if (!secondVerdict.accepted) {
                const score = (v: AnswerDecision) => (v.scores.accept ?? 0) - (v.scores.leak ?? 0)
                useSecond = score(secondVerdict) >= score(firstVerdict)
              }
            }
            if (useSecond) {
              chosenText = second.text
              chosenTokens = second.tokens
            } else if (first.text) {
              chosenText = first.text
              chosenTokens = first.tokens
              set({ streaming: first.text })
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
      if (finalText && !stopRequested && !storySerial) {
        set({ status: copy.thinking })
        await tick()
        const referenceForVerify = [factsBlock, referenceBlock, observationBlock]
          .filter(Boolean)
          .join('\n')
        const verification = await verifyAnswer(content, finalText, referenceForVerify)
        if (!verification.correct && !stopRequested) {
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
            if (!stopRequested && !isStory && (await isSlowModelCached())) {
              try {
                const system = await buildSlowSystem(buildReplySystem())
                const res = await generateSlowReply({
                  system,
                  history: corrHistory,
                  maxNewTokens: corrSettings.maxNew,
                  temperature: corrSettings.temperature,
                  topP: corrSettings.topP,
                  repetitionPenalty: corrSettings.repPenalty,
                  shouldStop: () => stopRequested,
                })
                if (!stopRequested) candidate = sanitizeAssistantReply(res.text)
              } catch (err) {
                if (stopRequested) throw err
                console.warn('slow model correction failed, falling back to base engine', err)
              }
            }
            if (!candidate && !stopRequested) {
              const corrCtx = await buildContext({
                tokenizer: tok,
                embedder,
                history: corrHistory,
                settings: corrSettings,
                maxSeq,
                systemBlock: buildReplySystem(),
                identityBlock,
                factsBlock: factsBlock || undefined,
                referenceBlock: referenceBlock || undefined,
                observationBlock: observationBlock || undefined,
              })
              await tick()
              await eng.reset()
              let corrLogits = await eng.prefill(corrCtx.ids)
              const corrGen: number[] = []
              for (let step = 0; step < corrCtx.maxNew; step++) {
                if (stopRequested) break
                const next = sampleNext(corrLogits, corrGen, corrSettings)
                if (isStopToken(next)) break
                corrGen.push(next)
                if (step + 1 >= corrCtx.maxNew) break
                corrLogits = await eng.step(next)
                await tick()
              }
              if (!stopRequested) candidate = sanitizeAssistantReply(tok.decode(corrGen).trim())
            }
            if (candidate && !stopRequested) {
              const verdict = await judgeAnswer(content, candidate)
              if (verdict.accepted) correctionText = candidate
            }
          } catch (err) {
            console.warn('answer correction failed', err)
          }
        }
      }

      const stopped = stopRequested
      if (!finalText && stopped) {
        cancelSpeech()
        const rolledBack = baseMessages.slice(0, -1)
        saveMessages(rolledBack)
        set({
          messages: rolledBack,
          input: queuedSend !== null ? '' : content,
          pendingAttachments: queuedSend !== null ? [] : pending,
          pendingInner: '',
          innerActive: false,
          streaming: '',
          status: copy.statusPrefill(0, 0),
        })
      } else {
        if (stopped) {
          cancelSpeech()
        } else if (speaker) {
          speaker.flush()
          if (speechStream === speaker) speechStream = null
        }
        const assistantId = precomputedAssistantMessages[0]?.id ?? newMessageId()
        const assistantMessages: ChatMessage[] =
          precomputedAssistantMessages.length > 0
            ? precomputedAssistantMessages
            : finalText
              ? [
                  { id: assistantId, role: 'assistant', content: finalText },
                  ...(correctionText
                    ? [{ id: newMessageId(), role: 'assistant' as const, content: correctionText }]
                    : []),
                ]
              : []
        const nextMessages = [...baseMessages, ...assistantMessages]
        saveMessages(nextMessages)
        if (precomputedAssistantMessages.length > 0) {
          for (const part of precomputedAssistantMessages) observeAssistantTurn(part.content)
        } else {
          if (finalText) observeAssistantTurn(finalText)
          if (correctionText) observeAssistantTurn(correctionText)
        }
        let nextInnerMap = get().innerMap
        if (finalText && innerThought) {
          saveInnerActivity(assistantId, innerThought)
          nextInnerMap = { ...nextInnerMap, [assistantId]: innerThought }
        }
        if (isStory && finalText && assistantMessages.length > 0) {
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
          pendingInner: '',
          innerActive: false,
          streaming: '',
          memoryCount,
          status: stopped ? '' : copy.statusDone(gen.length, secs) + memoryNote,
        })
        const notifyBody = correctionText ? `${finalText}\n${correctionText}` : finalText
        if (!stopped && notifyBody && get().notifyEnabled && document.hidden) {
          void showBrowserNotification(copy.notifyTitle, notifyBody)
        }
      }
    } catch (err) {
      console.error(err)
      cancelSpeech()
      const rolledBack = baseMessages.slice(0, -1)
      saveMessages(rolledBack)
      set({
        messages: rolledBack,
        input: queuedSend !== null ? '' : content,
        pendingAttachments: queuedSend !== null ? [] : pending,
        pendingInner: '',
        innerActive: false,
        streaming: '',
        genError: copy.errorGenerate,
        status: copy.errorGenerate,
      })
    } finally {
      stopRequested = false
      const next = queuedSend
      queuedSend = null
      set({ busy: false })
      if (next !== null) void get().send(next)
      else scheduleProactive()
    }
  },

  requestNewChat: () => {
    const state = get()
    if (state.busy || state.messages.length === 0) return
    set({ alert: 'newChat' })
  },

  openAlert: (kind) => set({ alert: kind }),

  confirmNewChat: async () => {
    const state = get()
    if (state.busy) return
    stopRequested = false
    queuedSend = null
    cancelSpeech()
    await engine?.reset()
    clearMemoryStore()
    resetConversationState()
    saveMessages([])
    await clearAttachments()
    set({
      messages: [],
      pendingAttachments: [],
      attachmentError: null,
      calcPrompt: null,
      calcPromptBusy: false,
      innerMap: {},
      pendingInner: '',
      innerActive: false,
      streaming: '',
      genError: null,
      alert: null,
      memoryCount: 0,
      status: get().readyStatus || state.status,
    })
    noteUserActivity()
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
    if (enabled) noteUserActivity()
    else clearProactiveTimer()
  },
 
  setProactiveFrequency: (frequency) => {
    saveProactiveFrequency(frequency)
    set({ proactiveFrequency: frequency })
    if (get().proactiveEnabled) noteUserActivity()
  },

  finishOnboarding: async ({ name, proactive, frequency, notify }) => {
    markOnboardingSeen()
    const currentIdentity = loadIdentity()
    const trimmedName = name.trim()
    if (trimmedName) saveIdentity({ ...currentIdentity, ai: trimmedName })
    set({ onboardOpen: false })
    get().setProactiveEnabled(proactive)
    get().setProactiveFrequency(frequency)
    if (notify) await get().setNotifyEnabled(true)
    else if (get().notifyEnabled) await get().setNotifyEnabled(false)
    scheduleProactive()
  },

  skipOnboarding: () => {
    markOnboardingSeen()
    set({ onboardOpen: false })
    scheduleProactive()
  },
}))

async function runProactive(): Promise<void> {
  const state = useChatStore.getState()
  if (
    state.phase !== 'ready' ||
    state.busy ||
    !state.proactiveEnabled ||
    !engine ||
    !tokenizer ||
    !state.manifest
  ) {
    if (state.phase === 'ready' && state.proactiveEnabled) scheduleProactive()
    return
  }
  if (state.input.trim()) {
    noteUserActivity()
    return
  }

  const tok = tokenizer
  const eng = engine
  const manifest = state.manifest
  const settings = state.settings
  const syntheticUser: ChatMessage = {
    id: newMessageId(),
    role: 'user',
    content: proactiveCue(),
  }
  const contextHistory = [...state.messages, syntheticUser]
  cancelSpeech()
  stopRequested = false
  lastActivityAt = Date.now()

  useChatStore.setState({
    busy: true,
    genError: null,
    streaming: '',
    status: copy.statusPrefill(0, 0),
  })

  try {
    const ctx = await buildContext({
      tokenizer: tok,
      embedder,
      history: contextHistory,
      settings,
      maxSeq: manifest.maxSeq || 2048,
      systemBlock: buildProactiveSystem(),
      identityBlock: buildIdentityBlock(loadIdentity()),
    })
    const { ids, maxNew } = ctx
    useChatStore.setState({
      memoryCount: ctx.memoryCount,
      status: copy.statusPrefill(ids.length, ids.length),
    })
    await tick()
    await eng.reset()
    let logits = await eng.prefill(ids)
    const gen: number[] = []
    const tGen = performance.now()

    for (let step = 0; step < maxNew; step++) {
      if (stopRequested) break
      const next = sampleNext(logits, gen, settings)
      if (isStopToken(next)) break
      gen.push(next)
      // Keep proactive output hidden while generating; only sanitized text reaches the UI.
      useChatStore.setState({ status: copy.statusGenerating(gen.length) })
      if (step + 1 >= maxNew) break
      logits = await eng.step(next)
      await tick()
    }

    const finalText = sanitizeProactiveReply(tok.decode(gen).trim())
    if (stopRequested) {
      cancelSpeech()
      useChatStore.setState({ streaming: '', status: '' })
    } else {
      if (finalText) {
        const currentMessages = useChatStore.getState().messages
        const duplicate = isDuplicateThought(
          finalText,
          currentMessages.slice(-8).map((m) => m.content),
        )
        if (duplicate) {
          lastProactiveAt = Date.now()
          lastActivityAt = Date.now()
          useChatStore.setState({ streaming: '', status: '' })
        } else {
          const assistantMessages: ChatMessage[] = [
            { id: newMessageId(), role: 'assistant', content: finalText },
          ]
          const nextMessages = [...currentMessages, ...assistantMessages]
          saveMessages(nextMessages)
          observeAssistantTurn(finalText, true)
          const secs = (performance.now() - tGen) / 1000
          const memoryNote =
            ctx.memoryUsed > 0 ? ` · ${copy.memoryUsedNote(ctx.memoryUsed)}` : ''
          useChatStore.setState({
            messages: nextMessages,
            streaming: '',
            memoryCount: ctx.memoryCount,
            status: copy.statusDone(gen.length, secs) + memoryNote,
          })
          lastProactiveAt = Date.now()
          lastActivityAt = Date.now()
          if (useChatStore.getState().autoSpeak) {
            const speaker = createSpeechStream()
            speechStream = speaker
            speaker.push(finalText)
            speaker.flush()
            if (speechStream === speaker) speechStream = null
          }
          const notifyBody = finalText
          if (useChatStore.getState().notifyEnabled && document.hidden) {
            void showBrowserNotification(copy.notifyTitle, notifyBody)
          }
        }
      } else {
        useChatStore.setState({ streaming: '', status: '' })
      }
    }
  } catch (err) {
    console.warn('proactive generation failed', err)
    cancelSpeech()
    useChatStore.setState({ streaming: '', status: '' })
  } finally {
    stopRequested = false
    lastProactiveAt = Date.now()
    lastActivityAt = Date.now()
    useChatStore.setState({ busy: false })
    const next = queuedSend
    queuedSend = null
    if (next !== null) void useChatStore.getState().send(next)
    else scheduleProactive()
  }
}
