---
slug: mindmap
title: Feature mindmap
role: feature mindmap
updated: "2026-12-29T11:24:12"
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
    对话体验
      双工式打断发送（无停止按钮）
      流式输出与状态/进度
      消息持久化 localStorage
      新对话/清缓存二次确认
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
