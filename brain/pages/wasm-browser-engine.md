---
id: wasm-browser-engine
title: "浏览器 WASM 推理引擎与双语模型部署"
category: decision
status: active
tags: [wasm, rust, quantization, haidass]
created: "2026-12-29T10:01:56"
updated: "2026-12-29T10:23:04"
---

<!-- compiled_truth -->
## 部署方案

在浏览器本地运行 Haidass-Chat-2.0-146M（英文）与 Haidass-Chat-2.0-146M-zh（中文），全部推理在 WASM 内完成，无服务器；公网托管见 [[github-pages-deploy]]。

- 引擎：自写 Rust crate `engine/` 编译为 `wasm32-unknown-unknown`（SIMD128，单线程），完整复刻 `modeling_haidass.py`：QK-Norm、partial RoPE(32/64 half-split)、3-tap Canon 卷积、Layer-0 value residual、per-head sigmoid gate、SwiGLU、第 2 层 bigram/trigram 精确查表、tied lm_head、EOS 文档边界。
- 不用 transformers.js / ONNX Runtime / llama.cpp：Haidass 架构不在其支持列表，算子（Canon、ngram 表、value residual、head gate、partial RoPE）需自实现，自写引擎更直接且产物体积小（48 KB wasm）。
- 量化：所有矩阵按行对称 int8（151 MB/模型，原 BF16 296 MB），小向量保持 f32，ngram 索引保持 i64/i32；KV cache 用 bf16；残差流/计算全程 f32。与 fp32 numpy 参考相比 top-5 logits 一致、cosine 0.99999。
- 双语：en 与 zh 两个 checkpoint 的 `config.json` 与 `tokenizer.json` 完全一致，仅 `model.safetensors` 不同；`scripts/convert.py` 按 `haidass_common.MODELS` 注册表生成 `web/model` 与 `web/model-zh`，UI 读取 manifest 中的默认采样参数、示例与占位文案。
- 脚本 vs 浏览器边界：工程脚本保持全自动，`python3 scripts/convert.py` 默认下载并转换两个模型，无选择/确认交互（可选 `--model en|zh` 只处理单个）；用户确认的要求仅针对浏览器页面按需下载大模型。
- 浏览器下载体验：模型较大，按需下载且需用户确认。未确认时只显示约 151 MB 的确认卡片，不发任何模型请求；点击确认后自动开始下载所选模型，一次只下载/加载一个；确认记录存于 `localStorage`（`hd-confirm-<key>`），之后同模型直接自动加载，另一未确认模型仍会询问。切换模型通过 `?model=en|zh` 整页重载释放旧 WASM 内存。
- 浏览器缓存：权重通过 Cache Storage（`haidass-model-v1`）边下载边缓存，键为 `weights.bin?v=<weightsId>`；`weightsId` 由 `convert.py` 计算权重 SHA-256 前 16 位写入 manifest。刷新/再次访问命中缓存（零网络请求，本地约 0.9 s 就绪）；版本变化时写入新键并清理旧键；设置面板可清除模型缓存；Cache API/配额不可用时退化为直接网络流式加载。缓存约占浏览器存储 151 MB/模型。
- 性能：prefill ~23 ms/token，decode 35–47 tok/s（单线程 SIMD128，2048 上下文），无需 COOP/COEP。
- 拉取源：本地默认 `https://hf-mirror.com`，CI 使用 `https://huggingface.co`；均带 User-Agent 头；大文件不入库（`.gitignore`）。

## 已知限制

- 单线程，未做批量 prefill 优化（prompt 逐 token 前向，但通过 JS 分片保持 UI 响应）。
- 首次访问仍需下载约 151 MB；之后依赖 Cache Storage，若被浏览器清理仍需重新下载。
- 引擎布局按当前 146M 架构固定，换 checkpoint 需 `convert.py` 校验通过。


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
