---
id: wasm-browser-engine
title: "浏览器 WASM 推理引擎与双语模型部署"
category: decision
status: active
tags: [wasm, rust, quantization, haidass]
created: "2026-12-29T10:01:56"
updated: "2026-12-30T10:21:01"
---

<!-- compiled_truth -->
## 部署方案

在浏览器本地运行 Haidass-Chat-2.0-146M（英文）与 Haidass-Chat-2.0-146M-zh（中文），全部推理在浏览器内完成，无服务器；公网托管见 [[github-pages-deploy]]，前端与双工交互见 [[frontend-webgpu-duplex]]。

- 后端：优先 WebGPU（WGSL compute 移植全部算子），不可用或初始化失败自动回退 Rust→WASM SIMD128；两后端共用 int8 per-row 权重与 bf16 KV cache，语义对齐 `modeling_haidass.py`（QK-Norm、partial RoPE 32/64 half-split、3-tap Canon、Layer-0 value residual、per-head sigmoid gate、SwiGLU、第 2 层 bigram/trigram 查表、tied lm_head、EOS 文档边界）。
- 不用 transformers.js / ONNX Runtime / llama.cpp：Haidass 自定义算子不在其支持列表，自写 Rust WASM（48 KB）与 WGSL 更直接；WGSL 仅依赖浏览器 WebGPU 标准 API。
- 量化：矩阵按行对称 int8（151 MB/模型，原 BF16 296 MB），小向量 f32，ngram 索引 i64/i32；KV cache bf16；残差流 f32。与 fp32 numpy 参考 top-5 一致、cosine 0.99999。
- 双模型：en 与 zh 仅权重不同；`scripts/convert.py` 默认全自动生成 `web/model` 与 `web/model-zh`（可选 `--model en|zh`）；`hf-mirror.com` 默认、CI `huggingface.co`、支持 `HF_ENDPOINT`。
- 浏览器按浏览器语言选择唯一模型（`?model=en|zh` 覆盖）；每次打开页面都先停在确认页，只有用户点击“下载并开始聊天”后才发起模型/embed 请求并显示流量提示；不读取旧确认记录、不自动下载；缓存完整时确认页显示“开始聊天”且点击后不下载权重/embed。权重通过 Cache Storage（`haidass-model-v1`）缓存并按 `weightsId` 版本键清理旧缓存；Cache 不可用时退化为流式直读。
- 性能参考：WASM SIMD 单线程 prefill ~23 ms/token、decode 35–47 tok/s；WebGPU 在 SwiftShader 软件适配器下约 2.3 s/token（仅用于兼容性/数值验证，真实 GPU 更快）。

## 已知限制

- 权重首次下载约 151 MB；浏览器清缓存后需重新下载。
- 引擎布局固定于当前 146M 架构，换 checkpoint 需通过 `convert.py` 校验。
- WebGPU 后端需 secure context（HTTPS 或 localhost）；SwiftShader 下无 shader-f16，已避免依赖。


## Timeline

- time: 2026-12-29T10:01:56
  kind: decision
  summary: "Created this page: 浏览器 WASM 推理引擎与双语模型部署"
  source: "2026-12-29 实现会话"
  affects: [wasm-browser-engine]

- time: 2026-12-29T10:01:56
  kind: decision
  summary: "确定以自写 Rust->WASM SIMD 引擎 + int8 行量化部署双模型"
  source: "2026-12-29 实现会话"
  affects: [wasm-browser-engine]

- time: 2026-12-29T10:02:28
  kind: decision
  summary: "修正笔误并复述当前部署结论"
  source: "2026-12-29 实现会话"
  affects: [wasm-browser-engine]

- time: 2026-12-29T10:05:21
  kind: decision
  summary: "保持部署结论并指向 GitHub Pages 部署页"
  source: "2026-12-29 GitHub Pages 部署"
  affects: [wasm-browser-engine]

- time: 2026-12-29T10:12:17
  kind: decision
  summary: "补充浏览器按需下载与用户确认机制"
  source: "2026-12-29 浏览器用户体验调整"
  affects: [wasm-browser-engine]

- time: 2026-12-29T10:18:29
  kind: decision
  summary: "明确脚本全自动与浏览器确认的边界"
  source: "2026-12-29 需求澄清"
  affects: [wasm-browser-engine]

- time: 2026-12-29T10:23:04
  kind: decision
  summary: "加入浏览器 Cache Storage 权重缓存与版本键"
  source: "2026-12-29 浏览器缓存"
  affects: [wasm-browser-engine]

- time: 2026-12-29T11:11:57
  kind: decision
  summary: "补充 WebGPU 后端并收敛前端栈与测试结论"
  source: "2026-12-29 前端迁移"
  affects: [wasm-browser-engine]

- time: 2026-12-29T11:11:57
  kind: decision
  summary: "加入 WebGPU 后端与自动回退，前端迁移到 React/shadcn 栈"
  source: "2026-12-29 前端迁移与双工对话"
  affects: [wasm-browser-engine]

- time: 2026-12-29T14:02:05
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [wasm-browser-engine]

- time: 2026-12-30T10:21:01
  kind: note
  summary: "Rust engine 增加会话表 ABI：haidass_session_new/reset/forward/logits_ptr，多个 Engine 共享同一 Weights 指针区，各自 KV/hist/scratch/seq_pos；重建 frontend/public/haidass_engine.wasm。"
  source: "2026-12-30 全双工实现"
  affects: [wasm-browser-engine]
