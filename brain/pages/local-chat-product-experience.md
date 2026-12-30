---
id: local-chat-product-experience
title: "本地聊天产品体验：品牌、身份、主动预判、表情与合规"
category: decision
status: active
tags: [ui, brand, proactive, notifications, identity, legal, i18n]
created: "2026-12-29T13:45:11"
updated: "2026-12-30T16:09:56"
---

<!-- compiled_truth -->
## 品牌与界面语言

- 中文 **闲聊**、英文 **Small Talk**；语言只影响界面文案与模型回复语言倾向，输入任何语言都可以。
- 界面隐藏技术参数与内部名词；下载/容量显示 MB；聊天/记忆/设置叫“保存”，下载内容叫“缓存”。
- 下载需用户点击：未缓存确认页无勾选框，按钮“下载并开始聊天（约 254 MB）”，提示流量/移动费用；`hd-confirm` 不触发下载；完整缓存直接进入对话且 0 权重/embed 下载（设置缓存说明按配置动态计算 254/262 MB）。
- 输入框 placeholder 为“说点什么…” / “Say something…”。
- 开始聊天欢迎页不再显示示例话题按钮或“点击示例”提示；只保留简短隐私说明。
- 已设置 AI 名称后，消息列表与生成中气泡的助手标签显示该名称（`onIdentityChange` 同步），仅未命名时回退“助手/Assistant”。

## 首次使用引导（AI 命名）

- 模型就绪且 `!hasSeenOnboarding()` 时显示 `OnboardingDialog`。
- 命名：输入框默认首预设名（zh 小满 / en Mia）、6 个预设按钮（zh 小满/阿澄/阿禾/初一/知夏/小野，en Mia/Noah/Ivy/Leo/Nova/Eli）、可编辑，“随机”随机选不同预设；保存写 `hd-identity-<lang>`。
- 主动对话默认开、频率中、通知默认开（unsupported/denied 禁用并说明）；引导打开期间暂停主动调度。
- “保存并开始聊天”：`hd-onboard-<key>=1`、保存名字与偏好、点击时请求通知权限并写 `hd-notify-<key>`；“稍后设置”写 `hd-onboard-<key>=1` 并**保留已输入/选中的名字**，不改主动对话/通知偏好、不请求通知，之后不再弹出。
- 通知只在页面打开且 `document.hidden` 时本地显示。

## 真实对话、内心活动与调试开关

