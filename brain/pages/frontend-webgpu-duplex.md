---
id: frontend-webgpu-duplex
title: "React 前端、WebGPU 后端与双工对话模式"
category: decision
status: active
tags: [react, webgpu, zustand, duplex, persistence]
created: "2026-12-29T11:11:57"
updated: "2026-12-29T14:34:56"
---

<!-- compiled_truth -->
## 前端架构与界面

- 前端位于 `frontend/`：React 19 + TypeScript + Vite 8（`base: './'`）+ Tailwind CSS v4 + shadcn/ui（radix-nova）+ lucide-react；Zustand 5 store（`src/store/useChatStore.ts`），engine/tokenizer/embedder/speech 实例放在模块级变量。构建输出 `web/`（`emptyOutDir: true`），模型由 `convert.py`/`convert_embed.py` 生成。
- 品牌与文案：中文“闲聊”、英文“Small Talk”；界面隐藏生成参数、模型名、向量、WebGPU/WebAssembly、tokens 等技术项；下载/容量显示 MB；聊天/记忆/设置用“保存”，下载内容用“缓存”；详见 [[local-chat-product-experience]]。
- 界面包含 Header/ChatArea/Composer/ModelGate/LoadingPanel/ErrorPanel/SettingsDialog/InfoDialog/OnboardingDialog/ConfirmDialogs；Settings 含身份、后台主动对话（开关+频率）、浏览器通知、对话记忆、下载与缓存、隐私/声明/许可；确认页也可打开三份法律文案。账号/后端徽章不再显示。
- 下载同意与自动进入：未缓存时 `init` 停在确认页，点击“下载并开始聊天（约 175 MB）”才调用 `loadModel`；无勾选框，提示流量/移动费用；`hd-confirm` 已移除。`isModelCached()`（主权重+BGE onnx）为真时 `init` 直接进入对话，0 权重/embed 下载。
- 首次引导：`OnboardingDialog.tsx` 在模型就绪且 `!hasSeenOnboarding()` 时弹出；默认主动对话开、频率中、通知开；保存/跳过都写 `hd-onboard-<key>`；`onboardOpen` 时 `scheduleProactive` 暂停；通知权限 unsupported/denied 时禁用开关并说明。
- 对话模拟层（无映射/无预设模板）：`conversation.ts` 意图分类/状态（`hd-convo-<key>`）/引用原话的 `replyGuide` 仅供模型参考；`context.ts` 在最后一条用户消息前插入隐藏回复指引并计入预算；`dialogue.ts` 清洗输出与主动消息，空结果不显示、无兜底短句；`fixedReplyFor`/`EMOJI_REPLY_MAP`/`ensureQuestion`/`decorateReply` 已删除；所有回复由模型生成；详见 [[local-chat-product-experience]]。
- 移动端：安全区、输入框 16px、触控 ≥44px、弹窗可滚动/吸底操作栏、`overscroll-contain`、`interactive-widget=resizes-content`；深浅色跟随系统。
- 设置持久化内部 `Settings`（默认温度 zh 0.3 / en 0.4），不在 UI 渲染；`clampSettings` 与 `hd-settings-<key>` 兼容旧数据。

## 推理后端与采样

- 模型 151 MB int8 per-row；WebGPU WGSL 后端，失败/不可用自动回退 Rust WASM SIMD128；prefill 中间 token 不回读 logits。
- WASM 单线程 SIMD128；`reset()` 清零 Canon 历史；采样屏蔽 `36800` 与 `>=36802`，最近 64 token 重复惩罚，temperature/top-p；EOS(0)/`<|im_end|>`(36801)。

## 对话模式、持久化与上下文

- 双工打断：生成中输入并发送会打断当前生成并排队新消息；保留部分回复，空则回滚；Enter 发送、Shift+Enter 换行并跳过 IME。
- 持久化：`hd-messages-<key>`（最近 100）；`hd-settings-<key>`；`hd-memory-<key>` schema v2；`hd-convo-<key>`；`hd-onboard-<key>`；`hd-autospeak-<key>`；`hd-notify-<key>`；`hd-proactive-<lang>`、`hd-proactive-freq-<lang>`、`hd-identity-<lang>`、`hd-user-<lang>`。清除缓存保留消息/记忆/设置/身份；新对话清空记忆与对话状态。
- 上下文：身份隐藏轮次 + 记忆隐藏轮次 + 历史（最后一条前插入 `replyGuide` 隐藏 user/assistant 轮次）+ 最新消息；预算计入身份/记忆/指引；不过滤助手纯 emoji 消息；超长单条只截内容保留模板。
- 语音：`speech.ts` 连续识别/interim/final/900ms 端点/自动发送/按句 TTS/barge-in/启动超时/静音退出，见 [[streaming-voice-duplex]]。
- PWA/离线：SW 预缓存应用壳与 `ort/`；`/model[^/]*/` 绕过 SW，模型/embed 在 `haidass-model-v1`，元数据网络优先+缓存回退，见 [[pwa-offline-shell]]。

## 验证

- agent-browser：未缓存确认页 0 模型请求/流量提示；旧确认+清缓存仍停确认页；缓存存在自动进入且 0 权重下载；无映射/无模板对话实测（你好/你是AI吗/😊/拜拜）通过且无 AI 自我暴露；主动消息由模型生成、无提示词/内部思考泄漏；首次引导保存/跳过/刷新不重复；纯 emoji 独立渲染；设置无技术参数；移动端无溢出（既有验证）。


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
