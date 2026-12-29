---
slug: mindmap
title: Feature mindmap
role: feature mindmap
updated: "2026-12-29T12:15:29"
---

# Feature mindmap

## Feature mindmap

```mermaid
mindmap
  root((Haidass Web))
    模型与语言
      按浏览器语言单模型
      ?model=en|zh 深链
      确认门与约151MB提示
      Cache Storage 版本键缓存
    推理后端
      WebGPU WGSL kernels 优先
      WASM SIMD128 自动回退
      int8 per-row + bf16 KV
      Haidass 31 层算子复刻
    上下文与向量记忆
      按 maxNew 预留生成窗口
      保留最新轮次
      超窗旧轮次切块
      LangChain MemoryVectorStore
      512维本地 token embedding
      余弦检索 top-k 注入
      无文本摘要
      记忆计数/清空/确认
    流式语音全双工
      连续流式 ASR interim/final
      final 自动发送
      生成中按句流式 TTS
      开口/发送即时打断
      自动朗读开关持久化
      不支持优雅降级
      启动超时与静音自动关闭
    可安装 PWA / 离线
      manifest + 192/512/maskable 图标
      Service Worker 预缓存 app shell
      离线启动 + 已缓存模型对话
      不重复缓存模型权重
    对话体验
      双工式打断发送（无停止按钮）
      流式输出与状态/进度
      消息持久化 localStorage
      新对话/清记忆/清缓存二次确认
    界面与可用性
      React + shadcn/ui + Tailwind
      Zustand 全局 store
      深浅色跟随系统
      移动端适配与键盘/读屏
    工具链
      convert.py 下载转换
      reference.py numpy 校验
      Pages CI 构建与缓存
```
