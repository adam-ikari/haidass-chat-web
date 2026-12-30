---
id: trusted-local-compute-roadmap
title: "本地信任根、可信项目组与可选去中心化算力网络路线图"
category: decision
status: active
tags: [roadmap, local-first, privacy, p2p, compute, governance]
created: "2026-12-30T12:14:56"
updated: "2026-12-30T12:32:05"
---

<!-- compiled_truth -->
## 目标

在现有本地优先浏览器聊天项目上，分阶段推进“本地信任根 + 可信项目组 + 可选去中心化算力网络”。不重写现有系统；每阶段可验收、有失败回退，阶段门槛未满足不前移。

## 硬约束

1. 默认纯本地：路由、脱敏、裁决、汇总、最终回复与隐私数据留在本地；无网络必须可用。
2. 本地模型负责裁决与汇总；外发任务只给最小化、脱敏后的独立任务包。
3. 隐私敏感任务优先本地；外发必须用户显式开启并展示外发内容与目标节点；不默认上传上下文、记忆、身份、附件或私有代码。
4. 网络节点分认证/非认证：认证节点使用指定模型、量化精度、运行时哈希与许可证清单；非认证模型只能免费共享或获得积分，不得进入付费/敏感任务结算。
5. 任意 MTP/慢模型/远程推理失败自动回退本地普通路径；不得声称未在真实 GPU 验证的路径已通过。
6. 人类委员会/维护者保留方向、规则、隐私、许可证、发布和紧急冻结否决权；AI 只生成提案、实现、测试与审计材料。
7. 不引入未经验证的代币或投资承诺；先做积分/额度/收据，验证、防刷与合规成熟后才考虑代币。

## 阶段与门槛

### 阶段 1：本地闭环

确认本地模型路由/脱敏/裁决/汇总、失败回退、隐私默认不继承外网；跑通现有 lint/typecheck/build/test/浏览器 smoke。交付命令与验证记录，保持可回滚提交。

### 阶段 2：可信项目组

项目 owner、成员白名单、端到端加密同步、加密备份、成员增删与密钥轮换、离线重连、副本恢复；桌面/服务器可做 owner，浏览器做轻客户端；给出最小威胁模型与权限测试。通过后进入阶段 3。

### 阶段 3：可选算力网络

签名任务包、模型/量化/运行时清单、节点能力声明、结果签名与本地验证；节点为桌面/自托管服务器；积分/额度结算、认证/非认证分流、超时重试与本地回退；非认证模型限制为免费/积分。

### 阶段 4：公开市场与审计

任务拍卖/竞价、算力/验证分层定价、验证者质押与抽检、争议仲裁、公开项目做种/备份、手续费透明分账；写清反女巫、防刷单、费率上限、隐私收据/聚合证明和紧急冻结。

### 阶段 5：代币与治理（条件触发）

仅在真实任务需求、验证与合规成熟后设计代币结算/治理；项目收益进入算力采购/回购池；不承诺升值，不替代稳定币/法币结算；须人类委员会批准。

## 前置分析

- 验证与罚没：抽样复跑、冗余执行、TEE 证明、争议仲裁、失败扣罚。
- 隐私：外发清单、脱敏能力降级、弱本地节点不能外发未脱敏任务、泄露不可逆与删除策略。
- 许可与供应链：模型权重/量化/许可证/哈希分发与升级回滚。
- 激励与攻击：刷单、自买自卖、女巫、大户控盘、低价倾销、税务/证券/AML 合规。
- 可用性：NAT/中继/离线/owner 单点、本地兜底与 SLA 预期。

## 交付要求

先给分阶段实施计划与数据/协议接口草图，再按阶段提交代码、测试、文档和验证记录；每阶段结束报告已验证项、未验证项、风险和下一门槛。必须落到仓库文件、命令、测试与可回滚提交，不给纯概念方案。


## Timeline

- time: 2026-12-30T12:14:56
  kind: decision
  summary: "Created this page: 本地信任根、可信项目组与可选去中心化算力网络路线图"
  source: "2026-12-30 用户长期路线图"
  affects: [trusted-local-compute-roadmap]

- time: 2026-12-30T12:14:56
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [trusted-local-compute-roadmap]

- time: 2026-12-30T12:20:23
  kind: note
  summary: "阶段1本地闭环审计完成（docs/stage-1-local-audit.md）：无远程推理接口，默认本地、网络仅下载/语音；tsc/lint/test/build/cargo/browser smoke 验证。阶段2核心协议落地 frontend/src/lib/project-crypto.ts（Web Crypto：成员身份、白名单清单哈希链、ECDH epoch 密钥封装与轮换、E2EE 签名记录、离线合并、加密备份恢复），frontend/tests 10 项通过；UI/持久化/真实传输与 owner 互操作仍未完成，阶段3未启动。"
  source: "docs/trusted-compute-roadmap.md, frontend/src/lib/project-crypto.ts"
  affects: [trusted-local-compute-roadmap]

- time: 2026-12-30T12:32:05
  kind: note
  summary: "浏览器版可信项目组已接入设置页：project-vault.ts 本地口令加密 vault（hd-trust-vault-v1，localStorage）、ProjectSection UI（创建项目/成员身份、公钥包、白名单增删、轮换密钥、加密记录、同步包、备份恢复、锁定删除）；新增公钥包/身份备份/导入加入与旧纪元同步合并；单测 11 项；无头浏览器跨两个 origin 验证 owner/成员完整流程与备份恢复；当前仍为手工同步，无自动网络传输/审计。"
  source: "frontend/src/components/ProjectSection.tsx, frontend/src/lib/project-vault.ts, frontend/src/lib/project-crypto.ts"
  affects: [trusted-local-compute-roadmap]
