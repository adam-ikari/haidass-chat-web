---
id: rust-portable-runtime
title: "可移植 Rust 独立推理运行时"
category: decision
status: active
tags: [rust, portability, runtime]
created: "2026-12-30T10:31:18"
updated: "2026-12-30T10:34:20"
---

<!-- compiled_truth -->
<current best understanding — replace this with the real content>

## Timeline

- time: 2026-12-30T10:31:18
  kind: decision
  summary: "Created this page: 可移植 Rust 独立推理运行时"
  source: "2026-12-30 用户目标"
  affects: [rust-portable-runtime]

- time: 2026-12-30T10:32:41
  kind: note
  summary: "渐进式迁移：不一次性替换前端或整体重写；每一步保持现有 Web 应用可运行可构建。先建零依赖 Rust runtime-core 协议/trait 与测试，再逐个把主模型会话、lane/取消、turn 提交、指标接入现有 worker 桥接，最后再接慢模型/长思考与目标形态（本地服务或原生壳按验证结果定）。"
  source: "2026-12-30 用户要求渐进式"
  affects: [rust-portable-runtime]

- time: 2026-12-30T10:34:20
  kind: decision
  summary: "目标形态分两步：第一步独立桌面程序采用 Tauri，复用现有 Web 界面，Rust 侧承载核心推理运行时；第二步用 GPUI 原生界面替换 Web 前端，Rust 运行时与协议保持不变。渐进迁移中不提前绑定 UI 框架，runtime-core 与 UI/传输层解耦。"
  source: "2026-12-30 用户确认"
  affects: [rust-portable-runtime]
