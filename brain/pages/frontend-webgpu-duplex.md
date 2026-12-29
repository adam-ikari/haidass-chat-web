---
id: frontend-webgpu-duplex
title: "React 前端、WebGPU 后端与双工对话模式"
category: decision
status: active
tags: [react, webgpu, zustand, duplex, persistence]
created: "2026-12-29T11:11:57"
updated: "2026-12-29T14:20:56"
---

<!-- compiled_truth -->
## 前端架构与界面

- 前端位于 `frontend/`：React 19 + TypeScript + Vite 8（`base: './'`）+ Tailwind CSS v4 + shadcn/ui（radix-nova）+ lucide-react；Zustand 5 store（`src/store/useChatStore.ts`），engine/tokenizer/embedder/speech 实例放在模块级变量。构建输出 `web/`（`emptyOutDir: true`），模型由 `convert.py`/`convert_embed.py` 生成。
- 品牌与文案：中文“闲聊”、英文“Small Talk”；界面隐藏生成参数、模型名、向量、WebGPU/WebAssembly、tokens 等技术项；下载/容量显示 MB；聊天/记忆/设置用“保存”，下载内容用“缓存”；详见 [[local-chat-product-experience]]。
- 界面包含 Header/ChatArea/Composer/ModelGate/LoadingPanel/ErrorPanel/SettingsDialog/InfoDialog/ConfirmDialogs；Settings 含身份、后台主动对话（开关+频率）、浏览器通知、对话记忆、下载与缓存、隐私/声明/许可；确认页也可打开三份法律文案。账号/后端徽章不再显示。
- 下载同意与自动进入：未缓存时 `init` 停在确认页，只有点击“下载并开始聊天（约 175 MB）”才调用 `loadModel`；无勾选框，正文写明约多少 MB、会使用网络流量、移动网络下可能产生费用；`hd-confirm` 已移除，旧确认不触发下载。`isModelCached()`（主权重 + BGE onnx）为真时 `init` 直接 `loadModel()` 进入对话，无确认页、0 个权重/embed 下载。
- 对话模拟层：`conversation.ts` 分类意图（greeting/question/negative/positive/correction/identity_probe/farewell/request/share/other），状态存 `hd-convo-<key>`（topic/intent/turn/lastUser/lastAssistant/pendingThoughts 最多 5）；`fixedReplyFor` 本地轮换处理问候/道别/身份试探；`buildReplyGuide` 生成引用用户原话的靠前轮次指引，经 `context.ts` 的 `replyGuide` 插在最后一条用户消息之前；`dialogue.ts` 的 `sanitizeAssistantReply`/`sanitizeProactiveReply` 清除模板标签、角色前缀、提示词/规则回声、内部推理、括号舞台说明和 AI 自我暴露；模型输出不主动体现 AI 身份。详见 [[local-chat-product-experience]]。
- 移动端：安全区 `env(safe-area-inset-*)`、输入框 16px、触控目标 ≥44px、弹窗可滚动 + 吸底操作栏、`overscroll-contain`、`interactive-widget=resizes-content`；深浅色跟随系统。Nielsen：下载确认、进度/错误重试/回滚、二次确认、`role=status`。
- 设置持久化只保留内部 `Settings`（默认温度 zh 0.3 / en 0.4 等），不在 UI 渲染；`clampSettings` 与 `hd-settings-<key>` 兼容旧数据。

## 推理后端与采样

- 模型 151 MB int8 per-row；WebGPU WGSL 后端（embed/rmsnorm/int8 matmul/canon/qkrope/kvstore/attention/swiglu/add/ngram；权重拆两份 buffer，每层独立 KV bf16 buffer），WebGPU 不可用/失败自动回退 Rust WASM SIMD128；prefill 中间 token 不回读 logits。
- WASM 单线程 SIMD128；`reset()` 清零 Canon 历史；权重 int8 per-row，norm/canon/value_mix f32；状态仅内部。
- 采样屏蔽 `36800` 与 `>=36802`，最近 64 token 重复惩罚，temperature/top-p；EOS(0)/`<|im_end|>`(36801) 停止；默认温度 zh 0.3 / en 0.4。

## 对话模式、持久化与上下文

- 双工打断：生成中输入并发送会打断当前生成并排队新消息；保留非空已生成部分，空则回滚用户消息；无单独停止按钮；Enter 发送、Shift+Enter 换行并跳过 IME。
- 持久化：`hd-messages-<key>` 保留最近 100 条；`hd-settings-<key>` 内部设置；`hd-memory-<key>` schema v2；`hd-convo-<key>` 对话状态与待说想法；`hd-autospeak-<key>`、`hd-notify-<key>`；按语言 `hd-proactive-<lang>`、`hd-proactive-freq-<lang>`、`hd-identity-<lang>`、`hd-user-<lang>`。清除缓存保留消息/记忆/设置/身份；新对话清空 `hd-memory-*` 与 `hd-convo-*`；无 `hd-confirm`。
- 上下文统一由 `context.ts` 构建：身份隐藏轮次 + 独立记忆隐藏轮次 + 历史（最后一条前插入 `replyGuide` 隐藏 user/assistant 轮次） + 最新消息；预算计入身份/记忆/指引；超窗旧消息进向量记忆；助手纯 emoji 消息过滤；最新单条过大只截内容保留模板。记忆细节见 [[langchain-vector-memory]]。
- 语音：`speech.ts` 实现连续识别/interim/final/900ms 端点/自动发送/按句 TTS/barge-in/启动超时/静音退出；详见 [[streaming-voice-duplex]]。
- PWA 与离线：Service Worker 预缓存应用壳、图标、`ort/`；`/model[^/]*/` 绕过 SW，模型/embed 文件由 Cache Storage `haidass-model-v1` 管理；manifest/tokenizer/BGE manifest 走 `fetchModelJson` 网络优先+缓存回退，离线刷新已缓存模型可对话；详见 [[pwa-offline-shell]]。

## 验证

- agent-browser 无头 Chromium 验证：未缓存确认页无勾选框、按钮“下载并开始聊天（约 175 MB）”、流量提示、点击前 0 模型请求；旧 `hd-confirm-zh=1` + 清空 Cache Storage 后仍在确认页；下载后刷新直接进入对话且 0 权重/embed 下载；对话测试：你好→“嗨，来啦。今天想聊点什么？ 👋”，累→“那就先歇会儿，喝口水。”，骑车绿灯早到→“这细节挺暖的，看来今天心情不错。”，换工作→“那就先别急着定，让脑子缓一缓。”，你是AI吗→“怎么，看着不像吗？”，拜拜→“拜拜，下次再聊。”；主动消息连续两个周期产出不同想法（“那就先放着，别盯着屏幕等…”“那就先别盯着屏幕了…”），无提示词/规则/预测/内部思考/模型等泄漏；设置无技术参数；离线回答 `1+1`→`等于2。`；移动端无溢出（既有验证）。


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
