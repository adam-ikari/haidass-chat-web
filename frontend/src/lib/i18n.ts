import i18next from 'i18next'
import { LANG, type Lang } from './config'

export interface Copy {
  htmlLang: string
  appName: string
  docTitle: string
  tagline: string
  taglineMobile: string
  localNote: string
  newChat: string
  settings: string
  settingsTitle: string
  settingsDesc: string
  settingsTabLabel: string
  settingsTabChat: string
  settingsTabModels: string
  settingsTabAbout: string
  cacheSectionTitle: string
  cacheCached: (mb: number) => string
  cacheNone: string
  clearCache: string
  clearCacheTitle: string
  clearCacheDesc: (mb: number) => string
  cancel: string
  clearCacheConfirm: string
  cacheCleared: string
  gateTitle: (label: string) => string
  gateBody: (mb: number) => string
  gateCachedBody: string
  gateOutdatedBody: (mb: number) => string
  gateCached: string
  gateNeedsDownload: (mb: number) => string
  gateNeedsUpdate: (mb: number) => string
  gateConfirmDownload: (label: string, mb: number) => string
  gateConfirmUpdate: (label: string, mb: number) => string
  gateConfirmCached: (label: string) => string
  gateNote: string
  gateFirstStep: string
  gateFirstNote: string
  gatePerfNote: string
  modelLabel: string
  modelDesc: string
  loadingTokenizer: string
  loadingWeights: (fromCache: boolean, gotMb: number, totalMb: number) => string
  loadingEmbed: (fromCache: boolean, gotMb: number, totalMb: number) => string
  loadingEngine: string
  loadingKnowledge: string
  loadingPreparing: string
  welcomeTitle: string
  welcomeBody: string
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
  statusReady: string
  memoryUsedNote: (count: number) => string
  memorySectionTitle: string
  memoryCount: (count: number) => string
  memoryHint: string
  memoryOpen: string
  memoryPageTitle: string
  memoryPageDesc: string
  memoryPageSemantic: string
  memoryPageFallback: string
  memoryPageDims: (dim: number) => string
  memoryPageSearchLabel: string
  memoryPageSearchPlaceholder: string
  memoryPageSearchButton: string
  memoryPageSearchClear: string
  memoryPageSearching: string
  memoryPageSearchError: string
  memoryPageSearchResults: string
  memoryPageAll: string
  memoryPageEmptyTitle: string
  memoryPageEmptyHint: string
  memoryPageNoMatches: string
  memoryPageRelevance: string
  clearMemory: string
  memoryCleared: string
  clearMemoryTitle: string
  clearMemoryDesc: string
  clearMemoryConfirm: string
  identitySectionTitle: string
  identityAiLabel: string
  identityAiPlaceholder: string
  identityUserLabel: string
  identityUserPlaceholder: string
  identityHint: string
  proactiveSectionTitle: string
  proactiveLabel: string
  proactiveHint: string
  pauseUse: string
  resumeUse: string
  pausedTitle: string
  pausedBody: string
  proactiveEnergyNow: string
  proactiveOn: string
  proactiveOff: string
  proactiveFreqLabel: string
  freqRealtime: string
  freqHigh: string
  freqMedium: string
  freqLow: string
  freqHint: string
  notifyLabel: string
  notifyHint: string
  notifyOn: string
  notifyOff: string
  notifyUnsupported: string
  notifyDenied: string
  notifyTitle: string
  onboardTitle: string
  onboardDesc: string
  onboardProactiveLabel: string
  onboardProactiveDesc: string
  onboardFreqLabel: string
  onboardNotifyLabel: string
  onboardNotifyDesc: string
  onboardSave: string
  onboardSkip: string
  onboardNameLabel: string
  onboardNameHint: string
  onboardNamePlaceholder: string
  onboardRandom: string
  onboardStepLabel: (step: number, total: number) => string
  onboardProfileTitle: string
  onboardProfileDesc: string
  onboardModelsTitle: string
  onboardModelsDesc: string
  onboardModelCoreTitle: string
  onboardModelCoreDesc: (mb: number) => string
  onboardModelOptionalTitle: string
  onboardModelStoryTitle: string
  onboardModelCalcTitle: string
  onboardModelVisionTitle: string
  onboardModelSlowTitle: string
  onboardModelSpeechTitle: string
  onboardModelStoryDesc: (mb: string) => string
  onboardModelCalcDesc: (mb: string, secs: number) => string
  onboardModelVisionDesc: (mb: string) => string
  onboardModelSlowDesc: (mb: string) => string
  onboardModelSpeechDesc: (mb: string) => string
  onboardModelPerfHint: string
  onboardKnowledgePrepared: string
  onboardPermissionsTitle: string
  onboardPermissionsDesc: string
  onboardMicLabel: string
  onboardMicDesc: (mb: string) => string
  onboardPermissionsHint: string
  onboardMicDenied: string
  onboardMicUnsupported: string
  onboardBack: string
  onboardNext: string
  micStart: string
  micStop: string
  listening: string
  starting: string
  micUnsupported: string
  speechError: string
  speechPromptTitle: string
  speechPromptDesc: (mb: string) => string
  speechPromptDownload: string
  speechPromptBusy: (pct: number) => string
  speechDownloading: string
  speechUnavailable: string
  speechTimeout: string
  speechSectionTitle: string
  speechModelDesc: (mb: string) => string
  speechSectionHint: string
  speechCached: string
  speechNotCached: string
  speechSectionDownload: (mb: string) => string
  speechSectionDownloading: (pct: number) => string
  speechSectionDelete: string
  speechSectionUnsupported: string
  ttsModelTitle: string
  ttsModelDesc: (mb: string) => string
  ttsSectionHint: string
  ttsUnsupported: string
  autoSpeak: string
  autoSpeakHint: string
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
  debugSectionTitle: string
  debugInnerLabel: string
  debugInnerHint: string
  debugInnerOn: string
  debugInnerOff: string
  innerActivityLabel: string
  innerActivityEmpty: string
  traceKindDuplex: string
  traceKindFast: string
  traceKindSlow: string
  traceKindJev: string
  traceKindThought: string
  traceKindVerify: string
  traceKindMind: string
  thoughtTotal: string
  thoughtRootReply: string
  thoughtRootCurrent: string
  thoughtRootHistory: string
  thoughtCycle: string
  thoughtExpand: string
  thoughtCollapse: string
  thoughtTreeHint: string
  traceDuplexAccepted: string
  traceDuplexInterrupted: string
  traceDuplexText: string
  traceFastReply: string
  traceFastStarted: string
  traceSlowReply: string
  traceSlowStarted: string
  traceSlowSupplement: string
  traceSlowCorrected: string
  traceSlowSkipped: string
  traceParallel: string
  traceElapsed: (ms: number) => string
  traceJevTurnDecision: string
  traceJevQuickVerdict: string
  traceJevFullVerdict: string
  traceJevRevisionVerdict: string
  traceJevCorrectionVerdict: string
  traceJevAnswerVerification: string
  tracePrivateThought: string
  traceMindCycle: string
  traceMindPrediction: string
  traceMindReflection: string
  traceMindSummary: string
  traceMindCandidate: string
  traceMindProactiveDecision: string
  traceMindProactiveSent: string
  traceDecision: (route: string, orchestration: string, knowledge: string, image: string, complexity: number) => string
  traceKnowledgeUse: string
  traceKnowledgeSkip: string
  traceAccepted: string
  traceLeakRisk: string
  traceNeedsRevision: string
  traceVerifyPassed: string
  traceNeedsCorrection: (choice: string, reason: string) => string
  cachingHint: string
  jumpToLatest: string
  shortcutHint: string
  shortcutHintMobile: string
  legalSectionTitle: string
  legalHint: string
  legalPrivacy: string
  legalTerms: string
  legalLicense: string
  close: string
  statusRouting: string
  statusCalcModelRunning: string
  statusVisionObserving: string
  imageMessageFallback: string
  attachImage: string
  removeImage: string
  imageTypeError: string
  imageSizeError: string
  imageSaveError: string
  imageLimitError: (max: number) => string
  imagePreviewAlt: string
  imageVisionHint: (mb: string) => string
  imageOnlyHint: string
  calcPromptTitle: string
  calcPromptDesc: (mb: string) => string
  calcPromptDownload: string
  calcPromptCancel: string
  calcPromptBusy: (pct: number) => string
  calcPromptError: string
  visionPromptTitle: string
  visionPromptDesc: (mb: string) => string
  visionPromptDownload: string
  visionPromptBusy: (pct: number) => string
  modelDownloadError: string
  modelDeleteError: string
  modelStorageError: string
  modelDeleting: string
  modelDeleteConfirm: string
  modelDeleteYes: string
  modelDeleteNo: string
  modelNeedsUpdate: string
  modelUpdate: (mb: string) => string
  modelUpdateHint: string
  modelUpdateNotice: string
  modelUpdateAction: string
  smallModelSectionTitle: string
  smallModelDesc: (mb: string) => string
  smallModelCached: string
  smallModelNotCached: string
  smallModelDownload: (mb: string) => string
  smallModelDelete: string
  smallModelDownloading: (pct: number) => string
  smallModelHint: string
  slowModelSectionTitle: string
  slowModelDesc: (mb: string) => string
  slowModelCached: string
  slowModelNotCached: string
  slowModelDownload: (mb: string) => string
  slowModelDelete: string
  slowModelDownloading: (pct: number) => string
  slowModelHint: string
  storyModelSectionTitle: string
  storyModelDesc: (mb: string) => string
  storyModelCached: string
  storyModelNotCached: string
  storyModelDownload: (mb: string) => string
  storyModelDelete: string
  storyModelDownloading: (pct: number) => string
  storyModelHint: string
  storyModelDownloadConfirm: (mb: string) => string
  knowledgeSectionTitle: string
  knowledgeHint: string
  knowledgeMeta: (version: string, size: string) => string
  knowledgeSource: (source: string) => string
  knowledgeInstall: (size: string) => string
  knowledgeUpdate: (size: string) => string
  knowledgeDelete: string
  knowledgeDeleteConfirm: (name: string) => string
  knowledgeDeleteYes: string
  knowledgeDeleteNo: string
  knowledgeEnable: string
  knowledgeDisable: string
  knowledgeEnabled: string
  knowledgeDisabled: string
  knowledgeNotInstalled: string
  knowledgeInstalling: (pct: number) => string
  knowledgeUpdateAvailable: (version: string) => string
  knowledgeInstalledAt: (version: string) => string
  knowledgeError: string
  knowledgeEmpty: string
  knowledgeRefresh: string
  visionSectionTitle: string
  visionDesc: (mb: string) => string
  visionCached: string
  visionNotCached: string
  visionDownload: (mb: string) => string
  visionDelete: string
  visionDownloading: (pct: number) => string
  visionEnable: string
  visionDisable: string
  visionEnabled: string
  visionDisabled: string
  visionHint: string
}

