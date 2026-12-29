---
id: local-chat-product-experience
title: "本地聊天产品体验：品牌、身份、主动预判、表情与合规"
category: decision
status: active
tags: [ui, brand, proactive, notifications, identity, legal, i18n]
created: "2026-12-29T13:45:11"
updated: "2026-12-30T00:17:57"
---

<!-- compiled_truth -->
## 品牌与界面语言

- 中文 **闲聊**、英文 **Small Talk**；语言只影响界面文案与模型回复语言倾向，输入任何语言都可以。
- 界面隐藏技术参数与内部名词；下载/容量显示 MB；聊天/记忆/设置叫“保存”，下载内容叫“缓存”。
- 下载需用户点击：未缓存确认页无勾选框，按钮“下载并开始聊天（约 175 MB）”，提示流量/移动费用；`hd-confirm` 不触发下载；完整缓存直接进入对话且 0 权重/embed 下载。
- 输入框 placeholder 为“说点什么…” / “Say something…”。
- 开始聊天欢迎页不再显示示例话题按钮或“点击示例”提示；只保留简短隐私说明。
- 已设置 AI 名称后，消息列表与生成中气泡的助手标签显示该名称（`onIdentityChange` 同步），仅未命名时回退“助手/Assistant”。

## 首次使用引导（AI 命名）

- 模型就绪且 `!hasSeenOnboarding()` 时显示 `OnboardingDialog`。
- 命名：输入框默认首预设名（zh 小满 / en Mia）、6 个预设按钮（zh 小满/阿澄/阿禾/初一/知夏/小野，en Mia/Noah/Ivy/Leo/Nova/Eli）、可编辑，“随机”随机选不同预设；保存写 `hd-identity-<lang>`。
- 主动对话默认开、频率中、通知默认开（unsupported/denied 禁用并说明）；引导打开期间暂停主动调度。
- “保存并开始聊天”：`hd-onboard-<key>=1`、保存名字与偏好、点击时请求通知权限并写 `hd-notify-<key>`；“暂不开启”写 `hd-onboard-<key>=1` 但不改名字/不请求通知，之后不再弹出。
- 通知只在页面打开且 `document.hidden` 时本地显示。

## 真实对话、内心活动与调试开关

- 无固定回复映射、无关键词 emoji 映射、无预设表情包/追问/兜底短句；回复全部由本地模型生成。
- 提示词用模型原生 `system` + `user`/`assistant` 轮次；身份与检索记忆合并进一条 system 消息；不插入伪造“好的”确认轮或发言指引轮。
- 本地模型不省 token：默认 `maxNew` 512（上限 1024），上下文 2048，记忆预算 25%/上限 480；system 风格：“你是对方的朋友，用自然口语聊天。接住对方说的细节，说说你的感受或联想，再多聊几句。”
- **真实内心活动（与可见对话隔离）**：每轮先用 `buildInnerSystem()` 生成私密第一人称内心反应，最多 120 tokens，存 `hd-convo-<key>` 的 `innerThought` / `innerThoughts`（≤5）。**默认完全隐藏：不显示、不写聊天记录/记忆、不注入普通回复/通知**；可见回复用干净的 `buildReplySystem()` 生成。例外：后台持续思考产生的 `backgroundThought` 仅用于主动对话判断与主动消息生成，不直接展示给用户，消费后清空。`INNER_LEAK_RE` 过滤“内心想法/思考过程/提示词/上下文”等泄漏句。
- **后台持续思考**：开启主动对话时，空闲/输入中周期用 fast Worker 预测用户下一句、预生成短回复（命中时复用）并生成私密持续内心活动；数据存本地对话状态。对话、主动对话、打断、下载结束后恢复调度；失败指数退避（上限 60 秒），不再连续两次失败永久停止；用户活动在空闲时也会重新调度。
- **主动对话由 Jev 判断**：静默达到频率后，先由本地 Jev 语义判断器 `decideProactive(backgroundThought, 最近聊天)` 决定 speak/wait；wait、无念头或判断不可用则保持安静并继续后台思考。不预设对话场景或固定方向；通过后仅用该念头 + 中性 cue 生成自然消息，消费后清空。设置说明已更新为“持续后台思考并根据想法判断是否适合主动开口”。
- **已说出去的话不删除，只能接着说**：用户消息展示后不回滚；打断保留当前用户消息与已显示的部分回复；出错保留当前消息与已显示片段，不恢复输入框；快答被采纳后保留，完整回答（若不同）作为后续追加；计算模型未缓存时保留已发送用户消息，确认下载后用 `send(text, true)` 续跑不重复添加用户消息。
- **调试开关**：`Settings.debugShowInner`（默认 false，持久化 `hd-settings-<key>`，设置“调试”区开关，zh “在时间线显示内心活动”，en “Show inner activity in timeline”）。打开后：ChatArea 在每条助手消息前按 `hd-inner-<key>` 映射（消息 id→内心活动，≤100 条）显示虚线“内心活动 · 调试”注记；生成时阶段1把内心活动逐 token 实时显示为独立注记，阶段2在下方再流式显示回复；关闭后隐藏所有内心注记。仍不进入聊天记录/提示词/通知/语音。
- `dialogue.ts` 清洗：`AI_SELF_RE` 过滤 AI 自我暴露；“`REPLY_ECHO_RE`”过滤提示词回声；`INNER_LEAK_RE` 过滤内心想法/上下文泄漏；空结果不显示、无兜底模板。
- 纯 emoji：清洗保留 emoji；不按关键词映射；助手纯 emoji 保留上下文；ChatArea 44–48px 显示。

