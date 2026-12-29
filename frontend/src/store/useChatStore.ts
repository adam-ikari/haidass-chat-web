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
import { buildContext } from '@/lib/context'
import { loadMemoryEmbedder, type MemoryEmbedder } from '@/lib/embed-model'
import { hasSeenOnboarding, markOnboardingSeen } from '@/lib/onboarding'
import {
  proactiveCue,
  sanitizeAssistantReply,
  sanitizeProactiveReply,
} from '@/lib/dialogue'
import {
  buildInnerSystem,
  buildProactiveSystem,
  buildReplySystem,
  loadInnerActivityMap,
  observeAssistantTurn,
  observeInnerThought,
  observeUserTurn,
  resetConversationState,
  saveInnerActivity,
} from '@/lib/conversation'
import { buildIdentityBlock, loadIdentity, saveIdentity } from '@/lib/identity'
import type { LegalDocId } from '@/lib/legal'
import { clearMemory as clearMemoryStore, initMemory } from '@/lib/memory'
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

  send: async (textOverride) => {
    const state = get()
    if (state.phase !== 'ready' || !engine || !tokenizer || !state.manifest) return
    const content = (textOverride ?? state.input).trim()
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
    const userMsg: ChatMessage = { id: newMessageId(), role: 'user', content }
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
      status: copy.statusPrefill(0, 0),
    })

    try {
      observeUserTurn(content)
      const identity = loadIdentity()
      const identityBlock = buildIdentityBlock(identity)
      const gen: number[] = []
      let finalText = ''
      let memoryUsed = 0
      let memoryCount = get().memoryCount
      const tGen = performance.now()

      // Phase 1: private inner reaction generated locally (never sent in prompts/replies).
      let innerThought = ''
      const debugInner = settings.debugShowInner
      if (!stopRequested) {
        set({ status: copy.thinking, innerActive: true, pendingInner: '' })
        const innerSettings = { ...settings, maxNew: Math.min(settings.maxNew, 120) }
        const innerCtx = await buildContext({
          tokenizer: tok,
          embedder,
          history: baseMessages,
          settings: innerSettings,
          maxSeq,
          systemBlock: buildInnerSystem(),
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
          innerThought = sanitizeAssistantReply(tok.decode(innerGen).trim())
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

      // Phase 2: visible reply streams token by token from the local model.
      if (!stopRequested) {
        const ctx = await buildContext({
          tokenizer: tok,
          embedder,
          history: baseMessages,
          settings,
          maxSeq,
          systemBlock: buildReplySystem(),
          identityBlock,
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
        finalText = sanitizeAssistantReply(tok.decode(gen).trim())
      }

      const stopped = stopRequested
      if (!finalText && stopped) {
        cancelSpeech()
        const rolledBack = baseMessages.slice(0, -1)
        saveMessages(rolledBack)
        set({
          messages: rolledBack,
          input: queuedSend !== null ? '' : content,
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
        const assistantId = newMessageId()
        const assistantMessages: ChatMessage[] = finalText
          ? [{ id: assistantId, role: 'assistant', content: finalText }]
          : []
        const nextMessages = [...baseMessages, ...assistantMessages]
        saveMessages(nextMessages)
        if (finalText) observeAssistantTurn(finalText)
        let nextInnerMap = get().innerMap
        if (finalText && innerThought) {
          saveInnerActivity(assistantId, innerThought)
          nextInnerMap = { ...nextInnerMap, [assistantId]: innerThought }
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
        const notifyBody = finalText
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
    set({
      messages: [],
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
