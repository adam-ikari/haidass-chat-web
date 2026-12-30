# 通用全双工异步实时长思维链 Agent Runtime 路线图

日期：2026-12-30

## 第一性原理

- **项目定位**：本项目是**通用全双工异步实时长思维链 agent 运行时的外壳**；运行时本体在 `agent-runtime/`，当前 `frontend`（闲聊 / Small Talk）是外壳的实验宿主。
- **全双工异步实时**：运行时不假设“用户问完再想再答”的同步回合；它要同时接收流式输入、语音/文本事件、打断、后台推理与新消息排队，在异步事件循环中维护可取消、可续接的回合与多 lane（对话/舞台/工具）执行。
- **长思维链**：私密思考、裁决、校验与最终可见回复分离；长 CoT 状态可持久化/恢复/压缩，但默认不泄漏到可见回复、记忆或通知；策略由可插拔模块与外部配置决定。
- **运行时要通用**：agent runtime 负责与平台无关的回合策略、输出清理、快答续写、模块编排；不依赖 React、浏览器 `localStorage`、具体 UI 或某个模型。
- **Rust 是运行时实现语言**：`agent-runtime/` 为 Rust crate，目标同时编译到原生桌面与 wasm；`runtime-core/` 继续提供平台无关的推理协议、trait、turn 状态与指标，`engine/` 是具体推理引擎。
- **Prompt 外部配置**：与具体 agent 无关的 prompt 不写死在运行时或 UI 代码；按模型档案外置为 JSON，由宿主按当前模型加载。不同模型有不同的 prompt 需求，不假设所有模型共用同一套文案。
- **模块可插拔**：输出清理、快答策略、prompt 来源通过 trait 注册到 `AgentRuntime`；后续模型适配、裁决/校验、记忆、工具等也以模块接入，运行时只编排标准接口。

## 已拆分（当前）

`agent-runtime/`（Rust）：

- `language.rs`：`Language`（zh/en）。
- `dialogue.rs`：回复/主动消息清理；正常回复保留“我是 AI 助手”等身份回答，不因问“你是谁”删除整条回复；主动消息仍过滤 AI 自述/元话语。
- `quick_reply.rs`：快答保留与续写拼接规则。
- `prompts.rs`：`PromptConfig`、`ModelPromptProfile` 外部配置解析；包含 `supports_quick_reply` 等模型能力字段。
- `module.rs`：可插拔 `AgentModule`、`OutputPolicy`、`QuickReplyPolicy`、`PromptProvider` 与 `AgentRuntime` 注册/编排；内置 `DialogueSanitizer`、`PrefixQuickReplyPolicy`、`ProfileRegistry`；`AgentRuntime::open_session()` 从外部模型档案建立会话并装配插件。
- `session.rs`：平台无关的事件→动作全双工状态机；`Submit`/`Interrupt` 与模型流事件可交错，按 `request_id` 丢弃过期响应，取消全部 lane；可见日志只能前缀扩展，草稿中断/失败/变短时保留；`ThinkingPolicy` 在 Stage lane 运行多步私有长思维链，支持 required（完整回复前必须完成）或 concurrent（与快答/完整回复并行），思维链只产生 `ThoughtDelta`/`ThoughtFinished` 调试动作，不写入可见消息；计算/配置/文本策略可按 profile 注入。`GenerateRequest.system_prompt` 由运行时按 profile 的阶段 prompt 选择（快答/思考/完整回复及背景预测/总结/反思），宿主只负责模型计算与上下文拼装。`SessionSnapshot` 可序列化已提交可见消息、背景 insights 与配置，`Session::snapshot/restore` 恢复后从空闲开始且不复用消息 ID。
- 空闲持续思考：`HostEvent::BackgroundTick { idle_ms }` 在前台无活动且达到 `background.idle_after_ms` 后启动私有背景周期；`BackgroundPolicy.steps` 按外部 profile 配置多步本地模型组合（`predict_input`、`predict_reply`、`summarize`、`proactive_candidate`、`reflect`，每步可指定 `model_id` 覆盖为另一本地模型，或沿用会话模型）。运行中实时发出私密 `BackgroundDelta`/`BackgroundStepFinished`（绝不进入可见聊天），结束时输出 `BackgroundFinished` 与 `BackgroundInsights`（预测输入/预测回复/摘要/主动候选/反思/完成周期数）供宿主保存或决定是否主动发言；用户新输入、打断或模型错误会取消/清理背景周期，过期模型响应被忽略。
- `runtime.rs`：多会话事件分发门面（`open_session`/`restore_session`/`close_session`/`dispatch`/`session`），按外部模型档案初始化。
- `bridge.rs` / `wasm.rs`：JSON 命令 `init/open/dispatch/close/snapshot/export/restore`；无 wasm-bindgen 依赖的线性内存 ABI（`ar_alloc/ar_free/ar_request/ar_output_ptr/ar_output_len`），原生与 wasm 共用同一命令桥。

