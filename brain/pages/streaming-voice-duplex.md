---
id: streaming-voice-duplex
title: "流式语音识别/合成与全双工打断"
category: decision
status: active
tags: [speech, tts, asr, duplex, web-speech]
created: "2026-12-29T11:58:12"
updated: "2026-12-31T11:29:03"
---

<!-- compiled_truth -->
## 需求与实现

- 语音识别与朗读都要流式、全双工：AI 输出可被用户随时打断，语音输入与朗读并行；语音输入识别全程本地，朗读优先本地神经语音，未下载/失败回退浏览器语音。
- **流式 ASR**：`speech.ts` 的 `startRecognition` 使用本地 Whisper-Base q8（`onnx-community/whisper-base`，约 79.7MB，Transformers.js WASM 在 `speech-worker` 中，非浏览器 SpeechRecognition，不回退云端）；选择依据是 benchmark 中 tiny q8 WER 明显劣于 base q8，代价是下载与首次加载更慢。
- **采集与分段**：`getUserMedia` 开启 `echoCancellation/noiseSuppression/autoGainControl`；优先用 AudioWorklet（`SpeechCaptureProcessor`，Blob URL addModule）在音频线程取 Float32 帧，不支持或失败回退 ScriptProcessorNode；16 kHz 重采样、RMS VAD 预滚 400ms、静音 1000ms finalize、interim 约 800ms、最长 20 秒强制提交；同一时刻最多一个在途 interim，说话期间只标记 pending，完成后仅在达到间隔时取最新缓冲，避免 ASR 队列堆积；interim 回填输入框，final 自动发送；`utteranceEpoch` 阻止旧 interim 在 finalize 后覆盖 UI；麦克风开启后持续监听直到手动停止。
- **识别质量**：transcribe 选项 `temperature:0, do_sample:false, no_repeat_ngram_size:4`；中文通过 `decoder_input_ids` 注入 Whisper prompt（`以下是普通话的句子，请使用简体中文。`），输出清理 prompt 前缀并把中文后的 ASCII 标点规范为全角；实测 4.776s 中文音频输出简体 `您好，今天天气怎么样？请用简单的话回答我。`，两次一致。
- **流式 TTS**：`speech-output.ts` 的 `createSpeechStream` 按句切分（。！？!?；; 换行、≥18 字符逗号）；本地就绪时走 `tts.ts` 的 `synthesizeSpeech`，在 `tts-worker` 中用 `@uzen/kokoro-js` 加载 `onnx-community/Kokoro-82M-v1.1-zh-ONNX` 的 q8 整型量化 `onnx/model_quantized.onnx`（127,356,597 bytes，加配置与 5 个 voice 约 130MB）；模型缓存走 `haidass-model-v1`，voice 同步到 `kokoro-voices`，ready 标志 `hd-tts-ready-<MODEL_KEY>`；未下载/失败/不支持时回退 `speechSynthesis` 按句播放。本地音频由 `AudioContext` + `AudioBufferSourceNode` 播放；`stopAllSpeech`/`cancel` 立即停止 source、`cancelTts()` 并清空队列。队列上限 3 条句子，超出合并进队尾保证完整朗读。
- **TTS 量化路径与跨源隔离**：用户要求最新模型并使用整型量化版本；在当前可落地的中英 ONNX 模型中选 Kokoro-82M v1.1-zh（Apache-2.0；ZONOS3/Qwen3-TTS 需要自定义大权重 runtime，本轮不采用）。浏览器普通单线程 ORT Web WASM 对 q8/fp16/int8 输出全 NaN、fp32 正常；启用 `crossOriginIsolated` + `SharedArrayBuffer` 后多线程 WASM q8 输出正常。生产 Service Worker 对同源响应注入 `Cross-Origin-Opener-Policy: same-origin`、`Cross-Origin-Embedder-Policy: require-corp`、`Cross-Origin-Resource-Policy: same-origin`（含 worker/ORT 资产；只给导航加头不够，worker 加载会被 COEP 阻止）；`main.tsx` 注册 SW，若页面未隔离则在最多 2 次 reload 内等待 controller 后重载。WASM 设备使用标准 `ort/ort-wasm-simd-threaded.{mjs,wasm}`，只有检测到 WebGPU adapter 才尝试 WebGPU 并使用 asyncify 资产；`vite.config.ts` 同时产出两套 ORT 文件并预缓存。单线程环境（开发/不支持 COOP/COEP）不可靠，后续应避免直接走 q8。
- **回显抑制**：`Composer` 的 `isLikelyEcho` 只使用 `getSpokenEchoSource()`（当前正在播放的文本 + 最近 1.8s 内已播放的尾部 ≤600 字符），不再把尚未朗读的流式文本/历史消息视为回声；排队未说内容不会误拦截真实打断。transcript 包含于 source 或二元组命中 ≥0.65 判为回声。
- **打断与排队**：文字输入不打断生成，发送/回车才打断并排队；VAD 连续检测到语音约 180ms 即通过 `onSpeechStart` 触发 `bargeIn`，不等 ASR 结果（语音 interim/final 与点击麦克风也触发，并继续用回声文本过滤防止朗读回声误发）；`bargeIn` 立即取消 TTS（含本地 AudioBufferSource 与 worker 队列）、主模型 chat/stage 与慢模型，清空状态提示，保留已显示部分；麦克风继续监听以便后续语音。自动朗读跟随稳定流式片段；`hd-autospeak-<MODEL_KEY>` 持久化；新对话/暂停/停止通过 `cancelSpeech` 同时取消流与系统朗读。
- **模块拆分**：ASR 留在 `speech.ts`（依赖 small-model/worker），TTS 调用在 `tts.ts`、模型规格在 `tts-spec.ts`、推理在 `tts-worker.ts`，`speech-output.ts` 负责流式切句/播放/回显/取消；`speech.ts` 重新导出原 API，调用方保持 `@/lib/speech`。

