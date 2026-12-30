import zhProfile from '../../config/models/haidass-chat-2.0-146m-zh.json'
import enProfile from '../../config/models/haidass-chat-2.0-146m-en.json'
import { MODEL_KEY, type ModelKey } from './config'

export interface PromptConfig {
  reply_system: string
  inner_system: string
  story_outline_system: string
  story_reply_template: string
  proactive_candidate_system: string
  background_predict_input_system?: string
  background_predict_reply_system?: string
  background_summarize_system?: string
  background_reflect_system?: string
  quick_reply_note: string
  continue_cue: string
  quick_correction_cue: string
  supplement_note?: string
  revision_note_leak: string
  revision_note_revise: string
}

export interface ModeThinkingConfig {
  enabled: boolean
  required?: boolean
  prompt_key?: string
  kind?: string
  max_new_tokens?: number
}

export interface ModeConfig {
  routes: string[]
  skill?: string
  orchestration: { model: string; fallback?: string }
  thinking?: ModeThinkingConfig
  reply: { prompt_key: string; template_key?: string }
  output: {
    kind: string
    max_segments?: number
    segment_tokens?: number
    stop_on_eos?: boolean
    continuation_max_chars?: number
    continuation_interval_ms?: number
  }
}

export interface ModePlan {
  id: string
  skill: string
  model: string
  preferred_model: string
  fallback_used: boolean
  thinking: {
    enabled: boolean
    required: boolean
    kind: string
    max_new_tokens: number
    system: string
  }
  reply_system: string
  reply_template: string
  output: {
    kind: string
    max_segments: number
    segment_tokens: number
    stop_on_eos: boolean
    continuation_max_chars: number
    continuation_interval_ms: number
  }
}

export interface ModelPromptProfile {
  model_id: string
  language: string
  supports_quick_reply: boolean
  thinking?: { steps: number; max_new_tokens: number; required: boolean }
  background?: { enabled: boolean; idle_after_ms: number; steps: unknown[] }
  modes?: Record<string, ModeConfig>
  prompts: PromptConfig
}

const PROFILES: Record<ModelKey, ModelPromptProfile> = {
  zh: zhProfile,
  en: enProfile,
}

/** Prompts are selected by model profile, not only by UI language. */
export const MODEL_PROMPT_PROFILE = PROFILES[MODEL_KEY]
export const PROMPTS = MODEL_PROMPT_PROFILE.prompts

export function renderStoryReplyPrompt(outline: string): string {
  return PROMPTS.story_reply_template
    .replace('{{reply_system}}', PROMPTS.reply_system)
    .replace('{{outline}}', outline)
}