- 无固定回复映射、无关键词 emoji 映射、无预设表情包/追问/兜底短句；回复全部由本地模型生成。
- 提示词用模型原生 `system` + `user`/`assistant` 轮次；身份与检索记忆合并进一条 system 消息；不插入伪造“好的”确认轮或发言指引轮。
- 本地模型不省 token：默认 `maxNew` 512（上限 1024），上下文 2048，记忆预算 25%/上限 480；system 风格：“你是对方的朋友，用自然口语聊天。接住对方说的细节，说说你的感受或联想，再多聊几句。”
- **真实内心活动（与可见对话隔离）**：每轮先用 `buildInnerSystem()` 生成私密第一人称内心反应，最多 120 tokens，存 `hd-convo-<key>` 的 `innerThought` / `innerThoughts`（≤5）。**默认完全隐藏：不显示、不写聊天记录/记忆、不注入普通回复/通知**；可见回复用干净的 `buildReplySystem()` 生成。例外：后台持续思考产生的 `backgroundThought` 是候选主动消息（不是内心独白），只交给 Jev 判断是否发送，不直接展示；消费或否决后清空。`INNER_LEAK_RE` 过滤“内心想法/思考过程/提示词/上下文”等泄漏句。
- **后台持续思考（能量层级控制）**：开启主动对话时，不再使用固定频率/间隔的重试定时器；`frontend/src/lib/energy.ts` 维护 0–100 的思维能量，按频率档位（高/中/低）定义目标能量与松弛时间常数，空闲时能量向目标积累，用户输入补充少量能量，新用户消息重置到思考阈值上方，每次后台思考消耗能量，主动判断与开口继续消耗能量；下一次唤醒由“当前能量到达思考阈值或主动阈值所需的时间”推导（无固定轮询间隔），后台循环生成预测/摘要/候选主动想法，候选经提示词约束与 `sanitizeProactiveReply` 清洗。对话、主动对话、打断、下载结束后按能量重新调度；失败有上限退避，不永久停止。设置“主动节奏”只改变能量动力学与阈值，设置页显示当前思维能量。
- **主动对话由 Jev 判断候选**：存在后台候选想法且能量达到所属档位的主动阈值后，本地 Jev 语义判断器 `decideProactive(backgroundThought, 最近聊天)` 判断该候选话术此刻是否适合发送；wait、无候选或判断不可用则保持安静并清空候选。能量不足时只等待能量到达阈值，不轮询、不固定倒计时；`speak` 后直接发送清洗后的候选原文（仅做去重与安全检查）。设置说明为“能量层级控制思考与主动开口节奏”。
- **已说出去的话不删除，只能接着说**：用户消息展示后不回滚；打断保留当前用户消息与已显示的部分回复；出错保留当前消息与已显示片段，不恢复输入框。快答被采纳后就是该轮助手回复前缀，完整回答必须从该前缀继续（历史含 assistant 快答 + 内部续写 cue），流式显示始终为“快答 + 新增内容”，最终合并为**一条**助手消息，不追加第二条重复回复；若快答续写未通过裁决也不再重生成覆盖；快答一旦显示就保留，完整回答若不以前缀开头则追加为第二条消息，不再删除快答；快答存在时不再显示“正在思考”。纠正/补充只能追加；计算模型未缓存时保留已发送用户消息，确认下载后用 `send(text, true)` 续跑不重复添加用户消息。
- **调试开关与思维链时间线**：`Settings.debugShowInner`（默认 false，持久化 `hd-settings-<key>`，设置“调试”区开关）。打开后桌面右侧/移动端聊天下方显示独立时间线：`hd-debug-trace-<key>` 保存每个助手消息的 JEV 回合/快答/完整/修订/更正裁决与回答校验、私有思维链，全量保留不截断；新对话保留历史 trace 与旧 innerMap，侧栏按消息顺序合并 orphan trace，不依赖当前消息列表。时间线用分类型节点/连线/计数徽标/元数据条展示，待思考与 pending 裁决带脉冲状态；关闭后隐藏注记。内容不进入聊天记录/提示词/通知/语音。
- `dialogue.ts` 清洗：`AI_SELF_RE` 过滤 AI 自我暴露；“`REPLY_ECHO_RE`”过滤提示词回声；`INNER_LEAK_RE` 过滤内心想法/上下文泄漏；空结果不显示、无兜底模板。
- 纯 emoji：清洗保留 emoji；不按关键词映射；助手纯 emoji 保留上下文；ChatArea 44–48px 显示。
- UI 交互约束：聊天区只在用户位于底部时跟随新内容；用户上翻历史时不被流式输出拉回，并显示“回到最新/跳转”按钮。下载/删除缓存有独立进度条与确认，删除失败使用独立文案；模型内容更新横幅的关闭状态按过期集合签名持久化，刷新不重置；“去更新”打开设置并定位首个过期项。引导“稍后设置”保存名字。错误面板不显示技术错误详情；语音识别缓存可在设置里查看/下载/删除；故事模型下载用确认对话框而非 `window.confirm`。

## 合规

- 设置“它的身份”（≤120 字，引导写名字）与“怎么称呼你”（≤40 字），存 `hd-identity-<lang>` / `hd-user-<lang>`，不写聊天记录。
- `InfoDialog` 覆盖 GDPR/UK GDPR/瑞士 FADP/CCPA-CPRA/LGPD/PIPL、权利、依据、接收方/跨境、保留删除、未成年人、自动化决策、通知限制、无服务端收集；隐私政策本地存储说明含内心想法/待说想法与调试时间线映射。
- 根目录 PRIVACY/TERMS/LICENSES/LICENSE；应用 MIT，Haidass Apache-2.0，BGE MIT。

## 验证

- 浏览器实测：欢迎页无示例按钮与提示；命名“小满”后消息标签显示“小满”而非“助手”；中断长回复后用户消息与部分回复“杭州历史源头可追溯到”保留，并继续处理下一条；快答“嗯，不急”命中后最终仅一条 assistant 消息且以该快答为前缀继续（无重复旧片段）；高频率下后台候选经 Jev 放行后直接发送，不再二次生成；同上下文空闲期间 `hd-convo` 指纹稳定，不每 3 秒重复推理；长对话上翻后流式生成不改变滚动位置并出现“回到最新”，点击后回到底部；引导“稍后设置”保存输入名字；设置中显示“语音”“小型计算模型（可选）”等新分区；此前确认页/缓存/引导/调试/下载验证保持。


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

- time: 2026-12-30T00:35:42
  kind: decision
  summary: "快答续写合并为单条回复；主动对话改为后台候选话术+Jev放行直发；后台思考按上下文签名去重并空闲降频"
  source: "2026-12-30 第一性原理状态机收敛"
  affects: [local-chat-product-experience]

