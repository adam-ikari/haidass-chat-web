---
id: agent-runtime
title: "通用全双工异步实时长思维链 Agent 运行时（Rust）"
category: decision
status: active
tags: [agent, runtime, rust, full-duplex, long-cot, prompts]
created: "2026-12-30T13:03:45"
updated: "2026-12-30T14:07:10"
---

<!-- compiled_truth -->
## 已实现的运行时核心

- `session.rs`：Sans-I/O 事件→动作状态机；`HostEvent`（Submit/Interrupt/ModelDelta/ModelDone/ModelError/BackgroundTick）与 `Action`（Generate/Cancel/VisibleDraft/CommitMessage/ThoughtDelta/ThoughtFinished/BackgroundDelta/BackgroundStepFinished/BackgroundFinished/BackgroundFailed/SetStatus/Failed）。
- 全双工并发：模型请求带 `request_id`、`turn_id`、`lane`（Chat/Stage）、`kind`（Quick/Full/Thinking/Background）；Submit/Interrupt 与模型流交错，取消进行中请求，过期事件忽略。
- 可见输出不变量：已提交文本只能前缀扩展；草稿中断、模型错误、快答最终为空或变短时保留已显示内容；快答转前缀后完整回复续写，不把旧快答删掉。
- 长思维链（对话中）：`ThinkingPolicy { steps, max_new_tokens, required }` 在 Stage lane 链式执行多步私有思考，required 时完整回复等待，concurrent 时并行；`thought_context` 传递思考链，只产生 ThoughtDelta/ThoughtFinished 调试动作，不进入可见消息；打断/新输入取消思考。
- 长思维链（空闲持续思考）：`BackgroundPolicy { enabled, idle_after_ms, steps }` 按 profile 定义本地模型组合步骤（`predict_input`/`predict_reply`/`summarize`/`proactive_candidate`/`reflect`），每步可用 `model_id` 切换本地模型；无前台活动且空闲达到阈值时由 `BackgroundTick` 启动顺序多步周期，实时发出私密 `BackgroundDelta`/`BackgroundStepFinished`，结束时发 `BackgroundFinished` + `BackgroundInsights`（预测输入、预测回复、摘要、主动候选、反思、完成周期数）；永不自动写入可见聊天；用户新输入/打断取消背景周期并忽略过期响应，模型错误发 `BackgroundFailed` 清理。
- Prompt 外部注入：`SessionConfig.prompts` 来自外部 profile；`GenerateRequest.system_prompt` 按阶段选择快答/思考/完整回复或背景步骤 prompt，宿主只拼用户上下文与执行模型。
- 状态持久化：`SessionSnapshot` 保存配置、已提交可见消息、背景 insights、最后用户输入；`Session::snapshot/restore`（运行时插件注入）恢复后空闲开始、消息 ID 不复用；`Runtime::restore_session` 与 JSON bridge `export`/`restore` 提供宿主保存能力。
- 模块与外部 profile：`AgentRuntime` 组合 `OutputPolicy` 链、`QuickReplyPolicy`、`PromptProvider`；`open_session(model_id)` 从外部 `ModelPromptProfile` 创建 `Session`；profile 含 `model_id`、`language`、`supports_quick_reply`、`thinking`、`background`、各阶段 prompt（`frontend/config/models/*.json`，含预测/总结/反思 prompt）。
- `runtime.rs`：多会话门面（open_session/restore_session/close_session/dispatch/session_ids）。
- `bridge.rs` + `wasm.rs`：JSON 命令 `init/open/dispatch/close/snapshot/export/restore`；wasm 线性内存 ABI（`ar_alloc/ar_free/ar_request/ar_output_ptr/ar_output_len`）；产物 `frontend/public/haidass_agent_runtime.wasm`；snapshot 响应含可见消息、状态、活动请求与 `insights`。
- 宿主适配：`frontend/src/lib/agent-runtime.ts` 串行调用 wasm JSON ABI、打开/恢复/导出会话；`useChatStore` 的空闲背景长思维链已走 `background_tick`→`Generate`→`model_done/model_error`→`BackgroundInsights`，快照写入 localStorage，新对话关闭运行时会话。前台可见回复/快答/打断仍由旧 TS 回合编排执行，待后续收窄。
- 测试：Rust 36 项测试通过；Bun/Node 实例化 wasm 验证对话、空闲背景多步模型组合、导出/恢复及 TS 适配层。

## 尚未完成

- `useChatStore.ts` 前台快答/完整回复/打断仍保留旧 TypeScript 回合编排；下一步将可见回复也转发到 wasm runtime，删除重复 TS 策略。


## Timeline

- time: 2026-12-30T13:03:45
  kind: decision
  summary: "Created this page: 通用全双工异步实时长思维链 Agent 运行时（Rust）"
  source: "2026-12-30 用户指示"
  affects: [agent-runtime]

