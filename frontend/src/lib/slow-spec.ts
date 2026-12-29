import type { SmallModelSpec } from './small-model'

/**
 * Optional slower chat model for full replies. Qwen2.5-0.5B-Instruct ONNX
 * q4f16 (Apache-2.0, ~490 MB): deliberately small parametric knowledge,
 * Chinese-capable; knowledge packs/references are injected separately.
 */
const SLOW_MODEL_FILES = [
  { path: 'config.json', bytes: 678 },
  { path: 'generation_config.json', bytes: 242 },
  { path: 'tokenizer.json', bytes: 7031673 },
  { path: 'tokenizer_config.json', bytes: 7849 },
  { path: 'onnx/model_q4f16.onnx', bytes: 483003582 },
]

export const SLOW_MODEL: SmallModelSpec = {
  id: 'qwen2.5-0.5b-instruct-onnx-q4f16',
  repo: 'onnx-community/Qwen2.5-0.5B-Instruct',
  downloadBase: 'https://www.modelscope.cn/models/onnx-community/Qwen2.5-0.5B-Instruct/resolve/master/',
  rangeChunkBytes: 8 * 1024 * 1024,
  displayName: 'Qwen2.5-0.5B-Instruct',
  license: 'Apache-2.0',
  task: 'text-generation',
  dtype: 'q4f16',
  files: SLOW_MODEL_FILES,
  totalBytes: SLOW_MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0),
  maxNewTokens: 256,
  timeoutMs: 120000,
}
