use serde::{Deserialize, Serialize};

use crate::language::Language;
use crate::session::{BackgroundPolicy, ThinkingPolicy};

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
    }

    #[test]
    fn runtime_has_no_hardcoded_prompt_when_config_empty() {
        let config = PromptConfig::default();
        assert!(config.reply_system.is_empty());
        assert_eq!(config.story_reply_system("outline"), "");
    }
}