const zhResources = {
  htmlLang: 'zh-CN',
  appName: '闲聊',
  docTitle: '闲聊',
  tagline: '不用注册，聊天记录和设置存在这个浏览器里',
  taglineMobile: '不用注册，记录存在本机',
  localNote: '记录存在本机',
  newChat: '新对话',
  settings: '设置',
  settingsTitle: '设置',
  settingsDesc: '管理对话、模型下载与隐私设置。',
  settingsTabLabel: '设置分类',
  settingsTabChat: '对话',
  settingsTabModels: '模型与下载',
  settingsTabAbout: '关于',
  cacheSectionTitle: '下载与缓存',
  cacheCached: "已缓存（约 {{mb}} MB），下次不用重新下载",
  cacheNone: '未缓存',
  clearCache: '清除缓存',
  clearCacheTitle: '清除已下载的缓存？',
  clearCacheDesc: "清除后需要重新下载（约 {{mb}} MB）才能继续使用。聊天记录、已记住的对话和设置会保留。",
  cancel: '取消',
  clearCacheConfirm: '清除缓存',
  cacheCleared: '已清除缓存，下次使用需要重新下载。',
  gateTitle: '开始聊天前需要下载',
  gateBody: "需要下载约 {{mb}} MB 的内容并缓存到这台设备，之后打开就不用再下载。下载会使用网络流量，移动网络下可能产生费用。下载期间请保持页面打开。",
  gateCachedBody: '内容已缓存在这台设备上，打开即可聊天，不需要再下载。',
  gateOutdatedBody: "这台设备上已下载的内容需要更新，不会在后台自动下载。更新需要重新下载约 {{mb}} MB，完成后即可继续使用。",
  gateCached: '已缓存，可以直接开始',
  gateNeedsDownload: "需要下载约 {{mb}} MB",
  gateNeedsUpdate: "需要更新，重新下载约 {{mb}} MB",
  gateConfirmDownload: "下载并开始聊天（约 {{mb}} MB）",
  gateConfirmUpdate: "更新并开始聊天（约 {{mb}} MB）",
  gateConfirmCached: '开始聊天',
  gateNote: '下载完成后会缓存在这台设备上；聊天记录和记忆会另行保存在本机。',
  gateFirstStep: '首次使用 · 第 1 步 / 共 4 步：下载本地内容',
  gateFirstNote: '包含基础知识库；中断后会接着下载。',
  gatePerfNote: '支持硬件加速的设备回复更快；不支持时会使用普通计算，速度较慢但仍可使用。',
  modelLabel: '中文聊天',
  modelDesc: '聊天记录保存在这个浏览器里。',
  loadingTokenizer: '正在准备…',
  loadingWeights: "正在下载 {{got}} / {{total}} MB",
  loadingWeights_cache: "正在打开…",
  loadingEmbed: "正在准备记忆 {{got}} / {{total}} MB",
  loadingEmbed_cache: "正在准备记忆…",
  loadingEngine: '马上就好…',
  loadingKnowledge: '正在准备基础知识库…',
  loadingPreparing: '正在准备…',
  welcomeTitle: '开始聊天',
  welcomeBody: '消息只保存在这个浏览器里。',
  you: '你',
  assistant: '助手',
  placeholder: '说点什么…',
  placeholderShort: '说点什么…',
  inputLabel: '消息内容',
  send: '发送',
  sendInterruptTitle: '发送并打断当前回复',
  statusGenerating: '正在回复…',
  statusPrefill: '正在读你的消息…',
  statusDone: "回复完成 · 用时 {{secs}} 秒",
  statusReady: '准备好了',
  memoryUsedNote: "带回了 {{count}} 段记忆",
  memorySectionTitle: '对话记忆',
  memoryCount: "已记住 {{count}} 段对话",
  memoryHint: '聊久以后，较早的对话会保存在这台设备上，需要时带回参考；不会生成摘要，也不会上传。',
  memoryOpen: '查看记忆',
  memoryPageTitle: '记忆',
  memoryPageDesc: '较早的对话会切成小段，用本地语义向量保存；这里可以查看，并试试它们如何被找回。',
  memoryPageSemantic: '本地语义向量',
  memoryPageFallback: '轻量回退向量',
  memoryPageDims: '{{dim}} 维',
  memoryPageSearchLabel: '查找相关记忆',
  memoryPageSearchPlaceholder: '输入一句话，看看哪段记忆最相关…',
  memoryPageSearchButton: '查找',
  memoryPageSearchClear: '清除查找',
  memoryPageSearching: '正在查找相关记忆…',
  memoryPageSearchError: '查找失败，请稍后再试。',
  memoryPageSearchResults: '相关记忆',
  memoryPageAll: '全部记忆',
  memoryPageEmptyTitle: '还没有记住的对话',
  memoryPageEmptyHint: '聊得更久后，较早的对话会切成小段保存在这里，需要时按语义带回参考。',
  memoryPageNoMatches: '没有找到相关记忆。',
  memoryPageRelevance: '相关度',
  clearMemory: '清空记忆',
  memoryCleared: '已清空记住的对话。',
  clearMemoryTitle: '清空已记住的对话？',
  clearMemoryDesc: '清空后无法恢复；当前显示的聊天记录不受影响。',
  clearMemoryConfirm: '清空记忆',
  identitySectionTitle: '身份',
  identityAiLabel: '它的身份',
  identityAiPlaceholder: '比如：叫小满，是个温柔、爱问问题的朋友',
  identityUserLabel: '怎么称呼你',
  identityUserPlaceholder: '比如：小明',
  identityHint: '只改变它说话的身份和对你的称呼；留空就是默认。',
  proactiveSectionTitle: '主动对话',
  proactiveLabel: '允许后台预判并主动接话',
  proactiveHint: '打开开关后，页面保持打开（可在后台）时，它会持续在后台思考。节奏由“思维能量”层级控制：交流、输入和安静时的内在驱动会补充能量，每次思考、判断或主动开口会消耗能量；能量高时想得更积极、更可能主动接话，能量低时安静休息，不用固定倒计时。',
  pauseUse: '暂停使用',
  resumeUse: '继续使用',
  pausedTitle: '已暂停使用',
  pausedBody: '模型与计算资源已释放。聊天记录会保留，继续使用时会从本机缓存重新加载模型。',
  proactiveEnergyNow: '当前思维能量：{{energy}} / 100',
  proactiveOn: '已开启',
  proactiveOff: '已关闭',
  proactiveFreqLabel: '主动节奏',
  freqRealtime: '实时',
  freqHigh: '高',
  freqMedium: '中',
  freqLow: '低',
  freqHint: '这里调节思维能量的积累、消耗与活跃程度，不是固定倒计时：实时会持续思考并尽快回应，高更活跃，中均衡，低更克制；是否开口仍由当下判断与能量层级决定。',
  notifyLabel: '浏览器通知',
  notifyHint: '需要你先授权；页面打开且在后台时显示系统通知，提醒新回复或主动消息。关闭页面后不会通知。',
  notifyOn: '已开启',
  notifyOff: '开启',
  notifyUnsupported: '当前浏览器不支持通知。',
  notifyDenied: '通知权限被拒绝，请在浏览器的站点设置中允许通知。',
  notifyTitle: '闲聊',
  onboardTitle: '接下来几步，先选好怎么聊',
  onboardDesc: '这些都可以在设置里随时修改。',
  onboardProactiveLabel: '主动对话',
  onboardProactiveDesc: '页面打开时，它会在后台持续思考；能量层级决定思考节奏，并在合适时机主动接话或提问。',
  onboardFreqLabel: '主动节奏',
  onboardNotifyLabel: '浏览器通知',
  onboardNotifyDesc: '允许后，页面在后台时对新回复或主动消息显示通知；关闭页面后不会通知。',
  onboardSave: '保存并开始聊天',
  onboardSkip: '稍后设置',
  onboardNameLabel: '给它起个名字',
  onboardNameHint: '可以自己写，点预设或随机选一个；之后在设置里还能改。',
  onboardNamePlaceholder: '输入名字',
  onboardRandom: '随机',
  onboardStepLabel: "第 {{step}} 步 / 共 {{total}} 步",
  onboardProfileTitle: '聊天方式',
  onboardProfileDesc: '先给对话起个名字，再决定它是否主动开口、是否朗读回复。',
  onboardModelsTitle: '本地内容与设备要求',
  onboardModelsDesc: '不同功能用到不同的本地模型，用到时才下载；先看它们做什么、占多大空间、对设备有什么要求。',
  onboardModelCoreTitle: '聊天与记忆（必需）',
  onboardModelCoreDesc: "约 {{mb}} MB。负责聊天、记住上下文和判断你的意图；支持硬件加速的设备更快，较旧设备会慢一些；运行时还会占用额外内存，内存不足时可能无法顺利加载。",
  onboardModelOptionalTitle: '其他本地模型（用到时才下载）',
  onboardModelStoryTitle: '故事润色',
  onboardModelCalcTitle: '复杂计算',
  onboardModelVisionTitle: '图片识别',
  onboardModelSlowTitle: '更完整的回复',
  onboardModelSpeechTitle: '语音输入',
  onboardModelStoryDesc: "约 {{mb}}：让故事更连贯并分段讲述；较慢设备上等待更久，低内存设备可能卡顿。",
  onboardModelCalcDesc: "约 {{mb}}：处理较复杂的计算；单次最多约 {{secs}} 秒，低配设备可能更慢。",
  onboardModelVisionDesc: "约 {{mb}}：看懂照片并提取文字；占用较多内存，低配置设备可能很慢。",
  onboardModelSlowDesc: "约 {{mb}}：让回答更完整、更详细；需要较多内存，等待时间明显更长。",
  onboardModelSpeechDesc: "约 {{mb}}：把语音转成文字；较慢设备上等待更久。朗读使用浏览器自带语音，无需下载。",
  onboardModelPerfHint: '所有内容都在本机运行，不上传。设备性能越好、内存越充足越流畅；低配设备建议只下载聊天与记忆，其他内容可在设置里按需添加或删除。',
  onboardKnowledgePrepared: '基础知识库会随首次下载安装，可在设置里启用、停用或删除。',
  onboardPermissionsTitle: '权限申请',
  onboardPermissionsDesc: '只在你点击“保存并开始聊天”时申请；拒绝也能正常聊天，之后可在浏览器站点设置里修改。',
  onboardMicLabel: '语音输入（麦克风权限）',
  onboardMicDesc: "允许后用麦克风说话输入；语音只在本机处理。第一次使用语音时会提示下载约 {{mb}} 的识别内容。",
  onboardPermissionsHint: '通知和麦克风都可以单独关闭，不影响文字聊天。',
  onboardMicDenied: '没有获得麦克风权限；语音输入暂时不可用，可在浏览器站点设置里允许。',
  onboardMicUnsupported: '当前浏览器不支持麦克风语音输入。',
  onboardBack: '上一步',
  onboardNext: '下一步',
  micStart: '开始语音输入',
  micStop: '停止语音输入',
  listening: '正在聆听…',
  starting: '正在启动语音识别…',
  micUnsupported: '当前浏览器不支持语音识别',
  speechError: '语音识别不可用或未授权麦克风',
  speechPromptTitle: '下载语音识别内容？',
  speechPromptDesc: "语音输入需要先下载约 {{mb}} 的内容（会消耗网络流量）。",
  speechPromptDownload: '下载并开始语音输入',
  speechPromptBusy: "正在下载语音识别内容… {{pct}}%",
  speechDownloading: '语音识别包正在下载，请稍后再试。',
  speechUnavailable: '这台设备暂不支持离线语音识别。',
  speechTimeout: '语音识别未启动，请检查麦克风权限或网络后重试',
  speechSectionTitle: '语音',
  speechModelDesc: "语音输入使用本机下载的识别内容（约 {{mb}}）。",
  speechSectionHint: '点击麦克风时会提示下载；下载后可随时在这里删除缓存。',
  speechCached: '已缓存',
  speechNotCached: '未缓存',
  speechSectionDownload: "下载（约 {{mb}}）",
  speechSectionDownloading: "下载中… {{pct}}%",
  speechSectionDelete: '删除缓存',
  speechSectionUnsupported: '当前浏览器不支持麦克风语音输入。',
  ttsModelTitle: '本地朗读模型',
  ttsModelDesc: '朗读使用本机下载的中英神经语音（约 {{mb}}）；未下载时回退浏览器自带语音。',
  ttsSectionHint: '确认下载后才启用本地神经语音；可在设置里随时删除缓存。朗读在本机合成，不发送文本到云端。',
  ttsUnsupported: '当前浏览器不支持本地神经语音，朗读将使用浏览器自带语音。',
  autoSpeak: '朗读回复',
  autoSpeakHint: '生成回复时逐句朗读；开始说话或发送消息会打断当前朗读与生成',
  errorLoadTitle: '加载失败',
  errorLoadBody: '加载时出了点问题，请检查网络后重试。',
  retry: '重试',
  clearAndRetry: '清除缓存并重试',
  errorDetailLabel: '详细信息',
  errorGenerate: '生成回复时出错，请重试。',
  newChatTitle: '开始新对话？',
  newChatDesc: '当前对话和已记住的对话会被清空，无法恢复。',
  newChatConfirm: '清空并开始新对话',
  newChatKeep: '保留对话',
  thinking: '正在思考…',
  debugSectionTitle: '思维链',
  debugInnerLabel: '在侧栏显示思维链',
  debugInnerHint: '打开后，当前对话与后台思考的推理路径会按分支显示在侧栏，仅本机可见；关闭后隐藏。',
  debugInnerOn: '已开启',
  debugInnerOff: '关闭显示',
  innerActivityLabel: '思维链',
  innerActivityEmpty: '暂无思维链记录。开始对话或等待后台思考后，过程会按发生顺序显示在这里。',
  thoughtTotal: '{{count}} 条',
  thoughtRootReply: '回复',
  thoughtRootCurrent: '当前回合',
  thoughtRootHistory: '历史思考',
  thoughtCycle: '第 {{n}} 轮',
  thoughtExpand: '展开 {{label}}',
  thoughtCollapse: '折叠 {{label}}',
  thoughtTreeHint: '按发生顺序查看推理过程；点击条目可折叠或展开。',
  traceKindDuplex: '双工输入',
  traceKindFast: '快答模型',
  traceKindSlow: '完整模型',
  traceKindJev: '路由与裁决',
  traceKindThought: '私有思考',
  traceKindVerify: '回答校验',
  traceKindMind: '持续思考',
  traceDuplexAccepted: '双工输入',
  traceDuplexInterrupted: '已被新输入打断',
  traceDuplexText: '收到新消息：保留已显示的回答片段，并把未完成内容交给新回合继续处理。',
  traceFastReply: '快答模型',
  traceFastStarted: '快答模型生成中…',
  traceSlowReply: '完整模型',
  traceSlowStarted: '完整模型正在核对快答并组织完整回答…',
  traceSlowSupplement: '慢模型补充',
  traceSlowCorrected: '慢模型更正快答',
  traceSlowSkipped: '本次采用快答模式，完整模型未运行。',
  traceParallel: '并行',
  traceElapsed: '耗时 {{ms}}ms',
  traceJevTurnDecision: '回合决策',
  traceJevQuickVerdict: '快答裁决',
  traceJevFullVerdict: '完整回复裁决',
  traceJevRevisionVerdict: '修订回复裁决',
  traceJevCorrectionVerdict: '更正文案裁决',
  traceJevAnswerVerification: '回答校验',
  tracePrivateThought: '私有思维链',
  traceMindCycle: '后台思考',
  traceMindPrediction: '后台预判',
  traceMindReflection: '后台反思',
  traceMindSummary: '后台总结',
  traceMindCandidate: '主动候选',
  traceMindProactiveDecision: '主动裁决',
  traceMindProactiveSent: '主动发言',
  traceDecision: "路由 {{route}} · 编排 {{orchestration}} · 知识 {{knowledge}} · 图像 {{image}} · 复杂度 {{complexity}}",
  traceKnowledgeUse: '检索',
  traceKnowledgeSkip: '跳过',
  traceAccepted: '接受',
  traceLeakRisk: '泄漏风险',
  traceNeedsRevision: '需修订',
  traceVerifyPassed: '校验通过',
  traceNeedsCorrection: "需要更正 · choice={{choice}} · {{reason}}",
  cachingHint: '下载完成后会缓存在这台设备上，下次打开无需重新下载。',
  jumpToLatest: '回到最新',
  shortcutHint: 'Enter 发送 · Shift+Enter 换行 · 生成中可继续打字，发送或说话会打断当前回复',
  shortcutHintMobile: '生成中发消息或说话会打断当前回复',
  legalSectionTitle: '隐私、声明与许可',
  legalHint: '了解数据如何保存，以及使用条款和第三方许可。',
  legalPrivacy: '隐私政策',
  legalTerms: '使用声明',
  legalLicense: '许可证说明',
  close: '关闭',
  statusRouting: '正在思考…',
  statusCalcModelRunning: '正在思考…',
  statusVisionObserving: '正在思考…',
  imageMessageFallback: '（发了一张图片）',
  attachImage: '添加图片',
  removeImage: '移除图片',
  imageTypeError: '只能添加图片文件。',
  imageSizeError: '图片太大，单张不能超过 12 MB。',
  imageSaveError: '图片保存失败，请重试。',
  imageLimitError: "最多添加 {{max}} 张图片。",
  imagePreviewAlt: '待发送的图片',
  imageVisionHint: "添加图片时会提示下载图片识别内容（约 {{mb}}），下载后才能看懂图片。",
  imageOnlyHint: '可以只发图片。',
  calcPromptTitle: '要用一下小型计算模型吗？',
  calcPromptDesc: "这个请求会用小型计算模型算一次。先下载约 {{mb}}（会消耗网络流量），再开始回答。",
  calcPromptDownload: '下载并计算',
  calcPromptCancel: '取消',
  calcPromptBusy: "正在下载小型计算模型… {{pct}}%",
  calcPromptError: '下载失败，请检查网络后重试。',
  visionPromptTitle: '下载图片识别内容？',
  visionPromptDesc: "看懂发来的图片需要先下载约 {{mb}} 的内容（会消耗网络流量）。",
  visionPromptDownload: '下载并继续',
  visionPromptBusy: "正在下载图片识别内容… {{pct}}%",
  modelDownloadError: '下载未完成，请检查网络后重试。',
  modelDeleteError: '删除缓存失败，请稍后重试。',
  modelStorageError: '设备存储空间不足，无法保存下载内容，请清理空间后重试。',
  modelDeleting: '正在删除缓存…',
  modelDeleteConfirm: '删除后需要重新下载才能使用，确定删除缓存吗？',
  modelDeleteYes: '删除',
  modelDeleteNo: '保留',
  modelNeedsUpdate: '需要更新',
  modelUpdate: "更新（约 {{mb}}）",
  modelUpdateHint: '已下载的内容有新版本，更新后会替换旧缓存。',
  modelUpdateNotice: '已下载的内容有新版本，可以更新。',
  modelUpdateAction: '去更新',
  smallModelSectionTitle: '小型计算模型（可选）',
  smallModelDesc: "用于少量计算请求，按需下载（约 {{mb}}）。",
  smallModelCached: '已缓存',
  smallModelNotCached: '未缓存',
  smallModelDownload: "下载（约 {{mb}}）",
  smallModelDelete: '删除缓存',
  smallModelDownloading: "下载中… {{pct}}%",
  smallModelHint: '普通聊天不会用到它；第一次使用会先请你确认下载，之后可随时在设置里删除缓存。',
  slowModelSectionTitle: '更完整的回复（可选）',
  slowModelDesc: "想让回复更完整一些，可以下载这个可选内容（约 {{mb}}，会消耗网络流量）。",
  slowModelCached: '已缓存',
  slowModelNotCached: '未缓存',
  slowModelDownload: "下载（约 {{mb}}）",
  slowModelDelete: '删除缓存',
  slowModelDownloading: "下载中… {{pct}}%",
  slowModelHint: '下载后回复会更完整；不想用时随时可以删除缓存。',
  storyModelSectionTitle: '故事润色（可选）',
  storyModelDesc: "想让故事更生动一些，可以下载这个可选内容（约 {{mb}}，会消耗网络流量）。",
  storyModelCached: '已缓存',
  storyModelNotCached: '未缓存',
  storyModelDownload: "下载（约 {{mb}}）",
  storyModelDelete: '删除缓存',
  storyModelDownloading: "下载中… {{pct}}%",
  storyModelHint: '下载后故事会更连贯，并会分段慢慢讲出来；不想用时随时可以删除缓存。',
  storyModelDownloadConfirm: "想听更生动的故事，需要下载约 {{mb}} 的故事内容，会消耗网络流量。现在下载吗？",
  knowledgeSectionTitle: '本地知识库',
  knowledgeHint: '知识包下载后保存在本机，相关提问时会参考它回答。',
  knowledgeMeta: "版本 {{version}} · {{size}}",
  knowledgeSource: "来源：{{source}}",
  knowledgeInstall: "下载并安装（{{size}}）",
  knowledgeUpdate: "更新（{{size}}）",
  knowledgeDelete: '删除',
  knowledgeDeleteConfirm: "确认删除知识包“{{name}}”？这会移除本地正文和向量。",
  knowledgeDeleteYes: '确认删除',
  knowledgeDeleteNo: '保留',
  knowledgeEnable: '启用',
  knowledgeDisable: '停用',
  knowledgeEnabled: '已启用',
  knowledgeDisabled: '已停用',
  knowledgeNotInstalled: '未安装',
  knowledgeInstalling: "正在下载… {{pct}}%",
  knowledgeUpdateAvailable: "有新版本 {{version}}",
  knowledgeInstalledAt: "已安装版本 {{version}}",
  knowledgeError: '知识包操作失败，请重试。',
  knowledgeEmpty: '没有可用知识包。',
  knowledgeRefresh: '刷新列表',
  visionSectionTitle: '图片识别（可选）',
  visionDesc: "可选：让模型看懂你发的图片，按需下载（约 {{mb}}）。",
  visionCached: '已缓存',
  visionNotCached: '未缓存',
  visionDownload: "下载视觉模型（约 {{mb}}）",
  visionDelete: '删除缓存',
  visionDownloading: "下载中… {{pct}}%",
  visionEnable: '启用图片识别',
  visionDisable: '停用图片识别',
  visionEnabled: '图片识别已启用',
  visionDisabled: '图片识别已停用',
  visionHint: '第一次下载需要你点一下确认；之后可在设置里随时开启、关闭或删除缓存。',
} as const

