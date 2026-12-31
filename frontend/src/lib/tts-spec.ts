import type { SmallModelSpec } from './small-model'

// Kokoro-82M v1.1-zh (Apache-2.0, 24 kHz): local Chinese + English neural TTS.
// q8 ONNX keeps the browser-WASM path reliable and the first-run download
// comparable to the Whisper speech-input model. Newer 2026 models
// (Qwen3-TTS, ZONOS3-Mini) require custom runtime code and multi-GB weights,
// so they are intentionally not used by the default browser bundle.
export const KOKORO_TTS_VOICES = ['zf_001', 'zf_002', 'zf_003', 'af_maple', 'af_sol'] as const

export const KOKORO_TTS_MODEL: SmallModelSpec = {
  id: 'kokoro-82m-v1.1-zh-q8',
  repo: 'onnx-community/Kokoro-82M-v1.1-zh-ONNX',
  displayName: 'Kokoro-82M v1.1-zh',
  license: 'Apache-2.0',
  task: 'text-to-speech',
  dtype: 'q8',
  files: [
    { path: 'config.json', bytes: 44 },
    { path: 'tokenizer.json', bytes: 4944 },
    { path: 'tokenizer_config.json', bytes: 113 },
    { path: 'onnx/model_quantized.onnx', bytes: 127356597 },
    ...KOKORO_TTS_VOICES.map((voice) => ({
      path: `voices/${voice}.bin`,
      bytes: 522240,
    })),
  ],
  totalBytes:
    44 +
    4944 +
    113 +
    127356597 +
    KOKORO_TTS_VOICES.length * 522240,
  maxNewTokens: 0,
  timeoutMs: 0,
}

export const KOKORO_VOICE_CACHE = 'kokoro-voices'
