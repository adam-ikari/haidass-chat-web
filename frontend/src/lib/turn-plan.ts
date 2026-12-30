import type { OrchestrationMode, Route } from './decision'
import { getAgentRuntime } from './agent-runtime'

export interface TurnPlan {
  orchestration: OrchestrationMode
  executor: 'runtime' | 'host'
  story: boolean
  direct_answer: boolean
  quick: {
    enabled: boolean
    keep_on_accept: boolean
  }
}

export interface TurnPlanInput {
  route: Route
  modeModel: string
  outputKind: string
  requestedOrchestration: OrchestrationMode
  orchestrationConfidence: number
  orchestrationMargin: number
  supportsQuickReply: boolean
  hasLocalAnswer: boolean
  useKnowledge: boolean
  imageObserve: boolean
}

/** Compile the turn's execution policy in the runtime; the host only executes it. */
export async function compileTurnPlan(input: TurnPlanInput): Promise<TurnPlan> {
  const runtime = await getAgentRuntime()
  return runtime.invokeModule<TurnPlan>('turn_plan', 'compile', {
    route: input.route,
    mode_model: input.modeModel,
    output_kind: input.outputKind,
    requested_orchestration: input.requestedOrchestration,
    orchestration_confidence: input.orchestrationConfidence,
    orchestration_margin: input.orchestrationMargin,
    supports_quick_reply: input.supportsQuickReply,
    has_local_answer: input.hasLocalAnswer,
    use_knowledge: input.useKnowledge,
    image_observe: input.imageObserve,
  })
}