外部配置：

- `frontend/config/models/haidass-chat-2.0-146m-zh.json`
- `frontend/config/models/haidass-chat-2.0-146m-en.json`

档案包含模型能力与长思维链策略：`language`、`supports_quick_reply`、`thinking: {steps, max_new_tokens, required}`、`background: {enabled, idle_after_ms, steps:[{purpose, model_id?, max_new_tokens}]}`、各阶段 prompt（含预测/总结/反思 prompt）。

实验宿主当前状态：`frontend` 已从这些外部档案加载 prompt，并按 `model_id`/模型键选择；`frontend/src/lib/agent-runtime.ts` 封装 `frontend/public/haidass_agent_runtime.wasm` 的 JSON ABI（串行化调用、会话打开/恢复、dispatch、导出快照）。

- 空闲背景长思维链已走运行时：发送 `background_tick`，执行 `Generate` 动作并回传 `model_done/model_error`，从 `BackgroundInsights` 读取预测/反思/主动候选，快照写入 localStorage；新对话关闭并清理运行时会话。
- 前台普通文本回合（非故事、非本地计算直答）已走运行时：每回合打开独立运行时 session，`Submit` 返回的快答与私有思考 `Generate` 动作由宿主执行本地模型并实时回传 `model_delta`，快答渲染来自运行时 `VisibleDraft`/富文本清理；思考链按运行时分步请求执行并回传，`ThoughtDelta`/`ThoughtFinished` 驱动调试侧栏；完整回复动作执行现有本地模型、裁决/校验/故事/工具流程，结束后把最终文本以 `ModelDone` 交回运行时提交，中断/异常向运行时发送 `Interrupt` 并关闭 session。
- 仍保留的旧 TS 逻辑：故事/本地计算直答分支仍走旧编排；完整回复的候选生成/裁决/校验/慢模型回退在宿主侧完成，尚未把这些判定下沉为运行时模块。

## 后续阶段

### 阶段 A：运行时边界稳定（进行中）

- 已落事件/动作、取消、可见 append-only、多步私有思维链、外部 profile 与 wasm JSON 命令桥；继续补齐模型/记忆/工具/裁决的插件接口与状态快照恢复。
- 实验宿主不再内嵌 agent 无关 prompt；模型适配、输出策略、快答策略、记忆/检索、工具调用每类独立注册、可替换、可组合。

### 阶段 B：实验宿主接入 Rust 运行时

- 将 `agent-runtime` 编译为 wasm，实验浏览器宿主通过绑定调用 Rust 的回合策略/清理/快答/异步事件模块。
- 桌面宿主复用同一 crate；模型与存储通过适配器注入，外壳只负责呈现与平台能力。
- 移除浏览器端重复实现，保留可观察的流式事件、打断/续接与可验证的边界测试。

### 阶段 C：多模型档案与能力协商

- 每个模型档案独立描述 prompt、语言、快答/内心活动/故事等能力与采样约束。
- 运行时根据模型能力选择策略，而不是全局假设；模型更新时档案可独立演进。
- 增加真实模型对照测试（同一问题不同模型档案的输出/清理/续写一致性）。

### 阶段 D：通用 agent 模块

- 记忆、身份、知识、工具、裁决/校验模块化；默认本地、可插拔、可审计。
- 同一 runtime 服务多个宿主/人格；私密状态由宿主存储适配器提供。
