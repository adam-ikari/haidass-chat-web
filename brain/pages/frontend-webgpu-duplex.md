---
id: frontend-webgpu-duplex
title: "React 前端、WebGPU 后端与双工对话模式"
category: decision
status: active
tags: [react, webgpu, zustand, duplex, persistence]
created: "2026-12-29T11:11:57"
updated: "2026-12-30T11:50:40"
---

<!-- compiled_truth -->
## 前端架构与界面

- React 19 + TS + Vite 8（base './'）+ Tailwind v4 + shadcn/ui + lucide-react；Zustand 5；WebGPU 优先、WASM SIMD 回退；输出 `web/`。
- 品牌中文“闲聊”/英文“Small Talk”；语言仅影响 UI 与回复倾向，不限制输入；placeholder “说点什么…” / “Say something…”。
- 组件 Header/ChatArea/Composer/ModelGate/LoadingPanel/ErrorPanel/SettingsDialog/InfoDialog/OnboardingDialog/ConfirmDialogs；Settings 含身份、主动对话、通知、记忆、调试、缓存、法律文案。
- 下载同意与缓存自动进入；首次引导含名字输入/预设/随机（`hd-identity-<lang>`）与主动/通知开关（`hd-onboard-<key>`）；`onboardOpen` 暂停主动调度。
- 移动端安全区、16px 输入、≥44px 触控、弹窗可滚动/吸底、深浅色跟随系统；内部 Settings 持久化（新增 `debugShowInner: boolean`，默认 false；`setSetting` 支持 boolean；`clampSettings` 保留布尔）。

## 提示词、内心活动与流式渲染

- `context.ts`：`ContextInput{systemBlock,identityBlock}`；检索记忆后合并为单条 `system`（风格+身份+记忆）；原生 `<|im_start|>role\ncontent<|im_end|>\n` 历史；无伪造确认/指引轮；系统成本计入预算；`maxNew` 默认 512（上限 1024），2048 上下文，记忆预算 25%/480；不过滤助手纯 emoji。
- `conversation.ts`：`buildChatSystem` 自然口语多聊几句；`buildInnerSystem` 私密第一人称内心反应；`observeInnerThought` 写 `hd-convo-<key>`；`buildReplySystem()` 只用干净风格提示（不注入内心想法）；`loadInnerActivityMap/saveInnerActivity` 管理 `hd-inner-<key>` 调试映射（≤100）；`resetConversationState` 同时清空两者。
- `useChatStore.send`：阶段1 生成私密内心想法（默认状态“正在思考…”，不写 `streaming`/消息/上下文；若 `debugShowInner` 为真则逐 token 写 `pendingInner` 并 `await tick()` 供时间线实时显示）；阶段2 用干净 system 构建上下文并**逐 token `set({streaming})` + 每 token `await tick()`** 渲染；最终清洗后保存，并为助手消息 id 记录内心映射（`innerMap` + `hd-inner-<key>`）。
- **调试时间线**：ChatArea 仅当 `settings.debugShowInner` 为真时渲染 `InnerActivityBubble`（`data-inner-activity="true"`，虚线框、label “内心活动 · 调试” / “Inner activity · debug”）：助手消息前显示其映射；阶段1 显示 pending inner（隐藏普通助手 pending 气泡避免重复）；阶段2 显示已定稿内心注记 + 普通流式助手气泡；关闭开关所有内心节点隐藏。内心活动始终不进入历史/上下文/记忆/通知/语音。
- **全双工**：生成期间打字不 bargeIn；发送才打断当前生成并排队新消息（保留非空部分）；语音 interim/final 仍立即 bargeIn；ChatArea pending 气泡显示思考与实时流。
- 主动生成：`buildProactiveSystem` + `proactiveCue`；生成中不写 `streaming`，逐 token yield，清洗后去重追加/通知；不把 maxNew 截成 64。

## 推理后端、记忆、PWA

- 151 MB int8 per-row；WebGPU WGSL / WASM SIMD128；采样屏蔽 36800/≥36802，64 token 重复惩罚，EOS(0)/`<|im_end|>`(36801)。
- 记忆 schema v2：BGE 本地向量，标签“你/对方”，以 system 内容注入；新对话清空记忆与对话状态；内心想法不进入记忆/上下文。
- 语音见 [[streaming-voice-duplex]]；PWA 见 [[pwa-offline-shell]]；部署见 [[github-pages-deploy]]。

## 验证

