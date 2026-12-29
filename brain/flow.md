---
slug: flow
title: Key flows
role: key flows
updated: "2026-12-29T12:20:33"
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
  participant M as LangChain 向量库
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
  L->>L: 流式保留权重前19MB，提取512维 embedder
  L->>B: WebGPU 优先，失败/不可用回退 WASM
  L-->>S: ready（后端/缓存/embedder）
  S->>M: initMemory() 读取 hd-memory-<key> 重建向量库
  S-->>U: 恢复已持久化消息或显示欢迎页
```

## 一次对话（上下文 + 向量记忆 + 流式朗读）

```mermaid
sequenceDiagram
  participant U as 用户
  participant S as store
  participant X as context.ts
  participant V as LangChain MemoryVectorStore
  participant E as 推理引擎
  participant TTS as speechSynthesis
  U->>S: Enter / 语音 final / 发送
  S->>X: buildContext(history, maxNew, embedder)
  X->>V: 检索与当前问题最相关的向量片段（top-k/预算内）
  alt 历史超出 prompt 预算
    X->>X: Intl.Segmenter 切块淘汰最旧轮次
    X->>V: embed + addVectors 写入向量库并持久化
    X->>V: 重新检索相关记忆
  end
  X-->>S: ids（含【相关记忆】前缀）+ maxNew + memoryCount
  S->>E: reset() + prefill(ids)
  loop 直到 EOS/IM_END/上限
    S->>S: 采样 next，流式更新回复
    S->>TTS: 按句切分缓冲并 speak（边生成边朗读）
    S->>E: step(next)
    U->>S: 说话 interim / 文字发送 / 新消息
    S->>S: bargeIn()：开口/打字/发送取消 speech + 打断当前轮；final/静音提交/新消息入队
  end
  S->>TTS: flush() 朗读剩余文本
  S->>S: 保存消息到 localStorage（最近100条）
  S-->>U: 状态/后端/记忆使用说明
```

## 设置、记忆、缓存与新对话

- 生成参数改动写入 `hd-settings-<key>`；Dialog 输入失焦/Enter 时 clamp；自动朗读偏好写 `hd-autospeak-<key>`。
- 设置面板“对话记忆（向量检索）”显示当前模型记忆条数；清空记忆 → AlertDialog 确认 → 清空 LangChain 内存库并删除 `hd-memory-<key>`；另一模型不受影响。
- 清除缓存（设置面板）→ AlertDialog 二次确认 → 删除当前模型 Cache Storage 权重并移除 `hd-confirm-<key>`；消息、向量记忆与设置不受影响。
- 新对话按钮（仅 ready 且有消息显示）→ AlertDialog 确认 → 清空消息、当前模型向量记忆、写回 `[]`、重置引擎历史与朗读。
- 语音：Composer 麦克风启动连续识别（interim 实时回填输入框，final 自动发送），自动朗读开关控制生成中流式 TTS；任何语音/文字新输入立即打断生成与朗读。启动阶段先显示“正在启动语音识别”，收到 `onstart` 才进入“正在聆听”；8 秒未启动超时提示并复位，连续 3 次 no-speech 自动关闭；再次点击麦克风 `abort()` 停止且不自动重启。interim 后 900ms 静音（或浏览器自然 `onend`）自动提交为 final 并发送，随后 `abort()` 旧会话重启，避免无 final/重复 final；打字即打断生成与 TTS（保留部分回复和输入），点击麦克风也先停止朗读。

## PWA 安装与离线启动

```mermaid
sequenceDiagram
  participant B as 浏览器/用户
  participant S as 页面应用
  participant SW as sw.js
  participant SC as Cache Storage<br/>haidass-shell-*
  participant MC as Cache Storage<br/>haidass-model-v1
  B->>S: 首次访问页面（production）
  S->>SW: window.load 后 register('./sw.js', updateViaCache none)
  SW->>SC: install: precache index/assets/fonts/icons/wasm
  SW->>SW: activate: 清理旧 haidass-shell-*，clients.claim()
  B->>S: 离线刷新页面
  S->>SW: navigate 请求
  SW-->>S: 网络失败 → 回退缓存 index.html
  S->>SW: 请求 hashed JS/CSS/wasm
  SW-->>S: cache-first 返回
  S->>MC: 打开本地模型缓存（/model* 不经过 SW）
  S-->>B: 应用可用，历史/记忆/已缓存模型离线对话
```

- 导航请求网络优先并回写 `index.html`；静态同源资源 cache-first；`/model`、`/model-zh/` 不拦截。
- manifest 与 192/512/maskable 图标使应用可安装（standalone），Service Worker 仅在 production 构建注册。
