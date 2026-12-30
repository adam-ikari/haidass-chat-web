---
id: streaming-voice-duplex
title: "流式语音识别/合成与全双工打断"
category: decision
status: active
tags: [speech, tts, asr, duplex, web-speech]
created: "2026-12-29T11:58:12"
updated: "2026-12-31T00:14:44"
---

<!-- compiled_truth -->
## 需求与实现

- 语音识别与朗读都要流式、全双工：AI 输出可被用户随时打断，语音输入与朗读并行；全程本地，无云端回退。
- **流式 ASR**：`speech.ts` 的 `startRecognition` 使用本地 Whisper（Transformers.js 在 `speech-worker` 中，非浏览器 SpeechRecognition）；`getUserMedia` 开启 `echoCancellation/noiseSuppression/autoGainControl`，WebAudio 采样，RMS VAD（预滚、750ms 静音 finalize、900ms interim、12s 上限）；interim 回填输入框，final 自动发送；麦克风开启后持续监听直到手动停止；真实 interim/final 触发 `bargeIn()`。
- **流式 TTS**：`speech-output.ts` 的 `createSpeechStream` 按句切分（。！？!?；; 换行、≥18 字符逗号），逐句 `speechSynthesis.speak`；`onstart/onboundary` 刷新可听时间，`onend/onerror` 与看门狗推进队列。队列上限 3 条 utterance；生成快于朗读时不再丢句，超出部分合并进队尾（`第 4 句 第 5 句 …`），保证完整朗读。`cancel` 清空队列并调用 `stopAllSpeech`。
- **回显抑制**：`Composer` 的 `isLikelyEcho` 只使用 `getSpokenEchoSource()`（当前正在播放的 utterance + 最近 1.8s 内已播放的尾部 ≤600 字符），不再把尚未朗读的流式文本/历史消息视为回声；排队未说内容不会误拦截真实打断。transcript 包含于 source 或二元组命中 ≥0.65 判为回声。
- **打断与排队**：文字输入不打断生成，发送/回车才打断并排队；语音 interim/final 和点击麦克风立即 `bargeIn`（停止朗读与当前生成，保留已显示部分）。自动朗读跟随稳定流式片段；`hd-autospeak-<MODEL_KEY>` 持久化；新对话/暂停/停止通过 `cancelSpeech` 同时取消流与系统朗读。
- **模块拆分**：ASR 留在 `speech.ts`（依赖 small-model/worker），TTS/autoSpeak/回显源在 `speech-output.ts`（无重依赖，便于独立验证）；`speech.ts` 重新导出原 API，调用方保持 `@/lib/speech`。

## 验证

- 独立构建 `speech-output.ts` + Playwright stub `speechSynthesis`：一次推送 6 句并 flush，全部文本保留（队列 3 条上限触发合并，历史 utterance 依次播放无丢句）；播放中 `getSpokenEchoSource()` 仅返回当前句，不含尚未朗读的后续句；`cancel()` 调用一次系统 cancel、标记 cancelled，残留 onend 不会重启播放；cancel 后回显源保留最近可听尾部。
- 真实浏览器（390×844，构建产物）：语音输入按钮与“朗读回复”按钮可见（朗读默认开启）、无横向溢出、控制台日志为空。
- 既有验证约束：文字发送打断排队、忙碌时新对话、整页暂停保留对话/思维链与语音取消逻辑保持。


## Timeline

- time: 2026-12-29T11:58:12
  kind: decision
  summary: "Created this page: 流式语音识别/合成与全双工打断"
  source: "2026-12-29 流式语音与全双工"
  affects: [streaming-voice-duplex]

- time: 2026-12-29T11:58:12
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [streaming-voice-duplex]

- time: 2026-12-29T12:15:16
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [streaming-voice-duplex]

- time: 2026-12-29T12:20:33
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [streaming-voice-duplex]

- time: 2026-12-29T14:51:56
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [streaming-voice-duplex]

- time: 2026-12-29T16:00:54
  kind: reversal
  summary: "语音输入强制浏览器内置离线识别（SpeechRecognition.processLocally=true；available/install 本地语言包；仅下载时提示流量并确认；不支持则禁用，不回退云端）。UI 文案改为‘朗读回复’并统一显示‘正在思考’，不暴露流式等内部细节。"
  source: README.md
  affects: [frontend-webgpu-duplex]

- time: 2026-12-29T20:23:02
  kind: decision
  summary: "Whisper 语音识别推理迁入 speech-worker，主线程仅保留音频采集/VAD/重采样；模型调用经消息队列串行化，临时稿与最终稿共用 Worker"
  source: "frontend/src/lib/speech.ts, speech-worker.ts, speech-spec.ts"
  affects: [streaming-voice-duplex]

- time: 2026-12-30T10:21:01
  kind: note
  summary: "主模型生成移入 chat-worker，delta token id 协议与 cancel；prefill 每 8/16 token 让出事件循环，取消在 prefill/解码间生效并返回 cancelLatencyMs；stage lane 独立会话用于预判/后台生成。"
  source: "2026-12-30 全双工实现"
  affects: [streaming-voice-duplex]

- time: 2026-12-30T11:11:46
  kind: note
  summary: "TTS 队列不再由 store 浅推：createSpeechStream 内部最多缓存 3 条 utterance，按 onend/onerror 串行播放并带看门狗，超限丢最旧，cancel 清空；流式文本仅稳定片段驱动朗读。"
  source: "frontend/src/lib/speech.ts, store/useChatStore.ts"
  affects: [streaming-voice-duplex]

- time: 2026-12-31T00:14:44
  kind: decision
  summary: "同步本地流式语音实现、TTS 队列不丢文本与可听回声源"
  source: "2026-12-31 语音全双工收口"
  affects: [streaming-voice-duplex]

- time: 2026-12-31T00:14:44
  kind: decision
  summary: "TTS 队列由丢最旧改为合并队尾，保证生成快于朗读时不丢句；回显源仅取当前播放 utterance + 最近 1.8s 已播放尾部（≤600 字符），排队未朗读文本不再误判为回声；TTS 拆至 speech-output.ts 并由 speech.ts 重导出；Composer 删除未使用回声时间戳状态。"
  source: "frontend/src/lib/speech-output.ts, speech.ts, Composer.tsx; Playwright stub + 390px 浏览器验证"
  affects: [streaming-voice-duplex, frontend-webgpu-duplex]
