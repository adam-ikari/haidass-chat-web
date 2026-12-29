---
id: local-chat-product-experience
title: "本地聊天产品体验：品牌、身份、主动预判、表情与合规"
category: decision
status: active
tags: [ui, brand, proactive, notifications, identity, legal, i18n]
created: "2026-12-29T13:45:11"
updated: "2026-12-29T14:20:56"
---

<!-- compiled_truth -->
## 品牌与界面语言

- 产品名：中文 **闲聊**，英文 **Small Talk**；`i18n.ts` 的 `appName/docTitle/notifyTitle`、`index.html`、`manifest.webmanifest` 同步；标题在运行时按语言设定。
- 界面不显示技术参数和内部名词：设置不出现 Temperature/Top-P/最大长度/重复惩罚/恢复默认、WebGPU/WebAssembly/backend、tokens/向量/BGE/模型/上下文窗口/分词器等；Header 不显示后端徽章。
- 下载与容量仍显示 MB（用于告知用户流量与存储消耗）：确认页、下载进度、清除缓存说明、缓存状态徽章。
- 下载需要用户主动点击：未缓存时确认页无勾选框，按钮“下载并开始聊天（约 175 MB）”；正文写明约多少 MB、会使用网络流量、移动网络下可能产生费用；不因旧确认记录或缓存被清空而自动开始下载；已有完整缓存时打开直接进入对话（无需点击、无权重/embed 下载）。旧 `hd-confirm` 已移除。
- 文案区分“保存”（聊天、记忆、设置）与“缓存”（下载内容）；清除缓存保留聊天/记忆/设置但需重新下载。
- 文案原则：事实优先，不用形容词/套话；不出现赋能、无缝、极致、致力于、随时、随便聊聊等；避免 em dash。

## 真实对话模拟层

- `conversation.ts`：意图分类 `greeting/question/negative/positive/correction/identity_probe/farewell/request/share/other`；状态存 `hd-convo-<key>`（topic/intent/turn/lastUser/lastAssistant/pendingThoughts 最多 5）；新对话清空。
- 问候、道别、身份试探由 `fixedReplyFor()` 本地轮换回复，避免小模型输出“刚看到/不客气/是呀我是你朋友”等错位话；身份试探自然带过，不承认或解释 AI 身份。
- 其他轮次 `buildReplyGuide()` 依据意图与用户原话生成靠近当前轮的指引（引用对方具体内容），通过 `context.ts` 的 `replyGuide` 以隐藏 user/assistant 轮次插在最后一条用户消息之前；不再使用长篇远端说话方式提示。
- 输出清洗 `dialogue.ts`：`sanitizeAssistantReply()` 去模板标签、角色前缀、提示词回声、AI 自我暴露句；`sanitizeProactiveReply()` 额外丢弃包含提示词/规则/预测/用户/对方/内部/思考/模型/助手/AI/问号/规则等元信息的句子与括号舞台说明；空结果不显示。
- 主动生成：`buildProactiveGuide()` 作为隐藏规则插在最后 `proactiveCue()` 之前；生成过程不写 `streaming`（避免原始文本闪现）；只在清洗后追加/通知；去重比较最近 8 条；结果记入 `pendingThoughts`；`ensureQuestion()` 用 4 个轮换短追问兜底；连续周期积累不同想法，噪声结果跳过且仍按频率等待。

## 身份设定

- 设置“身份”区：`它的身份`（AI 名字/性格/角色，最多 120 字符）与 `怎么称呼你`（最多 40 字符），存 `hd-identity-<lang>` / `hd-user-<lang>`；留空默认。
- `identity.ts` 的 `buildIdentityBlock` 生成隐藏指令轮次，`context.ts` 的 `identityTemplate` 以独立 user/assistant 轮次在所有对话与主动消息前注入；预算计算计入身份成本；不写入聊天记录。称呼用于问候轮换。
- 对话中不主动体现 AI/程序/助手身份；被直接问到时用 `fixedReplyFor` 自然带过（“怎么突然这么问？”“怎么，看着不像吗？”）。

## 后台主动对话、预判与通知

- 设置区为 **开关 + 频率（高 30 秒 / 中 2 分钟 / 低 10 分钟）**；关闭开关清除定时器，频率仍可选。存 `hd-proactive-<lang>`、`hd-proactive-freq-<lang>`、`hd-notify-<key>`。
- 页面打开（含后台标签页）且静默达到频率运行主动生成；隐藏规则要求根据上下文换新方向预测并问一个容易回答的问题；无用户输入时每个周期继续生成并把新想法存入 `pendingThoughts`（上限 5，localStorage）；隐藏提示与原始生成不保存/不显示。
- 浏览器通知需授权；仅 `document.hidden` 且已授权时用 `new Notification`（失败回退 SW `showNotification`）。限制：纯静态站无服务端推送，页面关闭后不能主动生成或通知。

## 表情与表情包

- 主模型词表没有 emoji token；`expression.ts` 根据关键词给普通回复追加 inline emoji；用户要求表情包时追加独立大号 emoji 助手消息（`isEmojiOnly`，ChatArea 44–48px）；`buildContext` 过滤助手纯 emoji 消息；隐藏提示阻止模型回应“发不了”。

## 合规文案与许可

- 应用内 `InfoDialog`（确认页与设置均可打开）提供隐私政策、使用声明、许可证说明：覆盖 GDPR/UK GDPR/瑞士 FADP/加州 CCPA-CPRA/巴西 LGPD/中国 PIPL 权利、法律依据、接收方/跨境、保留删除、未成年人、自动化决策、通知限制、无服务端收集等；不虚构 DPO/代表。
- 隐私政策披露：未缓存时模型文件只在用户点击“下载并开始聊天”后下载，会使用网络流量、移动网络下可能产生费用；已缓存时直接使用本地缓存；对话状态（话题/意图/轮次/待说想法）保存在浏览器本地；静态托管会收到常规网络日志；部分浏览器语音识别可能联网；无 Cookie/广告/统计。
- 使用声明包含按现状提供、不可排除消费者权利、生成内容仅供参考、第三方许可、强制性法律；应用代码 MIT；Haidass Chat 2.0 146M（DALabCommunity）Apache-2.0，BGE small zh/en MIT。

## 验证

- agent-browser：未缓存确认页无勾选框、流量提示、0 模型请求；旧 `hd-confirm=1` 清空缓存后仍停在确认页；下载后刷新直接进入对话、0 权重/embed 下载；问候/累/骑车绿灯早到/换职业/“你是AI吗”/拜拜回复自然且不暴露 AI；主动消息两个周期产出不同且无提示词/内部思考泄漏；`hd-convo-zh` 记录 pendingThoughts；身份、通知、表情、法律弹窗、离线刷新正常。


## Timeline

- time: 2026-12-29T13:45:11
  kind: decision
  summary: "Created this page: 本地聊天产品体验：品牌、身份、主动预判、表情与合规"
  source: "2026-12-29 产品体验与合规调整"
  affects: [local-chat-product-experience]

- time: 2026-12-29T13:45:11
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [local-chat-product-experience]

- time: 2026-12-29T13:51:05
  kind: decision
  summary: "新增主动想法去重与预判提示更新：重复内容跳过保存，未回复时按周期从新角度积累"
  source: "2026-12-29 预判与文案自查"
  affects: [local-chat-product-experience]

- time: 2026-12-29T14:02:05
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [local-chat-product-experience]

- time: 2026-12-29T14:20:56
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [local-chat-product-experience]
