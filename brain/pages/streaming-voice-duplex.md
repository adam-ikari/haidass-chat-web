---
id: streaming-voice-duplex
title: "流式语音识别/合成与全双工打断"
category: decision
status: active
tags: [speech, tts, asr, duplex, web-speech]
created: "2026-12-29T11:58:12"
updated: "2026-12-29T12:20:33"
---

<!-- compiled_truth -->
## 需求

- 用户要求加入语音识别与语音合成，随后明确：**朗读使用流式方式、语音识别也是流式、全双工**（AI 输出可被用户随时打断，语音输入与朗读并行）。
- 选择浏览器原生 **Web Speech API**（Chromium/WebKit 开源的语音能力，无需额外语音模型下载与推理依赖），保持本地优先与包体可控；不支持时优雅降级。

## 实现（`frontend/src/lib/speech.ts`）

- **流式 ASR**：`startRecognition` 优先 `SpeechRecognition` / `webkitSpeechRecognition`，固定 `continuous=true`、`interimResults=true`、`lang=zh-CN|en-US`、`maxAlternatives=1`；`onresult` 从 `resultIndex` 提取 interim 与 final，interim 实时回调写入输入框（保留开始说话前已输入文本），final 回调自动发送当前语句；识别因浏览器静默结束后 150ms 自动重启（支持主动 `stop()/abort()` 取消）；`not-allowed` / `service-not-allowed` / `audio-capture` / `language-not-supported` 停止并显示错误。
- **流式 TTS**：`createSpeechStream` 维护未朗读缓冲，`push(delta)` 在生成每个 token 后增量输入，遇到 `。！？!?；;`、换行、句号后空白或较长逗号（≥18 字符）即切句，立即 `speechSynthesis.speak(utterance)` 入队（边生成边读）；生成结束 `flush()` 朗读剩余文本；`stopAllSpeech()` 通过全局 epoch + `speechSynthesis.cancel()` 使旧流失效。自动朗读开关存 `hd-autospeak-<key>`，默认开启；不支持 synthesis 时隐藏开关。
- **全双工 barge-in**：`useChatStore.bargeIn()` 取消当前 `SpeechStream` 与 `speechSynthesis` 队列，若正在生成则置 `stopRequested=true`；Composer 在识别 interim 和 final 时都先调用 `bargeIn()`，因此用户一开口即打断 AI 生成与朗读；文字发送仍按既有无停止按钮双工逻辑打断并保留非空部分回复。生成过程中 ASR 保持监听，final 到达时若上一轮仍在 settle 则通过 `queuedSend` 队列立即发起新轮；语音生成期间模型流式输出与 TTS 朗读并行，实现双向可打断。
- **UI 与可访问性**：Composer 增加麦克风按钮（活跃时 `aria-pressed=true`、停止图标、destructive 样式、标签“停止语音输入”；不支持时禁用并提示“当前浏览器不支持语音识别”）与“流式朗读回复”开关（`aria-pressed`、Volume2/VolumeX、标题说明）；语音错误使用 `role=status` 红色文案；清理逻辑在组件卸载/模型重新加载/新对话/清缓存时中止识别与朗读。
- **状态机与容错（修复“一直正在聆听”）**：`RecognitionPhase = 'idle' | 'starting' | 'listening'`；只有浏览器真正触发 `onstart` 后才显示“正在聆听…”，点击麦克风后先显示“正在启动语音识别…”；初始 `rec.start()` 延后到 controller 绑定后执行，避免同步失败被 UI 覆盖。8 秒内未收到 `onstart` 触发 `start-timeout`，自动退出并提示“语音识别未启动，请检查麦克风权限或网络后重试”；`network` 等致命错误直接停止；连续 3 次 `no-speech` 自动安静关闭麦克风（不显示错误），有识别结果后计数清零；点击停止使用 `abort()` 并清除 restart/start 定时器，`onend` 不再自动重启。Composer 分离 `micActive`（按钮态）与 `recPhase`（启动/聆听/空闲状态）。

## 验证

- Playwright 注入 SpeechRecognition/SpeechSynthesis stub：验证 `continuous=true/interimResults=true/lang=zh-CN`；interim 更新输入框且状态含“正在聆听”；final 自动发送并收到回答；生成期间 `__spoken` 在状态仍为“正在生成”时已有分句（3 个 chunk，lang=zh-CN）；生成中触发 interim 会调用 `speechSynthesis.cancel()`、终止生成，随后 final 正确发送新问题并保存交替历史。
- 将 `SpeechRecognition`/`speechSynthesis`/`SpeechSynthesisUtterance` 置空：麦克风禁用并提示不支持，朗读开关不渲染，页面零报错。
- **实时端点检测（不依赖浏览器 final 时机）**：`pendingInterim` 记录当前 interim；每次 interim 重置 900ms 静音计时，超时无新结果即 `onFinal(text)` 自动发送并 `abort()` 当前识别会话再重启，防止浏览器不产 final 或重复产 final；浏览器自然 `onend` 时若仍有 `pendingInterim` 也先提交一次再重启；自然 final 优先并清除静音计时，避免重复发送。
- **打字即时打断与启动抢先**：Composer 文本输入 `onChange` 即调用 `store.bargeIn()`：用户打字（尚未发送）就取消 `speechSynthesis` 并停止当前生成（保留部分回复与输入内容），发送时按既有双工逻辑继续新轮；点击麦克风启动识别前也会先 `bargeIn()` 停止正在播放的 TTS。测试验证仅 interim 900ms 自动发送一次、`onend` 携带 interim 只发送一次、自然 final 只发送一次、打字打断后历史保持 user/assistant 交替且输入 `1+1` 可继续发送。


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
