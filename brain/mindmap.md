---
slug: mindmap
title: Feature mindmap
role: feature mindmap
updated: "2026-12-29T10:02:14"
---

# Feature mindmap

## Feature mindmap

```mermaid
mindmap
  root((Haidass Web))
    模型
      英文 Haidass-Chat-2.0-146M
      中文 Haidass-Chat-2.0-146M-zh
      页面切换与默认参数
    推理引擎
      Rust to WASM SIMD128
      Haidass 31 层算子复刻
      KV cache bf16 + ngram 查表
      int8 per-row 量化
    浏览器端
      字节级 BPE 分词器
      流式权重加载
      流式生成/停止/多轮裁剪
      深浅色与移动端布局
    工具链
      convert.py 下载与转换
      reference.py numpy 校验
      convert 头校验
```