const enResources = {
  htmlLang: 'en',
  appName: 'Small Talk',
  docTitle: 'Small Talk',
  tagline: 'No sign-up. Chats and settings stay in this browser.',
  taglineMobile: 'No sign-up. Saved in this browser.',
  localNote: 'saved in this browser',
  newChat: 'New chat',
  settings: 'Settings',
  settingsTitle: 'Settings',
  settingsDesc: 'Manage conversation, model downloads and privacy settings.',
  settingsTabLabel: 'Settings sections',
  settingsTabChat: 'Chat',
  settingsTabModels: 'Models & downloads',
  settingsTabAbout: 'About',
  cacheSectionTitle: 'Downloads & cache',
  cacheCached: "Cached (about {{mb}} MB) for next time",
  cacheNone: 'Not cached',
  clearCache: 'Clear cache',
  clearCacheTitle: 'Clear the downloaded cache?',
  clearCacheDesc: "After clearing, the content (about {{mb}} MB) must be downloaded again before chatting. Chat history, remembered conversations and settings are kept.",
  cancel: 'Cancel',
  clearCacheConfirm: 'Clear cache',
  cacheCleared: 'Cache cleared. You will need to download again next time.',
  gateTitle: 'Download before you start',
  gateBody: "This downloads about {{mb}} MB once and caches it on this device, so future visits do not download again. Downloading uses network data and may cost money on mobile data. Keep this page open while it downloads.",
  gateCachedBody: 'The content is cached on this device. Open it and chat without downloading again.',
  gateOutdatedBody: "Downloaded content on this device needs an update and will not update in the background. Updating downloads about {{mb}} MB again, then you can continue.",
  gateCached: 'Cached, ready to start',
  gateNeedsDownload: "About {{mb}} MB to download",
  gateNeedsUpdate: "Update needed; about {{mb}} MB to download again",
  gateConfirmDownload: "Download and start chatting (about {{mb}} MB)",
  gateConfirmUpdate: "Update and start chatting (about {{mb}} MB)",
  gateConfirmCached: 'Start chatting',
  gateNote: 'Once downloaded, it is cached on this device. Chat history and memory are saved separately.',
  gateFirstStep: 'First run · Step 1 of 4: download local content',
  gateFirstNote: 'Includes the basic knowledge base; interrupted downloads resume.',
  gatePerfNote: 'Replies are faster on devices with hardware acceleration; without it, ordinary processing is slower but still works.',
  modelLabel: 'English chat',
  modelDesc: 'Chat in this browser. Your messages stay here.',
  loadingTokenizer: 'Getting ready…',
  loadingWeights: "Downloading {{got}} / {{total}} MB",
  loadingWeights_cache: "Opening…",
  loadingEmbed: "Preparing memory {{got}} / {{total}} MB",
  loadingEmbed_cache: "Getting memory ready…",
  loadingEngine: 'Almost ready…',
  loadingKnowledge: 'Preparing the basic knowledge base…',
  loadingPreparing: 'Getting ready…',
  welcomeTitle: 'Start chatting',
  welcomeBody: 'Messages stay in this browser.',
  you: 'You',
  assistant: 'Assistant',
  placeholder: 'Say something…',
  placeholderShort: 'Say something…',
  inputLabel: 'Message',
  send: 'Send',
  sendInterruptTitle: 'Send and interrupt current reply',
  statusGenerating: 'Replying…',
  statusPrefill: 'Reading your message…',
  statusDone: "Reply complete · {{secs}}s",
  statusReady: 'Ready',
  memoryUsedNote: "{{count}} memories brought back",
  memorySectionTitle: 'Conversation memory',
  memoryCount: "{{count}} conversations remembered",
  memoryHint: 'After a longer chat, earlier conversations are saved on this device and brought back when relevant. No summaries are written and nothing is uploaded.',
  memoryOpen: 'View memory',
  memoryPageTitle: 'Memory',
  memoryPageDesc: 'Older turns are split into chunks and stored as local semantic vectors. Browse them here and see how they are recalled.',
  memoryPageSemantic: 'Local semantic vectors',
  memoryPageFallback: 'Lightweight fallback vectors',
  memoryPageDims: '{{dim}} dims',
  memoryPageSearchLabel: 'Find related memories',
  memoryPageSearchPlaceholder: 'Type a phrase to see which memory matches…',
  memoryPageSearchButton: 'Search',
  memoryPageSearchClear: 'Clear search',
  memoryPageSearching: 'Searching memories…',
  memoryPageSearchError: 'Search failed. Please try again.',
  memoryPageSearchResults: 'Relevant memories',
  memoryPageAll: 'All memories',
  memoryPageEmptyTitle: 'Nothing remembered yet',
  memoryPageEmptyHint: 'After longer chats, older turns are split into small chunks and saved here to be recalled by meaning when relevant.',
  memoryPageNoMatches: 'No relevant memories found.',
  memoryPageRelevance: 'Relevance',
  clearMemory: 'Clear memory',
  memoryCleared: 'Cleared remembered conversations.',
  clearMemoryTitle: 'Clear remembered conversations?',
  clearMemoryDesc: 'This cannot be undone. The chat shown on screen is not affected.',
  clearMemoryConfirm: 'Clear memory',
  identitySectionTitle: 'Identity',
  identityAiLabel: 'Its identity',
  identityAiPlaceholder: 'e.g. A gentle friend named Mia who loves asking questions',
  identityUserLabel: 'What should it call you?',
  identityUserPlaceholder: 'e.g. Alex',
  identityHint: 'Only changes how it speaks and what it calls you. Leave blank for the default.',
  proactiveSectionTitle: 'Proactive chat',
  proactiveLabel: 'Allow background anticipation and follow-ups',
  proactiveHint: 'When switched on, while this page stays open (including in the background), it keeps thinking in the background. Its rhythm is controlled by thought-energy levels: conversation, typing and quiet inner drive add energy, while each thought, decision or proactive message spends it. High energy thinks more eagerly and is more likely to reach out; low energy rests quietly without a fixed countdown.',
  pauseUse: 'Pause',
  resumeUse: 'Resume',
  pausedTitle: 'Paused',
  pausedBody: 'Model and compute resources have been released. Your chat history stays here, and resuming reloads the model from the local cache.',
  proactiveEnergyNow: 'Thought energy: {{energy}} / 100',
  proactiveOn: 'On',
  proactiveOff: 'Off',
  proactiveFreqLabel: 'Proactive rhythm',
  freqRealtime: 'Live',
  freqHigh: 'High',
  freqMedium: 'Medium',
  freqLow: 'Low',
  freqHint: 'Adjusts how thought energy builds, drains and acts, not a fixed countdown: Live keeps thinking and responds promptly, High is more active, Medium balanced, Low more restrained. Whether to speak still depends on the current judgement and energy tier.',
  notifyLabel: 'Browser notifications',
  notifyHint: 'Requires your permission. Shows a system notification for replies or proactive messages while the page is open in the background. No notification after the page is closed.',
  notifyOn: 'On',
  notifyOff: 'Turn on',
  notifyUnsupported: 'Notifications are not supported in this browser.',
  notifyDenied: 'Notification permission is denied. Allow notifications in your browser site settings.',
  notifyTitle: 'Small Talk',
  onboardTitle: 'A few choices before you start',
  onboardDesc: 'You can change all of these later in Settings.',
  onboardProactiveLabel: 'Proactive chat',
  onboardProactiveDesc: 'While this page stays open, it keeps thinking in the background; energy levels set the rhythm and it reaches out when the moment fits.',
  onboardFreqLabel: 'Proactive rhythm',
  onboardNotifyLabel: 'Browser notifications',
  onboardNotifyDesc: 'If allowed, shows a notification for new replies or proactive messages while the page is in the background; none after you close the page.',
  onboardSave: 'Save and start chatting',
  onboardSkip: 'Set up later',
  onboardNameLabel: 'Give it a name',
  onboardNameHint: 'Write your own, pick a preset, or roll a random one; you can change it later in settings.',
  onboardNamePlaceholder: 'Type a name',
  onboardRandom: 'Random',
  onboardStepLabel: "Step {{step}} of {{total}}",
  onboardProfileTitle: 'How you chat',
  onboardProfileDesc: 'Name the chat, then decide whether it reaches out first and reads replies aloud.',
  onboardModelsTitle: 'Local content and device needs',
  onboardModelsDesc: 'Different features use different local models, downloaded only when needed. See what they do, how much space they take and what they need from your device.',
  onboardModelCoreTitle: 'Chat and memory (required)',
  onboardModelCoreDesc: "About {{mb}} MB. Handles chat, remembers context and understands what you want; faster on devices with hardware acceleration, slower on older devices; it also needs extra memory, and low memory may prevent it from loading.",
  onboardModelOptionalTitle: 'Other local models (downloaded only when used)',
  onboardModelStoryTitle: 'Storytelling',
  onboardModelCalcTitle: 'Complex calculations',
  onboardModelVisionTitle: 'Image reading',
  onboardModelSlowTitle: 'Fuller replies',
  onboardModelSpeechTitle: 'Voice input',
  onboardModelStoryDesc: "About {{mb}}: makes stories more coherent and tells them in parts; longer waits on slower devices and possible stutter on low-memory devices.",
  onboardModelCalcDesc: "About {{mb}}: handles more complex calculations; each run may take up to about {{secs}} seconds, and low-end devices may be slower.",
  onboardModelVisionDesc: "About {{mb}}: reads images and extracts text; uses more memory and may be very slow on low-end devices.",
  onboardModelSlowDesc: "About {{mb}}: makes replies fuller and more detailed; needs more memory and noticeably longer waits.",
  onboardModelSpeechDesc: "About {{mb}}: turns speech into text; longer waits on slower devices. Read-aloud uses the browser voice and needs no download.",
  onboardModelPerfHint: 'Everything runs on this device and nothing is uploaded. More capable devices with more memory are smoother; on low-end devices, download only chat and memory and add or delete other content in Settings.',
  onboardKnowledgePrepared: 'The basic knowledge base is installed with the first download. Enable, disable or delete it in Settings.',
  onboardPermissionsTitle: 'Permissions',
  onboardPermissionsDesc: 'Requested only when you click “Save and start chatting”; declining still lets you chat, and you can change this later in your browser site settings.',
  onboardMicLabel: 'Voice input (microphone permission)',
  onboardMicDesc: "Allow microphone input to dictate; audio is processed only on this device. The first use of voice offers to download about {{mb}} of recognition content.",
  onboardPermissionsHint: 'Notifications and microphone can each be turned off without affecting text chat.',
  onboardMicDenied: 'Microphone permission was not granted; voice input is unavailable for now. Allow it in your browser site settings.',
  onboardMicUnsupported: 'This browser does not support microphone voice input.',
  onboardBack: 'Back',
  onboardNext: 'Next',
  micStart: 'Start voice input',
  micStop: 'Stop voice input',
  listening: 'Listening…',
  starting: 'Starting voice recognition…',
  micUnsupported: 'Voice recognition is not supported in this browser',
  speechError: 'Voice recognition unavailable or microphone permission denied',
  speechPromptTitle: 'Download speech recognition content?',
  speechPromptDesc: "Voice input needs about {{mb}} of content first (uses network data).",
  speechPromptDownload: 'Download and start voice input',
  speechPromptBusy: "Downloading speech recognition content… {{pct}}%",
  speechDownloading: 'The speech pack is downloading. Try again shortly.',
  speechUnavailable: 'Offline voice recognition is not available on this device.',
  speechTimeout: 'Voice recognition did not start. Check microphone permission or network and try again',
  speechSectionTitle: 'Voice',
  speechModelDesc: "Voice input uses the recognition content downloaded on this device (~{{mb}}).",
  speechSectionHint: 'Adding a microphone prompt offers the download; you can delete the cache here at any time.',
  speechCached: 'Cached',
  speechNotCached: 'Not cached',
  speechSectionDownload: "Download (~{{mb}})",
  speechSectionDownloading: "Downloading… {{pct}}%",
  speechSectionDelete: 'Delete cache',
  speechSectionUnsupported: 'This browser does not support microphone voice input.',
  ttsModelTitle: 'Local read-aloud model',
  ttsModelDesc: 'Read-aloud uses the downloaded Chinese/English neural voice on this device (~{{mb}}); without it, the browser voice is used.',
  ttsSectionHint: 'Local neural speech is enabled only after you confirm the download; you can delete the cache here at any time. Synthesis stays on this device and sends no text to a cloud.',
  ttsUnsupported: 'This browser does not support local neural speech; read-aloud uses the browser voice.',
  autoSpeak: 'Read replies aloud',
  autoSpeakHint: 'Speaks replies sentence by sentence while they generate; speaking or sending interrupts reading and generation',
  errorLoadTitle: 'Failed to load',
  errorLoadBody: 'Something went wrong while loading. Check your connection and try again.',
  retry: 'Retry',
  clearAndRetry: 'Clear cache and retry',
  errorDetailLabel: 'Details',
  errorGenerate: 'Something went wrong while generating a reply. Please try again.',
  newChatTitle: 'Start a new chat?',
  newChatDesc: 'The current conversation and remembered conversations will be cleared and cannot be recovered.',
  newChatConfirm: 'Clear and start new chat',
  newChatKeep: 'Keep conversation',
  thinking: 'Thinking…',
  debugSectionTitle: 'Thought chain',
  debugInnerLabel: 'Show thought chain in sidebar',
  debugInnerHint: 'When on, reasoning paths for replies and background thinking appear as branches in the side panel on this device. Turn off to hide.',
  debugInnerOn: 'On',
  debugInnerOff: 'Off',
  innerActivityLabel: 'Thought chain',
  innerActivityEmpty: 'No thought chain yet. Start a chat or wait for background thinking, and the steps will appear here in order.',
  thoughtTotal: '{{count}} items',
  thoughtRootReply: 'Reply',
  thoughtRootCurrent: 'Current turn',
  thoughtRootHistory: 'Earlier thoughts',
  thoughtCycle: 'Round {{n}}',
  thoughtExpand: 'Expand {{label}}',
  thoughtCollapse: 'Collapse {{label}}',
  thoughtTreeHint: 'Browse the reasoning process in order; click an item to collapse or expand it.',
  traceKindDuplex: 'Duplex input',
  traceKindFast: 'Fast model',
  traceKindSlow: 'Full model',
  traceKindJev: 'Routing & verdicts',
  traceKindThought: 'Private thought',
  traceKindVerify: 'Answer check',
  traceKindMind: 'Continuous thinking',
  traceDuplexAccepted: 'Duplex input',
  traceDuplexInterrupted: 'Interrupted by new input',
  traceDuplexText: 'New message received: kept the visible reply fragment and carried the unfinished answer into the new turn.',
  traceFastReply: 'Fast model',
  traceFastStarted: 'Fast model generating…',
  traceSlowReply: 'Full model',
  traceSlowStarted: 'Full model is checking the fast reply and building the complete answer…',
  traceSlowSupplement: 'Full model supplement',
  traceSlowCorrected: 'Full model corrected the fast reply',
  traceSlowSkipped: 'Quick mode is active for this turn; the full model did not run.',
  traceParallel: 'Parallel',
  traceElapsed: '{{ms}} ms',
  traceJevTurnDecision: 'Turn decision',
  traceJevQuickVerdict: 'Quick verdict',
  traceJevFullVerdict: 'Full answer verdict',
  traceJevRevisionVerdict: 'Revised answer verdict',
  traceJevCorrectionVerdict: 'Correction verdict',
  traceJevAnswerVerification: 'Answer verification',
  tracePrivateThought: 'Private thought',
  traceMindCycle: 'Background thinking',
  traceMindPrediction: 'Background prediction',
  traceMindReflection: 'Background reflection',
  traceMindSummary: 'Background summary',
  traceMindCandidate: 'Proactive candidate',
  traceMindProactiveDecision: 'Proactive decision',
  traceMindProactiveSent: 'Proactive message',
  traceDecision: "route {{route}} · orchestration {{orchestration}} · knowledge {{knowledge}} · image {{image}} · complexity {{complexity}}",
  traceKnowledgeUse: 'use',
  traceKnowledgeSkip: 'skip',
  traceAccepted: 'Accepted',
  traceLeakRisk: 'Leak risk',
  traceNeedsRevision: 'Needs revision',
  traceVerifyPassed: 'Passed',
  traceNeedsCorrection: "needs correction · choice={{choice}} · {{reason}}",
  cachingHint: 'After downloading, it is cached on this device so the next visit needs no download.',
  jumpToLatest: 'Jump to latest',
  shortcutHint: 'Enter to send · Shift+Enter newline · keep typing while it replies; sending or speaking interrupts',
  shortcutHintMobile: 'Send or speak to interrupt the current reply',
  legalSectionTitle: 'Privacy, terms & licenses',
  legalHint: 'How data is stored, terms of use, and third-party licenses.',
  legalPrivacy: 'Privacy Policy',
  legalTerms: 'Terms of Use',
  legalLicense: 'License Notice',
  close: 'Close',
  statusRouting: 'Thinking…',
  statusCalcModelRunning: 'Thinking…',
  statusVisionObserving: 'Thinking…',
  imageMessageFallback: '(sent an image)',
  attachImage: 'Add image',
  removeImage: 'Remove image',
  imageTypeError: 'Only image files can be added.',
  imageSizeError: 'Image is too large; max 12 MB per image.',
  imageSaveError: 'Could not save the image. Try again.',
  imageLimitError: "You can add up to {{max}} images.",
  imagePreviewAlt: 'Image to send',
  imageVisionHint: "When you add an image, you will be asked to download image reading content (~{{mb}}) to read it.",
  imageOnlyHint: 'You can send an image without text.',
  calcPromptTitle: 'Use the small calculation model?',
  calcPromptDesc: "This request uses the small calculation model once. Download ~{{mb}} first (uses network data), then the reply starts.",
  calcPromptDownload: 'Download and calculate',
  calcPromptCancel: 'Cancel',
  calcPromptBusy: "Downloading small calculation model… {{pct}}%",
  calcPromptError: 'Download failed. Check your connection and try again.',
  visionPromptTitle: 'Download image reading content?',
  visionPromptDesc: "To read images you send, about {{mb}} of content is needed first (uses network data).",
  visionPromptDownload: 'Download and continue',
  visionPromptBusy: "Downloading image reading content… {{pct}}%",
  modelDownloadError: 'Download did not finish. Check your connection and try again.',
  modelDeleteError: 'Could not delete the cache. Try again shortly.',
  modelStorageError: 'Not enough device storage to save the download. Free some space and try again.',
  modelDeleting: 'Deleting cache…',
  modelDeleteConfirm: 'You will need to download it again to use it. Delete the cache?',
  modelDeleteYes: 'Delete',
  modelDeleteNo: 'Keep',
  modelNeedsUpdate: 'Update needed',
  modelUpdate: "Update (~{{mb}})",
  modelUpdateHint: 'A newer version of the downloaded content is available; updating replaces the old cache.',
  modelUpdateNotice: 'Downloaded content has a newer version available.',
  modelUpdateAction: 'Update',
  smallModelSectionTitle: 'Small calculation model (optional)',
  smallModelDesc: "For occasional calculation requests; downloads on demand (~{{mb}}).",
  smallModelCached: 'Cached',
  smallModelNotCached: 'Not cached',
  smallModelDownload: "Download (~{{mb}})",
  smallModelDelete: 'Delete cache',
  smallModelDownloading: "Downloading… {{pct}}%",
  smallModelHint: 'Normal chat does not use it. The first use asks you to confirm the download; you can delete the cache in Settings at any time.',
  slowModelSectionTitle: 'Fuller replies (optional)',
  slowModelDesc: "To make replies fuller, you can download this optional content (~{{mb}}, uses network data).",
  slowModelCached: 'Cached',
  slowModelNotCached: 'Not cached',
  slowModelDownload: "Download (~{{mb}})",
  slowModelDelete: 'Delete cache',
  slowModelDownloading: "Downloading… {{pct}}%",
  slowModelHint: 'Once downloaded, replies will be fuller. Delete the cache whenever you like.',
  storyModelSectionTitle: 'Storytelling (optional)',
  storyModelDesc: "To make stories more vivid, you can download this optional content (~{{mb}}, uses network data).",
  storyModelCached: 'Cached',
  storyModelNotCached: 'Not cached',
  storyModelDownload: "Download (~{{mb}})",
  storyModelDelete: 'Delete cache',
  storyModelDownloading: "Downloading… {{pct}}%",
  storyModelHint: 'Once downloaded, stories flow more naturally and are told in short parts. Delete the cache whenever you like.',
  storyModelDownloadConfirm: "For more vivid stories, a story pack of about {{mb}} needs to be downloaded and uses network data. Download now?",
  knowledgeSectionTitle: 'Local knowledge packs',
  knowledgeHint: 'Downloaded packs stay on this device and are used as references for relevant questions.',
  knowledgeMeta: "Version {{version}} · {{size}}",
  knowledgeSource: "Source: {{source}}",
  knowledgeInstall: "Download and install ({{size}})",
  knowledgeUpdate: "Update ({{size}})",
  knowledgeDelete: 'Delete',
  knowledgeDeleteConfirm: "Delete knowledge pack “{{name}}”? Local text and vectors will be removed.",
  knowledgeDeleteYes: 'Delete',
  knowledgeDeleteNo: 'Keep',
  knowledgeEnable: 'Enable',
  knowledgeDisable: 'Disable',
  knowledgeEnabled: 'Enabled',
  knowledgeDisabled: 'Disabled',
  knowledgeNotInstalled: 'Not installed',
  knowledgeInstalling: "Downloading… {{pct}}%",
  knowledgeUpdateAvailable: "New version {{version}}",
  knowledgeInstalledAt: "Installed version {{version}}",
  knowledgeError: 'Knowledge pack action failed. Try again.',
  knowledgeEmpty: 'No knowledge packs available.',
  knowledgeRefresh: 'Refresh list',
  visionSectionTitle: 'Image reading (optional)',
  visionDesc: "Optional: lets the model read images you send; downloads on demand (~{{mb}}).",
  visionCached: 'Cached',
  visionNotCached: 'Not cached',
  visionDownload: "Download vision model (~{{mb}})",
  visionDelete: 'Delete cache',
  visionDownloading: "Downloading… {{pct}}%",
  visionEnable: 'Turn on image reading',
  visionDisable: 'Turn off image reading',
  visionEnabled: 'Image reading is on',
  visionDisabled: 'Image reading is off',
  visionHint: 'The first download needs your click. After that you can turn it on or off, or delete the cache, in Settings.',
} as const

