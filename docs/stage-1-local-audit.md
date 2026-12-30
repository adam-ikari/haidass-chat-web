# 阶段 1 本地信任根审计

日期：2026-12-30

## 审计结论

当前应用是纯本地优先：没有远程推理客户端、账号系统或上传接口。默认聊天、记忆、身份、附件和设置只写入本机 `localStorage` / IndexedDB / Cache Storage。

| 能力 | 代码位置 | 联网行为 | 失败回退 |
| --- | --- | --- | --- |
| 路由/裁决 | `frontend/src/lib/decision.ts` | 无；本地 BGE 嵌入 + 离线原型向量 | 嵌入不可用时 `source: 'unavailable'`，保守回退聊天 |
| 对话状态/内心/记忆 | `frontend/src/lib/conversation.ts`、`memory.ts`、`store/useChatStore.ts` | 无 | 本地存储不可用时仅内存 |
| 主模型聊天 | `frontend/src/lib/chat-worker.ts`、`engine/` | 无；权重来自本地缓存 | WebGPU 失败回退 WASM（引擎注册表协商） |
| 慢模型/MTP | `frontend/src/lib/slow-runtime.ts`、`slow-mtp.ts`、`slow-speculative.ts` | 仅首次下载模型；无远程推理 | MTP/慢模型失败回退普通解码；无 WebGPU 不加载 |
| 模型/知识包下载 | `cache.ts`、`knowledge.ts`、`small-model.ts` | 用户确认后下载静态资源/模型 | 网络失败读缓存或报错；不自动云端推理 |
| 语音 | `speech.ts`、`speech-worker.ts` | 仅本地模型下载；识别用本地 Whisper | 不支持离线识别则关闭语音输入，不回退云端 |

## 默认关闭与隐私边界

- 没有外发任务包、节点市场或远程模型开关；新增能力必须以默认关闭的配置项加入。
- 本地数据中 `hd-messages-*`、`hd-memory-*`、`hd-identity-*`、`hd-convo-*`、`hd-inner-*`、`hd-settings-*` 不参与任何网络请求体。
- 模型下载请求只包含静态文件 URL，不携带对话或身份数据。
- 唯一的网络请求类型是静态资源/模型下载与外部下载源检查；`fetch` 调用位于 `cache.ts`、`knowledge.ts`、`small-model.ts`、`loader.ts`、`tokenizer.ts`、`embed-model.ts`、`vision.ts`、`engine/wasm.ts` 等加载路径。

## 验证记录

执行的检查（2026-12-30）：

```bash
cd frontend && npx tsc -b --pretty false
cd frontend && npm run lint
cd frontend && npm run test
cd frontend && npx vite build --emptyOutDir false
cargo test --manifest-path runtime-core/Cargo.toml
cargo fmt --check --manifest-path runtime-core/Cargo.toml
```

- `tsc -b`：通过。
- `lint`：通过，仅既有 `src/components/ui/badge.tsx:48`、`src/components/ui/button.tsx:66` 两条 fast-refresh 警告。
- `npm test`：11 项通过（项目白名单/权限、E2EE 记录、撤销/轮换、离线合并、加入同步、备份恢复、清单回滚）。
- `vite build`：通过。
- `cargo test`：12 项通过；`cargo fmt --check`：通过。
- 浏览器 smoke：无头 Chromium 加载页面、发送消息完成本地回复；慢模型选项在无 WebGPU adapter 环境隐藏。

## 未验证与风险

- 真实 WebGPU adapter 下的慢模型/MTP 投机解码与回退路径尚未在真实 GPU 验证。
- 阶段 2 的密码模块已接入设置页 UI 与本地加密 vault，但同步仍靠手工复制 JSON 包，尚无自动网络传输、独立安全审计或大规模存储配额测试；不应向用户宣称完整去中心化项目组服务已可用。
- 浏览器界面验证：无头 Chromium 在 `?model=zh` 下创建项目、写入加密记录、错误口令拒绝、正确口令解锁、轮换密钥、导出加密备份、删除后从备份恢复；另起独立 origin 验证成员身份、公钥包、owner 添加成员、同步包双向导入与成员记录解密。
- 终端被攻破、浏览器 XSS、owner 私钥丢失、撤销前旧密钥的既有密文保护不在本阶段保证范围内。