- time: 2026-12-30T00:35:42
  kind: decision
  summary: "状态机收敛：快答作为助手回复前缀，完整回答只续写并合并为一条消息；后台持续思考直接生成候选主动话术并清洗，Jev 基于具体候选判断是否发送，通过后直接发送不二次生成；上下文签名未变时跳过重复推理，空闲 15 秒检查。浏览器验证单条消息续写、候选直发与空闲稳定。"
  source: frontend/src/store/useChatStore.ts
  affects: [local-chat-product-experience]

- time: 2026-12-30T07:35:20
  kind: decision
  summary: "新增UI交互约束：滚动不抢位置、缓存确认删除/进度、语音设置区、更新横幅持久关闭、引导保留名字"
  source: "2026-12-30 UI/交互评审修复"
  affects: [local-chat-product-experience]

- time: 2026-12-30T07:35:20
  kind: decision
  summary: "修复UI/交互评审项：ChatArea底部跟随与回到底部按钮；LoadingPanel仅在下载时提示缓存；ErrorPanel不再展示原始错误详情；引导稍后设置保存名字；DownloadPromptDialog焦点陷阱/初始焦点/描述关联；模型分区删除确认、删除文案、进度条、过期定位；更新横幅按过期签名持久关闭；语音分区含缓存管理与朗读开关；故事模型确认改为对话框。"
  source: frontend/src/components
  affects: [local-chat-product-experience]

- time: 2026-12-30T07:59:18
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: "2026-12-30 BGE base 升级"
  affects: [local-chat-product-experience]

- time: 2026-12-30T07:59:18
  kind: decision
  summary: "同步模型大小与缓存说明按配置动态计算（中文 254 MB / 英文 262 MB）"
  source: "2026-12-30 BGE base 升级"
  affects: [local-chat-product-experience]

- time: 2026-12-30T13:00:48
  kind: reversal
  summary: "用户报“你是谁”回复被改写两次后删除、有快答后仍显示正在思考：已从正常回复清理移除 AI_SELF_RE（保留主动消息过滤），快答一旦显示即保留且跳过重复重写，快答存在时不再显示正在思考；本地/外部模型 prompt 改为按模型档案外置。对应 Rust agent-runtime crate 已拆分。"
  source: "frontend/src/lib/dialogue.ts, frontend/src/store/useChatStore.ts, agent-runtime/, frontend/config/models/"
  affects: [local-chat-product-experience]

- time: 2026-12-30T13:04:22
  kind: decision
  summary: "同步身份回复保留、快答不删除/不显示思考、外部模型 prompt 配置"
  source: "frontend/src/lib/dialogue.ts, frontend/src/store/useChatStore.ts, agent-runtime/, frontend/config/models/"
  affects: [local-chat-product-experience]

- time: 2026-12-30T14:43:49
  kind: decision
  summary: "可视化思维链时间线并修正调试 trace 保留与顺序"
  source: "2026-12-30 思维链时间线与调试修复"
  affects: [local-chat-product-experience]

- time: 2026-12-30T14:43:49
  kind: decision
  summary: "调试思维链改为独立分类型时间线：全量持久化、新对话保留、按消息顺序合并 tmp trace，节点/连线/计数/元数据可视化"
  source: "2026-12-30 思维链可视化"
  affects: [local-chat-product-experience, frontend-webgpu-duplex]

- time: 2026-12-30T14:55:07
  kind: decision
  summary: replace fixed background/proactive timers with energy-level scheduler
  source: "2026-12-30 后台思考能量层级控制"
  affects: [local-chat-product-experience]

- time: 2026-12-30T14:55:07
  kind: reversal
  summary: "反转旧结论：后台持续思考与主动开口不再使用 15 秒/30 秒/2 分钟/10 分钟固定定时器，改为思维能量层级驱动的动态唤醒（能量积累/消耗/阈值+JEV 判断）"
  source: "2026-12-30 后台思考能量层级控制"
  affects: [local-chat-product-experience, frontend-webgpu-duplex]

- time: 2026-12-30T16:09:56
  kind: decision
  summary: "主动节奏新增实时档；缓存统计改为实测缓存字节；新对话与打断不阻塞"
  source: "SettingsDialog.tsx, OnboardingDialog.tsx, energy.ts, cache.ts, useChatStore.ts"
  affects: [local-chat-product-experience, frontend-webgpu-duplex, agent-runtime]
