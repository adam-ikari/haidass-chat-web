import type { Lang } from './config'

export interface Copy {
  htmlLang: string
  docTitle: (name: string) => string
  tagline: string
  taglineMobile: string
  localNote: string
  newChat: string
  settings: string
  settingsTitle: string
  settingsDesc: string
  tempLabel: string
  tempHint: string
  topPLabel: string
  topPHint: string
  maxNewLabel: string
  maxNewHint: string
  repLabel: string
  repHint: string
  settingsNote: (maxSeq: number) => string
  resetDefaults: string
  cacheSectionTitle: string
  cacheCached: (mb: number) => string
  cacheNone: string
  clearCache: string
  clearCacheTitle: string
  clearCacheDesc: string
  cancel: string
  clearCacheConfirm: string
  cacheCleared: string
  gateTitle: (label: string) => string
  gateBody: (mb: number) => string
  gateCached: string
  gateNeedsDownload: (mb: number) => string
  gateConfirmDownload: (label: string, mb: number) => string
  gateConfirmCached: (label: string) => string
  gateNote: string
  modelLabel: string
  modelDesc: string
  loadingTokenizer: string
  loadingWeights: (fromCache: boolean, gotMb: number, totalMb: number) => string
  loadingEngine: string
  loadingPreparing: string
  welcomeTitle: string
  welcomeBody: string
  exampleHint: string
  you: string
  assistant: string
  placeholder: string
  placeholderShort: string
  inputLabel: string
  send: string
  sendInterruptTitle: string
  statusGenerating: (tokens: number) => string
  statusPrefill: (done: number, total: number) => string
  statusDone: (tokens: number, secs: number) => string
  memoryUsedNote: (count: number) => string
  memorySectionTitle: string
  memoryCount: (count: number) => string
  memoryHint: string
  clearMemory: string
  memoryCleared: string
  clearMemoryTitle: string
  clearMemoryDesc: string
  clearMemoryConfirm: string
  micStart: string
  micStop: string
  listening: string
  starting: string
  micUnsupported: string
  speechError: string
  speechTimeout: string
  autoSpeak: string
  autoSpeakHint: string
  cacheNoteCache: string
  cacheNoteStored: string
  cacheNoteUnavailable: string
  backendWebGPU: string
  backendWasm: string
  backendFallback: string
  errorLoadTitle: string
  errorLoadBody: string
  retry: string
  clearAndRetry: string
  errorDetailLabel: string
  errorGenerate: string
  newChatTitle: string
  newChatDesc: string
  newChatConfirm: string
  newChatKeep: string
  thinking: string
  cachingHint: string
  shortcutHint: string
  shortcutHintMobile: string
  close: string
}

