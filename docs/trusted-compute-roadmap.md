# 本地信任根与可选算力网络路线图

状态：阶段 1 已验证；阶段 2 核心密码/白名单/同步协议已落地为纯本地模块，UI 与传输层未完成；阶段 3–5 仅协议与门槛设计，默认关闭。

## 现状与阶段 1 本地闭环审计

本仓库当前没有远程推理接口，默认路径全部在浏览器/本地 Worker 完成：

- 路由、裁决：`frontend/src/lib/decision.ts` 使用本地 BGE 嵌入和离线原型向量，不调用云端；低置信度回退 `chat`。
- 对话/内心/记忆：`conversation.ts`、`useChatStore.ts`、`memory.ts` 使用 `localStorage` / IndexedDB；无账号与上传接口。
- 推理：主模型在 `chat-worker`（WebGPU/WASM 共享权重、独立 KV），慢模型在 `slow-worker`（MTP 失败回退普通解码），无 WebGPU 不加载慢模型也不回退 WASM。
- 网络访问范围：静态资源加载、模型/知识包下载（`cache.ts`、`knowledge.ts`、`small-model.ts` 等）以及浏览器语音识别；对话内容、记忆、身份、附件不进入任何外发请求。
- 隐私默认值：无远程任务开关；后续网络能力必须默认关闭并要求显式用户确认。

阶段 1 验证命令记录于 `docs/stage-1-local-audit.md`。

## 硬约束

1. 默认纯本地；无网络可用；隐私数据不默认继承外网能力。
2. 本地模型负责裁决与汇总；外发只给最小化、脱敏后的独立任务包。
3. 外发必须用户显式开启，展示外发内容与目标节点；不默认上传上下文、记忆、身份、附件或私有代码。
4. 认证节点必须声明指定模型、指定量化精度、指定运行时哈希和许可证清单；非认证节点/模型仅免费共享或积分，不得进入付费/敏感任务结算。
5. MTP、慢模型、远程推理失败自动回退本地普通路径；未在真实 GPU/真实网络验证的路径不得标为已验证。
6. 人类委员会/维护者保留方向、规则、隐私、许可证、发布和紧急冻结的否决权；AI 只产出提案、实现、测试、审计材料。
7. 先做积分/额度/收据；不引入未经验证的代币或投资承诺，代币仅在阶段 5 门槛满足后由人类委员会批准。

## 阶段计划与门禁

### 阶段 1：本地闭环（已验证）

- 检查范围：路由、脱敏能力缺口、裁决、汇总、失败回退、默认网络关闭、本地持久化边界。
- 退出条件：`npx tsc -b`、`npm run lint`、`vite build`、`cargo test`/`fmt --check`、`npm test` 与无头浏览器 smoke 全部通过。
- 已知未验证：真实 WebGPU adapter 下的慢模型/MTP 并发与投机解码；真实移动设备网络下载。
- 回退：无新增网络路径；沿用本地普通解码回退。

### 阶段 2：可信项目组（核心协议已实现，界面/传输待接入）

已实现 `frontend/src/lib/project-crypto.ts`（纯 Web Crypto，无网络 I/O）：

- 成员身份：ECDSA P-256 签名密钥 + ECDH P-256 协商密钥；成员 ID 为签名公钥 JWK 的 SHA-256。
- 项目清单：owner 唯一、成员白名单、epoch、`epochKeyHash`、`previousManifestHash` 哈希链，owner 签名；`verifySignedManifest` / `verifyManifestHistory` 校验所有者、白名单、哈希链、签名和 epoch 连续性。
- 项目密钥：每个 epoch 随机 AES-256 密钥，按成员 ECDH 派生密钥 + AES-GCM 封装（带 project/epoch/member AAD）；只有 owner 可 `addProjectMember` / `removeProjectMember` / `rotateProjectKeys`。
- 同步记录：AES-GCM 加密 payload，AAD 绑定 `projectId/epoch/manifestHash/id/authorId/createdAt`；作者签名；只有当前活跃白名单成员能创建，合并时拒绝撤销成员的新记录、未知 epoch、坏签名、篡改密文与重复 ID 冲突。
- 离线合并：`mergeProjectRecords` 幂等合并，`mergeRemoteState` 合并更高 epoch 的远端清单历史并保留本地记录；旧 epoch 记录需要对应 epoch 密钥，撤销成员拿不到新 epoch 密钥。
- 加密备份：PBKDF2-SHA256（210,000 次）派生密钥 + AES-GCM，备份包含身份与项目状态；错误口令、篡改密文、非当前清单、非法迭代次数均拒绝；`restoreEncryptedBackup` 恢复成员身份与项目状态。

