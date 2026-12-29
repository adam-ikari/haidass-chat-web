---
id: local-chat-product-experience
title: "本地聊天产品体验：品牌、身份、主动预判、表情与合规"
category: decision
status: active
tags: [ui, brand, proactive, notifications, identity, legal, i18n]
created: "2026-12-29T13:45:11"
updated: "2026-12-29T14:34:56"
---

<!-- compiled_truth -->
## 品牌与界面语言

- 产品名：中文 **闲聊**，英文 **Small Talk**；`i18n.ts` 的 `appName/docTitle/notifyTitle`、`index.html`、`manifest.webmanifest` 同步；标题按语言设定。
- 界面隐藏技术参数与内部名词：设置不出现 Temperature/Top-P/最大长度/重复惩罚/恢复默认、WebGPU/WebAssembly/backend、tokens/向量/BGE/模型/上下文窗口/分词器等；Header 不显示后端徽章。
- 下载与容量显示 MB：确认页、下载进度、清除缓存说明、缓存状态徽章。
- 下载需用户点击：未缓存时确认页无勾选框，按钮“下载并开始聊天（约 175 MB）”，提示网络流量与移动费用；旧 `hd-confirm` 不触发下载；完整缓存存在时打开直接进入对话，0 权重/embed 下载。
- 文案区分“保存”与“缓存”；清除缓存保留聊天/记忆/设置但需重新下载；文案事实优先，不含赋能/无缝/极致/致力于/随时/随便聊聊等词与 em dash。

## 对话生成原则（无映射、无预设模板）

- **不使用固定回复映射、关键词 emoji 映射、预设表情包或预设追问/兜底短句**；所有用户回合都交给本地模型生成。
- `conversation.ts`：意图分类（greeting/question/negative/positive/correction/identity_probe/farewell/request/share/other）只用于选择隐藏的 `buildReplyGuide()` 回应指引，不产生回复文本；状态存 `hd-convo-<key>`（topic/intent/turn/lastUser/lastAssistant/pendingThoughts 最多 5）；新对话清空。
- `buildReplyGuide()` 引用用户原话，针对问候/道别/身份试探/纯 emoji/提问/负面情绪/分享顺利小事/纠正/请求给模型简短指引，经 `context.ts` 的 `replyGuide` 隐藏轮次插在最后一条用户消息之前并计入预算。
- `dialogue.ts`：`sanitizeAssistantReply()` 去模板标签、角色前缀、提示词/规则回声、括号舞台说明和 AI 自我暴露（含“我是个程序/不是真人”等）；清洗为空时返回空，不用预设短句兜底，store 不显示空回复。`sanitizeProactiveReply()` 额外丢弃提示词/规则/预测/内部思考/用户/对方/模型/助手/AI/新角度/问号等元信息句与舞台说明；纯 emoji 合法。
- 主动生成：`buildProactiveGuide()` 隐藏规则要求换个新方向、结尾问一个容易回答的问题；`proactiveCue()` 最后隐藏提示；生成中不写 `streaming`，清洗后追加/通知；`isDuplicateThought()` 去重最近 8 条；结果记入 `pendingThoughts`；不调用 `ensureQuestion()` 或预设追问。

## 身份设定

- 设置“它的身份”（最多 120 字）与“怎么称呼你”（最多 40 字），存 `hd-identity-<lang>` / `hd-user-<lang>`；隐藏身份轮次进入所有上下文，不写聊天记录；称呼用于问候轮换。
- 对话不主动体现 AI/程序/助手身份；身份试探由隐藏指引让模型按朋友语气自然反问，并由清洗过滤 AI 自称/程序自认。

## 首次使用引导

- 模型就绪后首次进入（`!hasSeenOnboarding()`）显示 `OnboardingDialog`：主动对话开关默认开、频率默认中（高/中/低）、通知开关默认开（unsupported/denied 时禁用并说明）；弹窗打开期间 `scheduleProactive` 不调度。
- “保存并开始聊天”：写 `hd-onboard-<key>=1`、应用 proactive/frequency、开启通知时在该点击中请求权限并写 `hd-notify-<key>`；“暂不开启”：写 `hd-onboard-<key>=1`，保持/关闭 proactive，不请求通知；之后不再自动弹出，设置里随时可改。
- 通知仅在页面打开且 `document.hidden` 时本地显示；关闭页面不推送。

## 表情与纯 emoji

- 不按关键词映射 emoji，不自动追加表情或表情包；用户要表情包时由模型自然回应。
- 纯 emoji 回复允许：清洗保留 emoji；用户发送“😊”时模型实测可生成独立“😊”；`ChatArea` 对纯 emoji 以 44–48px 渲染；助手纯 emoji 消息保留在模型上下文，不再过滤。

## 合规文案与许可

- 应用内 `InfoDialog` 覆盖 GDPR/UK GDPR/瑞士 FADP/CCPA-CPRA/LGPD/PIPL 权利/依据/接收方/跨境/保留删除/未成年人/自动化决策/通知限制/无服务端收集；不虚构 DPO/代表。
- 下载与隐私政策说明点击后才下载、流量/移动费用、本地对话状态与缓存存储、静态托管日志、语音可能联网、无 Cookie/广告/统计。
- 根目录 PRIVACY/TERMS/LICENSES/LICENSE；应用 MIT，Haidass 模型 Apache-2.0，BGE MIT。

## 验证

- agent-browser：未缓存确认页无勾选框/流量提示/0 模型请求；旧确认+清缓存仍停留确认页；下载后刷新直接进入、0 权重/embed 下载；无映射/无模板对话实测：`你好`→`嗯，挺自然的。`、`你是AI吗`→`不是。`、`😊`→`😊`、`拜拜`→`嗯，结束了。`；主动消息由模型生成且无提示词/内部思考泄漏；首次引导保存/跳过/刷新不再弹窗；纯 emoji 独立显示；设置无技术参数；移动端无溢出（既有验证）。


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

- time: 2026-12-29T14:34:56
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [local-chat-product-experience]
