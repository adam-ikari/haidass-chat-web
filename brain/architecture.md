---
slug: architecture
title: System architecture
role: system architecture
updated: "2026-12-29T12:15:29"
---

# System architecture

## Overview

纯静态 React 前端 + WebGPU / WebAssembly 双后端推理，无后端服务器；对话、向量记忆与语音全部在浏览器本地完成。

```mermaid
graph TD
  UI[React + shadcn/ui + Tailwind] --> STORE[Zustand store]
  STORE --> LOADER[loader.ts<br/>manifest/tokenizer/缓存/后端选择]
  STORE --> CTX[context.ts<br/>预算/压缩/截断]
  STORE --> SPEECH[speech.ts<br/>流式 ASR/TTS/打断]
  STORE --> INF[inference.ts<br/>采样]
  CTX --> MEM[memory.ts<br/>LangChain MemoryVectorStore]
  MEM --> EMB[embeddings.ts + embedder.ts<br/>512维 token embedding]
  LOADER --> EMB
  LOADER --> GPU[engine/webgpu.ts<br/>WGSL kernels]
  LOADER --> WASM[engine/wasm.ts<br/>haidass_engine.wasm]
  STORE --> LS[localStorage<br/>确认/设置/消息/向量记忆/自动朗读]
  LOADER --> CACHE[Cache Storage<br/>权重 weightsId 键]
  CONV[scripts/convert.py] --> MODEL[web/model*<br/>weights/manifest/tokenizer]
  ENGINE[engine/src/lib.rs] --> WASM
  COMMON[scripts/haidass_common.py] --> CONV
  COMMON --> REF[scripts/reference.py]
```

## 模块

- `frontend/src/lib/config.ts`：模型选择（`?model` 或浏览器语言）、采样默认值与 clamp、按模型 localStorage 键（确认/设置/消息/记忆/自动朗读）。
- `frontend/src/lib/loader.ts`：manifest/tokenizer 加载、权重流式下载与 Cache Storage 边下边存、进度回调、WebGPU 优先/WASM 回退；流式期间保留权重前 19 MB 提取 token embedding 供本地向量记忆。
- `frontend/src/lib/engine/`：`webgpu.ts`（WGSL 全算子）、`wasm.ts`（SIMD128）、`weights.ts`（weights.bin 解析与 split）、`types.ts`。
- `frontend/src/lib/context.ts`：按 `maxNew` 预留生成窗口、保留最新轮次、超窗旧轮次切块入向量库、按相关度注入记忆、最新单条超长时安全截断内容并保留角色模板。
- `frontend/src/lib/embedder.ts` / `embeddings.ts` / `memory.ts`：模型自带 token embedding 均值池化为 512 维向量；`HaidassEmbeddings extends Embeddings`；LangChain.js `MemoryVectorStore` 存储、top-k 检索、`Intl.Segmenter` 切句、zod 校验持久化。
- `frontend/src/lib/speech.ts`：Web Speech API 连续流式识别（interim/final、自动重启）、生成中按句入队 `speechSynthesis`、全局 epoch 取消/打断。
- `frontend/src/lib/inference.ts`：采样（`sampleNext`、停止 token）。
- `frontend/src/store/useChatStore.ts`：全局状态与动作（确认门、加载/错误、设置、发送/双工打断、向量记忆计数/清空、流式朗读开关、新对话、清缓存、消息持久化）。
- `frontend/src/components/`：Header、ModelGate、LoadingPanel、ErrorPanel、ChatArea、Composer（麦克风/自动朗读）、SettingsDialog（参数/记忆/缓存）、ConfirmDialogs（新对话/清记忆/清缓存）。
- `frontend/public/manifest.webmanifest` + `public/icons/`、`src/service-worker.template.js` + `vite.config.ts` 的 `pwaServiceWorker()` 插件：生成 `sw.js`，预缓存 app shell 并支持离线启动；`/model*` 交由应用 Cache Storage 管理；见 [[pwa-offline-shell]]。
- `engine/src/lib.rs`：权重解析与前向；`scripts/convert.py`：下载 safetensors、校验布局、int8 行量化生成双模型。
- 依赖：React 19、Vite 8、Tailwind v4、shadcn/ui（Radix）、Zustand、lucide-react、`@langchain/core` + `@langchain/classic`（向量库）、`zod`。
- `brain/`：决策记忆（`brain` CLI 维护）。

## Constraints

- 权重 151 MB/模型、上下文 2048；单次只加载当前语言模型，跨语言用 `?model=` 重载。
- WebGPU 需 secure context；WGSL 仅 f32/bf16 打包，权重双 storage buffer 以适配 128 MiB 绑定上限；初始化失败自动回退 WASM。
- 权重布局由 `engine/src/lib.rs`、`frontend/src/lib/engine/weights.ts` 与 `scripts/convert.py` 三处一致，头部 64 字节自描述校验；前 19 MB embedding 前缀也被 `embedder.ts` 校验 magic/version。
- 向量记忆不做文本摘要：只把旧轮次切块嵌入为 512 维向量，检索向量相似度后注入原始片段；按模型隔离存 `hd-memory-<key>`（上限 240 条）。
- 语音依赖浏览器 Web Speech API（ASR 可用性因浏览器/网络而异），不支持时禁用/隐藏相关控件且不报错；朗读在生成过程中流式入队，语音/文字输入可打断。
- `web/` 是构建产物（Vite `emptyOutDir` 清空），模型由 `convert.py` 在构建后写入。
- PWA 全部使用相对路径以兼容 GitHub Pages 子路径；Service Worker 仅在 production 注册，缓存命名 `haidass-shell-<hash>`，不拦截 `/model*`，不删除应用模型缓存 `haidass-model-v1`。
