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
  revision_note_leak: string
  revision_note_revise: string
}

export interface ModelPromptProfile {
  model_id: string
  language: string
  supports_quick_reply: boolean
  thinking?: { steps: number; max_new_tokens: number; required: boolean }
  background?: { enabled: boolean; idle_after_ms: number; steps: unknown[] }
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
