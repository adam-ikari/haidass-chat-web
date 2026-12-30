import type { SmallModelSpec } from './small-model'

/**
 * Optional slower chat model for full replies. Qwen3.5-0.8B ONNX q4f16
 * (Apache-2.0, ~604 MB): 0.8B hybrid linear/full attention model trained with
 * an MTP head (mtp_num_hidden_layers=1), q4 weights with fp16 activations on
 * WebGPU. The runtime adds the model's final hidden state as an extra ONNX
 * output and pairs it with the Apache-2.0 MTP layer below to draft tokens;
 * every draft is verified by the main model, with automatic fallback to the
 * stock Transformers.js pipeline when the MTP head or layout is unavailable.
 */
const SLOW_MODEL_FILES = [
  { path: 'config.json', bytes: 2849 },
  { path: 'generation_config.json', bytes: 248 },
  { path: 'tokenizer.json', bytes: 19226191 },
  { path: 'tokenizer_config.json', bytes: 10069 },
  { path: 'onnx/decoder_model_merged_q4f16.onnx', bytes: 1036898 },
  { path: 'onnx/decoder_model_merged_q4f16.onnx_data', bytes: 436662272 },
  { path: 'onnx/embed_tokens_q4f16.onnx', bytes: 1064 },
  { path: 'onnx/embed_tokens_q4f16.onnx_data', bytes: 147005440 },
]

export const SLOW_MODEL: SmallModelSpec = {
  id: 'qwen3.5-0.8b-onnx-q4f16',
  repo: 'onnx-community/Qwen3.5-0.8B-ONNX',
  downloadBase: 'https://www.modelscope.cn/models/onnx-community/Qwen3.5-0.8B-ONNX/resolve/master/',
  rangeChunkBytes: 8 * 1024 * 1024,
  displayName: 'Qwen3.5-0.8B',
  license: 'Apache-2.0',
  task: 'text-generation',
  dtype: 'q4f16',
  files: SLOW_MODEL_FILES,
  totalBytes: SLOW_MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0),
  maxNewTokens: 256,
  timeoutMs: 120000,
}

/** Qwen3.5-0.8B MTP layer exported to ONNX for WebGPU speculative drafting. */
const SLOW_MTP_FILES = [
  { path: 'mtp.json', bytes: 62 },
  { path: 'model.onnx', bytes: 12756 },
  { path: 'model.onnx.data', bytes: 94087168 },
]

export const SLOW_MTP_MODEL: SmallModelSpec = {
  id: 'qwen3.5-0.8b-mtp-onnx-webgpu',
  repo: 'danyalmalik/Qwen3.5-0.8B-MTP-ONNX-WebGPU',
  downloadBase:
    'https://huggingface.co/danyalmalik/Qwen3.5-0.8B-MTP-ONNX-WebGPU/resolve/main/',
  rangeChunkBytes: 8 * 1024 * 1024,
  displayName: 'Qwen3.5-0.8B MTP',
  license: 'Apache-2.0',
  task: 'text-generation',
  dtype: 'q4f16',
  files: SLOW_MTP_FILES,
  totalBytes: SLOW_MTP_FILES.reduce((sum, file) => sum + file.bytes, 0),
  maxNewTokens: 256,
  timeoutMs: 120000,
}

export const SLOW_MODEL_TOTAL_BYTES = SLOW_MODEL.totalBytes + SLOW_MTP_MODEL.totalBytes

const LEGACY_QWEN3_FILES = [
  { path: 'config.json', bytes: 912 },
  { path: 'generation_config.json', bytes: 219 },
  { path: 'tokenizer.json', bytes: 9117040 },
  { path: 'tokenizer_config.json', bytes: 10369 },
  { path: 'special_tokens_map.json', bytes: 613 },
  { path: 'added_tokens.json', bytes: 707 },
  { path: 'onnx/model_quantized.onnx', bytes: 617687575 },
]

const LEGACY_QWEN25_FILES = [
  { path: 'config.json', bytes: 678 },
  { path: 'generation_config.json', bytes: 242 },
  { path: 'tokenizer.json', bytes: 7031673 },
  { path: 'tokenizer_config.json', bytes: 7849 },
  { path: 'onnx/model_q4f16.onnx', bytes: 483003582 },
]

export const LEGACY_SLOW_MODELS: SmallModelSpec[] = [
  {
    id: 'qwen3-0.6b-onnx-q8',
    repo: 'onnx-community/Qwen3-0.6B-ONNX',
    downloadBase: 'https://www.modelscope.cn/models/onnx-community/Qwen3-0.6B-ONNX/resolve/master/',
    rangeChunkBytes: 8 * 1024 * 1024,
    displayName: 'Qwen3-0.6B',
    license: 'Apache-2.0',
    task: 'text-generation',
    dtype: 'q8',
    files: LEGACY_QWEN3_FILES,
    totalBytes: LEGACY_QWEN3_FILES.reduce((sum, file) => sum + file.bytes, 0),
    maxNewTokens: 256,
    timeoutMs: 120000,
  },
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