- agent-browser：确认页 0 请求/流量提示；缓存自动进入 0 权重下载；引导名字/随机/保存与 placeholder 验证；流式 DOM 文本从“那”逐步增长到 48 字；调试关闭 `[data-inner-activity]=0`，开启后旧+新内心活动显示（“绿”→“绿灯亮了…”流式增长）、重载仍显示 2 条、助手回复无内心/想法/思考/提示词/上下文；`innerMap` 2 条；截图/设置/移动端既有验证。


## Timeline

- time: 2026-12-29T11:11:57
  kind: decision
  summary: "Created this page: React 前端、WebGPU 后端与双工对话模式"
  source: "2026-12-29 前端迁移与双工对话"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T11:11:57
  kind: decision
  summary: "确定 React/shadcn/Tailwind/Zustand 前端、WebGPU+WASM 双后端、双工打断与持久化策略"
  source: "2026-12-29 前端迁移与双工对话"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T11:11:57
  kind: decision
  summary: "确定 React+shadcn+Tailwind+Zustand、WebGPU/WASM 双后端、双工打断与会话持久化"
  source: "2026-12-29 前端迁移与双工对话"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T11:32:18
  kind: decision
  summary: "设置入口与对话框统一命名为“设置”，描述涵盖生成参数与模型缓存管理"
  source: "2026-12-29 设置命名调整"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T11:32:18
  kind: decision
  summary: "设置入口命名调整"
  source: "2026-12-29 设置命名调整"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T11:58:21
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T12:26:37
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T13:45:32
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:02:05
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:20:56
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:26:37
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:34:56
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:51:56
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:55:42
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T14:59:07
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T16:00:54
  kind: decision
  summary: "新增本地 Jev 类语义路由（BGE 原型向量，无正则/关键词）、本地知识包（IndexedDB 正文+BGE 向量，隐藏参考注入）、故事大纲→流式正文、可选图片附件（IndexedDB）与按需小型计算模型：SmolLM2-135M-Instruct int8（约139MB，Apache-2.0）生成 Lua，wasmoon Lua 5.4 WASM 沙箱单次执行（无 os/io/debug/require/JS 桥，指令/输出/超时限制）；优先 WebGPU，失败回退 WASM；生成失败或本地求值器可解析时使用本地求值结果。浏览器实测：计算/故事/知识包/小模型下载与回退、图片上传；主模型对隐藏事实遵从有限。"
  source: README.md
  affects: [local-chat-product-experience, wasm-browser-engine]

- time: 2026-12-29T16:20:09
  kind: decision
  summary: "Jev 动态编排与裁决：decision.ts 新增 orchestration(quick_only|quick_then_full|full_direct)、answer(accept|revise|leak)、verify(correct|incorrect) 三组原型向量；快回答先生成≤36token候选并经 answer 裁决，通过才显示；quick_only 通过即结束，quick_then_full 后台并行跑计算/Lua沙箱/知识检索/图片观察，再生成完整回答替换并经 answer 裁决与一次重写；保存前 verify 判断正确性，错误时内部追加一轮对话生成修正消息。数值事实用确定性数字一致性兜底。"
  source: README.md
  affects: [local-chat-product-experience]