## 验证

- 独立构建 `speech-output.ts` + Playwright stub `speechSynthesis`：一次推送 6 句并 flush，全部文本保留（队列 3 条上限触发合并，历史 utterance 依次播放无丢句）；播放中 `getSpokenEchoSource()` 仅返回当前句，不含尚未朗读的后续句；`cancel()` 调用一次系统 cancel、标记 cancelled，残留 onend 不会重启播放；cancel 后回显源保留最近可听尾部。
- 真实中文 ASR 验证（构建产物 speech-worker + 真实 whisper-base 模型缓存 + 16k PCM）：4.776s 音频两次识别均为 `您好，今天天气怎么样？请用简单的话回答我。`；headless 缓存写入约 2.9s、worker init 约 7.2s、ASR 约 3.0–3.3s。AudioWorklet 真实麦克风采集路径尚未在硬件麦克风上验证（仅代码与构建检查）。
- TTS 量化验证：Node `onnxruntime-node` CPU q8 中文正常（“你好。”约 334ms，26400 samples 全 finite）；无头 Chromium 普通未隔离 WASM 单线程对 q8/fp16/int8 输出全 NaN；跨源隔离（COOP/COEP）下多线程 WASM q8 输出 79200 samples 全 finite（中文）。生产构建（`web/` 经 Service Worker 注入隔离头）中，构建后的 `tts-worker` 加载 q8 缓存并合成中文输出同样 79200 samples 全 finite；隔离 dev 中 `createSpeechStream` 长文本播放时 `isAssistantSpeaking()` 为 true，`cancel()` 后 0ms 变 false、`stream.cancelled` 为 true，最终不再播放。浏览器真实扬声器可听输出未在硬件上验证（仅验证 PCM finite 与 AudioContext 状态）。
- 真实浏览器（390×844，构建产物）：语音输入按钮与“朗读回复”按钮可见（朗读默认开启）、无横向溢出、控制台日志为空。
- 实时打断验证（Playwright：假麦克风音频 + speech-worker stub 令 ASR 不返回 + 真 WASM 生成）：语音开始约 180ms 即触发 `speech-cancel`，随后立即清空状态；ASR 零返回仍能打断，持续说话期间只发出 1 个在途 interim（无堆积），控制台无错误。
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

- time: 2026-12-31T00:41:05
  kind: decision
  summary: Rewrote compiled_truth to the new best understanding
  source: brain update-truth
  affects: [streaming-voice-duplex]

- time: 2026-12-31T00:41:05
  kind: decision
  summary: "ASR 切到 Whisper-Base q8（约80MB）并加 AudioWorklet 采集、20s/1s/1400ms 分段；中文 prompt 简体+标点规范化，实测输出简体正确标点"
  source: "speech-spec.ts/speech-worker.ts/speech.ts; Playwright 真实模型验证"
  affects: [streaming-voice-duplex]

- time: 2026-12-31T09:28:34
  kind: decision
  summary: "补充实时 VAD 打断与 interim 并发控制"
  source: "2026-12-31 实时打断"
  affects: [streaming-voice-duplex]

- time: 2026-12-31T09:28:34
  kind: note
  summary: "VAD 持续语音约 180ms 即触发 onSpeechStart→bargeIn（不等 ASR），立即取消 TTS/主模型/慢模型并清空状态；interim 间隔 800ms 且同刻仅一个在途、后续仅保留最新快照。实测假麦克风+ASR 无返回仍能实时打断且无队列堆积。"
  source: "2026-12-31 实时打断；README, speech.ts, Composer.tsx, slow-model.ts, useChatStore.ts"
  affects: [streaming-voice-duplex, frontend-webgpu-duplex]

- time: 2026-12-31T11:29:03
  kind: decision
  summary: "本地 TTS 接入 Kokoro-82M v1.1-zh q8 整型量化，SW 注入 COOP/COEP 启用多线程 WASM"
  source: "frontend/src/lib/tts*.ts, speech-output.ts, service-worker.template.js, main.tsx"
  affects: [streaming-voice-duplex]

- time: 2026-12-31T11:29:03
  kind: decision
  summary: "本地朗读接入 Kokoro-82M v1.1-zh q8 整型量化 ONNX（约 130MB，设置内显式下载/删除，失败回退 speechSynthesis）；生产 SW 给同源响应含 worker/ORT 注入 COOP/COEP/CORP，main.tsx 最多 2 次 reload 完成隔离；WASM 用标准 ort-wasm-simd-threaded 配合多线程，WebGPU 仅有 adapter 时尝试 asyncify。单线程 WASM q8 输出 NaN，隔离多线程 q8 正常（79200 samples finite）。"
  source: "frontend/src/lib/tts*.ts, speech-output.ts, service-worker.template.js, main.tsx, vite.config.ts"
  affects: [streaming-voice-duplex]
