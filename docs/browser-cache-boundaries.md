# 浏览器缓存与本地存储边界

日期：2026-12-30

## 结论

浏览器端只有两类 Cache Storage、两类 IndexedDB 和一组 `localStorage` 键，边界互相独立：

| 存储层 | 名称 | 内容 | 清除方式 | 不受“清除缓存”影响 |
| --- | --- | --- | --- | --- |
| Cache Storage（应用壳） | `haidass-shell-<hash>` | Service Worker 预缓存的应用壳：HTML、JS/CSS、`ort/`、图标、manifest、`haidass_engine.wasm`；同源运行期 GET 资源 | 新版本 SW 激活时删除旧 `haidass-shell-*` | 聊天/记忆/知识包/模型缓存 |
| Cache Storage（模型） | `haidass-model-v1` | 主模型权重/配置、两个语言的嵌入模型、可选小型/慢速/故事/视觉/语音模型、断点续传分块、`__model-meta__`、外部下载源键（Hugging Face、hf-mirror、ModelScope） | 设置“下载与缓存 → 清除缓存”调用 `deleteModelWeightsFromCache()` 清空整个 cache | Service Worker 应用壳、IndexedDB、localStorage |
| IndexedDB | `haidass-knowledge-v1` | 知识包正文、版本与向量 | 设置中知识包“删除”或清除站点数据 | 模型缓存、聊天/设置 |
| IndexedDB | `haidass-attachments-v1` | 图片附件 Blob | 新对话清空附件或清除站点数据 | 模型缓存 |
| localStorage | `hd-*`（见下） | 聊天、记忆、设置、身份、对话状态、内心活动、主动对话/通知开关、引导、自动朗读、阅读标记、模型更新忽略签名、知识包安装标记、视觉开关 | 对应设置操作、新对话/清空记忆/清空缓存外操作或清除站点数据 | 模型缓存 |

## localStorage 键

- 会话/记忆：`hd-messages-<lang>`、`hd-memory-<lang>`、`hd-convo-<lang>`、`hd-inner-<lang>`
- 设置/身份：`hd-settings-<lang>`、`hd-identity-<lang>`、`hd-user-<lang>`、`hd-autospeak-<lang>`、`hd-onboard-<lang>`
- 主动/通知：`hd-proactive-<lang>`、`hd-proactive-freq-<lang>`、`hd-notify-<lang>`
- 模型/知识开关：`hd-vision-enabled-<lang>`、`hd-essential-knowledge-<lang>`、`hd-model-update-dismissed-<lang>`
- 已移除功能遗留清理：`hd-trust-vault-v1` 在 `frontend/src/main.tsx` 启动时删除，当前版本不再读写。

## 代码边界

- 应用壳 SW：`frontend/src/service-worker.template.js`。仅管理 `haidass-shell-*`；模型路径 `/model*/` 在 fetch 处理器中直接跳过，不进入 SW 缓存。
- 模型缓存：`frontend/src/lib/cache.ts` 的 `openModelCache()` 固定打开 `haidass-model-v1`；`deleteModelWeightsFromCache()` 删除该 cache 的全部条目，因此覆盖同源故事模型 `model-story/`、各语言模型目录、断点分块与全部外部下载源。
- 知识/附件：`frontend/src/lib/knowledge.ts`（`haidass-knowledge-v1`）与 `frontend/src/lib/attachments.ts`（`haidass-attachments-v1`），不使用 Cache Storage。
- 清除缓存动作：`frontend/src/store/useChatStore.ts` 的 `clearCache()` 只调用 `deleteModelWeightsFromCache()` 并重置模型缓存状态，不删除对话、记忆、设置、知识包、附件或 `hd-*` 本地键。
- 模型更新检测：`frontend/src/lib/model-updates.ts` 检查慢速、故事、视觉、小型计算与语音模型；需要更新的模型在设置按钮、模型下载分页与模型标题显示小红点。

## 验证记录

- 无头 Chromium（`http://127.0.0.1:8766/?model=zh`）清除缓存前：`haidass-model-v1` 包含主模型/嵌入/故事/可选模型和 `hf-mirror` 条目；`haidass-shell-*` 包含应用壳；IndexedDB 有 `haidass-knowledge-v1` 与 `haidass-attachments-v1`；localStorage 含聊天/设置/记忆键。
- 修复前问题：旧 `deleteModelWeightsFromCache()` 只匹配主模型目录、嵌入目录与 Hugging Face/hf-mirror，遗漏同源 `model-story/` 与 ModelScope 下载键；已改为清空整个专用 `haidass-model-v1` cache。
- 设置“清除缓存”实测：确认弹窗后 `haidass-model-v1` 从 347 项清零为 0；`haidass-shell-5065d789043e` 仍保留 28 项；IndexedDB `haidass-knowledge-v1`、`haidass-attachments-v1` 仍在；localStorage 中 `hd-messages-*`、`hd-settings-*`、`hd-identity-*`、`hd-convo-*` 等聊天/记忆/设置键保留；`hd-trust-vault-v1` 启动清理后为 null。
- 修复：清空缓存后通过 store 的 `modelCacheEpoch` 让设置页各模型分区重新检测状态，避免仍显示“已缓存”；并触发模型更新检查以清除过期红点。
- 需注意：清空模型缓存后刷新会回到首次下载确认页，需要重新下载当前语言主模型与嵌入模型；这是预期行为，不应影响聊天记录、记忆和设置。
