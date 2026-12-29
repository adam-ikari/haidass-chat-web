---
slug: stack
title: Tech stack
role: tech-stack choices
updated: "2026-12-29T12:15:29"
---

# Tech stack

## Technology choices

| domain | candidates | decision | rationale |
|---|---|---|---|
| 前端框架 | 原生 JS / React / Vue | React 19 + TypeScript + Vite 8 | 组件化、状态可测；Vite 构建到 `web/` |
| UI 系统 | 手写 CSS / Tailwind / shadcn/ui | Tailwind CSS v4 + shadcn/ui（Radix）+ lucide-react | 开源复用、可访问性/键盘/焦点由 Radix 保障；不造第二套组件 |
| 全局状态 | 组件 state / Redux / Zustand | Zustand 5 | 轻量全局 store；engine/tokenizer/embedder/speech 放模块级不可序列化变量 |
| 推理后端 | WebGPU WGSL / ONNX Runtime Web / transformers.js / WASM | WebGPU 优先，WASM SIMD128 回退 | 自定义 Haidass 算子无现成运行时支持；WGSL 与 Rust 引擎逐算子对齐，无额外依赖 |
| 权重精度 | BF16 / f16 / int8 per-row / int4 | int8 对称行量化 | 296 MB→151 MB；f32 残差、bf16 KV |
| KV cache | f32 / bf16 | bf16 packed u32 | 2048 上下文约 124 MB GPU / 约 124 MB WASM |
| 分词器 | 移植 tokenizer.json / 现成库 | 自写 JS 字节级 BPE | 与 HF tokenizers 12 组样例一致，无额外依赖 |
| 模型加载/缓存 | 每次下载 / Cache Storage / IndexedDB | Cache Storage（版本键）+ 流式写入 WASM/GPU | 避免 151 MB JSON/整块重复拷贝；命中零网络请求；可清除 |
| 模型选择 | 同页双模型 / 整页重载 | 按语言选单模型，`?model=` 深链 | 只展示当前语言内容，避免无关模型干扰与双份内存 |
| 对话模式 | 停止按钮 / 双工打断 | 双工式：生成中输入/说话可直接打断 | 无单独停止按钮；保留非空部分回复；支持语音 barge-in |
| 持久化 | 无 / localStorage / IndexedDB | localStorage（确认/设置/消息/向量记忆/自动朗读） | 小体量、同步读写；消息保留最近 100 条、记忆 240 条 |
| 上下文与记忆 | 固定 64 截断 / 文本摘要 / 向量检索 | LangChain.js `MemoryVectorStore` + 自模型 512 维 token embedding | 用户要求 LangChain、向量化记忆、不要文本记忆；零额外模型下载，zh/en 通用 |
| 嵌入 schema | 手写断言 / zod | zod 校验 `hd-memory-<key>`（version/dim/items/vec base64） | 损坏数据安全丢弃；@langchain/core 生态已用 zod |
| 语音 | Whisper/SpeechT5 模型 / Web Speech API | 浏览器原生 SpeechRecognition + SpeechSynthesis | 无额外模型/依赖，连续流式 ASR 与按句流式 TTS；不支持时优雅降级；仅 `onstart` 后报告 listening，带启动超时/静音退出 |
| PWA/离线 | 不安装 / 手写 SW / Workbox | 原生 manifest + 自写 Vite 插件生成 sw.js（无新增依赖） | 相对路径兼容 Pages 子路径；预缓存 hashed app shell 与 wasm，离线可启动；`/model*` 仍由应用 Cache Storage 管理，避免重复缓存 151 MB 权重；installability 无错误 |
| 下载源 | huggingface.co / hf-mirror.com | 本地默认 hf-mirror（`HF_ENDPOINT` 覆盖），CI 用 huggingface.co | 本机镜像快；CI 直连稳定 |

## Open items

- 真实 GPU 性能调优（workgroup 形状、合并 prefill、融合算子）；SwiftShader 仅作兼容性验证。
- 可选的 WASM threads（需 COOP/COEP）。
- Web Speech API 的浏览器差异：Chrome ASR 可能依赖在线服务；后续可评估 transformers.js Whisper 作为离线可选后端。
- 更长的历史/缓存上限管理（存储配额提示）与向量记忆容量/召回评估。
