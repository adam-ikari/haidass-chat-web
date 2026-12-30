import type { SmallModelSpec } from './small-model'

const STORY_MODEL_FILES = [
  { path: 'config.json', bytes: 730 },
  { path: 'generation_config.json', bytes: 111 },
  { path: 'tokenizer.json', bytes: 112274 },
  { path: 'tokenizer_config.json', bytes: 1130 },
  { path: 'special_tokens_map.json', bytes: 692 },
  { path: 'onnx/model_quantized.onnx.part00', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part01', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part02', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part03', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part04', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part05', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part06', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part07', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part08', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part09', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part10', bytes: 8388608 },
  { path: 'onnx/model_quantized.onnx.part11', bytes: 4160338 },
]

export const STORY_MODEL: SmallModelSpec = {
  id: 'tinystories-adv-92m-q8',
  repo: 'model-story',
  localBase: 'model-story/',
  displayName: 'TinyStoriesAdv-92M',
  license: 'cc',
  task: 'text-generation',
  dtype: 'q8',
  files: STORY_MODEL_FILES,
  totalBytes: STORY_MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0),
  maxNewTokens: 220,
  timeoutMs: 45000,
}