- time: 2026-12-29T16:30:40
  kind: decision
  summary: "去 AI 味与上下文连续性修复：buildChatSystem 移除会被小模型回声的“你是对方的朋友”，改为口语短句/只回应最后消息/记住已聊内容/客服套话清单与编造禁止；sanitizeAssistantReply 过滤元历史句子(刚才那版/没看到之前/记混等)与客服套话；Jev answer 原型补充这些失败样例并触发重写；空候选也重写。不引入固定回答表，仍由模型生成。"
  source: README.md
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T16:45:45
  kind: note
  summary: "设置里的可选下载说明只写用户收益、下载大小和可删除缓存，不提模型名、专家模型、路由、计算/故事/看图如何分配等技术细节。"
  source: frontend/src/lib/i18n.ts
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T16:51:02
  kind: note
  summary: "交互原则：对话是全双工，不是一问一答。用户可在生成/朗读/故事分段流式回复期间继续输入或说话；新输入触发打断并立即排队处理，Jev 对最新用户话语重新路由，后台专家任务可被新回合取代。故事可分段多次流式输出，每段之间也可被用户插入打断。"
  source: frontend/src/store/useChatStore.ts
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T17:14:26
  kind: decision
  summary: "语音输入改为本地 Whisper-Tiny q8 ONNX 流式识别（Transformers.js WASM，约 43.6MB，按需确认下载并缓存）；不再依赖浏览器 SpeechRecognition API；16k 采集、AEC、RMS VAD、900ms interim、750ms 静音提交；朗读时过滤回声并支持真实语音打断；提示容量由模型文件汇总动态计算。"
  source: "2026-12-29 本地语音模型"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T17:14:26
  kind: decision
  summary: "新增可选慢速聊天模型 Qwen2.5-0.5B-Instruct q4f16（约 490MB，WebGPU 优先/WASM 回退，仅非故事场景，带记忆与知识 grounding）；故事采用独立 TinyStoriesAdv_92M 中文小模型（本地 int8 ONNX 约 96MB，按需确认并缓存），Jev 新增 story_serial 编排，分 3 段流式多条消息并可打断；英文暂回退基础引擎。"
  source: "2026-12-29 模型分工与故事专家"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T18:03:34
  kind: decision
  summary: "故事专家改为独立 Web Worker 流式推理（避免 WASM 推理阻塞主线程/语音），主线程按 token 接收并通过终止 worker 实现打断；故事消息按句末截断减少跨段半句；Jev story 路由原型补充“给我讲个睡前故事”等并重新生成向量；故事转换脚本规范化 config.json 的 _name_or_path 以保证部署与客户端清单字节一致。"
  source: "2026-12-29 故事路由与下载修复"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T18:21:48
  kind: decision
  summary: "下载器增强：校验缓存文件 content-length 并剔除旧/损坏缓存，单文件重试一次并在失败时清理缓存，远程模型镜像失败时回退 huggingface.co，设置区分存储空间不足与网络失败提示。"
  source: "2026-12-29 下载失败修复"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T19:12:52
  kind: decision
  summary: "快模型定位为独立极小模型常驻 Worker，首 token 目标 <300ms，首句 12-24 token 立即流式展示；Jev 路由/质量裁决不阻塞首答，完整/慢速模型后台继续；当前主模型 quick 路径实测会阻塞主线程且首个可见回复超过 20s，不符合快模型要求，需独立 fast worker（候选复用已缓存的 SmolLM2-135M 权重或更小模型）。"
  source: "2026-12-29 实时首答架构"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T19:17:11
  kind: decision
  summary: "大文件下载流式 cache.put 在部分浏览器（如 Safari）可能失败；downloadSmallModel 增加第二次缓冲下载回退（读完全部字节后写入 Cache Storage），保留流式优先与重试/清理，兼顾内存与兼容性。"
  source: "2026-12-29 下载兼容回退"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T19:22:56
  kind: decision
  summary: "慢速模型主下载源改为 ModelScope 国内 CDN（https://www.modelscope.cn/models/onnx-community/Qwen2.5-0.5B-Instruct/resolve/master/，重定向到 cdn-lfs-cn-1.modelscope.cn，CORS Allow-Origin * 且支持 Range），缓存键仍为 hf-mirror resolve/main；回退 hf-mirror 与 huggingface.co。"
  source: "2026-12-29 大陆下载与跨域修复"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T19:44:23
  kind: decision
  summary: "下载评审修复：缓存状态校验 content-length/大小并清理坏项；候选源响应头大小不符时回退下一源；慢模型 483MB 通过 ModelScope CORS Range 8MB 分片下载并支持断点续传，slow customCache 按需合并分片；故事分片校验大小；语音/视觉增加 ModelScope 下载源。"
  source: "2026-12-29 评审修复"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T20:11:42
  kind: decision
  summary: "新增 fast Worker：主模型推理 WebGPU 优先、WASM 回退；quick/内心/完整回复优先在 Worker 生成，并加入空闲时持续预测用户下一句、预生成短回复、持续背景内心活动与预判命中复用（受允许后台预判开关控制）"
  source: "frontend/src/lib/fast-worker.ts, fast-model.ts, store/useChatStore.ts, conversation.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T20:23:01
  kind: decision
  summary: "全量推理异步化：慢模型/向量嵌入/语音识别/图像观察/计算模型分别迁入独立 Worker，主动消息与纠错走 fast Worker；主包不再加载 Transformers.js，主线程只保留调度、缓存、Lua 沙箱与失败回退"
  source: "slow-worker.ts, slow-runtime.ts, embed-worker.ts, speech-worker.ts, vision-worker.ts, calc-worker.ts, useChatStore.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T22:30:19
  kind: evidence
  summary: "GitHub Pages 对 JSON 响应 gzip 压缩，Content-Length 为压缩后长度；下载校验误按解压前长度拒绝同源故事模型。改为忽略压缩响应头长度、缓存写入剥离 content-encoding 并写入解压后字节数"
  source: "frontend/src/lib/small-model.ts, frontend/src/lib/vision.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T23:02:40
  kind: decision
  summary: "可选的更完整回复模型由 Qwen2.5-0.5B q4f16 换为 Qwen3-0.6B int8（约 625MB，禁用思考模式），限制慢模型历史为最近 10 条、采用推荐采样并抑制复读；旧 0.5B 缓存清理；快速回答被质量裁决拒绝时不再清空，慢模型生成前保持可见，仅在慢模型开始输出时自然替换"
  source: "frontend/src/lib/slow-spec.ts, slow-runtime.ts, slow-model.ts, frontend/src/store/useChatStore.ts, ChatArea.tsx"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T10:21:01
  kind: note
  summary: "全双工改造：主模型迁入 chat-worker 独占一份权重；WebGPU 拆 WebGpuModel(共享 w0/w1+pipelines)+WebGpuSession(独立 KV/act/位置)，WASM Rust 会话表共享权重区并新增 session ABI；chat/stage 两个独立队列/会话；slow-worker 改 delta token 与 cancel 取消确认；turn-state/commitTurn/input-session/stream-metrics 接入。"
  source: "2026-12-30 全双工实现"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T10:28:27
  kind: note
  summary: "方向：升级为可组合通用本地推理运行时，统一 Engine/Model/Session/Lane/StreamProtocol 与能力协商；权重共享、独立 KV、至少双 lane，慢模型独立权重/队列；下一步优先在真实 GPU 验证共享权重双 session 并发与长思考策略，再按需推进 MTP/投机解码、TTS 全链路背压。"
  source: "2026-12-30 用户方向总结"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T10:31:18
  kind: reversal
  summary: "方向调整为可移植 Rust 独立推理运行时：前端只做 UI/输入，运行时核心、模型/会话/lane/协议/turn 提交与指标迁入 Rust；停止在 TS store/worker 中继续堆叠模型或调度逻辑。"
  source: "2026-12-30 用户目标"
  affects: [frontend-webgpu-duplex, rust-portable-runtime]