威胁模型（最小集）：
- 对手可读取本地存储或截获同步/备份文件：密文与备份均不能泄露 payload 或私钥（私钥只在加密备份内）。
- 恶意成员尝试改清单/加人/删人/旋转密钥：非 owner 签名或 owner 密钥不匹配即拒绝。
- 被撤销成员尝试继续写入：新 epoch 无其封装密钥，且当前清单活跃成员检查拒绝其新记录。
- 重放/回滚清单：epoch 连续性、`previousManifestHash`、签名校验拒绝旧清单或断链。
- 未覆盖：终端被恶意软件控制、浏览器 XSS/供应链、owner 私钥丢失恢复、撤销后的前向安全性仅从新 epoch 生效（旧 epoch 内容仍可被拥有旧密钥者解密）。

浏览器端已接入（`frontend/src/lib/project-vault.ts`、`frontend/src/components/ProjectSection.tsx`）：本地口令加密 vault（`hd-trust-vault-v1`，PBKDF2 210k + AES-GCM）、创建项目/成员身份、公钥包、白名单增删、密钥轮换、加密记录、同步包导出/导入（支持旧纪元同步包与离线合并）、加密备份导出/恢复、本地锁定/删除；设置页“可信项目组”位置不联网。手工同步已在两个独立浏览器 origin 间验证（owner 添加成员 → 同步包 → 成员解密并写入 → 成员同步包 → owner 合并），并验证错误口令、恢复备份、刷新后解锁。

下一门禁（完成前不进入阶段 3）：
1. 自动/半自动的端到端加密传输（中继只转发密文与任务包，不经过明文服务器；离线队列与重连合并），以及 owner 桌面/服务器与浏览器轻客户端的实际互操作测试；当前同步依赖用户复制 JSON 包。
2. 权限与威胁模型测试扩展到存储层和 UI 层；补一次独立安全审计。
3. 记录/同步包体积与本地存储配额管理（当前所有记录随 vault 重加密保存于 localStorage）。

### 阶段 3：可选算力网络（协议草图，未实现）

所有新增能力默认关闭；任务包必须由本地生成并在发送前展示给用户确认。

```ts
type PrivacyClass = 'local-only' | 'redacted' | 'public'

interface TaskPackage {
  version: 1
  taskId: string
  projectId?: string
  privacy: PrivacyClass
  capability: {
    modelId: string
    quantization: string
    runtimeHash: string
    licenseId: string
  }
  input: {
    // 仅允许脱敏后的独立任务包；不包含原聊天上下文引用
    redactedText?: string
    payloadHash: string
    attachmentCount: 0
  }
  constraints: {
    maxCost: number // 积分
    deadlineMs: number
    allowUncertified: boolean
  }
  requesterPubKey: string
  signature: string
}

interface NodeCapability {
  version: 1
  nodePubKey: string
  certified: boolean
  modelId: string
  quantization: string
  runtimeHash: string
  licenseId: string
  capacity: { maxInputTokens: number; maxOutputTokens: number }
  supportedPrivacy: PrivacyClass[]
  signature: string
}

interface ResultEnvelope {
  version: 1
  taskId: string
  nodePubKey: string
  outputHash: string
  output: string
  verification: { mode: 'replay' | 'redundant' | 'tee' | 'unverified'; proof?: string }
  signature: string
}

interface Receipt {
  version: 1
  taskId: string
  requesterPubKey: string
  nodePubKey: string
  certified: boolean
  amount: number // 积分；未认证节点必须为 0 或仅允许积分
  status: 'settled' | 'refunded' | 'slashed'
  verificationMode: string
  signature: string
}
```

