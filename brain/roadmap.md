---
slug: roadmap
title: Roadmap
role: milestones
updated: "2026-12-29T10:02:14"
---

# Roadmap

## Milestones

```mermaid
gantt
  title Roadmap
  dateFormat YYYY-MM-DD
  section 已完成
  引擎/量化/双语 Web 部署 :done, a1, 2026-12-29, 1d
  section 可选优化
  批量 prefill 提速 :a2, after a1, 3d
  WASM threads 可选路径 :a3, after a2, 3d
  IndexedDB 权重缓存 :a4, after a3, 2d
```

- 已完成：Rust WASM 引擎、int8 转换、双语模型（en/zh）、分词器、聊天 UI、浏览器 E2E 验证（见 [[wasm-browser-engine]]）。
- 待评估：批量 prefill、线程加速、本地缓存；均非当前使用阻塞项。
