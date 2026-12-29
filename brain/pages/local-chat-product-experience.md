---
id: local-chat-product-experience
title: "本地聊天产品体验：品牌、身份、主动预判、表情与合规"
category: decision
status: active
tags: [ui, brand, proactive, notifications, identity, legal, i18n]
created: "2026-12-29T13:45:11"
updated: "2026-12-29T14:02:05"
---

<!-- compiled_truth -->
## 品牌与界面语言

- 产品名：中文 **闲聊**，英文 **Small Talk**；`i18n.ts` 的 `appName/docTitle/notifyTitle`、`index.html`、`manifest.webmanifest` 同步；标题在运行时按语言设定。
- 界面不显示技术参数和内部名词：设置不出现 Temperature/Top-P/最大长度/重复惩罚/恢复默认、WebGPU/WebAssembly/backend、tokens/向量/BGE/模型/上下文窗口/分词器等；Header 不显示后端徽章。
- 下载与容量仍显示 MB（用于告知用户流量与存储消耗）：确认页、下载进度、清除缓存说明、缓存状态徽章。
- 下载需要用户主动点击：确认页无勾选框，按钮文案“下载并开始聊天（约 175 MB）”；正文写明下载会使用网络流量、移动网络下可能产生费用；每次打开先停在确认页，不自动下载（旧 `hd-confirm` 不再读取），缓存完整时显示“开始聊天”且不下载模型。
- 文案区分“保存”（聊天、记忆、设置）与“缓存”（下载内容）；清除缓存保留聊天/记忆/设置但需重新下载。
- 文案原则：提供事实，不用形容词/套话；不出现赋能、无缝、极致、致力于、随时、随便聊聊等；避免 em dash；反例约束与多版本选择由用户主导。

## 身份设定

- 设置“身份”区：`它的身份`（AI 名字/性格/角色，最多 120 字符）与 `怎么称呼你`（最多 40 字符），存 `hd-identity-<lang>` / `hd-user-<lang>`；留空默认。
- `identity.ts` 的 `buildIdentityBlock` 生成隐藏指令轮次，`context.ts` 的 `identityTemplate` 以独立 user/assistant 轮次在所有对话与主动消息前注入；预算计算计入身份成本；不写入聊天记录。

## 后台主动对话、预判与通知

- 设置区为 **开关 + 频率（高 30 秒 / 中 2 分钟 / 低 10 分钟）**；关闭开关清除定时器，频率仍可选。存 `hd-proactive-<lang>`、`hd-proactive-freq-<lang>`、`hd-notify-<key>`。
- 页面打开（含后台标签页）且静默达到频率后运行主动生成；`proactivePrompt()` 指示模型根据上下文与之前主动内容，换新角度预测用户下一句并接话/提问；用户未输入时每个周期继续积累新的主动想法（消息留在上下文），用户发消息重置计时（`noteUserActivity`）；隐藏提示不保存；`isDuplicateThought()` 规范化比较最近 8 条，重复内容跳过保存并继续计时。
- `ensureQuestion()` 保证主动消息带问号；`decorateReply` 为主动消息加 emoji。
- 浏览器通知需授权；仅 `document.hidden` 且已授权时用 `new Notification`（失败回退 SW `showNotification`）。限制：纯静态站无服务端推送，页面关闭后不能主动生成或通知。

## 表情与表情包

- 主模型词表没有 emoji token（`tokenizer.json` 无 Extended_Pictographic 单 token），不能依赖模型自己输出。
- `expression.ts`：`decorateReply` 根据用户/回复关键词给普通回复追加 inline emoji；用户要求“表情包/emoji”时追加一条独立的大号 emoji 助手消息（`isEmojiOnly` 检测，ChatArea 以 44–48px 渲染）；`stickerPromptHint` 防止模型回答“发不了”；`wantsSticker` 识别请求。
- 助手纯 emoji 消息保存在 `hd-messages-<key>`，但 `buildContext` 过滤掉助手 emoji-only 消息，避免污染模型上下文/记忆。

## 合规文案与许可

- 应用内 `InfoDialog`（确认页与设置均可打开）提供隐私政策、使用声明、许可证说明：覆盖 GDPR/UK GDPR/瑞士 FADP/加州 CCPA-CPRA/巴西 LGPD/中国 PIPL 的权利、法律依据、接收方/跨境、保留删除、未成年人、自动化决策、通知限制、无服务端收集等；不虚构 DPO/代表。
- 隐私政策披露：模型文件只在用户点击“下载并开始聊天”后下载，会使用网络流量、移动网络下可能产生费用；静态托管下载会收到常规网络日志；部分浏览器语音识别可能联网；本地数据删除方式；无 Cookie/广告/统计。
- 使用声明包含按现状提供、不可排除的消费者权利、生成内容仅供参考、第三方许可、争议与强制性法律；不指定单一管辖法。
- 仓库根 `PRIVACY.md`、`TERMS.md`、`LICENSES.md`、`LICENSE`（应用代码 MIT）；模型许可：Haidass Chat 2.0 146M（DALabCommunity）Apache-2.0，BGE small zh/en MIT；其他组件见 LICENSES。

## 验证

- agent-browser：中文“闲聊”/英文“Small Talk”；设置无技术参数/后端词；MB 显示；隐私/声明/许可三弹窗内容含 GDPR/CCPA/PIPL/模型许可；身份设定被回复引用（小满/小明）；主动开关默认关闭、选中高后约 36 秒产生带问号与 😊 的预判消息，未回复时下个周期产生不同主动想法，重复内容被 `isDuplicateThought` 跳过；关闭开关再等 34 秒不再新增；stub Notification + 后台触发通知标题“闲聊”；“给我发个表情包”产生文字 + 48px 大号 😭，“今天好开心”回复末尾带 😂；下载确认页无勾选框、点击前 0 个模型请求、流量提示、旧确认记录无效、缓存命中显示“开始聊天”且不下载。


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
