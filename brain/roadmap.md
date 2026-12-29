---
slug: roadmap
title: Roadmap
role: milestones
updated: "2026-12-29T12:26:37"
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
  上下文压缩 + LangChain 向量记忆 :done, a5, 2026-12-29, 1d
  流式语音 ASR/TTS 与全双工 :done, a6, 2026-12-29, 1d
  PWA 安装与离线应用壳 :done, a7, 2026-12-29, 1d
  语音监听状态修复（启动超时/静音退出） :done, a8, 2026-12-29, 1d
  实时端点检测与打字即时打断 :done, a9, 2026-12-29, 1d
  移动端 UI 适配与触控/安全区优化 :done, a10, 2026-12-29, 1d
  section 可选优化
  真实 GPU kernel 调优/合并 prefill :b1, after a6, 3d
  WASM threads 可选路径 :b2, after b1, 3d
  存储配额与历史/记忆容量管理 :b3, after b2, 2d
  离线语音（transformers.js Whisper）评估 :b4, after b3, 3d
```

- 已完成：Rust WASM 与 WGSL WebGPU 双后端、int8 转换、双模型按语言单模型呈现、确认门与 Cache Storage 缓存、React/shadcn/Tailwind/Zustand 前端、双工打断、消息持久化、GitHub Pages CI/CD 与线上验证（见 [[wasm-browser-engine]]、[[frontend-webgpu-duplex]]、[[github-pages-deploy]]）。
- 已完成（新）：按 `maxNew` 预算的上下文压缩、LangChain.js `MemoryVectorStore` + 512 维本地 token embedding 向量记忆（无文本摘要）、浏览器 Web Speech API 连续流式识别/按句流式朗读与全双工打断；PWA 可安装与离线应用壳；语音监听仅在 `onstart` 后显示并带启动超时/静音自动关闭、900ms 静音端点自动提交、打字即时打断；移动端安全区、44px 触控、16px 输入与吸底设置栏（见 [[langchain-vector-memory]]、[[streaming-voice-duplex]]、[[pwa-offline-shell]]）。
- 待评估：真实 GPU 性能调优、WASM threads（需 COOP/COEP）、存储配额与历史/记忆容量、离线语音模型可选路径；均非当前阻塞项。
