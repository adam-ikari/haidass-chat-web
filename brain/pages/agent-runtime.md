---
id: agent-runtime
title: "通用全双工异步实时长思维链 Agent 运行时（Rust）"
category: decision
status: active
tags: [agent, runtime, rust, full-duplex, long-cot, prompts]
created: "2026-12-30T13:03:45"
updated: "2026-12-30T13:03:45"
---

<!-- compiled_truth -->
## 定位

- 本项目是**通用全双工异步实时长思维链 agent 运行时的外壳**；宿主是外壳的一部分，不是运行时本体。
- `agent-runtime/` 是通用 agent 运行时，使用 Rust 开发；当前 `frontend`（闲聊 / Small Talk）是外壳的实验宿主。
- 运行时无 React/浏览器存储/网络依赖，目标同时编译原生桌面与 wasm；`runtime-core/` 负责推理协议/turn/trait，`engine/` 是具体推理引擎。

## 边界与约束

- 与具体 agent 无关的 prompt 不写死在运行时或 UI 代码，按模型档案放在外部 JSON（`frontend/config/models/*.json`）；档案含 `model_id`、语言、`supports_quick_reply` 与各阶段 prompt，不同模型可独立配置。
- 模块可插拔：`AgentModule`、`OutputPolicy`、`QuickReplyPolicy`、`PromptProvider` 通过 `AgentRuntime` 注册/编排；后续模型适配、裁决/校验、记忆、工具按同样方式接入。
- 正常回复保留身份回答（如“我是 AI 助手”），不再因 AI 自述过滤导致“你是谁”回复被删空；主动消息仍过滤 AI 自述/元话语。
- 已发出内容不删除：快答一旦显示即保留，完整回答从其续写/追加；有快答后不显示“正在思考”，不再重复重写覆盖。

## 已拆分（当前）

- Rust crate `agent-runtime/`：`language`、`dialogue`、`quick_reply`、`prompts`、`module`；测试通过。
- 外部模型 prompt 档案：`frontend/config/models/haidass-chat-2.0-146m-zh.json` / `-en.json`。
- 实验宿主已从外部档案加载 prompt 并按模型能力启用快答；完整回合编排仍在浏览器 store，待 wasm/原生绑定迁入。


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
