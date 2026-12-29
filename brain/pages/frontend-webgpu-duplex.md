---
id: frontend-webgpu-duplex
title: "React 前端、WebGPU 后端与双工对话模式"
category: decision
status: active
tags: [react, webgpu, zustand, duplex, persistence]
created: "2026-12-29T11:11:57"
updated: "2026-12-29T12:26:37"
---

<!-- compiled_truth -->
## 前端架构

- 前端位于 `frontend/`：React 19 + TypeScript + Vite 8（`base: './'`）+ Tailwind CSS v4 + shadcn/ui（radix-nova）+ lucide-react；全局状态由 Zustand 5 store（`src/store/useChatStore.ts`）管理，engine/tokenizer 实例放在模块级不可序列化变量中。构建输出到 `web/`（`emptyOutDir: true`），模型文件由 `scripts/convert.py` 之后写入 `web/model*`。
- UI 组件全部基于 shadcn/ui 组合（Button/Card/Badge/Progress/Dialog/AlertDialog/Input/Label/Textarea），没有另起第二套设计系统；深浅色跟随系统 `prefers-color-scheme` 并同步 `html.dark`。Enter 发送 / Shift+Enter 换行并跳过 IME 组合态。
- 移动端优化：Header/Composer 使用 `env(safe-area-inset-*)` 适配刘海/Home 指示条；移动端 px-3/gap-1.5 紧凑布局、短 placeholder（`placeholderShort`）与短提示（`shortcutHintMobile`）、移动端显示缩短的 header 副标题（`taglineMobile`）；输入框 16px 防止 iOS 自动缩放，textarea `enterKeyHint=send`；Header 图标按钮、Composer 麦克风/朗读/发送、设置关闭按钮与确认/设置按钮全部 ≥44×44px；设置弹窗 `max-h-[calc(100dvh-2rem)]`、吸底操作栏（`sticky bottom-0` + 安全区 padding）、关闭按钮移动端 44px；聊天区/弹窗 `overscroll-contain`，根元素 `overscroll-behavior:none`、`-webkit-tap-highlight-color:transparent`；viewport 加 `interactive-widget=resizes-content`；AlertDialog 宽度用 `min(20rem, calc(100%-2rem))` 避免小屏贴边。
- 文案与语言跟随后端模型：中文模型显示中文 UI，英文模型显示英文 UI，界面入口命名“设置”/“Settings”（对话框同时包含生成参数与当前模型缓存管理）；界面按 `navigator.language`（`zh*`）或 `?model=en|zh` 选择唯一模型，不提供跨模型切换控件，避免让用户看到另一语言模型。manifest 的 description/placeholder/examples 为对应语言，UI 直接读取示例，避免重复硬编码。
- Nielsen 原则落地：首次确认门展示大小/缓存状态，未确认前零模型请求；加载有可见进度与阶段文案；错误面板提供重试与清除缓存并重试及可展开详情；生成出错时回滚本轮用户消息并恢复输入；新对话与清除缓存均二次确认；状态行 `role=status` 实时播报。

## WebGPU 与 WASM 双后端

- 模型权重 151 MB（int8 per-row），多轮对话上下文 2048；自定义 Haidass 算子不受 ONNX Runtime Web / transformers.js 支持，因此 WebGPU 后端使用自写 WGSL compute kernels（embed/rmsnorm/int8 matmul/canon/qkrope/kvstore/attention/swiglu/add/ngram），按 Rust 引擎逐算子对齐，未引入额外运行时依赖。
- 为适配 WebGPU `maxStorageBufferBindingSize`（SwiftShader 128 MiB），权重拆成两个 storage buffer（split = layersStart + 10*layerStride，约 74/77 MB）；KV cache 每层独立 buffer（bf16 packed u32）；仅用 f32/bf16 模拟，不依赖 shader-f16。
- 后端选择：`navigator.gpu` 请求 adapter/device 成功则优先 WebGPU；设备不可用或 WebGPU 引擎/管线创建失败均自动回退 Rust WASM SIMD。UI 顶部 Badge 标注 `WebGPU 加速` / `WebAssembly SIMD`，回退时状态/设置显示兼容模式说明。
- WebGPU prefill 中间 token 不回读 logits，仅最后一个 prompt token 拷贝 logits 并 mapAsync；`reset()` 需同时清零 Canon 历史区（`ACT.HIST`），与 WASM `haidass_reset` 的 `hist.fill(0)` 对齐。
- 验证：headless Chromium + SwiftShader 下 WebGPU 模式正确加载并生成（`1+1` → `等于2。`，`带了68元…` → 与 WASM 贪心结果一致），无 WebGPU 时自动 WASM 模式生成（`带了68元…` → `等于49。`）。

## 对话模式与持久化

- 双工式对话（参考 Skydive 式持续输入）：生成回复期间输入框保持可用；用户按 Enter/发送时立即打断当前生成并切换到新消息，不提供单独的停止按钮。当前生成在下一个 token 边界结束，已生成的非空部分回复保留为 assistant 消息；若尚无输出则回滚该条未回答的 user 消息，再发送新消息。输入被清空，新请求在当前请求 settle 后立即启动，维持 user/assistant 交替历史。
- 会话持久化：每个模型最近 100 条已完成消息存 `localStorage`（`hd-messages-<key>`），刷新/重新加载后恢复，不显示欢迎页；生成中不写入未完成轮次，失败或中断按最终结果保存；新对话确认后清空并写回 `[]`。
- 缓存与存储键按模型隔离：`haidass-model-v1` Cache Storage 中权重键含 `weightsId`；`hd-confirm-<key>` 确认标记；`hd-settings-<key>` 生成参数。清除当前模型缓存同时删除该模型确认标记，下次需重新确认；另一模型缓存/设置/历史不受影响。
- 采样：屏蔽 IM_START 与 >=36802、最近 64 token 重复惩罚、temperature/top-p，EOS/IM_END 停止；`sampleNext` 保留在 `inference.ts`。设置 Dialog 内输入草稿在 blur/Enter 时 clamp 提交。
- 上下文与向量记忆：统一由 `context.ts` 构建提示（`inference.ts` 不再拼 prompt）：按 `maxNew` 预留生成窗口，保留最新轮次，超窗旧消息切块嵌入 512 维向量写入 LangChain `MemoryVectorStore`，按余弦相似度检索相关片段注入当前消息；详见 [[langchain-vector-memory]]。
- 流式语音与全双工：`speech.ts` 使用浏览器 Web Speech API 提供连续流式识别（interim 写输入框、final 自动发送）、生成时按句流式 TTS 与开口/发送打断（barge-in），Composer 提供麦克风与自动朗读开关；详见 [[streaming-voice-duplex]]。
- 设置/新对话/清缓存扩展：设置显示向量记忆条数并可清空（二次确认）；新对话清空消息 + 当前模型向量记忆；清缓存不影响消息/记忆/设置；`memoryCount` 与 `autoSpeak` 纳入 store（自动朗读偏好 `hd-autospeak-<key>`）。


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
