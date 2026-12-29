import type { SmallModelSpec } from './small-model'

const SPEECH_MODEL_FILES = [
  { path: 'config.json', bytes: 2243 },
  { path: 'generation_config.json', bytes: 3772 },
  { path: 'tokenizer.json', bytes: 2480466 },
  { path: 'tokenizer_config.json', bytes: 282683 },
  { path: 'preprocessor_config.json', bytes: 339 },
  { path: 'special_tokens_map.json', bytes: 2194 },
  { path: 'onnx/encoder_model_quantized.onnx', bytes: 10124990 },
  { path: 'onnx/decoder_model_merged_quantized.onnx', bytes: 30719241 },
]

export const SPEECH_MODEL: SmallModelSpec = {
  id: 'whisper-tiny-asr-q8',
  repo: 'onnx-community/whisper-tiny',
  downloadBase: 'https://www.modelscope.cn/models/onnx-community/whisper-tiny/resolve/master/',
  displayName: 'Whisper-Tiny',
  license: 'MIT',
  task: 'automatic-speech-recognition',
  dtype: 'q8',
  files: SPEECH_MODEL_FILES,
  totalBytes: SPEECH_MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0),
  maxNewTokens: 1,
  timeoutMs: 0,
}
