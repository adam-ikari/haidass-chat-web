---
id: local-chat-product-experience
title: "本地聊天产品体验：品牌、身份、主动预判、表情与合规"
category: decision
status: active
tags: [ui, brand, proactive, notifications, identity, legal, i18n]
created: "2026-12-29T13:45:11"
updated: "2026-12-29T14:26:37"
---

<!-- compiled_truth -->
## 品牌与界面语言

- 产品名：中文 **闲聊**，英文 **Small Talk**；`i18n.ts` 的 `appName/docTitle/notifyTitle`、`index.html`、`manifest.webmanifest` 同步；标题在运行时按语言设定。
- 界面不显示技术参数和内部名词：设置不出现 Temperature/Top-P/最大长度/重复惩罚/恢复默认、WebGPU/WebAssembly/backend、tokens/向量/BGE/模型/上下文窗口/分词器等；Header 不显示后端徽章。
- 下载与容量显示 MB：确认页、下载进度、清除缓存说明、缓存状态徽章。
- 下载需用户点击：未缓存时确认页无勾选框，按钮“下载并开始聊天（约 175 MB）”，正文写明约多少 MB、会使用网络流量、移动网络下可能产生费用；不因旧确认记录/Cache 被清空而自动下载；完整缓存存在时打开直接进入对话，无权重/embed 请求；旧 `hd-confirm` 已移除。
- 文案区分“保存”与“缓存”；清除缓存保留聊天/记忆/设置但需重新下载；文案事实优先，不含赋能/无缝/极致/致力于/随时/随便聊聊等词与 em dash。

## 真实对话模拟层

- `conversation.ts`：意图分类 greeting/question/negative/positive/correction/identity_probe/farewell/request/share/other；状态存 `hd-convo-<key>`（topic/intent/turn/lastUser/lastAssistant/pendingThoughts 最多 5）；新对话清空。
- `fixedReplyFor()`：问候/道别/身份试探/纯 emoji 走本地轮换回复；身份试探自然带过不暴露 AI（“怎么突然这么问？”“怎么，看着不像吗？”）；纯 emoji 输入按映射返回独立纯 emoji。
- `buildReplyGuide()`：其他轮次按意图与用户原话生成靠近最后一条用户消息的指引（`context.ts` 的 `replyGuide` 隐藏轮次，计入预算）；问候/道别/身份试探不经模型；避免长篇远端提示影响小模型。
- `dialogue.ts`：`sanitizeAssistantReply()` 去模板标签、角色前缀、回复规则/提示词回声、AI 自我暴露句；`sanitizeProactiveReply()` 额外丢弃含提示词/规则/预测/用户/对方/内部/思考/模型/助手/AI/新角度/问号等元信息句子及括号舞台说明；纯 emoji 在清洗后允许；空结果不显示。
- 主动生成：`buildProactiveGuide()` 作为隐藏规则、`proactiveCue()` 作为最后隐藏提示；生成中不写 `streaming`，只在清洗后追加/通知；`isDuplicateThought()` 去重最近 8 条；结果记入 `pendingThoughts`；`ensureQuestion()` 用 4 个轮换短追问兜底；空/噪声结果跳过并仍按频率等待。

## 首次使用引导

- 模型就绪后首次进入（`!hasSeenOnboarding()`）显示 `OnboardingDialog`：主动对话开关默认开、频率默认中（高/中/低）、通知开关默认开（权限 unsupported/denied 时禁用并说明）；弹窗打开期间 `scheduleProactive` 不调度。
- “保存并开始聊天”：写 `hd-onboard-<key>=1`，应用 proactive/frequency，若通知开启则在该点击中 `requestNotificationPermission()` 并写 `hd-notify-<key>`，关闭弹窗后重新调度主动对话。“暂不开启”：写 `hd-onboard-<key>=1`，保持/关闭 proactive，不请求通知。两种选择之后均不再自动弹出；设置中随时可改。
- 通知限制：授权后仅在页面打开且 `document.hidden` 时本地通知；关闭页面不推送。

## 身份设定

- 设置“它的身份”（最多 120 字）与“怎么称呼你”（最多 40 字），存 `hd-identity-<lang>` / `hd-user-<lang>`；隐藏身份轮次进入所有上下文，不写聊天记录；称呼用于问候轮换。
- 对话不主动体现 AI/程序/助手身份；被问到时本地固定回复自然带过。

## 表情与表情包

- 主模型词表没有 emoji token；`expression.ts` 按关键词追加 inline emoji；用户要表情包时追加独立大号 emoji（44–48px）；纯 emoji 回复允许（用户纯 emoji 触发映射，清洗不丢弃纯 emoji）；`buildContext` 过滤助手纯 emoji 消息避免污染提示；`decorateReply` 不给已有 emoji 的回复重复加 emoji。

## 合规文案与许可

- 应用内 `InfoDialog` 覆盖 GDPR/UK GDPR/瑞士 FADP/CCPA-CPRA/LGPD/PIPL 权利/依据/接收方/跨境/保留删除/未成年人/自动化决策/通知限制/无服务端收集；不虚构 DPO/代表。
- 下载与隐私政策说明点击后才下载、流量/移动费用、本地对话状态与缓存存储、静态托管日志、语音可能联网、无 Cookie/广告/统计。
- 根目录 PRIVACY/TERMS/LICENSES/LICENSE；应用 MIT，Haidass 模型 Apache-2.0，BGE MIT。

## 验证

- agent-browser：未缓存确认页无勾选框、流量提示、0 模型请求；旧确认记录+清空缓存仍停留确认页；下载后刷新直接进入、0 权重/embed 下载；对话测试（你好/累/绿灯早到/换工作/你是AI吗/拜拜）输出自然且不暴露 AI；主动消息两周期不同且无提示词/内部思考泄漏；纯 emoji “😊” 回复独立纯 emoji；首次引导保存/跳过/刷新不再弹出逻辑与存储值验证通过；通知 stub、身份、法律弹窗、离线刷新正常。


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

- time: 2026-12-29T14:26:37
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [local-chat-product-experience]
