import type { Lang } from './config'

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
  gateCachedBody: string
  gateCached: string
  gateNeedsDownload: (mb: number) => string
  gateConfirmDownload: (label: string, mb: number) => string
  gateConfirmCached: (label: string) => string
  gateNote: string
  modelLabel: string
  modelDesc: string
  loadingTokenizer: string
  loadingWeights: (fromCache: boolean, gotMb: number, totalMb: number) => string
  loadingEmbed: (fromCache: boolean, gotMb: number, totalMb: number) => string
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
  statusReady: string
  memoryUsedNote: (count: number) => string
  memorySectionTitle: string
  memoryCount: (count: number) => string
  memoryHint: string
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
  proactiveOn: string
  proactiveOff: string
  proactiveFreqLabel: string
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
  micStart: string
  micStop: string
  listening: string
  starting: string
  micUnsupported: string
  speechError: string
  speechTimeout: string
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
  cachingHint: string
  shortcutHint: string
  shortcutHintMobile: string
  legalSectionTitle: string
  legalHint: string
  legalPrivacy: string
  legalTerms: string
  legalLicense: string
  close: string
}

const zh: Copy = {
  htmlLang: 'zh-CN',
  appName: '闲聊',
  docTitle: '闲聊',
  tagline: '不用注册，聊天记录和设置存在这个浏览器里',
  taglineMobile: '不用注册，记录存在本机',
  localNote: '记录存在本机',
  newChat: '新对话',
  settings: '设置',
  settingsTitle: '设置',
  settingsDesc: '管理主动对话、记忆与下载内容。',
  cacheSectionTitle: '下载与缓存',
  cacheCached: (mb) => `已缓存（约 ${mb} MB），下次不用重新下载`,
  cacheNone: '未缓存',
  clearCache: '清除缓存',
  clearCacheTitle: '清除已下载的缓存？',
  clearCacheDesc: '清除后需要重新下载（约 175 MB）才能继续使用。聊天记录、已记住的对话和设置会保留。',
  cancel: '取消',
  clearCacheConfirm: '清除缓存',
  cacheCleared: '已清除缓存，下次使用需要重新下载。',
  gateTitle: (_label) => '开始聊天前需要下载',
  gateBody: (mb) =>
    `需要下载约 ${mb} MB 的内容并缓存到这台设备，之后打开就不用再下载。下载会使用网络流量，移动网络下可能产生费用。下载期间请保持页面打开。`,
  gateCachedBody: '内容已缓存在这台设备上，打开即可聊天，不需要再下载。',
  gateCached: '已缓存，可以直接开始',
  gateNeedsDownload: (mb) => `需要下载约 ${mb} MB`,
  gateConfirmDownload: (_label, mb) => `下载并开始聊天（约 ${mb} MB）`,
  gateConfirmCached: (_label) => '开始聊天',
  gateNote: '下载完成后会缓存在这台设备上；聊天记录和记忆会另行保存在本机。',
  modelLabel: '中文聊天',
  modelDesc: '聊天记录保存在这个浏览器里。',
  loadingTokenizer: '正在准备…',
  loadingWeights: (fromCache, got, total) =>
    fromCache ? '正在打开…' : `正在下载 ${got.toFixed(1)} / ${total.toFixed(1)} MB`,
  loadingEmbed: (fromCache, got, total) =>
    fromCache ? '正在准备记忆…' : `正在准备记忆 ${got.toFixed(1)} / ${total.toFixed(1)} MB`,
  loadingEngine: '马上就好…',
  loadingPreparing: '正在准备…',
  welcomeTitle: '开始聊天',
  welcomeBody: '消息只保存在这个浏览器里。也可以直接点下面的例子：',
  exampleHint: '点击示例会填入输入框，可以修改后再发送。',
  you: '你',
  assistant: '助手',
  placeholder: '说点什么…',
  placeholderShort: '说点什么…',
  inputLabel: '消息内容',
  send: '发送',
  sendInterruptTitle: '发送并打断当前回复',
  statusGenerating: (_tokens) => '正在回复…',
  statusPrefill: () => '正在读你的消息…',
  statusDone: (_tokens, secs) => `回复完成 · 用时 ${secs.toFixed(1)} 秒`,
  statusReady: '准备好了',
  memoryUsedNote: (count) => `带回了 ${count} 段记忆`,
  memorySectionTitle: '对话记忆',
  memoryCount: (count) => `已记住 ${count} 段对话`,
  memoryHint:
    '聊久以后，较早的对话会保存在这台设备上，需要时带回参考；不会生成摘要，也不会上传。',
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
  proactiveHint: '打开开关后，页面保持打开（可在后台）时，静默达到所选频率它会推测你接下来可能想说的话并主动接话或提问；你还没回复时会继续积累新的想法，直到你发消息重新计时。',
  proactiveOn: '已开启',
  proactiveOff: '已关闭',
  proactiveFreqLabel: '主动发起频率',
  freqHigh: '高',
  freqMedium: '中',
  freqLow: '低',
  freqHint: '开启后静默达到所选时间即主动发起：高 30 秒 · 中 2 分钟 · 低 10 分钟。',
  notifyLabel: '浏览器通知',
  notifyHint: '需要你先授权；页面打开且在后台时显示系统通知，提醒新回复或主动消息。关闭页面后不会通知。',
  notifyOn: '已开启',
  notifyOff: '开启',
  notifyUnsupported: '当前浏览器不支持通知。',
  notifyDenied: '通知权限被拒绝，请在浏览器的站点设置中允许通知。',
  notifyTitle: '闲聊',
  onboardTitle: '让闲聊主动找你',
  onboardDesc: '第一次使用，可以先选好这两项；之后都能在设置里改。',
  onboardProactiveLabel: '主动对话',
  onboardProactiveDesc: '页面打开时，静默一段时间后它会主动接话或提问。',
  onboardFreqLabel: '主动频率',
  onboardNotifyLabel: '浏览器通知',
  onboardNotifyDesc: '允许后，页面在后台时对新回复或主动消息显示通知；关闭页面后不会通知。',
  onboardSave: '保存并开始聊天',
  onboardSkip: '暂不开启',
  onboardNameLabel: '给它起个名字',
  onboardNameHint: '可以自己写，点预设或随机选一个；之后在设置里还能改。',
  onboardNamePlaceholder: '输入名字',
  onboardRandom: '随机',
  micStart: '开始语音输入',
  micStop: '停止语音输入',
  listening: '正在聆听…',
  starting: '正在启动语音识别…',
  micUnsupported: '当前浏览器不支持语音识别',
  speechError: '语音识别不可用或未授权麦克风',
  speechTimeout: '语音识别未启动，请检查麦克风权限或网络后重试',
  autoSpeak: '流式朗读回复',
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
  debugSectionTitle: '调试',
  debugInnerLabel: '在时间线显示内心活动',
  debugInnerHint: '打开后，每次生成回复前的内心活动会显示在对话时间线里，仅本机可见；关闭后不显示。',
  debugInnerOn: '已开启',
  debugInnerOff: '关闭显示',
  innerActivityLabel: '内心活动 · 调试',
  cachingHint: '下载完成后会缓存在这台设备上，下次打开无需重新下载。',
  shortcutHint: 'Enter 发送 · Shift+Enter 换行 · 生成中可继续打字，发送或说话会打断当前回复',
  shortcutHintMobile: '生成中发消息或说话会打断当前回复',
  legalSectionTitle: '隐私、声明与许可',
  legalHint: '了解数据如何保存，以及使用条款和第三方许可。',
  legalPrivacy: '隐私政策',
  legalTerms: '使用声明',
  legalLicense: '许可证说明',
  close: '关闭',
}

