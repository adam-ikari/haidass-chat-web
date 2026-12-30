import zhProfile from '../../config/models/haidass-chat-2.0-146m-zh.json'
import enProfile from '../../config/models/haidass-chat-2.0-146m-en.json'

interface WasmExports {
  memory: WebAssembly.Memory
  ar_alloc(len: number): number
  ar_free(ptr: number, len: number): void
  ar_request(ptr: number, len: number): number
  ar_output_ptr(): number
  ar_output_len(): number
}

export type BackgroundPurpose =
  | 'predict_input'
  | 'predict_reply'
  | 'summarize'
  | 'proactive_candidate'
  | 'reflect'

export interface AgentGenerateRequest {
  type: 'generate'
  request_id: string
  turn_id: string
  model_id: string
  lane: 'Chat' | 'Stage'
  kind: 'Quick' | 'Full' | 'Thinking' | 'Background'
  input: string
  continuation_of?: string | null
  thought_context?: string | null
  background_step?: number | null
  background_purpose?: BackgroundPurpose | null
  system_prompt?: string | null
  max_new_tokens?: number | null
}

export interface AgentInsights {
  prediction_input: string | null
  prediction_reply: string | null
  summary: string | null
  proactive_candidate: string | null
  reflection: string | null
  completed_cycles: number
}

export type AgentAction =
  | AgentGenerateRequest
  | { type: 'cancel'; request_id: string }
  | { type: 'visible_draft'; message_id: string; text: string }
  | { type: 'drop_draft'; message_id: string }
  | { type: 'commit_message'; message_id: string; text: string }
  | { type: string; [key: string]: unknown }

export interface AgentResponse {
  ok: boolean
  error?: string
  actions?: AgentAction[]
  status?: string
  visible?: { id: string; text: string }[]
  active_requests?: string[]
  insights?: AgentInsights
  state?: unknown
  result?: unknown
}

export type AgentEvent =
  | { type: 'submit'; text: string }
  | { type: 'interrupt' }
  | { type: 'model_delta'; request_id: string; delta: string }
  | { type: 'model_done'; request_id: string; text?: string | null }
  | { type: 'model_error'; request_id: string; message: string }
  | { type: 'background_tick'; idle_ms: number }

const encoder = new TextEncoder()
const decoder = new TextDecoder()

class AgentRuntimeClient {
  private opened = new Set<string>()
  private initialized = false
  private queue: Promise<void> = Promise.resolve()
  private readonly exports: WasmExports

  constructor(wasmExports: WasmExports) {
    this.exports = wasmExports
  }

  private call(command: unknown): AgentResponse {
    const input = encoder.encode(JSON.stringify(command))
    const ptr = this.exports.ar_alloc(input.length)
    if (!ptr) throw new Error('agent runtime allocation failed')
    try {
      new Uint8Array(this.exports.memory.buffer, ptr, input.length).set(input)
      const status = this.exports.ar_request(ptr, input.length)
      if (status !== 0) throw new Error('agent runtime request panicked')
    } finally {
      this.exports.ar_free(ptr, input.length)
    }
    const outPtr = this.exports.ar_output_ptr()
    const outLen = this.exports.ar_output_len()
    const output = decoder.decode(
      new Uint8Array(this.exports.memory.buffer, outPtr, outLen),
    )
    const response = JSON.parse(output) as AgentResponse
    if (!response.ok) throw new Error(response.error || 'agent runtime error')
    return response
  }

  private serialize<T>(fn: () => T): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  initialize(): void {
    if (this.initialized) return
    this.call({ op: 'init', profiles: [zhProfile, enProfile] })
    this.initialized = true
  }

  async ensureSession(
    session: string,
    modelId: string,
    snapshot?: unknown,
  ): Promise<void> {
    return this.serialize(() => {
      this.initialize()
      if (this.opened.has(session)) return
      if (snapshot) {
        try {
          this.call({ op: 'restore', session, snapshot })
          this.opened.add(session)
          return
        } catch {
          // Stale/corrupt snapshot: fall back to a fresh session.
        }
      }
      this.call({ op: 'open', session, model_id: modelId })
      this.opened.add(session)
    })
  }

  async dispatch(session: string, event: AgentEvent): Promise<AgentResponse> {
    return this.serialize(() => this.call({ op: 'dispatch', session, event }))
  }

  async invokeModule<T = unknown>(
    capability: string,
    action: string,
    payload: Record<string, unknown> = {},
  ): Promise<T> {
    const response = await this.serialize(() =>
      this.call({ op: 'module', capability, action, payload }),
    )
    return response.result as T
  }

  /** Synchronous module call for policy math used from synchronous state paths. */
  invokeModuleSync<T = unknown>(
    capability: string,
    action: string,
    payload: Record<string, unknown> = {},
  ): T {
    if (!this.initialized) throw new Error('agent runtime not initialized')
    const response = this.call({ op: 'module', capability, action, payload })
    return response.result as T
  }

  async snapshot(session: string): Promise<AgentResponse> {
    return this.serialize(() => this.call({ op: 'snapshot', session }))
  }

  async exportSession(session: string): Promise<unknown> {
    return this.serialize(() => this.call({ op: 'export', session }).state)
  }

  async restoreSession(session: string, state: unknown): Promise<AgentResponse> {
    return this.serialize(() => this.call({ op: 'restore', session, snapshot: state }))
  }

  async closeSession(session: string): Promise<void> {
    return this.serialize(() => {
      if (!this.opened.has(session)) return
      this.call({ op: 'close', session })
      this.opened.delete(session)
    })
  }
}

export async function createAgentRuntime(
  bytes: BufferSource,
): Promise<AgentRuntimeClient> {
  const instance = await WebAssembly.instantiate(bytes, {})
  return new AgentRuntimeClient(instance.instance.exports as unknown as WasmExports)
}

async function loadClient(): Promise<AgentRuntimeClient> {
  const url = new URL('haidass_agent_runtime.wasm', document.baseURI)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`failed to fetch agent runtime wasm: ${response.status}`)
  return createAgentRuntime(await response.arrayBuffer())
}

let clientPromise: Promise<AgentRuntimeClient> | null = null
let loadedClient: AgentRuntimeClient | null = null

export function getAgentRuntime(): Promise<AgentRuntimeClient> {
  if (!clientPromise) {
    clientPromise = loadClient()
      .then((client) => {
        loadedClient = client
        return client
      })
      .catch((err) => {
        clientPromise = null
        throw err
      })
  }
  return clientPromise
}

export function getLoadedAgentRuntime(): AgentRuntimeClient | null {
  return loadedClient
}

export function disposeAgentRuntime(): void {
  loadedClient = null
  clientPromise = null
}

export type { AgentRuntimeClient }
