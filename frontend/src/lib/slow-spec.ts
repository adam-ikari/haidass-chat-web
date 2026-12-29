import type { SmallModelSpec } from './small-model'

/**
 * Optional slower chat model for full replies. Qwen3-0.6B ONNX int8
 * (Apache-2.0, ~620 MB): keeps the small download while avoiding the
 * 4-bit accuracy drop seen in everyday Chinese replies; thinking is disabled.
 */
const SLOW_MODEL_FILES = [
  { path: 'config.json', bytes: 912 },
  { path: 'generation_config.json', bytes: 219 },
  { path: 'tokenizer.json', bytes: 9117040 },
  { path: 'tokenizer_config.json', bytes: 10369 },
  { path: 'special_tokens_map.json', bytes: 613 },
  { path: 'added_tokens.json', bytes: 707 },
  { path: 'onnx/model_quantized.onnx', bytes: 617687575 },
]

export const SLOW_MODEL: SmallModelSpec = {
  id: 'qwen3-0.6b-onnx-q8',
  repo: 'onnx-community/Qwen3-0.6B-ONNX',
  downloadBase: 'https://www.modelscope.cn/models/onnx-community/Qwen3-0.6B-ONNX/resolve/master/',
  rangeChunkBytes: 8 * 1024 * 1024,
  displayName: 'Qwen3-0.6B',
  license: 'Apache-2.0',
  task: 'text-generation',
  dtype: 'q8',
  files: SLOW_MODEL_FILES,
  totalBytes: SLOW_MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0),
  maxNewTokens: 256,
  timeoutMs: 120000,
}

const LEGACY_QWEN25_FILES = [
  { path: 'config.json', bytes: 678 },
  { path: 'generation_config.json', bytes: 242 },
  { path: 'tokenizer.json', bytes: 7031673 },
  { path: 'tokenizer_config.json', bytes: 7849 },
  { path: 'onnx/model_q4f16.onnx', bytes: 483003582 },
]

export const LEGACY_SLOW_MODELS: SmallModelSpec[] = [
  {
    id: 'qwen2.5-0.5b-instruct-onnx-q4f16',
    repo: 'onnx-community/Qwen2.5-0.5B-Instruct',
    downloadBase: 'https://www.modelscope.cn/models/onnx-community/Qwen2.5-0.5B-Instruct/resolve/master/',
    rangeChunkBytes: 8 * 1024 * 1024,
    displayName: 'Qwen2.5-0.5B-Instruct',
    license: 'Apache-2.0',
    task: 'text-generation',
    dtype: 'q4f16',
    files: LEGACY_QWEN25_FILES,
    totalBytes: LEGACY_QWEN25_FILES.reduce((sum, file) => sum + file.bytes, 0),
    maxNewTokens: 256,
    timeoutMs: 120000,
  },
]