- time: 2026-12-30T13:03:45
  kind: decision
  summary: "重新按用户定位记录：项目是通用全双工异步实时长思维链 agent 运行时的外壳"
  source: docs/agent-runtime-roadmap.md
  affects: [agent-runtime]

- time: 2026-12-30T13:03:45
  kind: decision
  summary: "重构定位：本项目是通用全双工异步实时长思维链 agent 运行时的外壳；Rust agent-runtime crate 提供可插拔模块与外部模型 prompt 配置。"
  source: "docs/agent-runtime-roadmap.md, 用户 2026-12-30 指示"
  affects: [agent-runtime]

- time: 2026-12-30T13:15:23
  kind: decision
  summary: "实现全双工异步长思维链运行时核心：事件动作状态机、私有思维链、外部 profile、wasm JSON ABI"
  source: "agent-runtime/src/session.rs, runtime.rs, bridge.rs, wasm.rs, frontend/config/models/"
  affects: [agent-runtime]

- time: 2026-12-30T13:15:23
  kind: decision
  summary: "落地运行时核心：Sans-I/O 状态机（全双工并发/打断/append-only/多步私有长思维链）、多会话门面、JSON 命令桥与 wasm 产物；30 项 Rust 测试及 wasm Node 冒烟通过；浏览器 store 迁移为宿主适配层是下一步。"
  source: "agent-runtime/src/, frontend/public/haidass_agent_runtime.wasm"
  affects: [agent-runtime]

- time: 2026-12-30T13:18:25
  kind: decision
  summary: "补全空闲持续思考：模型组合预测/总结/反思，私密实时背景事件，用户输入取消，外部 background policy"
  source: "agent-runtime/src/session.rs, frontend/config/models/"
  affects: [agent-runtime]

- time: 2026-12-30T13:18:25
  kind: decision
  summary: "补全用户无输入时的持续长思维链：外部 profile 定义本地模型组合步骤（预测输入/预测回复/总结/主动候选/反思，可逐步覆盖 model_id），BackgroundTick 启动顺序周期，私密 BackgroundDelta/Step/Finished/Failed 实时动作与 BackgroundInsights，用户输入/打断取消并忽略过期响应；34 项 Rust 测试与 wasm Node 冒烟通过。"
  source: "agent-runtime/src/session.rs, frontend/config/models/*.json, docs/agent-runtime-roadmap.md"
  affects: [agent-runtime]

- time: 2026-12-30T13:26:02
  kind: decision
  summary: "增加会话快照恢复/导出导入、GenerateRequest.system_prompt 外部 prompt 注入与浏览器 wasm 适配，空闲背景循环已接入宿主"
  source: "agent-runtime/src/session.rs, agent-runtime/src/bridge.rs, frontend/src/lib/agent-runtime.ts, frontend/src/store/useChatStore.ts"
  affects: [agent-runtime]

- time: 2026-12-30T13:26:02
  kind: decision
  summary: "增加会话快照与 bridge export/restore、运行时按 profile 注入 GenerateRequest.system_prompt、TS wasm 适配器；空闲背景循环改用运行时并持久化快照；前台回复仍留待迁移。"
  source: "agent-runtime/src/session.rs, agent-runtime/src/bridge.rs, frontend/src/lib/agent-runtime.ts, frontend/src/store/useChatStore.ts, docs/agent-runtime-roadmap.md"
  affects: [agent-runtime]

- time: 2026-12-30T13:52:48
  kind: decision
  summary: "前台普通文本回合接入运行时：每回合独立 session，Submit 的快答/思考 Generate 由宿主执行并实时回传 delta/done，快答草稿与思考链动作驱动 UI，完整回复裁决/校验完成后以 ModelDone 提交；故事与本地计算直答暂留旧分支。"
  source: "frontend/src/store/useChatStore.ts, docs/agent-runtime-roadmap.md"
  affects: [agent-runtime]

- time: 2026-12-30T14:02:10
  kind: decision
  summary: "调试思维链侧栏改为展示 JEV 路由/裁决/校验与私有思考结构化轨迹；侧栏与 header/对话/输入框同列挤压保持垂直对齐，对话区 busy 时始终显示思考占位；模态框改为内部 body 滚动；修复完整回复模型 tokenizer.json 字节数（19226111）导致分块下载必然失败。"
  source: "frontend/src/components/ChatArea.tsx, frontend/src/App.tsx, frontend/src/lib/debug-trace.ts, frontend/src/lib/slow-spec.ts, frontend/src/lib/i18n.ts"
  affects: [agent-runtime]

- time: 2026-12-30T14:07:10
  kind: decision
  summary: "前端国际化改由独立 i18next 插件驱动：zh/en 文案转为插值资源，COPY 兼容层通过 i18next.t 解析；保留现有 COPY[LANG] 调用接口。"
  source: "frontend/src/lib/i18n.ts, frontend/package.json"
  affects: [agent-runtime]