## 合规

- 设置“它的身份”（≤120 字，引导写名字）与“怎么称呼你”（≤40 字），存 `hd-identity-<lang>` / `hd-user-<lang>`，不写聊天记录。
- `InfoDialog` 覆盖 GDPR/UK GDPR/瑞士 FADP/CCPA-CPRA/LGPD/PIPL、权利、依据、接收方/跨境、保留删除、未成年人、自动化决策、通知限制、无服务端收集；隐私政策本地存储说明含内心想法/待说想法与调试时间线映射。
- 根目录 PRIVACY/TERMS/LICENSES/LICENSE；应用 MIT，Haidass Apache-2.0，BGE MIT。

## 验证

- 浏览器实测：欢迎页无示例按钮与提示；命名“小满”后消息标签显示“小满”而非“助手”；中断长回复后用户消息与部分回复“杭州历史源头可追溯到”保留，并继续处理下一条；快答与后续完整回答分别保留；对话结束后 `backgroundThought` 持续更新；高频率下 Jev 判断后主动消息在 34 秒左右发出；此前确认页/缓存/引导/调试/下载验证保持。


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

- time: 2026-12-29T14:51:56
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [local-chat-product-experience]

- time: 2026-12-29T14:55:42
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [local-chat-product-experience]

- time: 2026-12-29T14:59:07
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [local-chat-product-experience]

- time: 2026-12-29T16:00:54
  kind: decision
  summary: "文案原则：界面不暴露模型名、沙箱、Lua、WASM、IndexedDB、向量等技术细节与内部运行状态（统一‘正在思考’）；仅消耗流量的下载提示大小与流量；页面不上传用户数据，不做隐私授权弹窗；模型/组件许可声明只放在许可证说明；计算模型生成代码/沙箱细节只写入 README/PRIVACY/LICENSES 等文档。"
  source: README.md
  affects: [local-chat-product-experience]

- time: 2026-12-29T20:11:48
  kind: decision
  summary: "后台持续活动：开启后台预判时，空闲/输入中周期用 fast Worker 预测用户下一句、预生成短回复并在下一轮命中时复用，同时生成私密持续内心活动；数据存本地对话状态，不进入可见聊天/提示词"
  source: "frontend/src/store/useChatStore.ts, frontend/src/lib/conversation.ts"
  affects: [local-chat-product-experience]

- time: 2026-12-29T23:14:13
  kind: decision
  summary: "已下载模型/内容过期时显示非阻塞更新提示：设置区显示“需要更新”与更新按钮，主界面显示可关闭的提示横幅，不弹窗、不阻断对话；旧缓存保留到用户更新或删除，更新成功后替换清理。慢模型旧版缓存按 legacy 规格识别，其他可选内容通过版本标记识别。"
  source: "chat+code"
  affects: [local-chat-product-experience]