const en: Copy = {
  htmlLang: 'en',
  appName: 'Small Talk',
  docTitle: 'Small Talk',
  tagline: 'No sign-up. Chats and settings stay in this browser.',
  taglineMobile: 'No sign-up. Saved in this browser.',
  localNote: 'saved in this browser',
  newChat: 'New chat',
  settings: 'Settings',
  settingsTitle: 'Settings',
  settingsDesc: 'Manage proactive chat, memory and downloaded content.',
  cacheSectionTitle: 'Downloads & cache',
  cacheCached: (mb) => `Cached (about ${mb} MB) for next time`,
  cacheNone: 'Not cached',
  clearCache: 'Clear cache',
  clearCacheTitle: 'Clear the downloaded cache?',
  clearCacheDesc:
    'After clearing, the content (about 185 MB) must be downloaded again before chatting. Chat history, remembered conversations and settings are kept.',
  cancel: 'Cancel',
  clearCacheConfirm: 'Clear cache',
  cacheCleared: 'Cache cleared. You will need to download again next time.',
  gateTitle: (_label) => 'Download before you start',
  gateBody: (mb) =>
    `This downloads about ${mb} MB once and caches it on this device, so future visits do not download again. Downloading uses network data and may cost money on mobile data. Keep this page open while it downloads.`,
  gateCachedBody: 'The content is cached on this device. Open it and chat without downloading again.',
  gateCached: 'Cached, ready to start',
  gateNeedsDownload: (mb) => `About ${mb} MB to download`,
  gateConfirmDownload: (_label, mb) => `Download and start chatting (about ${mb} MB)`,
  gateConfirmCached: (_label) => 'Start chatting',
  gateNote: 'Once downloaded, it is cached on this device. Chat history and memory are saved separately.',
  modelLabel: 'English chat',
  modelDesc: 'Chat in this browser. Your messages stay here.',
  loadingTokenizer: 'Getting ready…',
  loadingWeights: (fromCache, got, total) =>
    fromCache ? 'Opening…' : `Downloading ${got.toFixed(1)} / ${total.toFixed(1)} MB`,
  loadingEmbed: (fromCache, got, total) =>
    fromCache ? 'Getting memory ready…' : `Preparing memory ${got.toFixed(1)} / ${total.toFixed(1)} MB`,
  loadingEngine: 'Almost ready…',
  loadingPreparing: 'Getting ready…',
  welcomeTitle: 'Start chatting',
  welcomeBody: 'Messages stay in this browser. Or start with one of these examples:',
  exampleHint: 'Clicking an example fills the input box so you can edit it before sending.',
  you: 'You',
  assistant: 'Assistant',
  placeholder: 'Say something…',
  placeholderShort: 'Say something…',
  inputLabel: 'Message',
  send: 'Send',
  sendInterruptTitle: 'Send and interrupt current reply',
  statusGenerating: (_tokens) => 'Replying…',
  statusPrefill: () => 'Reading your message…',
  statusDone: (_tokens, secs) => `Reply complete · ${secs.toFixed(1)}s`,
  statusReady: 'Ready',
  memoryUsedNote: (count) => `${count} memories brought back`,
  memorySectionTitle: 'Conversation memory',
  memoryCount: (count) => `${count} conversations remembered`,
  memoryHint:
    'After a longer chat, earlier conversations are saved on this device and brought back when relevant. No summaries are written and nothing is uploaded.',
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
  proactiveHint: 'When switched on, while this page stays open (including in the background), after the selected silence interval it predicts what you may say next and replies or asks a question. Until you send a message, it keeps adding new thoughts; sending resets the timer.',
  proactiveOn: 'On',
  proactiveOff: 'Off',
  proactiveFreqLabel: 'Proactive frequency',
  freqHigh: 'High',
  freqMedium: 'Medium',
  freqLow: 'Low',
  freqHint: 'When switched on, starts after the selected silence interval: High 30s · Medium 2 min · Low 10 min.',
  notifyLabel: 'Browser notifications',
  notifyHint: 'Requires your permission. Shows a system notification for replies or proactive messages while the page is open in the background. No notification after the page is closed.',
  notifyOn: 'On',
  notifyOff: 'Turn on',
  notifyUnsupported: 'Notifications are not supported in this browser.',
  notifyDenied: 'Notification permission is denied. Allow notifications in your browser site settings.',
  notifyTitle: 'Small Talk',
  onboardTitle: 'Let Small Talk reach out first',
  onboardDesc: 'First time here. Choose these two now; you can change them later in settings.',
  onboardProactiveLabel: 'Proactive chat',
  onboardProactiveDesc: 'While this page is open, it starts a topic or asks a question after a period of quiet.',
  onboardFreqLabel: 'How often',
  onboardNotifyLabel: 'Browser notifications',
  onboardNotifyDesc: 'If allowed, shows a notification for new replies or proactive messages while the page is in the background; none after you close the page.',
  onboardSave: 'Save and start chatting',
  onboardSkip: 'Not now',
  onboardNameLabel: 'Give it a name',
  onboardNameHint: 'Write your own, pick a preset, or roll a random one; you can change it later in settings.',
  onboardNamePlaceholder: 'Type a name',
  onboardRandom: 'Random',
  micStart: 'Start voice input',
  micStop: 'Stop voice input',
  listening: 'Listening…',
  starting: 'Starting voice recognition…',
  micUnsupported: 'Voice recognition is not supported in this browser',
  speechError: 'Voice recognition unavailable or microphone permission denied',
  speechTimeout: 'Voice recognition did not start. Check microphone permission or network and try again',
  autoSpeak: 'Stream spoken replies',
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
  debugSectionTitle: 'Debug',
  debugInnerLabel: 'Show inner activity in timeline',
  debugInnerHint: 'When on, the inner activity generated before each reply appears in the conversation timeline on this device. Turn off to hide it.',
  debugInnerOn: 'On',
  debugInnerOff: 'Off',
  innerActivityLabel: 'Inner activity · debug',
  cachingHint: 'After downloading, it is cached on this device so the next visit needs no download.',
  shortcutHint: 'Enter to send · Shift+Enter newline · keep typing while it replies; sending or speaking interrupts',
  shortcutHintMobile: 'Send or speak to interrupt the current reply',
  legalSectionTitle: 'Privacy, terms & licenses',
  legalHint: 'How data is stored, terms of use, and third-party licenses.',
  legalPrivacy: 'Privacy Policy',
  legalTerms: 'Terms of Use',
  legalLicense: 'License Notice',
  close: 'Close',
}

export const COPY: Record<Lang, Copy> = { zh, en }