const zh: Copy = {
  htmlLang: 'zh-CN',
  docTitle: (name) => `${name} · 浏览器本地运行`,
  tagline: '本地运行，对话不上传 · 无需服务器',
  taglineMobile: '本地运行 · 对话不上传',
  localNote: '本地运行，对话不上传',
  newChat: '新对话',
  settings: '设置',
  settingsTitle: '设置',
  settingsDesc: '调整生成参数并管理当前模型缓存。设置会自动保存在当前浏览器，只影响这个模型。',
  tempLabel: '随机度 Temperature',
  tempHint: '0 = 固定回答，越大越随机',
  topPLabel: '候选范围 Top-P',
  topPHint: '越小越保守，1 = 不筛选',
  maxNewLabel: '最大生成长度',
  maxNewHint: '单次回复最多生成的 tokens 数',
  repLabel: '重复惩罚',
  repHint: '1 = 不惩罚，越大越避免重复',
  settingsNote: (maxSeq) =>
    `默认值来自模型官方示例。上下文窗口 ${maxSeq} tokens。模型权重约 151 MB（int8 量化），完全在浏览器本地运行。`,
  resetDefaults: '恢复默认',
  cacheSectionTitle: '当前模型缓存',
  cacheCached: (mb) => `已缓存到浏览器（约 ${mb} MB）`,
  cacheNone: '未缓存',
  clearCache: '清除缓存',
  clearCacheTitle: '清除当前模型的缓存？',
  clearCacheDesc: '清除后需要重新确认并下载模型（约 151 MB）才能再次使用。对话记录、向量记忆和设置不受影响。',
  cancel: '取消',
  clearCacheConfirm: '清除缓存',
  cacheCleared: '已清除缓存，下次使用需要重新确认并下载。',
  gateTitle: (label) => `下载并加载${label}？`,
  gateBody: (mb) =>
    `模型约 ${mb} MB，体积较大。确认后才会开始下载并缓存到浏览器，下次打开无需重复下载。只会下载当前语言模型。`,
  gateCached: '已缓存，可直接加载',
  gateNeedsDownload: (mb) => `需下载约 ${mb} MB`,
  gateConfirmDownload: (label, mb) => `确认下载${label}（约 ${mb} MB）`,
  gateConfirmCached: (label) => `确认并加载${label}`,
  gateNote: '下载期间请保持页面打开。下载完成后，模型会缓存在本浏览器。',
  modelLabel: '中文模型',
  modelDesc: '中文日常对话模型',
  loadingTokenizer: '正在读取模型信息与分词器…',
  loadingWeights: (fromCache, got, total) =>
    `${fromCache ? '从浏览器缓存加载' : '正在下载模型'} ${got.toFixed(1)} / ${total.toFixed(1)} MB`,
  loadingEngine: '正在启动推理引擎…',
  loadingPreparing: '正在准备…',
  welcomeTitle: '在浏览器里直接对话',
  welcomeBody: '模型已在本地加载，对话不会发送到任何服务器。试试下面的示例：',
  exampleHint: '点击示例会填入输入框，可以修改后再发送。',
  you: '你',
  assistant: '助手',
  placeholder: '输入消息，Enter 发送，Shift+Enter 换行',
  placeholderShort: '输入消息…',
  inputLabel: '消息内容',
  send: '发送',
  sendInterruptTitle: '发送并打断当前回复',
  statusGenerating: (tokens) => `正在生成回复… 已输出 ${tokens} tokens`,
  statusPrefill: (done, total) => `正在阅读输入… ${done} / ${total}`,
  statusDone: (tokens, secs) => `生成完成 · ${tokens} tokens，用时 ${secs.toFixed(1)} 秒`,
  memoryUsedNote: (count) => `使用了 ${count} 条向量记忆`,
  memorySectionTitle: '对话记忆（向量检索）',
  memoryCount: (count) => `${count} 条向量记忆`,
  memoryHint:
    '超出上下文窗口的旧对话会以 512 维向量存入本地向量库，并按相关性检索回当前对话；不做文本摘要。只保存在当前浏览器。',
  clearMemory: '清空记忆',
  memoryCleared: '已清空当前模型的向量记忆。',
  clearMemoryTitle: '清空当前模型的向量记忆？',
  clearMemoryDesc:
    '已压缩保存的旧对话向量会被删除，无法恢复；当前显示的对话记录不受影响。',
  clearMemoryConfirm: '清空记忆',
  micStart: '开始语音输入',
  micStop: '停止语音输入',
  listening: '正在聆听…',
  starting: '正在启动语音识别…',
  micUnsupported: '当前浏览器不支持语音识别',
  speechError: '语音识别不可用或未授权麦克风',
  speechTimeout: '语音识别未启动，请检查麦克风权限或网络后重试',
  autoSpeak: '流式朗读回复',
  autoSpeakHint: '生成回复时边生成边流式朗读；开始说话或发送消息会随时打断',
  cacheNoteCache: '已从浏览器缓存加载',
  cacheNoteStored: '已缓存到浏览器',
  cacheNoteUnavailable: '缓存不可用，下次将重新下载',
  backendWebGPU: 'WebGPU 加速',
  backendWasm: 'WebAssembly SIMD',
  backendFallback: 'WebGPU 不可用，已使用 WebAssembly 兼容模式',
  errorLoadTitle: '加载失败',
  errorLoadBody: '加载模型时出错，请检查网络连接后重试。',
  retry: '重试',
  clearAndRetry: '清除缓存并重试',
  errorDetailLabel: '详细信息',
  errorGenerate: '生成回复时出错，请重试。',
  newChatTitle: '开始新对话？',
  newChatDesc: '当前对话记录和向量记忆会被清空，无法恢复。',
  newChatConfirm: '清空并开始新对话',
  newChatKeep: '保留对话',
  thinking: '正在思考…',
  cachingHint: '下载完成后会缓存到浏览器，下次打开无需重复下载。',
  shortcutHint: 'Enter 发送 · Shift+Enter 换行 · 生成中继续输入或说话可随时打断',
  shortcutHintMobile: '生成中发消息或说话可随时打断',
  close: '关闭',
}

