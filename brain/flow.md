---
slug: flow
title: Key flows
role: key flows
updated: "2026-12-29T11:12:14"
---

# Key flows

## 启动与加载

```mermaid
sequenceDiagram
  participant U as 浏览器
  participant S as Zustand store
  participant L as loader.ts
  participant C as Cache Storage
  participant B as WebGPU / WASM
  U->>S: init()
  S->>S: 按浏览器语言/?model 定模型，读取确认标记
  alt 未确认
    S-->>U: 确认门（零模型请求，显示约151MB）
    U->>S: confirmDownload()
  end
  S->>L: loadRuntime()
  L->>L: fetch manifest + tokenizer
  L->>C: match(weights.bin?v=weightsId)
  alt 命中
    C-->>L: 缓存流（无网络）
  else 未命中
    L->>L: fetch 权重 + tee 写入缓存
  end
  L->>B: WebGPU 优先，失败/不可用回退 WASM
  L-->>S: ready（后端/缓存状态）
  S-->>U: 恢复已持久化消息或显示欢迎页
```

## 一次对话（双工）

```mermaid
sequenceDiagram
  participant U as 用户
  participant S as store
  participant T as tokenizer
  participant E as 推理引擎
  U->>S: Enter/发送消息
  S->>T: 拼 chat 模板并裁剪 2048
  S->>E: reset() + prefill(ids)
  loop 直到 EOS/IM_END/上限
    S->>S: 采样 next，流式更新回复
    S->>E: step(next)
    U->>S: 生成中继续输入并发送新消息
    S->>S: 打断当前轮，保留非空部分回复，入队新消息
  end
  S->>S: 保存消息到 localStorage（最近100条）
  S-->>U: 状态/后端/缓存信息
```

## 设置、缓存与新对话

- 采样设置改动写入 `hd-settings-<key>`；Dialog 输入失焦/Enter 时 clamp。
- 清除缓存（设置面板）→ AlertDialog 二次确认 → 删除当前模型 Cache Storage 权重并移除 `hd-confirm-<key>`；另一模型不受影响。
- 新对话按钮（仅 ready 且有消息显示）→ AlertDialog 确认 → 清空消息、写回 `[]`、重置引擎历史。