- time: 2026-12-29T23:23:25
  kind: decision
  summary: "快答可见时，后续慢模型/完整候选只在生成并裁决完整后一次性替换显示；生成期间不再逐 token 覆盖快答或朗读草稿。快速回答保持可见直到完整答案被采纳，实测慢模型约 33 秒生成期间页面始终显示快答，完成后才替换。"
  source: "chat+code"
  affects: [local-chat-product-experience]

- time: 2026-12-29T23:33:31
  kind: decision
  summary: "模型下载/更新属于阻塞操作：执行期间暂停主动对话、后台活动与发送，若正在生成则先中止；完成后恢复。语音模型在点击麦克风使用时、图片模型在发送图片使用时弹出应用内下载确认（展示按 spec 计算的体积），下载期间阻塞对话并显示进度条；取消则恢复对话。原 window.confirm 语音下载提示移除。"
  source: "chat+code"
  affects: [local-chat-product-experience]

- time: 2026-12-29T23:34:53
  kind: decision
  summary: "下载/更新期间静默暂停对话，不显示“对话已暂停”或“正在更新内容”文案，仅通过禁用发送与暂停后台活动体现，符合最小惊讶原则；语音/图片下载确认说明也去掉暂停提示，仅显示内容用途、体积与流量提示。"
  source: "chat+code"
  affects: [local-chat-product-experience]

- time: 2026-12-29T23:39:58
  kind: decision
  summary: "不做后台自动更新：启动时只检查已缓存的主模型权重版本与 embedding 文件是否完整，若过期则停在更新门槛页，由用户点击更新后才下载，不在后台静默下载新版本；可选模型更新也仅在用户主动点击/确认下载时发生。"
  source: "chat+code"
  affects: [local-chat-product-experience]

- time: 2026-12-29T23:54:54
  kind: decision
  summary: "图片识别模型下载提示改到添加图片时触发（不再在发送时触发），下载确认后不自动发送、保留附件；取消后附件保留并可照常发送。语音识别仍在点击麦克风开启语音输入时提示下载。"
  source: "chat+code"
  affects: [local-chat-product-experience]

- time: 2026-12-30T00:17:23
  kind: reversal
  summary: "已说出去的内容不删除、只追加/接着说：打断保留当前用户消息与已显示的回复片段；被采纳的快答保留，完整回答作为后续追加；出错保留当前消息与已显示片段，不回滚删除；计算模型下载确认期间保留已发送用户消息，下载后继续生成。"
  source: frontend/src/store/useChatStore.ts
  affects: [local-chat-product-experience]

- time: 2026-12-30T00:17:23
  kind: decision
  summary: "先由本地 Jev 语义判断器根据后台持续思考的 backgroundThought 判断是否适合主动开口；不适合或判断不可用则保持安静并继续后台思考。不预设对话场景或固定方向，主动消息仅基于当前念头自然生成，消耗后清空。"
  source: "frontend/src/lib/decision.ts, frontend/src/store/useChatStore.ts"
  affects: [local-chat-product-experience]

- time: 2026-12-30T00:17:23
  kind: decision
  summary: "对话、主动对话、打断与下载结束后恢复后台持续思考；失败改为指数退避（上限 60 秒）而不是永久停止；用户活动也会在空闲时重新调度。"
  source: frontend/src/store/useChatStore.ts
  affects: [local-chat-product-experience]

- time: 2026-12-30T00:17:23
  kind: decision
  summary: "移除开始界面的示例话题按钮与示例提示；已设置 AI 名称后，消息列表与生成中气泡的助手标签显示该名称，未命名才显示“助手/Assistant”。"
  source: "frontend/src/components/ChatArea.tsx, frontend/src/lib/identity.ts, frontend/src/lib/i18n.ts"
  affects: [local-chat-product-experience]

- time: 2026-12-30T00:17:57
  kind: decision
  summary: "补充已显示内容不删除、AI 名称标签、后台持续思考恢复与 Jev 主动开口判断"
  source: "frontend/src/store/useChatStore.ts, frontend/src/lib/decision.ts, frontend/src/components/ChatArea.tsx"
  affects: [local-chat-product-experience]