const en: Copy = {
  htmlLang: 'en',
  docTitle: (name) => `${name} · runs locally in your browser`,
  tagline: 'Runs locally · chats stay on this device · no server',
  taglineMobile: 'Runs locally · private',
  localNote: 'runs locally · nothing uploaded',
  newChat: 'New chat',
  settings: 'Settings',
  settingsTitle: 'Settings',
  settingsDesc:
    'Adjust generation parameters and manage the model cache. Settings are saved in this browser for this model only.',
  tempLabel: 'Temperature',
  tempHint: '0 = deterministic, higher = more varied',
  topPLabel: 'Top-P',
  topPHint: 'Lower is more conservative, 1 = no filtering',
  maxNewLabel: 'Max reply length',
  maxNewHint: 'Maximum tokens generated per reply',
  repLabel: 'Repetition penalty',
  repHint: '1 = off, higher discourages repeats',
  settingsNote: (maxSeq) =>
    `Defaults come from the official model demo. Context window: ${maxSeq} tokens. Weights are about 151 MB (int8 quantized) and run entirely in your browser.`,
  resetDefaults: 'Reset to defaults',
  cacheSectionTitle: 'Current model cache',
  cacheCached: (mb) => `Cached in this browser (about ${mb} MB)`,
  cacheNone: 'Not cached',
  clearCache: 'Clear cache',
  clearCacheTitle: 'Clear the cached model?',
  clearCacheDesc:
    'You will need to confirm and download the model again (about 151 MB) before using it. Chat history, vector memory and settings are not affected.',
  cancel: 'Cancel',
  clearCacheConfirm: 'Clear cache',
  cacheCleared: 'Cache cleared. You will need to confirm and download again next time.',
  gateTitle: (label) => `Download and load the ${label}?`,
  gateBody: (mb) =>
    `The model is about ${mb} MB, so download is opt-in. After you confirm, it downloads once and is cached in this browser for future visits. Only this language model is downloaded.`,
  gateCached: 'Cached, ready to load',
  gateNeedsDownload: (mb) => `About ${mb} MB to download`,
  gateConfirmDownload: (label, mb) => `Download the ${label} (about ${mb} MB)`,
  gateConfirmCached: (label) => `Load the ${label}`,
  gateNote: 'Keep this page open while it downloads. The model is cached in this browser afterwards.',
  modelLabel: 'English model',
  modelDesc: 'English everyday chat model',
  loadingTokenizer: 'Reading model info and tokenizer…',
  loadingWeights: (fromCache, got, total) =>
    `${fromCache ? 'Loading from browser cache' : 'Downloading model'} ${got.toFixed(1)} / ${total.toFixed(1)} MB`,
  loadingEngine: 'Starting the inference engine…',
  loadingPreparing: 'Preparing…',
  welcomeTitle: 'Chat directly in your browser',
  welcomeBody:
    'The model is loaded locally and nothing is sent to a server. Try one of these examples:',
  exampleHint: 'Clicking an example fills the input box so you can edit it before sending.',
  you: 'You',
  assistant: 'Assistant',
  placeholder: 'Type a message. Enter to send, Shift+Enter for a new line',
  placeholderShort: 'Message…',
  inputLabel: 'Message',
  send: 'Send',
  sendInterruptTitle: 'Send and interrupt current reply',
  statusGenerating: (tokens) => `Generating reply… ${tokens} tokens so far`,
  statusPrefill: (done, total) => `Reading your message… ${done} / ${total}`,
  statusDone: (tokens, secs) => `Reply complete · ${tokens} tokens in ${secs.toFixed(1)}s`,
  memoryUsedNote: (count) => `${count} vector memories used`,
  memorySectionTitle: 'Conversation memory (vector retrieval)',
  memoryCount: (count) => `${count} vector memories`,
  memoryHint:
    'Turns that fall outside the context window are embedded as 512-d vectors in a local vector store and retrieved by relevance. No text summaries. Stored in this browser only.',
  clearMemory: 'Clear memory',
  memoryCleared: 'Cleared the vector memory for this model.',
  clearMemoryTitle: 'Clear vector memory for this model?',
  clearMemoryDesc:
    'Embedded memories of older turns will be deleted and cannot be recovered. Visible chat history is unaffected.',
  clearMemoryConfirm: 'Clear memory',
  micStart: 'Start voice input',
  micStop: 'Stop voice input',
  listening: 'Listening…',
  starting: 'Starting voice recognition…',
  micUnsupported: 'Voice recognition is not supported in this browser',
  speechError: 'Voice recognition unavailable or microphone permission denied',
  speechTimeout: 'Voice recognition did not start. Check microphone permission or network and try again',
  autoSpeak: 'Stream spoken replies',
  autoSpeakHint: 'Speaks sentences while a reply is generated; speaking or sending interrupts it',
  cacheNoteCache: 'loaded from browser cache',
  cacheNoteStored: 'cached in this browser',
  cacheNoteUnavailable: 'cache unavailable, will download again next time',
  backendWebGPU: 'WebGPU accelerated',
  backendWasm: 'WebAssembly SIMD',
  backendFallback: 'WebGPU unavailable, using WebAssembly compatibility mode',
  errorLoadTitle: 'Failed to load',
  errorLoadBody: 'Something went wrong while loading the model. Check your connection and try again.',
  retry: 'Retry',
  clearAndRetry: 'Clear cache and retry',
  errorDetailLabel: 'Details',
  errorGenerate: 'Something went wrong while generating a reply. Please try again.',
  newChatTitle: 'Start a new chat?',
  newChatDesc: 'The current conversation and vector memory will be cleared and cannot be recovered.',
  newChatConfirm: 'Clear and start new chat',
  newChatKeep: 'Keep conversation',
  thinking: 'Thinking…',
  cachingHint: 'After downloading, the model is cached in this browser so next visit needs no download.',
  shortcutHint: 'Enter to send · Shift+Enter newline · type or speak to interrupt a reply at any time',
  shortcutHintMobile: 'Send or speak to interrupt a reply at any time',
  close: 'Close',
}

export const COPY: Record<Lang, Copy> = { zh, en }
