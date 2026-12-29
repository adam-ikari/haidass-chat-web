---
slug: background
title: Project background
role: project background
updated: "2026-12-29T10:02:14"
---

# Project background

## Why

把 `DALabCommunity/Haidass-Chat-2.0-146M`（及其中文版 `-zh`）从云端推理搬到浏览器：用户打开页面即可本地对话，权重不离开本机，不需要 GPU 与后端服务。模型是自定义 Haidass 架构，无法直接用 transformers.js / llama.cpp 等现成运行时，因此需要一个可复现的 WASM 推理引擎与量化权重格式。

## Goals

- 浏览器中完成分词、prefill、流式生成与采样，端到端可用。
- 英文与中文两个 146M checkpoint 均可运行，界面可切换，默认值对齐官方 demo。
- 与官方 PyTorch 实现数值一致（int8 量化后 top-5 logits 一致，cosine ≈ 1）。
- 单线程 WASM SIMD，无需 COOP/COEP 特殊响应头，普通静态服务器即可托管。
- 加载后在浏览器内达到可交互速度（~35–47 tok/s）。

## Non-goals

- 不追求最长上下文训练外泛化（固定 2048 token 上下文）。
- 不提供云端 API、账号或持久化聊天记录。
- 不支持任意 HuggingFace 模型，仅支持布局校验通过的 Haidass 146M checkpoint。
- 不针对手机低内存深度优化（需要约 300 MB 以上 WASM 内存）。

## Target user

想零配置体验/嵌入小型本地对话模型的人；以及需要参考实现来在浏览器中运行自定义 Transformer 变体的开发者。相关决策见 [[wasm-browser-engine]]。
