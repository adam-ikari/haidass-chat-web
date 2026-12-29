---
id: langchain-vector-memory
title: "LangChain 向量记忆与上下文预算压缩"
category: decision
status: active
tags: [langchain, vector-memory, embeddings, context]
created: "2026-12-29T11:58:12"
updated: "2026-12-29T11:58:12"
---

<!-- compiled_truth -->
## 需求与原则

- 用户要求优化上下文压缩、增加记忆层，明确要求**向量化记忆**、**使用 LangChain**、**不要使用文本记忆**，并尽可能复用开源库/标准 API，保持 DRY。
- 结果：不做 LLM 文本摘要记忆；旧轮次只作为嵌入向量进入 LangChain.js 向量库，按向量相似度检索原始片段注入当前提示。

## 实现

- **嵌入**：`frontend/src/lib/embedder.ts` 从 `weights.bin` 前 19,021,888 字节（64 字节头 + `V*4` scales + `V*H` int8）提取模型自带 token embedding 表；`embedTokens` 对 token 行做均值池化并 L2 归一化，得到 **512 维** Float32 向量。zh/en 通用、零额外模型下载。`loader.ts` 在流式读取时仅保留该前缀（GPU 路径直接 `gpuBytes.subarray(0, EMBED_PREFIX_BYTES)`），`Runtime.embedder` 提供给 store。
- **LangChain 适配**：`frontend/src/lib/embeddings.ts` 的 `HaidassEmbeddings extends Embeddings`（`@langchain/core/embeddings`）实现 `embedDocuments` / `embedQuery`。
- **向量存储**：`frontend/src/lib/memory.ts` 使用 `@langchain/core/documents` 的 `Document` 与 `@langchain/classic/vectorstores/memory` 的 `MemoryVectorStore`（余弦相似度），将嵌入块持久化到 `localStorage` `hd-memory-<key>`（`{version:1, dim:512, items:[{id, role, content, ts, vec(base64 Float32)}]}`），用 `zod` 校验读取；按模型隔离；上限 240 条，超出淘汰最旧条目；按归一化内容去重。
- **切块与压缩时机**：`frontend/src/lib/context.ts` 的 `buildContext` 每次发送前按预算组装提示。`reserve = min(max(maxNew,64), max(64, maxSeq-128))`，`promptBudget = maxSeq - reserve`，`memoryBudget = min(320, floor(promptBudget*0.2))`；从最新消息向前保留完整轮次，淘汰的最旧消息用 `Intl.Segmenter` 切句（长句 220 字符再切块，过滤纯标点/空白）后调用 `addMessagesToMemory` 嵌入入库；随后重新检索（最多 3 轮拟合）。
- **检索注入**：按最新用户消息 `similaritySearchWithScore` 取 top-20，过滤 `score < 0.18`，最多选 8 条且总块 token ≤ memoryBudget；格式为 `【相关记忆】- 用户/助手：...【当前消息】`（英文对应 `[Relevant memory]` / `[Current message]`），作为当前 user 消息前缀注入，不改变可见消息与持久化原文。
- **安全截断**：不再 `slice(ids.length - maxSeq)` 砍掉模板。历史超预算时从最旧消息开始移入向量记忆；若只剩最新一条仍超预算，只用 `truncateContent` 对其内容按 token 保留头 65% + 尾 35%（中间 `…`），完整保留 `<|im_start|>role` / `<|im_end|>` / assistant 头；否则丢失角色标签。
- **状态与 UI**：`useChatStore` 在 `loadModel` 初始化向量库并记录 `memoryCount`；回复完成状态在有检索命中时附加 `使用了 N 条向量记忆` / `N vector memories used`；设置面板新增“对话记忆（向量检索）”区显示条数并可清空（AlertDialog `clearMemory` 二次确认）；新对话同时清空消息与当前模型向量记忆；清除缓存不影响记忆；另一模型 key 不受影响。
- **提示**：`inference.ts` 移除旧的 `buildPrompt` 与裁剪逻辑，统一由 `context.ts` 负责；`memory.ts` 同时负责切句、嵌入、检索、持久化，避免重复实现。

## 验证

- 长中文历史（事实“小明/荔枝”+ 长 filler 超过 2048）发送“我叫什么名字？我最喜欢什么水果？”：`hd-memory-zh` 生成 13 条 512 维向量条目（每条 base64 解码 2048 字节），状态显示使用向量记忆，模型回复包含“小明/荔枝”。
- 超长单条用户消息（14,414 字符，末尾“1+1等于几？”）：请求正常完成回复“等于2。”，持久化的用户消息原文未被截断，模板未损坏。
- 设置显示记忆条数；清空记忆/新对话均仅删除当前模型 `hd-memory-zh`，`hd-memory-en` 保持不变。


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
