---
id: frontend-webgpu-duplex
title: "React 前端、WebGPU 后端与双工对话模式"
category: decision
status: active
tags: [react, webgpu, zustand, duplex, persistence]
created: "2026-12-29T11:11:57"
updated: "2026-12-29T13:45:32"
---

<!-- compiled_truth -->
## 前端架构与界面

- 前端位于 `frontend/`：React 19 + TypeScript + Vite 8（`base: './'`）+ Tailwind CSS v4 + shadcn/ui（radix-nova）+ lucide-react；Zustand 5 store（`src/store/useChatStore.ts`），engine/tokenizer/embedder/speech 实例放在模块级变量。构建输出 `web/`（`emptyOutDir: true`），模型由 `convert.py`/`convert_embed.py` 生成。
- 品牌与文案：中文“闲聊”、英文“Small Talk”；界面隐藏生成参数、模型名、向量、WebGPU/WebAssembly、tokens 等技术项；下载/容量显示 MB；聊天/记忆/设置用“保存”，下载内容用“缓存”；详见 [[local-chat-product-experience]]。
- 界面包含 Header/ChatArea/Composer/ModelGate/LoadingPanel/ErrorPanel/SettingsDialog/InfoDialog/ConfirmDialogs；Settings 含身份、后台主动对话（开关+频率）、浏览器通知、对话记忆、下载与缓存、隐私/声明/许可；确认页也可打开三份法律文案。账号/后端徽章不再显示。
- 移动端：安全区 `env(safe-area-inset-*)`、输入框 16px、触控目标 ≥44px、弹窗可滚动 + 吸底操作栏、`overscroll-contain`、`interactive-widget=resizes-content`；深浅色跟随系统。Nielsen：下载确认、进度/错误重试/回滚、二次确认、`role=status`。
- 设置持久化只保留内部 `Settings`（默认温度 zh 0.3 / en 0.4 等），不在 UI 渲染；`clampSettings` 与 `hd-settings-<key>` 兼容旧数据。

## 推理后端与采样

- 模型 151 MB int8 per-row；WebGPU WGSL 后端（embed/rmsnorm/int8 matmul/canon/qkrope/kvstore/attention/swiglu/add/ngram；权重拆两份 buffer，每层独立 KV bf16 buffer），WebGPU 不可用/失败自动回退 Rust WASM SIMD128；prefill 中间 token 不回读 logits。
- WASM 单线程 SIMD128；`reset()` 清零 Canon 历史；权重 int8 per-row，norm/canon/value_mix f32；状态仅内部。
- 采样屏蔽 `36800` 与 `>=36802`，最近 64 token 重复惩罚，temperature/top-p；EOS(0)/`<|im_end|>`(36801) 停止；默认温度 zh 0.3 / en 0.4。

## 对话模式、持久化与上下文

- 双工打断：生成中输入并发送会打断当前生成并排队新消息；保留非空已生成部分，空则回滚用户消息；无单独停止按钮；Enter 发送、Shift+Enter 换行并跳过 IME。
- 持久化：`hd-messages-<key>` 保留最近 100 条；`hd-confirm-<key>` 确认标记；`hd-settings-<key>` 内部设置；`hd-memory-<key>` schema v2；`hd-autospeak-<key>`、`hd-notify-<key>`；按语言 `hd-proactive-<lang>`、`hd-proactive-freq-<lang>`、`hd-identity-<lang>`、`hd-user-<lang>`。清除缓存同时删确认标记并保留消息/记忆/设置/身份。
- 上下文统一由 `context.ts` 构建：独立身份隐藏轮次 + 独立记忆隐藏轮次 + 保留历史 + 最新消息；预算计入身份/记忆；超窗旧消息进向量记忆；助手纯 emoji 消息过滤；最新单条过大只截内容保留模板。记忆细节见 [[langchain-vector-memory]]。
- 语音：`speech.ts` 实现连续识别/interim/final/900ms 端点/自动发送/按句 TTS/barge-in/启动超时/静音退出；详见 [[streaming-voice-duplex]]。
- 身份/主动预判/通知/表情/合规：见 [[local-chat-product-experience]]。
- PWA 与离线：Service Worker 预缓存应用壳、图标、`ort/`；`/model[^/]*/` 绕过 SW，模型/embed 文件由 Cache Storage `haidass-model-v1` 管理；manifest/tokenizer/BGE manifest 走 `fetchModelJson` 网络优先+缓存回退，离线刷新已缓存模型可对话；详见 [[pwa-offline-shell]]。

## 验证

- agent-browser 无头 Chromium 验证：中英文标题/文案；设置无技术参数/后端词；MB 展示；首次确认只请求当前 `model`/`model-embed` 并缓存，刷新命中缓存，离线回答（`1+1`→`等于2。`）；清除缓存 UI 后 Cache 为空、消息保留；身份设定生效；主动开关+高频率约 36s 产生预判消息并继续积累；通知 stub 后台通知；emoji/表情包渲染；法律弹窗；移动端宽度无溢出（既有验证）。
- WebGPU 可用时 `1+1`→`等于2。`，不可用时 WASM 生成正确；完整测试项见 README 验证章节。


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
