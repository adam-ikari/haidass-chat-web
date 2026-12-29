---
slug: architecture
title: System architecture
role: system architecture
updated: "2026-12-29T10:02:27"
---

# System architecture

## Overview

纯静态前端 + WebAssembly 推理引擎，无后端。

```mermaid
graph TD
  UI[web/index.html + style.css] --> APP[web/app.js]
  APP --> TOK[web/tokenizer.js<br/>BPE + special tokens + chat template]
  APP --> WASM[web/haidass_engine.wasm<br/>Rust SIMD128]
  APP --> MAN[manifest.json<br/>默认参数/示例/大小]
  APP --> W[weights.bin<br/>int8 per-row + f32 scales]
  CONV[scripts/convert.py] --> W
  CONV --> MAN
  COMMON[scripts/haidass_common.py] --> CONV
  COMMON --> REF[scripts/reference.py<br/>numpy 参考/校验]
  ENGINE[engine/src/lib.rs] --> WASM
```

## 模块

- `web/tokenizer.js`：从 `tokenizer.json` 构造字节级 BPE（GPT-2 regex 预分词 + merges），处理 added special tokens 与解码。
- `web/app.js`：模型选择（`?model=en|zh`）、流式下载权重到 WASM 内存、聊天 UI、prompt 拼接/裁剪（2048）、采样（temperature/top-p/重复惩罚，与官方 demo 一致）、停止/流式输出。
- `engine/src/lib.rs`：固定布局权重解析；embedding → 31 层（pre-norm attention + QK-Norm + partial RoPE + Canon 3-tap + value residual + head gate + O attention + SwiGLU MLP）→ 第 2 层前 ngram 查表 → final norm → tied lm_head；bf16 KV cache 与 raw-QKV 2 步历史。
- `scripts/convert.py`：从镜像下载 safetensors，校验 config 与引擎布局，量化生成 `weights.bin` 与 `manifest.json`（双模型）。
- `scripts/reference.py`：numpy 复刻，用于数值校验。

## Constraints

- WASM32 内存寻址与单线程 SIMD128；无 SharedArrayBuffer/COOP/COEP 依赖。
- 权重布局由 `engine/src/lib.rs` 与 `scripts/convert.py` 双向固定，必须一致；头部 64 字节自描述参数并校验。
- 每次只加载一个模型：切换模型通过整页重载释放 WASM 内存。
