---
slug: stack
title: Tech stack
role: tech-stack choices
updated: "2026-12-29T13:46:08"
---

# Tech stack

## Technology choices

| domain | candidates | decision | rationale |
|---|---|---|---|
| 前端框架 | 原生 JS / React / Vue | React 19 + TypeScript + Vite 8 | 组件化；Vite 构建到 `web/` |
| UI 系统 | 手写 CSS / Tailwind / shadcn/ui | Tailwind CSS v4 + shadcn/ui（Radix）+ lucide-react | 开源复用、可访问性由 Radix 保障；不造第二套组件 |
| 全局状态 | 组件 state / Redux / Zustand | Zustand 5 | engine/tokenizer/embedder/speech 放模块级变量 |
| 推理后端 | WebGPU WGSL / ORT Web / transformers.js / WASM | WebGPU 优先，WASM SIMD128 回退 | 自定义 Haidass 算子无现成运行时；WGSL 与 Rust 引擎对齐 |
| 权重精度 | BF16 / f16 / int8 per-row / int4 | int8 对称行量化 | 296 MB→151 MB；f32 残差、bf16 KV |
| 分词器 | 移植 tokenizer.json / 现成库 | 自写 JS 字节级 BPE | 与 HF tokenizers 一致，无额外依赖；词表无 emoji token |
| 模型加载/缓存 | 每次下载 / Cache Storage / IndexedDB | Cache Storage `haidass-model-v1` + 流式写入 | 命中零网络请求；离线可用；可清除 |
| 模型选择 | 同页双模型 / 整页重载 | 按语言选单模型，`?model=` 深链 | 只展示当前语言模型 |
| 嵌入/记忆 | 主模型 token embedding / 文本摘要 / BGE 向量 | LangChain.js `MemoryVectorStore` + 本地 BGE small（zh 512 / en 384 维 q8） | 检索阈值 0.45、最多 5 条；无文本摘要；schemav2 |
| 嵌入运行时 | 远程 API / ORT Web 远程 assets | `@huggingface/transformers` + 本地 `ort/` wasm | 无 jsdelivr 请求；离线可用；BGE 失败回退 token embedding |
| 对话模式 | 停止按钮 / 双工打断 | 双工式：生成中输入/说话可直接打断 | 无单独停止按钮；保留部分回复；语音 barge-in |
| 主动对话 | 仅被动回复 / 定时脚本 | 本地定时器 + 预判提示 + 开关/频率（30s/2m/10m） | 页面打开时静默预测下一句；未回复按周期积累想法；关闭可停 |
| 通知 | 服务端推送 / 浏览器通知 | 本地 Notification（SW 回退） | 纯静态站无服务端推送；页面关闭不通知 |
| 表情 | 模型生成 emoji / 外部图片 | 规则注入 emoji + 大号 emoji 表情消息 | 模型词表无 emoji；sticker 消息不进入模型上下文 |
| 身份 | system role / 隐藏轮次 | 隐藏 user/assistant 身份轮次 | ChatML 无 system；不污染用户消息与可见记录 |
| 持久化 | 无 / localStorage / IndexedDB | localStorage（消息/记忆/设置/身份/开关） | 小体量同步读写；消息最近 100、记忆 240 |
| PWA/离线 | 不安装 / 手写 SW / Workbox | 原生 manifest + 自写 Vite 插件生成 sw.js | 相对路径兼容 Pages；预缓存 app shell 与 `ort/`；`/model*` 由应用缓存 |
| 法律与许可 | 仅 README / 仅页面 / 双份 | 应用内 InfoDialog + 根目录 PRIVACY/TERMS/LICENSES/LICENSE | 确认页与设置可见；覆盖 GDPR/UK/Swiss/CCPA/LGPD/PIPL；应用 MIT，模型 Apache/MIT |
| 下载源 | huggingface.co / hf-mirror.com | 本地默认 hf-mirror（`HF_ENDPOINT` 覆盖），CI 用 huggingface.co | 本机镜像快；CI 直连稳定 |

## Open items

- 真实 GPU 性能调优（workgroup、合并 prefill、融合算子）；SwiftShader 仅验证。
- 可选的 WASM threads（需 COOP/COEP）。
- Web Speech API 浏览器差异；可评估离线 Whisper。
- 更长的历史/缓存管理（存储配额提示）与 BGE 召回评估。
- 第一性原理对话架构：将内部候选想法从“定时可见消息”演进为“内心状态 + 选择性外化/预测修复”，需单独设计。
