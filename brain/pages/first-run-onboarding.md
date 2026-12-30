---
id: first-run-onboarding
title: "首次使用引导、下载与权限"
category: decision
status: active
tags: [onboarding, download, knowledge, permissions]
created: "2026-12-30T09:40:57"
updated: "2026-12-30T14:55:31"
---

<!-- compiled_truth -->
## 首次下载

- 首次使用必须内容只给一个下载入口：ModelGate 一次点击后依次下载主模型权重、记忆/语义路由嵌入模型，并自动安装当前语言的必要知识库；不出现第二个下载许可或知识库手动选择步骤。
- 主模型权重与嵌入大文件按 8 MB Range 分块持久化到 Cache Storage；中断后下次只请求缺失分块和未完成文件。`getModelCacheState` 识别分块完成/部分状态。
- 嵌入文件下载先写入 `{sourceId,dim,partial:true}` 元数据标记再下载，防止中断后旧迁移逻辑清空部分分块；完成后覆盖为最终元数据。
- 不支持 Range 的静态服务回退普通流式下载（无法续传，但可用）；生产 GitHub Pages 支持 Range。
- 必要知识库（`guide-zh` / `guide-en`，manifest 标记 `essential: true`）在首次加载时自动 `installKnowledgePack`，显示名为“基础知识库”/“Basic knowledge base”。
- `installEssentialKnowledgePacks` 完成后写 `hd-essential-knowledge-<lang>` 标记；用户删除/停用后刷新不会静默重装。

## 引导流程

- 总步骤 4：1 ModelGate（首次显示“首次使用 · 第 1 步 / 共 4 步：下载本地内容”）→ 2 聊天方式（名字、主动对话/节奏、朗读）→ 3 本地内容与设备要求（必需/可选项、大小、性能/内存/设备限制、知识库说明）→ 4 权限（通知、麦克风）。
- 模型大小、时长从配置或 spec 派生，不在文案硬编码；可选模型不在引导中下载。
- 通知/麦克风在点击“保存并开始聊天”的手势内并行申请；拒绝或不支持时提示原因，仍可聊天并可稍后在浏览器站点设置修改。麦克风只本地处理，不回落云端。
- 文案遵循“不暴露内部名词”：不出现 WebGPU/CPU、代码、模型名、API、沙箱等；用“支持硬件加速的设备更快/普通计算较慢”。不强调“一次确认”；首次下载说明为“包含基础知识库；中断后会接着下载。”


## Timeline

- time: 2026-12-30T09:40:57
  kind: decision
  summary: "Created this page: 首次使用引导、下载与权限"
  source: "2026-12-30 首次引导与下载实现"
  affects: [first-run-onboarding]

- time: 2026-12-30T09:40:57
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: "2026-12-30 首次引导实现"
  affects: [first-run-onboarding]

- time: 2026-12-30T09:40:57
  kind: decision
  summary: "实现首次引导四步、必要知识库自动安装、分块续传下载、手势内权限申请与文案收紧"
  source: "2026-12-30 首次引导实现"
  affects: [first-run-onboarding]

- time: 2026-12-30T10:02:44
  kind: note
  summary: "知识包内容/字节变化必须同步提升 manifest 与 JSONL 版本号；已安装必要知识包版本不同自动更新并保留停用状态，删除标记不重装。慢模型改为 Qwen3.5-0.8B q4f16，仅 WebGPU 设备显示/运行，无 WebGPU 不回退 WASM；Transformers.js 不暴露 hidden state，MTP 投机解码尚未接入。"
  source: "2026-12-30 评审修正"
  affects: [first-run-onboarding]

- time: 2026-12-30T10:21:01
  kind: note
  summary: "加载器重构为下载权重字节后转入 chat-worker；WASM 资源在 worker 按 ../haidass_engine.wasm 解析；无 WebGPU 时走共享权重 WASM 双会话，慢模型仍仅 WebGPU。"
  source: "2026-12-30 全双工实现"
  affects: [first-run-onboarding]

- time: 2026-12-30T14:55:31
  kind: decision
  summary: rename onboarding proactive frequency label to rhythm
  source: "2026-12-30 主动节奏文案"
  affects: [first-run-onboarding]
