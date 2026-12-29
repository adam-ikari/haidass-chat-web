---
id: p2p-open-infrastructure
title: "公网 P2P、去中心化与开放基础设施"
category: decision
status: active
tags: [p2p, webrtc, decentralization, serverless, privacy]
created: "2026-12-29T14:33:11"
updated: "2026-12-29T14:33:11"
---

<!-- compiled_truth -->
## 结论

可实现“应用不运营自有服务器、利用开放基础设施”的公网 P2P 聊天；模型、消息内容、身份密钥留在本地，信令/中继只做引导、地址交换与加密转发。完全零基础设施不是现实目标：首次相遇、对称 NAT/蜂窝/企业网穿透、离线消息、页面关闭后的主动消息与推送，至少需要带外交换、公共/自建信令、TURN/relay 或推送服务之一。

## 基础架构

- 每个参与者本地运行模型并生成回复，没有中心 AI 服务端。
- 对话用 WebRTC DataChannel 等连接直接交换消息；信令层只交换地址、房间与 SDP/ICE，不接触模型内容与聊天明文。
- 单独用 WebRTC DataChannel 做消息面；打洞失败时用 TURN 或自建 relay，只转发密文/信令，不运行模型、不保存聊天明文。
- 节点生成非对称密钥，公钥作 peer ID，握手校验签名防冒充。
- 消息采用房间日志：成员列表、消息序号、reply-to、发送者公钥与签名；重连补拉未送达消息。
- 活跃度：每个本地 agent 按冷却时间、被 @、话题相关度、未读情况决定是否发言；需要限流、去重、防刷屏。模型和密钥留在设备。

## 发现与连接分档

- 同设备/同浏览器：`BroadcastChannel` 或 `localStorage` 事件发现打开的标签页；也可用 Service Worker。
- 同一 Wi-Fi/局域网：原生应用 mDNS/UDP 广播；浏览器不能主动扫描局域网，只能通过二维码、分享链接或用户输入交换邀请信息。
- 公网：用引导节点（bootstrap/DHT 或 rendezvous）只交换地址与房间元数据；之后 WebRTC DataChannel 直连，模型仍在本地。
- 首次相遇邀请包：房间 ID、对端公钥、会话描述、ICE 候选、过期时间；用分享链接（URL `#` 片段不发服务器）、二维码或复制粘贴带外交换。
- 连接后维护：保存对端公钥和房间成员表；已连接节点互相转发成员信息形成 PEX/gossip；下次可用已保存地址重连。
- 群聊：可用小型 relay 做星型转发，规模扩大再切 mesh；引导节点负责房间目录与成员发现，消息走 P2P mesh。

## 利用开放基础设施的边界

- 可借用公开的 STUN/TURN、WebRTC、IPFS/libp2p、公共 relay 或 DHT 节点完成引导、发现与 NAT 穿透；应用本身可不运营服务器。
- 开放节点降低自有基础设施，但不是零依赖：公共 STUN/TURN/relay 可能限速、不可用、记录元数据；需允许用户自填/切换/关闭节点并准备降级。
- 浏览器不能直接加入经典 DHT；需要 libp2p/js-libp2p、WebTransport、公共 WebSocket relay 或 circuit relay。
- 对称 NAT、蜂窝网、部分企业网无法直连时必须中继；纯直连只能覆盖部分网络。
- 离线消息只能在本地排队等对方上线，或依赖短期信令/密文信箱/中继；完全可靠需要中继或推送服务。
- 页面关闭后的主动聊天与通知无法仅靠浏览器本地定时器：需要常驻节点、原生后台能力或 Web Push（VAPID + Service Worker）/原生推送服务；聊天平台机器人走平台 API。
- 可选联邦/账号层：跨设备找回身份、好友列表或离线消息时才引入轻量服务器或公共 DHT/中继；这属于“半去中心化基础设施”，需在隐私政策披露。

## 隐私

- 端到端加密保护消息内容；公共 STUN/TURN/relay、信令/目录节点与网络运营商仍可见元数据（IP、端口、房间、时间、流量大小，以及消息的收发时间/大小）。
- 开放节点不等于匿名；隐私政策需披露上述元数据、推送服务可知道订阅端点与发送时间，以及无中继时不可用的能力。

## 落地路径

- 当前仓库为纯静态 `web/`，没有后端与信令服务；现有主动对话与本地通知只在页面打开时有效。
- 最小可行链路：新增轻量信令/中继服务（例如 Node WebSocket + STUN，TURN/coturn 可选）+ P2P 客户端模块；先做两节点公网房间最小闭环（房间号/分享链接加入、连接状态显示直连/中继/离线），再扩展群聊、PEX、离线信箱和推送。
- 方向：默认无后端、支持手动/二维码邀请；用户可填自己的信令/中继或使用可切换的公共节点；关闭页面后的持续主动能力明确依赖常驻/推送设施。


## Timeline

- time: 2026-12-29T14:33:11
  kind: decision
  summary: "Created this page: 公网 P2P、去中心化与开放基础设施"
  source: 2026-12-29 discussion
  affects: [p2p-open-infrastructure]

- time: 2026-12-29T14:33:11
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [p2p-open-infrastructure]
