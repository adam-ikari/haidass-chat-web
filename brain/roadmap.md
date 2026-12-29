---
slug: roadmap
title: Roadmap
role: milestones
updated: "2026-12-29T11:24:12"
---

# Roadmap

## Milestones

```mermaid
gantt
  title Roadmap
  dateFormat YYYY-MM-DD
  section 已完成
  WASM 引擎/量化/双语部署 :done, a1, 2026-12-29, 1d
  React/shadcn/Tailwind/Zustand 迁移 :done, a2, 2026-12-29, 1d
  WebGPU 后端 + WASM 回退 :done, a3, 2026-12-29, 1d
  双工打断/持久化/缓存与线上复测 :done, a4, 2026-12-29, 1d
  section 可选优化
  真实 GPU kernel 调优/合并 prefill :a5, after a4, 3d
  WASM threads 可选路径 :a6, after a5, 3d
  存储配额与历史管理增强 :a7, after a6, 2d
```

- 已完成：Rust WASM 与 WGSL WebGPU 双后端、int8 转换、双模型按语言单模型呈现、确认门与 Cache Storage 缓存、React/shadcn/Tailwind/Zustand 前端、双工打断、消息持久化、GitHub Pages CI/CD 与线上验证（见 [[wasm-browser-engine]]、[[frontend-webgpu-duplex]]、[[github-pages-deploy]]）。
- 待评估：真实 GPU 性能调优、WASM threads（需 COOP/COEP）、存储配额与历史管理；均非当前阻塞项。