const resources = {
  zh: { translation: zhResources },
  en: { translation: enResources },
}

void i18next.init({
  resources,
  lng: LANG,
  fallbackLng: 'en',
  initAsync: false,
  interpolation: { escapeValue: false },
})

const DYNAMIC_SPECS: Record<string, readonly string[]> = {
  "cacheCached": ["mb"],
  "clearCacheDesc": ["mb"],
  "gateTitle": ["_label"],
  "gateBody": ["mb"],
  "gateOutdatedBody": ["mb"],
  "gateNeedsDownload": ["mb"],
  "gateNeedsUpdate": ["mb"],
  "gateConfirmDownload": ["_label", "mb"],
  "gateConfirmUpdate": ["_label", "mb"],
  "gateConfirmCached": ["_label"],
  "loadingWeights": ["fromCache", "got", "total"],
  "loadingEmbed": ["fromCache", "got", "total"],
  "statusGenerating": ["_tokens"],
  "statusPrefill": [],
  "statusDone": ["_tokens", "secs"],
  "memoryUsedNote": ["count"],
  "memoryCount": ["count"],
  "memoryPageDims": ["dim"],
  "onboardStepLabel": ["step", "total"],
  "onboardModelCoreDesc": ["mb"],
  "onboardModelStoryDesc": ["mb"],
  "onboardModelCalcDesc": ["mb", "secs"],
  "onboardModelVisionDesc": ["mb"],
  "onboardModelSlowDesc": ["mb"],
  "onboardModelSpeechDesc": ["mb"],
  "onboardMicDesc": ["mb"],
  "speechPromptDesc": ["mb"],
  "speechPromptBusy": ["pct"],
  "speechModelDesc": ["mb"],
  "ttsModelDesc": ["mb"],
  "speechSectionDownload": ["mb"],
  "speechSectionDownloading": ["pct"],
  "traceDecision": ["route", "orchestration", "knowledge", "image", "complexity"],
  "traceNeedsCorrection": ["choice", "reason"],
  "traceElapsed": ["ms"],
  "imageLimitError": ["max"],
  "imageVisionHint": ["mb"],
  "calcPromptDesc": ["mb"],
  "calcPromptBusy": ["pct"],
  "visionPromptDesc": ["mb"],
  "visionPromptBusy": ["pct"],
  "modelUpdate": ["mb"],
  "smallModelDesc": ["mb"],
  "smallModelDownload": ["mb"],
  "smallModelDownloading": ["pct"],
  "slowModelDesc": ["mb"],
  "slowModelDownload": ["mb"],
  "slowModelDownloading": ["pct"],
  "storyModelDesc": ["mb"],
  "storyModelDownload": ["mb"],
  "storyModelDownloading": ["pct"],
  "storyModelDownloadConfirm": ["mb"],
  "knowledgeMeta": ["version", "size"],
  "knowledgeSource": ["source"],
  "knowledgeInstall": ["size"],
  "knowledgeUpdate": ["size"],
  "knowledgeDeleteConfirm": ["name"],
  "knowledgeInstalling": ["pct"],
  "knowledgeUpdateAvailable": ["version"],
  "knowledgeInstalledAt": ["version"],
  "visionDesc": ["mb"],
  "visionDownload": ["mb"],
  "visionDownloading": ["pct"],
}

function createCopy(lang: Lang): Copy {
  const copy: Record<string, unknown> = {}
  const translation = resources[lang].translation as Record<string, string>
  for (const key of Object.keys(translation)) {
    if (key in DYNAMIC_SPECS) continue
    copy[key] = i18next.t(key, { lng: lang })
  }
  for (const [key, params] of Object.entries(DYNAMIC_SPECS)) {
    copy[key] = (...values: unknown[]) => {
      if (key === 'loadingWeights' || key === 'loadingEmbed') {
        return i18next.t(key, {
          lng: lang,
          context: values[0] ? 'cache' : 'download',
          got: Number(values[1]).toFixed(1),
          total: Number(values[2]).toFixed(1),
        })
      }
      if (key === 'statusDone') {
        return i18next.t(key, {
          lng: lang,
          secs: Number(values[1]).toFixed(1),
        })
      }
      const options: Record<string, unknown> = { lng: lang }
      params.forEach((param, index) => {
        options[param] = values[index] ?? ''
      })
      return i18next.t(key, options)
    }
  }
  return copy as unknown as Copy
}

export const COPY: Record<Lang, Copy> = {
  zh: createCopy('zh'),
  en: createCopy('en'),
}