- time: 2026-12-30T11:11:46
  kind: decision
  summary: "浏览器侧收口：可见流式只暴露稳定片段并保持 append-only，草稿不入 store/DOM；engine/backend.ts 以 EngineRegistry 按 WebGPU→WASM 顺序加载，worker 无后端分支；输入/语音草稿经 inputSession.updateDraft 记录修订；无 WebGPU 时回退 WASM 正常生成。TTS utterance 队列下沉到语音流并有界。"
  source: "frontend/src/lib/stable-stream.ts, engine/backend.ts, speech.ts, store/useChatStore.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T11:50:39
  kind: decision
  summary: "慢模型 KV 增量复用：engine Rust/WebGPU 会话新增 32 个 checkpoint（每 64 token 及请求完成保存 seq_pos/seg_start/prev_token/prev2_token/hist 快照，不复制权重/KV）；chat-worker 维护前缀元数据并选最长匹配恢复；输入草稿 600ms 防抖后只读预热，started 返回 reusedTokens，浏览器实测 chat lane 复用 64 token。"
  source: "2026-12-30 KV checkpoint 与草稿预热"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T11:50:40
  kind: decision
  summary: "慢模型 MTP 投机解码接入：主模型 ONNX 动态追加 final-norm hidden 输出，独立 WebGPU ORT 会话加载 Apache-2.0 Qwen3.5-0.8B MTP 头（并入慢模型下载/状态/删除与总大小）；每轮最多草拟 3 token、主模型批量验证并残差重采样，失败/无缓存自动回退普通解码；无 WebGPU 环境未真实运行 GPU MTP，仅完成 protobuf 补丁字节验证与 tsc/lint/build。"
  source: "frontend/src/lib/slow-mtp.ts, slow-speculative.ts, slow-runtime.ts"
  affects: [frontend-webgpu-duplex]

- time: 2026-12-30T11:50:40
  kind: note
  summary: "设置弹窗改为外层 overflow-hidden 保圆角/高度、内层滚动；非停止聊天轮始终生成 stage inner 以支持调试时间线显示（skipSlow 不再跳过），真实设置开关与 DOM 已验证。"
  source: "SettingsDialog.tsx, useChatStore.ts"
  affects: [frontend-webgpu-duplex]
