---
slug: stack
title: Tech stack
role: tech-stack choices
updated: "2026-12-29T10:02:14"
---

# Tech stack

## Technology choices

| domain | candidates | decision | rationale |
|---|---|---|---|
| 推理运行时 | transformers.js / ONNX Runtime Web / llama.cpp wasm / 自写 Rust→WASM | 自写 Rust→wasm32（SIMD128） | Haidass 自定义算子（Canon、ngram 表、value residual、head gate、partial RoPE）均不受支持；自写约 600 行即可逐算子复刻，wasm 仅 48 KB |
| 权重精度 | BF16 / f16 / int8 per-row / int4 | int8 对称行量化 | 296 MB → 151 MB，加载更快；对 logits 影响小（cosine 0.99999，top-5 一致）；WASM 无原生 bf16 算术 |
| KV cache | f32 / bf16 | bf16（与官方一致） | 2048 上下文下 31 层×2×8×64×2048 约 130 MB（f32 为 260 MB） |
| 分词器 | 移植 tokenizer.json / 现成库 | 自写 JS 字节级 BPE | 无依赖、体积小；与 HF tokenizers 12 组样例逐 token 一致 |
| 模型加载 | fetch 整体 ArrayBuffer / 流式写入 WASM 内存 / IndexedDB | fetch 流式写入 WASM 内存 + 进度条 | 避免双份 151 MB 峰值；后续可加缓存 |
| 模型切换 | 同页保留双模型 / 整页重载 | 整页重载（`?model=en|zh`） | WASM 内存无法缩容，重载最省内存且实现简单 |
| 下载源 | huggingface.co / hf-mirror.com | hf-mirror.com（可用 HF_ENDPOINT 覆盖） | 直连在本机极慢（~10 KB/s）；镜像实测数 MB/s，需 User-Agent |
| 中文支持 | 英文模型硬跑中文 / 官方 -zh checkpoint | 引入 `Haidass-Chat-2.0-146M-zh` | 两模型 config/tokenizer 完全一致，引擎零改动；官方 -zh 经中文预训练与对齐 |

## 决策图

```mermaid
graph LR
  D[浏览器本地推理] --> R1[自写 Rust WASM]
  D --> R2[ONNX Runtime Web]
  D --> R3[transformers.js]
  R1 --> P[采用：整算子复刻 + int8 行量化]
  R2 --> X1[需自定义算子/导出图]
  R3 --> X2[不支持 Haidass 架构]
```

## Open items

- 批量 prefill 优化（当前逐 token，60 token 输入约 1.4 s）。
- WASM threads 可选加速（需 COOP/COEP）。
- IndexedDB 权重缓存避免重复下载 151 MB。
