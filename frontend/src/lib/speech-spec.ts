import type { SmallModelSpec } from './small-model'

// Whisper-Base q8 (multilingual, ~80 MB). Whisper-Tiny q8, previously used
// here, was markedly worse on short clips and non-English speech; Base q8 is
// the smallest tier that keeps local recognition accurate without cloud calls.
const SPEECH_MODEL_FILES = [
  { path: 'config.json', bytes: 2243 },
  { path: 'generation_config.json', bytes: 3832 },
  { path: 'tokenizer.json', bytes: 2480466 },
  { path: 'tokenizer_config.json', bytes: 282682 },
  { path: 'preprocessor_config.json', bytes: 339 },
  { path: 'special_tokens_map.json', bytes: 2194 },
  { path: 'onnx/encoder_model_quantized.onnx', bytes: 23201314 },
  { path: 'onnx/decoder_model_merged_quantized.onnx', bytes: 53693315 },
]

export const SPEECH_MODEL: SmallModelSpec = {
  id: 'whisper-base-asr-q8',
  repo: 'onnx-community/whisper-base',
  downloadBase: 'https://www.modelscope.cn/models/onnx-community/whisper-base/resolve/master/',
  displayName: 'Whisper-Base',
  license: 'MIT',
  task: 'automatic-speech-recognition',
  dtype: 'q8',
  files: SPEECH_MODEL_FILES,
  totalBytes: SPEECH_MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0),
  maxNewTokens: 1,
  timeoutMs: 0,
}
