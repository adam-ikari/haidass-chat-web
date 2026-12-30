use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::language::Language;
use crate::session::{BackgroundPolicy, ThinkingPolicy};

fn default_true() -> bool {
    true
}

fn default_continuation_chars() -> u32 {
    650
}

fn default_continuation_interval_ms() -> u64 {
    300
}

fn default_thinking_max_new_tokens() -> u32 {
    120
}

/// Specialized scenario mode components. A mode combines a domain skill, model
/// orchestration, private thinking chain and visible output policy; adding a
/// new mode requires configuration, not runtime/host branches.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct ModeConfig {
    #[serde(default)]
    pub routes: Vec<String>,
    #[serde(default)]
    pub skill: String,
    pub orchestration: ModeOrchestration,
    #[serde(default)]
    pub thinking: ModeThinking,
    pub reply: ModeReply,
    pub output: ModeOutput,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct ModeOrchestration {
    pub model: String,
    #[serde(default)]
    pub fallback: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct ModeThinking {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub required: bool,
    #[serde(default)]
    pub prompt_key: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default = "default_thinking_max_new_tokens")]
    pub max_new_tokens: u32,
}

impl Default for ModeThinking {
    fn default() -> Self {
        Self {
            enabled: false,
            required: false,
            prompt_key: String::new(),
            kind: String::new(),
            max_new_tokens: default_thinking_max_new_tokens(),
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct ModeReply {
    pub prompt_key: String,
    #[serde(default)]
    pub template_key: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct ModeOutput {
    pub kind: String,
    #[serde(default)]
    pub max_segments: u32,
    #[serde(default)]
    pub segment_tokens: u32,
    #[serde(default = "default_true")]
    pub stop_on_eos: bool,
    #[serde(default = "default_continuation_chars")]
    pub continuation_max_chars: u32,
    #[serde(default = "default_continuation_interval_ms")]
    pub continuation_interval_ms: u64,
}

impl Default for ModeOutput {
    fn default() -> Self {
        Self {
            kind: "stream".into(),
            max_segments: 1,
            segment_tokens: 0,
            stop_on_eos: true,
            continuation_max_chars: default_continuation_chars(),
            continuation_interval_ms: default_continuation_interval_ms(),
        }
    }
}

/// Agent-agnostic prompt pack supplied by the host as external configuration.
/// They are selected per model profile because models differ in prompt needs;
/// the runtime contains no built-in persona, style or task prompts.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct PromptConfig {
    pub reply_system: String,
    pub inner_system: String,
    pub story_outline_system: String,
    pub story_reply_template: String,
    pub proactive_candidate_system: String,
    #[serde(default)]
    pub background_predict_input_system: String,
    #[serde(default)]
    pub background_predict_reply_system: String,
    #[serde(default)]
    pub background_summarize_system: String,
    #[serde(default)]
    pub background_reflect_system: String,
    pub quick_reply_note: String,
    pub continue_cue: String,
    #[serde(default)]
    pub supplement_note: String,
    pub revision_note_leak: String,
    pub revision_note_revise: String,
}

impl PromptConfig {
    pub fn story_reply_system(&self, outline: &str) -> String {
        self.story_reply_template
            .replace("{{reply_system}}", &self.reply_system)
            .replace("{{outline}}", outline)
    }
}

/// External prompt profile for one model family/language variant.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct ModelPromptProfile {
    pub model_id: String,
    pub language: Language,
    pub supports_quick_reply: bool,
    #[serde(default)]
    pub thinking: ThinkingPolicy,
    #[serde(default)]
    pub background: BackgroundPolicy,
    #[serde(default)]
    pub modes: BTreeMap<String, ModeConfig>,
    pub prompts: PromptConfig,
}

impl ModelPromptProfile {
    pub fn from_json(json: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(json)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_model_specific_external_profiles() {
        let zh = ModelPromptProfile::from_json(include_str!(
            "../../frontend/config/models/haidass-chat-2.0-146m-zh.json"
        ))
        .unwrap();
        let en = ModelPromptProfile::from_json(include_str!(
            "../../frontend/config/models/haidass-chat-2.0-146m-en.json"
        ))
        .unwrap();
        assert_eq!(zh.language, Language::Zh);
        assert_eq!(en.language, Language::En);
        assert_ne!(zh.model_id, en.model_id);
        assert!(zh.supports_quick_reply);
        assert_eq!(zh.thinking.steps, 2);
        assert_eq!(en.thinking.steps, 2);
        assert!(zh.background.enabled);
        assert_eq!(zh.background.steps.len(), 5);
        assert!(!zh.prompts.background_summarize_system.is_empty());
        assert!(!zh.prompts.reply_system.is_empty());
        assert!(
            zh.prompts
                .story_reply_system("从前有座山")
                .contains("从前有座山")
        );
        assert!(
            zh.prompts
                .story_reply_system("从前有座山")
                .contains("自然接话")
        );
        let story = zh.modes.get("story").expect("zh story mode");
        assert!(story.routes.iter().any(|route| route == "story"));
        assert_eq!(story.orchestration.model, "story-expert");
        assert!(!story.skill.is_empty());
        assert_eq!(story.output.kind, "segmented");
        assert_eq!(story.output.max_segments, 5);
        assert!(zh.modes.contains_key("chat"));
        assert!(en.modes.contains_key("chat"));
    }

    #[test]
    fn runtime_has_no_hardcoded_prompt_when_config_empty() {
        let config = PromptConfig::default();
        assert!(config.reply_system.is_empty());
        assert_eq!(config.story_reply_system("outline"), "");
    }
}
