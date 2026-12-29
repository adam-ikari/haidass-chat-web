---
slug: flow
title: Key flows
role: key flows
updated: "2026-12-29T10:02:14"
---

# Key flows

## 启动与加载

```mermaid
sequenceDiagram
  participant U as 用户浏览器
  participant A as app.js
  participant W as haidass_engine.wasm
  U->>A: 打开 /?model=en|zh
  A->>A: 读取 manifest.json（默认参数/示例/大小）
  A->>A: 解析 tokenizer.json
  A->>W: instantiate + haidass_alloc(weightsBytes)
  A->>A: fetch weights.bin 流式写入 WASM 内存（进度条）
  A->>W: haidass_init(ptr, len, 2048)
  W-->>A: 解析权重头/KV cache/scratch 就绪
  A-->>U: 启用输入框，展示示例
```

## 一次对话请求

```mermaid
sequenceDiagram
  participant U as 用户
  participant A as app.js
  participant T as tokenizer.js
  participant W as haidass_engine.wasm
  U->>A: 输入消息（Enter/发送）
  A->>T: encode(chat template + messages)
  A->>A: 超 2048 时丢弃最早轮次
  A->>W: haidass_reset()
  loop prompt tokens（每 ~50ms 让出 UI）
    A->>W: haidass_forward(id)
  end
  loop 生成（直到 EOS/im_end/上限/停止）
    A->>W: 读取 logits 指针
    A->>A: 屏蔽特殊 token、重复惩罚、temperature、top-p 采样
    A->>T: decode(已生成 tokens)
    A-->>U: 流式更新回复
    A->>W: haidass_forward(next)
  end
```

## 模型切换

点击 English / 中文 链接 → `?model=zh|en` 整页重载 → 加载对应 `web/model*/` 资产，旧 WASM 实例随页面释放。
