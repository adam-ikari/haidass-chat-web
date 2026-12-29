---
id: streaming-voice-duplex
title: "流式语音识别/合成与全双工打断"
category: decision
status: active
tags: [speech, tts, asr, duplex, web-speech]
created: "2026-12-29T11:58:12"
updated: "2026-12-29T14:51:56"
---

<!-- compiled_truth -->
## 需求与实现

- 语音识别与朗读都要流式、全双工：AI 输出可被用户随时打断，语音输入与朗读并行。
- **流式 ASR**：`startRecognition` 连续 `interimResults`；interim 实时回填输入框，final 自动发送；900ms 静音自动提交；`onstart` 前显示启动中；8 秒启动超时、连续 3 次 no-speech 自动关闭；不支持时禁用。
- **流式 TTS**：`createSpeechStream` 按句切分（。！？!?；; 换行、≥18 字符逗号）边生成边 `speechSynthesis.speak`，生成结束 `flush`；全局 epoch 取消旧流。
- **文字全双工更新**：生成期间打字不再调用 `bargeIn`，用户可以边看流式回复边写下一句；按 Enter/发送才打断当前生成（`stopRequested`）并保留已生成部分、把新消息放入 `queuedSend`，当前轮结束后立即发送。语音 interim/final 和点击麦克风仍立即 `bargeIn`。
- 生成循环每个 token `await tick()` 让 UI 逐字渲染；自动朗读跟随流式文本；新对话/加载/清缓存中止语音。
- 验证：语音 stub 既有测试（连续识别/自动提交/打断/超时/静音停止）仍适用；文字发送打断与排队逻辑保持。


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
