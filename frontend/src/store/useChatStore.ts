import { create } from 'zustand'
import {
  LANG,
  clearConfirmed,
  clampSettings,
  defaultSettings,
  isConfirmed,
  loadSavedMessages,
  loadSavedSettings,
  saveMessages,
  saveSettings,
  setConfirmed,
  type Manifest,
  type Settings,
} from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { deleteModelWeightsFromCache, isModelCached } from '@/lib/cache'
import { loadRuntime } from '@/lib/loader'
import { HaidassTokenizer } from '@/lib/tokenizer'
import type { InferenceEngine, BackendKind } from '@/lib/engine/types'
import { buildPrompt, isStopToken, newMessageId, sampleNext, type ChatMessage } from '@/lib/inference'

const copy = COPY[LANG]
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

let engine: InferenceEngine | null = null
let tokenizer: HaidassTokenizer | null = null
let stopRequested = false
let queuedSend: string | null = null
let initPromise: Promise<void> | null = null

export type Phase = 'gate' | 'loading' | 'ready' | 'error'
export type AlertKind = 'newChat' | 'clearCache' | null

export interface ChatState {
  phase: Phase
  manifest: Manifest | null
  settings: Settings
  messages: ChatMessage[]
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
  alert: AlertKind

  init: () => Promise<void>
  loadModel: () => Promise<void>
  confirmDownload: () => Promise<void>
  retryLoad: () => Promise<void>
  clearCacheAndRetry: () => Promise<void>
  clearCache: () => Promise<void>
  openSettings: (open: boolean) => void
  setSetting: <K extends keyof Settings>(key: K, value: number) => void
  resetSettings: () => void
  setInput: (value: string) => void
  send: (textOverride?: string) => Promise<void>
  requestNewChat: () => void
  openAlert: (kind: AlertKind) => void
  confirmNewChat: () => Promise<void>
}

const initialConfirmed = isConfirmed()
const initialMessages: ChatMessage[] = loadSavedMessages()

export const useChatStore = create<ChatState>()((set, get) => ({
  phase: initialConfirmed ? 'loading' : 'gate',
  manifest: null,
  settings: defaultSettings(),
  messages: initialMessages,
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
  alert: null,

  init: () => {
    if (initPromise) return initPromise
    initPromise = (async () => {
      const cached = await isModelCached()
      set({ gateCached: cached, cacheState: cached ? 'cached' : 'not-cached' })
      if (isConfirmed()) await get().loadModel()
      else set({ phase: 'gate' })
    })()
    return initPromise
  },

  loadModel: async () => {
    engine = null
    tokenizer = null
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
      const settings = clampSettings(loadSavedSettings() ?? {}, defaultSettings(rt.manifest))
      const cacheNote =
        rt.weightSource === 'cache'
          ? copy.cacheNoteCache
          : rt.cacheStored
            ? copy.cacheNoteStored
            : copy.cacheNoteUnavailable
      const backendLabel =
        rt.engine.kind === 'webgpu'
          ? copy.backendWebGPU
          : rt.fallbackReason
            ? `${copy.backendWasm} · ${copy.backendFallback}`
            : copy.backendWasm
      const readyStatus = `${rt.manifest.name} · ${cacheNote} · ${backendLabel}`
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
      })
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
    setConfirmed()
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
    clearConfirmed()
    set({
      alert: null,
      gateCached: false,
      cacheState: 'not-cached',
      status: copy.cacheCleared,
      readyStatus: copy.cacheCleared,
    })
  },

  openSettings: (open) => set({ settingsOpen: open }),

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

  setInput: (value) => set({ input: value, genError: null }),

  send: async (textOverride) => {
    const state = get()
    if (state.phase !== 'ready' || !engine || !tokenizer || !state.manifest) return
    const content = (textOverride ?? state.input).trim()
    if (!content) return
    if (state.busy) {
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

    stopRequested = false
    set({
      busy: true,
      input: '',
      genError: null,
      streaming: '',
      messages: baseMessages,
      status: copy.statusPrefill(0, 0),
    })

    try {
      let hist = baseMessages.slice()
      let ids = buildPrompt(tok, hist)
      while (ids.length > maxSeq - 64 && hist.length > 1) {
        hist = hist.slice(2)
        ids = buildPrompt(tok, hist)
      }
      if (ids.length > maxSeq) ids = ids.slice(ids.length - maxSeq)
      const maxNew = Math.min(settings.maxNew, Math.max(1, maxSeq - ids.length))

      set({ status: copy.statusPrefill(ids.length, ids.length) })
      await tick()
      await eng.reset()
      let logits = await eng.prefill(ids)

      const gen: number[] = []
      let reply = ''
      const tGen = performance.now()

      if (!stopRequested) {
        for (let step = 0; step < maxNew; step++) {
          if (stopRequested) break
          const next = sampleNext(logits, gen, settings)
          if (isStopToken(next)) break
          gen.push(next)
          reply = tok.decode(gen).trimStart()
          set({ streaming: reply, status: copy.statusGenerating(gen.length) })
          if (step + 1 >= maxNew) break
          logits = await eng.step(next)
          if ((step & 1) === 0) await tick()
        }
      }

      const finalText = tok.decode(gen).trim()
      const stopped = stopRequested
      if (!finalText && stopped) {
        const rolledBack = baseMessages.slice(0, -1)
        saveMessages(rolledBack)
        set({
          messages: rolledBack,
          input: queuedSend !== null ? '' : content,
          streaming: '',
          status: copy.statusPrefill(0, 0),
        })
      } else {
        const assistant: ChatMessage | null = finalText
          ? { id: newMessageId(), role: 'assistant', content: finalText }
          : null
        const nextMessages = assistant ? [...baseMessages, assistant] : baseMessages
        saveMessages(nextMessages)
        const secs = (performance.now() - tGen) / 1000
        set({
          messages: nextMessages,
          streaming: '',
          status: stopped ? '' : copy.statusDone(gen.length, secs),
        })
      }
    } catch (err) {
      console.error(err)
      const rolledBack = baseMessages.slice(0, -1)
      saveMessages(rolledBack)
      set({
        messages: rolledBack,
        input: queuedSend !== null ? '' : content,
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
    await engine?.reset()
    saveMessages([])
    set({
      messages: [],
      streaming: '',
      genError: null,
      alert: null,
      status: get().readyStatus || state.status,
    })
  },
}))
