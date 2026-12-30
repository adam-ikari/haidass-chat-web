---
id: rust-portable-runtime
title: "可移植 Rust 独立推理运行时"
category: decision
status: active
tags: [rust, portability, runtime]
created: "2026-12-30T10:31:18"
updated: "2026-12-30T10:39:05"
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

- time: 2026-12-30T10:35:16
  kind: decision
  summary: "浏览器端与原生程序长期并行维护，并预留移动端。Rust runtime-core 必须编译到 wasm32 与原生目标，核心不含 UI/平台 API；存储、通知、音频、文件/模型缓存、后台执行做可插拔 trait/能力协商；传输协议支持 wasm worker postMessage、Tauri IPC、mobile bridge，带版本握手与共享约定测试。UI 壳并行：Web/PWA、Tauri desktop（复用 Web UI）、GPUI desktop（替换 Web UI 的桌面阶段）；GPUI 当前不覆盖移动端，移动端用 Tauri v2 mobile 或原生壳，只复用 Rust core。"
  source: "2026-12-30 用户确认"
  affects: [rust-portable-runtime]

- time: 2026-12-30T10:35:38
  kind: note
  summary: "阶段明确：浏览器端与桌面原生长期并行；阶段1 Tauri 桌面（复用现有 Web UI + Rust core）；阶段2 GPUI 桌面替换 Web UI；阶段3 移动端（Tauri mobile 或原生壳，复用同一 Rust core）。移动端需求前置影响 core 设计（wasm/native 双编译、内存/会话上限、后台挂起、通知/音频/存储平台 trait），但不提前实现移动壳。"
  source: "2026-12-30 用户澄清"
  affects: [rust-portable-runtime]

- time: 2026-12-30T10:37:36
  kind: note
  summary: "用户最终方向：原生开发统一使用 qzjs（~/project/qzjs）。核查现状：qzjs 是 C99 嵌入式 JS 运行时（QuickJS-ng + libuv + WinterTC polyfill），C 宿主 API（qz_create/qz_destroy/qz_post_message/qz_recv_message 邮箱 JSON）、编译期扩展 qz_ext_t、Worker/多上下文、WAMR、serve/fetch/TLS/fs/storage、qzc TS→wasm；无 GUI/WebView/mobile 层；brain platform-support 明定仅 Linux 不承诺 macOS/Windows/mobile（2026-10-03）。因此：qzjs 不能直接替代 UI 壳；与 Rust-only 方向存在边界需定：Rust 推理核心作为 qzjs 扩展/静态库或子进程，qzjs 作为原生宿主运行时/JS 层；或 qzjs 后续扩展跨平台与 GUI。待确认 qzjs 在桌面/移动端的定位后再定迁移路径；当前保持 runtime-core 平台无关，不绑定 Tauri/GPUI/qzjs 依赖。"
  source: "2026-12-30 查看 ~/project/qzjs"
  affects: [rust-portable-runtime]

- time: 2026-12-30T10:39:05
  kind: decision
  summary: "最终原生统一应用框架 = qzjs + GPUI 扩展：qzjs 作为 C99/WinterTC 运行时与宿主/脚本层，GPUI 作为 Rust 原生 UI 层，二者组成统一应用框架；Web 端继续并行维护。本项目的 Rust 推理核心保持平台无关、UI/传输解耦，原生侧通过 C ABI/扩展或 JSON 邮箱接入 qzjs+GPUI，浏览器侧继续 wasm worker；Tauri/GPUI 独立壳方案退居过渡。移动端仍为阶段 3，GPUI/跨平台支持需后续补齐。"
  source: "2026-12-30 用户确认"
  affects: [rust-portable-runtime]
