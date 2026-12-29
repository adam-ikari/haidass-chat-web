---
slug: architecture
title: System architecture
role: system architecture
updated: "2026-12-29T11:12:14"
---

# System architecture

## Overview

纯静态 React 前端 + WebGPU / WebAssembly 双后端推理，无后端服务器。

```mermaid
graph TD
  UI[React + shadcn/ui + Tailwind] --> STORE[Zustand store]
  STORE --> LOADER[loader.ts<br/>manifest/tokenizer/缓存/后端选择]
  LOADER --> GPU[engine/webgpu.ts<br/>WGSL kernels]
  LOADER --> WASM[engine/wasm.ts<br/>haidass_engine.wasm]
  STORE --> INF[inference.ts<br/>prompt/采样]
  STORE --> LS[localStorage<br/>确认/设置/消息]
  LOADER --> CACHE[Cache Storage<br/>权重 weightsId 键]
  CONV[scripts/convert.py] --> MODEL[web/model*<br/>weights/manifest/tokenizer]
  ENGINE[engine/src/lib.rs] --> WASM
  COMMON[scripts/haidass_common.py] --> CONV
  COMMON --> REF[scripts/reference.py]
```

## 模块

- `frontend/src/lib/config.ts`：模型选择（`?model` 或浏览器语言）、采样默认值与 clamp、按模型 localStorage 键（确认/设置/消息）。
- `frontend/src/lib/loader.ts`：manifest/tokenizer 加载、权重流式下载与 Cache Storage 边下边存、进度回调、WebGPU 优先/WASM 回退。
- `frontend/src/lib/engine/`：`webgpu.ts`（WGSL 全算子）、`wasm.ts`（SIMD128）、`weights.ts`（weights.bin 解析与 split）、`types.ts`。
- `frontend/src/lib/inference.ts`：聊天模板拼接、prompt 裁剪、屏蔽/重复惩罚/temperature/top-p 采样。
- `frontend/src/store/useChatStore.ts`：全局状态与动作（确认门、加载/错误、设置、发送/双工打断、新对话、清缓存、消息持久化）。
- `frontend/src/components/`：Header、ModelGate、LoadingPanel、ErrorPanel、ChatArea、Composer、SettingsDialog、ConfirmDialogs。
- `engine/src/lib.rs`：权重解析与前向；`scripts/convert.py`：下载 safetensors、校验布局、int8 行量化生成双模型。
- `brain/`：决策记忆（`brain` CLI 维护）。

## Constraints

- 权重 151 MB/模型、上下文 2048；单次只加载当前语言模型，跨语言用 `?model=` 重载。
- WebGPU 需 secure context；WGSL 仅 f32/bf16 打包，权重双 storage buffer 以适配 128 MiB 绑定上限；初始化失败自动回退 WASM。
- 权重布局由 `engine/src/lib.rs`、`frontend/src/lib/engine/weights.ts` 与 `scripts/convert.py` 三处一致，头部 64 字节自描述校验。
- `web/` 是构建产物（Vite `emptyOutDir` 清空），模型由 `convert.py` 在构建后写入。