阶段 3 要求：
- 脱敏能力检查：无法脱敏或本地节点能力不足时任务保持 `local-only`；禁止上传上下文、记忆、身份、附件、私有代码。
- 认证节点清单：模型/量化/运行时哈希/许可证四元组必须匹配；不匹配不能进入付费/敏感结算。
- 验证分层：先做本地验证与可选冗余复跑；TEE 证明仅作为附加声明，未验证前不当作安全保证。
- 结算：积分/额度/收据；超时重试与最终本地回退；所有失败路径返回本地普通推理并给出原因。
- 先 loopback/mock 节点与故障注入测试，再接入真实自托管节点。

### 阶段 4：公开市场与审计（待阶段 3 门禁）

- 任务拍卖/竞价、算力与验证分层定价、验证者质押与抽检、争议仲裁。
- 公开项目做种/备份、手续费透明分账、费率上限、紧急冻结。
- 反女巫、防刷单、自买自卖、大户控盘、低价倾销监控；积分账本可审计、可模拟、可回滚。
- 隐私收据与聚合证明：收据不包含 payload/明文；仅最小字段与签名。
- 未完成税务/证券/AML 合规评审前不接真实支付。

### 阶段 5：代币与治理（条件触发）

仅当真实任务需求、验证机制、防刷与合规均成熟，且人类委员会批准后才设计结算代币与治理。收益进入算力采购/回购池；不承诺升值、不替代稳定币/法币；条件不满足时输出“不启动”记录。

## 必须持续维护的前置分析

### 验证与罚没
- 抽样复跑：按任务价值/风险比例抽样；高价值与高风险任务强制冗余复跑。
- 冗余执行：多节点独立执行并比对 `outputHash`；分歧进入争议仲裁。
- TEE 证明：作为额外证据，不能替代复跑；验证者必须验证证明链与运行时哈希。
- 失败扣罚：节点未在 deadline 交付、输出与复跑不一致、运行时/模型清单不匹配时扣积分；误判需可申诉。
- 无法可靠验证的生成任务：限制为非敏感、免费/积分、`allowUncertified: true`，不进入付费结算。

### 隐私
- 外发清单：发送前展示脱敏文本、目标节点、模型/量化/运行时哈希、隐私级别与费用。
- 脱敏能力降级：本地脱敏不可用或置信度不足时必须阻断外发，不得“尽力上传”。
- 弱本地节点：无脱敏/无模型/无密钥能力时只能本地普通路径或纯免费公共任务。
- 泄露不可逆：已发出的密文/任务包无法保证彻底删除；收据仅保留哈希与必要审计信息，提供本地删除策略并说明边界。

### 许可与供应链
- 清单字段：权重/量化文件哈希、运行时二进制哈希、许可证 ID、版本与兼容范围。
- 分发：签名清单 + 哈希校验；升级需要回滚记录；不匹配或未知许可证拒绝认证/付费。
- 远程节点运行相同清单才可认证；本地模型下载沿用现有校验与缓存清理策略。

### 激励与攻击
- 刷单/自买自卖：任务请求者与节点关联度、频率、成本异常检测；积分结算延迟与人工复核。
- 女巫：节点身份与质押、行为信誉、抽检；不以单一免费节点形成多数验证权。
- 大户控盘：验证者质押上限、抽签抽样、委员会否决与紧急冻结。
- 低价倾销：费率下限、成本声明、异常低价审计；非认证节点不进入付费市场。
- 税务/证券/AML：代币阶段前法律评估；积分阶段不做可转让投资承诺。

### 可用性
- NAT/中继：节点声明可达方式；中继只转发密文与任务包，不读取 payload；中继不可用时直接回退本地。
- 离线：任务与同步记录本地排队；重连后按 ID/幂等合并；超时后本地完成或取消。
- owner 单点：owner 丢失可通过加密备份/恢复份额恢复；恢复前成员只读或本地继续工作。
- 本地兜底：任何远程失败、验证失败、超时、许可证不匹配都回退本地普通路径，SLA 以本地可用性为准。
