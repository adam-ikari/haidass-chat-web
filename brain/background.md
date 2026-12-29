---
slug: background
title: Project background
role: project background
updated: "2026-12-29T12:15:29"
---

# Project background

## Why

把 `DALabCommunity/Haidass-Chat-2.0-146M`（英文）与 `Haidass-Chat-2.0-146M-zh`（中文）从云端推理搬到浏览器：用户打开页面即可本地对话，权重、对话与向量记忆都不离开本机，不需要后端服务。模型是自定义 Haidass 架构，无法直接用 transformers.js / ONNX Runtime / llama.cpp，因此自写 Rust WASM 与 WGSL WebGPU 两套后端，共同遵循 int8 量化权重格式。

## Goals

- 浏览器内完成分词、prompt 拼接、prefill、流式生成与采样；优先 WebGPU，不可用自动回退 WASM SIMD128。
- 按浏览器语言只呈现当前语言模型（`?model=en|zh` 可覆盖），界面文案、示例与模型一致，避免无关模型干扰；确认门之前零模型请求。
- 权重经用户确认后下载并缓存到 Cache Storage，刷新/再次访问不重复下载；按模型隔离缓存、确认标记、设置、对话历史与向量记忆。
- 双工式对话：生成期间可继续输入/说话，直接打断当前回复/TTS 并切换，不设停止按钮；已完成消息持久化到 localStorage。
- 上下文优化与向量记忆：按 `maxNew` 预留生成窗口；超窗旧轮次嵌入 512 维向量进入 LangChain.js 向量库，按相关度检索注入，不做文本摘要；无额外嵌入模型下载。
- 流式语音全双工：连续流式 ASR（interim 实时输入、final 自动发送）+ 生成中按句流式 TTS + 用户开口/发送即时打断（barge-in）；浏览器不支持时优雅降级。
- 支持 PWA：可安装为独立窗口应用，Service Worker 预缓存应用壳实现离线启动；模型由应用缓存管理，缓存过模型后断网仍可对话。
- 遵循 Nielsen 可用性原则：系统状态可见、用户控制、错误恢复、二次确认、一致性与移动端可达（390px 无横向溢出、触控目标 ≥44px）。
- 与官方实现数值一致（int8 量化后 top-5 logits 一致，cosine ≈1）；WASM 单线程即可运行，无需 COOP/COEP。

## Non-goals

- 不提供云端 API、账号或服务端存储；持久化仅在本机浏览器。
- 不提供同一页面的双模型切换控件（通过 `?model=` 整页重载切换，释放内存）。
- 不超出 2048 token 上下文，不支持任意 HuggingFace 模型（仅布局校验通过的 Haidass 146M checkpoint）；向量记忆用于跨窗口召回，不改变模型窗口。
- 不提供文本摘要式记忆；不做额外语音模型的本地下载。
- 不追求低端手机内存深度优化（WASM 约 300 MB 内存；WebGPU 依赖显存）。

## Target user

想零配置在浏览器体验本地对话模型的人，以及需要参考实现来在浏览器运行自定义 Transformer 变体的开发者。相关决策见 [[wasm-browser-engine]]、[[frontend-webgpu-duplex]]、[[langchain-vector-memory]]、[[streaming-voice-duplex]]、[[pwa-offline-shell]] 与 [[github-pages-deploy]]。
