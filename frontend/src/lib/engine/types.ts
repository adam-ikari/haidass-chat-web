export type BackendKind = 'webgpu' | 'wasm'

export interface InferenceEngine {
  readonly kind: BackendKind
  /** Run one forward pass for token, resolve with logits (length V, owned copy). */
  step(token: number): Promise<Float32Array>
  /** Run a sequence of prompt tokens and resolve with logits after the last token. */
  prefill(
    tokens: number[],
    shouldStop?: () => boolean,
    onToken?: (index: number) => void,
  ): Promise<Float32Array | null>
  reset(): Promise<void>
  /** Save recurrent/KV-prefix state at the current position for incremental reuse. */
  saveCheckpoint(slot: number): void
  /** Restore a previously saved recurrent state; KV slots before it stay valid. */
  restoreCheckpoint(slot: number): boolean
}
