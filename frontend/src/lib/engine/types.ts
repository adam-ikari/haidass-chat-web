export type BackendKind = 'webgpu' | 'wasm'

export interface InferenceEngine {
  readonly kind: BackendKind
  /** Run one forward pass for token, resolve with logits (length V, owned copy). */
  step(token: number): Promise<Float32Array>
  /** Run a sequence of prompt tokens and resolve with logits after the last token. */
  prefill(tokens: number[], shouldStop?: () => boolean): Promise<Float32Array | null>
  reset(): Promise<void>
}
