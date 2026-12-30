---
id: langchain-vector-memory
title: "LangChain 向量记忆与上下文预算压缩"
category: decision
status: active
tags: [langchain, vector-memory, embeddings, context]
created: "2026-12-29T11:58:12"
updated: "2026-12-31T07:52:22"
---

<!-- compiled_truth -->
## 需求与原则

- 用户要求向量化记忆、使用 LangChain、不做文本摘要；后续升级为本地 BGE 专用 embedding，修复召回精度与注入格式。
- 旧轮次只作为向量进入 LangChain.js `MemoryVectorStore`，按相似度检索原始片段；不生成文本摘要。
- 记忆/语义路由需要更强的本地语义模型：使用 BGE base v1.5，不用字符/正则规则替代推理。

## 当前实现

- **嵌入模型**：`scripts/convert_embed.py` 生成 `web/model-embed-zh`（`Xenova/bge-base-zh-v1.5`，768 维 q8，manifest `totalBytes=103309299`）和 `web/model-embed-en`（`Xenova/bge-base-en-v1.5`，768 维 q8，manifest `totalBytes=110795941`）；manifest 记录 modelId/sourceId/repo/dim/queryPrefix/dtype/files/totalBytes。目录名保持 `model-embed-zh/en`。
- **缓存版本**：`cache.ts` 的 `embedMetaUrl()` 指向 `model-embed-*/__embed_meta__`；`loadMemoryEmbedder()` 读取 meta，缺失或 `sourceId` 不一致时删除该语言 embed 缓存全部文件后重下，下载完写入 `{sourceId,dim}`；`getModelCacheState()` 同样校验 meta，旧 small 缓存返回 `outdated`。manifest 使用 `cache:'no-store'`，embed 文件下载使用 `cache:'reload'`，绕过旧 HTTP 缓存。清除模型缓存会按 `embedBaseUrl()` 前缀删除文件与 meta。
- **本地加载**：`embed-model.ts` 用 `@huggingface/transformers` + `onnxruntime-web`（`allowRemoteModels=false`，本地 `ort/ort-wasm-simd-threaded.asyncify.{wasm,mjs}`），缺失文件下载到 `haidass-model-v1` 缓存并回传进度；`BgeEmbeddings extends Embeddings` 实现 query 前缀、CLS pooling、L2 normalize。加载失败回退主模型 token embedding（`haidass-token-v1`）。
- **持久化与迁移**：`memory.ts` schema v2 `{version:2, embedder, dim, items}`；启动时若存储的 `embedder/dim` 与当前 active 不同且真实 BGE 已加载，则用新模型重新嵌入全部 `content` 并写回，保留用户记忆；fallback token embedder 下不覆盖旧数据。知识包 `knowledge.ts` 的 `refreshKnowledgeEmbeddings()` 在 `initMemory` 后运行：对 `embedderId/dim` 过期的已安装包用本地已存 text 重新嵌入并更新 entries/pack，保留 `enabled`。
- **切块与检索**：`context.ts` 的 `buildContext`：`reserve = min(max(maxNew,64), max(64, maxSeq-128))`、`promptBudget = maxSeq - reserve`、`memoryBudget = min(280, floor(promptBudget*0.2))`。旧轮次用 `Intl.Segmenter` 切句合并至最多约 220 字符；`MAX_SELECTED=5`；BGE 阈值 `MIN_SCORE=0.45`（fallback 阈值 0.18）；最多 3 轮预算拟合。
- **注入格式**：不把 `【相关记忆】` 追加到当前用户消息；改为独立历史轮次：`<|im_start|>user\n${memoryBlock}<|im_end|>\n<|im_start|>assistant\n${ack}<|im_end|>\n`（zh `以下是之前聊过的相关内容：` / `好的，我记得这些内容。`；en `Notes from earlier in our conversation:` / `Got it, I remember.`）；当前用户消息保持原文。
- **身份与表情**：身份隐藏轮次在记忆轮次之前注入（见 [[local-chat-product-experience]]）；助手纯 emoji 消息从上下文过滤。
- **安全截断**：只剩最新一条仍超预算时仅截断其内容（保留头 65% + 尾 35% 与 `…`），完整保留 `<|im_start|>role`、`<|im_end|>`、助手头；身份/记忆成本计入前缀预算。
- **Jev 语义路由**：`decision.ts` 复用同一 BGE base，`decision-vectors.ts` 已用 base 离线重生成（556 KB）；`DECISION_VECTORS['bge-base-zh-v1.5']` / `['bge-base-en-v1.5']` 提供 route/knowledge/image/complexity/orchestration 原型向量；embedderId 缺失时回退运行时嵌入（token fallback）。
- **UI**：设置“对话记忆”显示已记住段数，可“查看记忆”或清空（二次确认）；记忆页为宽版弹窗，列出条目角色/时间/内容、向量类型与维度，并可用同一 `MemoryVectorStore` 做语义搜索；打开记忆页时先关闭设置，不叠加二级模态框。新对话同时清空当前模型记忆；清除缓存不影响记忆；状态行使用“带回了 N 段记忆”等纯文案。界面模型大小按配置派生（zh 103 + 151 = 254 MB，en 111 + 151 = 262 MB），清除缓存说明动态插值。

## 验证

- 浏览器实测升级（旧 small cache 存在、无 meta）：确认页显示“需要更新，重新下载约 254 MB”；确认后下载 base 并写 meta `{sourceId:'bge-base-zh-v1.5',dim:768}`；再次刷新直接进入对话。
- 旧记忆迁移：localStorage 中 29 条 `bge-small-zh-v1.5`/512 维记忆刷新后变为 `bge-base-zh-v1.5`/768 维，条数保持 29，抽取向 768 长度。
- 知识包迁移：安装 `guide-zh` 得到 768 维/base 记录；手动将 pack/entries 改为 small/512 后刷新，恢复为 base/768 且 enabled 保持 true。
- 清除缓存：设置内清除后 Cache Storage 模型缓存 0 条；刷新回到“下载并开始聊天（约 254 MB）”，点击后重新下载并写回 meta。
- 早期临时基准（仅参考）：BGE small 路由 17/23，base 19/23；低置信度仍仲裁回 chat。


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

- time: 2026-12-30T07:59:18
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: "2026-12-30 BGE base 升级"
  affects: [langchain-vector-memory]

- time: 2026-12-30T07:59:18
  kind: decision
  summary: "升级本地嵌入/语义路由模型为 BGE base v1.5 (768维)，加入 embed 缓存版本 meta、HTTP 缓存刷新、旧记忆与旧知识包向量自动重嵌入"
  source: "2026-12-30 BGE base 升级"
  affects: [langchain-vector-memory]

- time: 2026-12-31T07:52:22
  kind: decision
  summary: "新增记忆可视化页面与语义搜索说明"
  source: "2026-12-31 记忆可视化页面"
  affects: [langchain-vector-memory]

- time: 2026-12-31T07:52:22
  kind: note
  summary: "新增只读记忆页：列出条目角色/时间/内容、向量类型与维度，复用 MemoryVectorStore 做语义搜索；设置→对话→查看记忆打开时关闭设置，避免二级模态框叠加。"
  source: "2026-12-31 记忆可视化页面"
  affects: [langchain-vector-memory]
