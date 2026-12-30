export type GenerationLane = 'chat' | 'stage'

export interface StreamRequest {
  type: 'generate'
  id: string
  lane: GenerationLane
  inputIds: number[]
  maxNewTokens: number
  temperature: number
  topP: number
  repPenalty: number
  stopAtSentence?: boolean
}

export interface CancelRequest {
  type: 'cancel'
  id: string
}

export interface PrefillRequest {
  type: 'prefill'
  id: string
  inputIds: number[]
}

export interface CancelDraftRequest {
  type: 'cancel-draft'
}

export type WorkerCommand = StreamRequest | CancelRequest | PrefillRequest | CancelDraftRequest

export type StreamEvent =
  | { type: 'started'; id: string; lane: GenerationLane; startedAt: number; reusedTokens?: number }
  | { type: 'token'; id: string; lane: GenerationLane; index: number; tokenId?: number; deltaText?: string }
  | {
      type: 'done'
      id: string
      lane: GenerationLane
      reason: 'stop' | 'max' | 'sentence'
      text?: string
      tokenIds?: number[]
      tokens: number
    }
  | {
      type: 'cancelled'
      id: string
      lane: GenerationLane
      text?: string
      tokenIds?: number[]
      tokens: number
      cancelLatencyMs: number
    }
  | { type: 'error'; id: string; lane: GenerationLane; message: string }

export type WorkerEvent =
  | StreamEvent
  | { type: 'ready'; kind: 'webgpu' | 'wasm'; fallbackReason: string | null; maxSeq: number; stageMaxSeq: number }
  | { type: 'init-error'; message: string }

export interface StreamHandlers {
  onToken: (ev: Extract<StreamEvent, { type: 'token' }>) => boolean | void
  onDone: (ev: Extract<StreamEvent, { type: 'done' }>) => void
  onCancelled: (ev: Extract<StreamEvent, { type: 'cancelled' }>) => void
  onError: (err: Error) => void
}

export interface GenerationHandle {
  id: string
  cancel: () => void
}
