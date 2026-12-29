---
id: langchain-vector-memory
title: "LangChain 向量记忆与上下文预算压缩"
category: decision
status: active
tags: [langchain, vector-memory, embeddings, context]
created: "2026-12-29T11:58:12"
updated: "2026-12-29T13:45:31"
---

<!-- compiled_truth -->
## 需求与原则

- 用户要求向量化记忆、使用 LangChain、不做文本摘要；后续升级为本地 BGE 专用 embedding，修复召回精度与注入格式。
- 旧轮次只作为向量进入 LangChain.js `MemoryVectorStore`，按相似度检索原始片段；不生成文本摘要。

## 当前实现

- **嵌入模型**：`scripts/convert_embed.py` 生成 `web/model-embed-zh`（`Xenova/bge-small-zh-v1.5`，512 维 q8，约 24.5 MB）和 `web/model-embed-en`（`Xenova/bge-small-en-v1.5`，384 维 q8，约 34.7 MB）；manifest 记录 modelId/repo/dim/queryPrefix/dtype/files/totalBytes。
- **本地加载**：`embed-model.ts` 用 `@huggingface/transformers` + `onnxruntime-web`（`allowRemoteModels=false`，本地 `ort/ort-wasm-simd-threaded.asyncify.{wasm,mjs}`），缺失文件下载到 `haidass-model-v1` 缓存并回传进度；`BgeEmbeddings extends Embeddings` 实现 query 前缀、CLS pooling、L2 normalize。加载失败回退主模型 token embedding（`haidass-token-v1`）。
- **持久化**：`memory.ts` schema v2 `{version:2, embedder, dim, items}`；`embedderId`/`embedderDim` 不匹配或旧 v1 丢弃；zod/结构校验；`localStorage` 键 `hd-memory-<key>`；上限 240 条，超出淘汰最旧；归一化内容去重。
- **切块与检索**：`context.ts` 的 `buildContext`：`reserve = min(max(maxNew,64), max(64, maxSeq-128))`、`promptBudget = maxSeq - reserve`、`memoryBudget = min(280, floor(promptBudget*0.2))`。旧轮次用 `Intl.Segmenter` 切句合并至最多约 220 字符；`MAX_SELECTED=5`；BGE 阈值 `MIN_SCORE=0.45`（fallback 阈值 0.18）；最多 3 轮预算拟合。
- **注入格式**：不把 `【相关记忆】` 追加到当前用户消息；改为独立历史轮次：`<|im_start|>user\n${memoryBlock}<|im_end|>\n<|im_start|>assistant\n${ack}<|im_end|>\n`（zh `以下是之前聊过的相关内容：` / `好的，我记得这些内容。`；en `Notes from earlier in our conversation:` / `Got it, I remember.`）；当前用户消息保持原文。
- **身份与表情**：身份隐藏轮次在记忆轮次之前注入（见 [[local-chat-product-experience]]）；助手纯 emoji 消息从上下文过滤。
- **安全截断**：只剩最新一条仍超预算时仅截断其内容（保留头 65% + 尾 35% 与 `…`），完整保留 `<|im_start|>role`、`<|im_end|>`、assistant 头；身份/记忆成本计入前缀预算。
- **UI**：设置“对话记忆”只显示已记住段数并可清空（二次确认）；新对话同时清空当前模型记忆；清除缓存不影响记忆；状态行使用“带回了 N 段记忆”等纯文案。

## 验证

- 长中文历史（事实“小明/荔枝”+ 长 filler）发送“我叫什么名字？我最喜欢什么水果？”：检索相关事实分数 0.76/0.714，无关 filler 最高 0.357；阈值 0.45 只选中相关记忆，回复包含“小明/荔枝”。
- 超长单条消息（14,414 字符，末尾“1+1等于几？”）：正常回复“等于2。”，持久化原文未截断，模板完整。
- 记忆 schema v2 含 embedder 标识；清空记忆/新对话仅删除当前模型 `hd-memory-zh`；BGE 模型文件随主模型缓存，离线刷新可用。


## Timeline

- time: 2026-12-29T11:58:12
  kind: decision
  summary: "Created this page: LangChain 向量记忆与上下文预算压缩"
  source: "2026-12-29 向量记忆与上下文压缩"
  affects: [langchain-vector-memory]

- time: 2026-12-29T11:58:12
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [langchain-vector-memory]

- time: 2026-12-29T13:45:31
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [langchain-vector-memory]
