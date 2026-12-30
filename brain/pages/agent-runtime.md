---
id: agent-runtime
title: "通用全双工异步实时长思维链 Agent 运行时（Rust）"
category: decision
status: active
tags: [agent, runtime, rust, full-duplex, long-cot, prompts]
created: "2026-12-30T13:03:45"
updated: "2026-12-30T22:12:24"
---

<!-- compiled_truth -->
## 运行时不变量与能力

- Sans-I/O 事件→动作状态机：`HostEvent`（Submit/Interrupt/ModelDelta/ModelDone/ModelError/BackgroundTick）与 `Action`（Generate/Cancel/VisibleDraft/CommitMessage/ThoughtDelta/ThoughtFinished/BackgroundDelta/BackgroundStepFinished/BackgroundFinished/BackgroundFailed/SetStatus/Failed）。
- 全双工：请求带 `request_id`/`turn_id`/`lane`（Chat/Stage）/`kind`（Quick/Full/Thinking/Background）；提交、打断与模型流可交错；取消在途请求，过期事件忽略；已提交文本只允许前缀扩展，快答被保留为完整回复前缀。
- 长思维链：对话中按 `ThinkingPolicy` 在 Stage lane 多步私有生成，仅产生 ThoughtDelta/ThoughtFinished 调试动作，不进入可见消息；空闲按 `BackgroundPolicy` 顺序执行本地模型组合步骤（预测/总结/候选/反思），实时发私密 Background 动作；都不自动写可见消息。
- 外部 profile：`ModelPromptProfile` 含 `model_id`、`language`、`thinking`、`background`、`modes`、`prompts`；`frontend/config/models/haidass-chat-2.0-146m-{zh,en}.json` 是唯一来源，运行时不硬编码 prompt、模式或路由判断。
- 快照：`SessionSnapshot` 保存配置、消息、背景 insights、最后输入；`Session::snapshot/restore` 与 bridge `export`/`restore` 供宿主持久化。
- 多会话：`Runtime` 提供 open/restore/close/dispatch/session_ids；桥接命令 `init/open/dispatch/close/snapshot/export/restore/module`，wasm ABI 为 `ar_alloc/ar_free/ar_request/ar_output_ptr/ar_output_len`；产物 `frontend/public/haidass_agent_runtime.wasm`。

## 可插拔特化模块（`specialized.rs`）

- `SpecializedModule`：`capability()` + `handle(ModuleRequest{capability,action,payload})`；`SpecializedRegistry` 按 capability 分发，未知模块/动作返回错误；`Runtime::invoke_module` 作为唯一调用入口；bridge `Command::Module` 读取 `result: Option<Value>`。
- `agent_mode`（`AgentModeModule`）：`resolve` 接收 `{route, modes, prompts, available_models}`，按 route 选模式、按可用模型与 fallback 选执行模型、拼 skill + prompt、生成 reply template（替换 `{{reply_system}}`、保留 `{{outline}}`），返回 `{id, skill, model, preferred_model, fallback_used, thinking{...}, reply_system, reply_template, output{kind,max_segments,segment_tokens,stop_on_eos,continuation_max_chars,continuation_interval_ms}}`。模式 = skill + 模型编排 + 思维链 + 输出策略的配置包；新增模式只改 profile JSON。
- `background_mind`：`clamp/relax/stimulate/spend/reset_for_message/tier/next_delay`；`next_delay` 接收可选 `min_delay_ms`（clamp 100..1800000），为实时档提供低延迟下限。
- `segmented_generation`：`plan`/`next_prompt`，按 EOS/最大段数决定是否继续及拼接续写提示；故事模式由它分段。
- `duplex_input`：`plan_submit`，忙时输入返回触发打断与 supplement 续写提示；宿主只执行返回计划。

## 测试

- Rust 41 项测试通过，覆盖事件动作、多步思维链、背景周期、快照导出、模块分发、`agent_mode` 解析、真实 zh/en profile 的 `modes` 解析、实时档 `min_delay_ms`。
- 浏览器验证：快答先于私有思考显示（`debugShowInner` 时间线出现“私有思考”前可见快答）；忙碌中发送新输入立即显示新气泡并保留已显示部分；随时新对话立即清空且 4 秒后无旧输出回写；设置四档主动节奏（实时/高/中/低）可选且移动端 390px 不溢出；缓存统计按实测缓存字节显示（256 MB 与缓存条目一致）。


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

- time: 2026-12-30T16:09:56
  kind: decision
  summary: "补充可插拔特化模块框架、外部模式配置与实时档背景节奏"
  source: "agent-runtime/src/specialized.rs, frontend/config/models/, 用户 2026-12-30 指示"
  affects: [agent-runtime]

- time: 2026-12-30T21:56:36
  kind: decision
  summary: "agent_mode.prompt_for 改为序列化 PromptConfig 后按 key 动态取字段，新增 profile prompt key 无需改 Rust；TS 宿主移除重复的 mode 解析 fallback，保持单一事实来源。"
  source: agent-runtime/src/specialized.rs
  affects: [agent-runtime]

- time: 2026-12-30T22:12:24
  kind: decision
  summary: "新增 turn_plan.compile 模块：按 route/mode/output/quick 能力/本地答案/知识图像工具与裁决置信度输出统一 TurnPlan（orchestration、executor、story、direct_answer、quick.enabled/keep_on_accept）；orchestration 兜底阈值与 route 覆盖从 decision.ts 移入运行时。"
  source: "agent-runtime/src/specialized.rs, agent-runtime/src/runtime.rs, frontend/src/lib/turn-plan.ts"
  affects: [agent-runtime, frontend-webgpu-duplex]
