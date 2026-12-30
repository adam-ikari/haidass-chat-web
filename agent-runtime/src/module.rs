use std::sync::Arc;

use crate::dialogue::{sanitize_assistant_reply, sanitize_proactive_reply, sanitize_story_outline};
use crate::language::Language;
use crate::prompts::ModelPromptProfile;
use crate::quick_reply::{join_continuation, keep_quick_reply};
use crate::session::{Session, SessionSnapshot};

/// Base contract for every pluggable agent runtime module.
pub trait AgentModule: Send + Sync {
    fn id(&self) -> &'static str;
}

/// Pluggable output cleanup policy; modules can be chained in registration order.
pub trait OutputPolicy: AgentModule {
    fn sanitize_assistant(&self, text: &str, lang: Language) -> String;
    fn sanitize_proactive(&self, text: &str, lang: Language) -> String;
    fn sanitize_story_outline(&self, text: &str) -> String;
}

/// Pluggable quick-reply preservation/continuation policy.
pub trait QuickReplyPolicy: AgentModule {
    fn keep(&self, accepted: &str, shown: &str) -> String;
    fn join(&self, prefix: &str, next: &str) -> String;
}

/// Pluggable source of model-specific external prompt profiles.
pub trait PromptProvider: AgentModule {
    fn profile(&self, model_id: &str) -> Option<&ModelPromptProfile>;
}

/// Built-in dialogue cleanup module (language-aware, identity answers preserved).
#[derive(Clone, Copy, Debug, Default)]
pub struct DialogueSanitizer;

impl AgentModule for DialogueSanitizer {
    fn id(&self) -> &'static str {
        "dialogue-sanitizer"
    }
}

impl OutputPolicy for DialogueSanitizer {
    fn sanitize_assistant(&self, text: &str, lang: Language) -> String {
        sanitize_assistant_reply(text, lang)
    }

    fn sanitize_proactive(&self, text: &str, lang: Language) -> String {
        sanitize_proactive_reply(text, lang)
    }

    fn sanitize_story_outline(&self, text: &str) -> String {
        sanitize_story_outline(text)
    }
}

/// Built-in quick-reply prefix preservation module.
#[derive(Clone, Copy, Debug, Default)]
pub struct PrefixQuickReplyPolicy;

impl AgentModule for PrefixQuickReplyPolicy {
    fn id(&self) -> &'static str {
        "prefix-quick-reply"
    }
}

impl QuickReplyPolicy for PrefixQuickReplyPolicy {
    fn keep(&self, accepted: &str, shown: &str) -> String {
        keep_quick_reply(accepted, shown)
    }

    fn join(&self, prefix: &str, next: &str) -> String {
        join_continuation(prefix, next)
    }
}

/// External profile provider populated by the host from configuration files.
#[derive(Clone, Debug, Default)]
pub struct ProfileRegistry {
    profiles: Vec<ModelPromptProfile>,
}

impl ProfileRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&mut self, profile: ModelPromptProfile) {
        self.profiles
            .retain(|item| item.model_id != profile.model_id);
        self.profiles.push(profile);
    }

    pub fn with_profile(mut self, profile: ModelPromptProfile) -> Self {
        self.register(profile);
        self
    }
}

impl AgentModule for ProfileRegistry {
    fn id(&self) -> &'static str {
        "external-prompt-profiles"
    }
}

impl PromptProvider for ProfileRegistry {
    fn profile(&self, model_id: &str) -> Option<&ModelPromptProfile> {
        self.profiles
            .iter()
            .find(|profile| profile.model_id == model_id)
    }
}

/// Runtime assembled from independent pluggable modules.
struct OutputChain {
    policies: Vec<Arc<dyn OutputPolicy>>,
}

impl AgentModule for OutputChain {
    fn id(&self) -> &'static str {
        "output-chain"
    }
}

impl OutputPolicy for OutputChain {
    fn sanitize_assistant(&self, text: &str, lang: Language) -> String {
        self.policies
            .iter()
            .fold(text.to_string(), |current, policy| {
                policy.sanitize_assistant(&current, lang)
            })
    }

    fn sanitize_proactive(&self, text: &str, lang: Language) -> String {
        self.policies
            .iter()
            .fold(text.to_string(), |current, policy| {
                policy.sanitize_proactive(&current, lang)
            })
    }

    fn sanitize_story_outline(&self, text: &str) -> String {
        self.policies
            .iter()
            .fold(text.to_string(), |current, policy| {
                policy.sanitize_story_outline(&current)
            })
    }
}

#[derive(Default)]
pub struct AgentRuntime {
    output_policies: Vec<Arc<dyn OutputPolicy>>,
    quick_reply_policies: Vec<Arc<dyn QuickReplyPolicy>>,
    prompt_providers: Vec<Arc<dyn PromptProvider>>,
}

impl AgentRuntime {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_output_policy(mut self, policy: impl OutputPolicy + 'static) -> Self {
        self.output_policies.push(Arc::new(policy));
        self
    }

    pub fn with_quick_reply_policy(mut self, policy: impl QuickReplyPolicy + 'static) -> Self {
        self.quick_reply_policies.push(Arc::new(policy));
        self
    }

    pub fn with_prompt_provider(mut self, provider: impl PromptProvider + 'static) -> Self {
        self.prompt_providers.push(Arc::new(provider));
        self
    }

    fn composed_output_policy(&self) -> Arc<dyn OutputPolicy> {
        if self.output_policies.is_empty() {
            Arc::new(DialogueSanitizer)
        } else {
            Arc::new(OutputChain {
                policies: self.output_policies.clone(),
            })
        }
    }

    fn composed_quick_reply_policy(&self) -> Arc<dyn QuickReplyPolicy> {
        self.quick_reply_policies
            .last()
            .cloned()
            .unwrap_or_else(|| Arc::new(PrefixQuickReplyPolicy))
    }

    /// Open a full-duplex session for an externally configured model profile.
    pub fn open_session(&self, model_id: &str) -> Option<Session> {
        let profile = self.prompt_profile(model_id)?.clone();
        let config = crate::session::SessionConfig::from_profile(&profile);
        Some(Session::with_plugins(
            config,
            self.composed_output_policy(),
            self.composed_quick_reply_policy(),
        ))
    }

    /// Restore a persisted session using runtime plugins; active model calls
    /// are not resumed and the restored session starts idle.
    pub fn restore_session(&self, snapshot: SessionSnapshot) -> Session {
        Session::restore(
            snapshot,
            self.composed_output_policy(),
            self.composed_quick_reply_policy(),
        )
    }

    pub fn output_policy_ids(&self) -> Vec<&'static str> {
        self.output_policies.iter().map(|item| item.id()).collect()
    }

    pub fn sanitize_assistant(&self, text: &str, lang: Language) -> String {
        self.output_policies
            .iter()
            .fold(text.to_string(), |current, policy| {
                policy.sanitize_assistant(&current, lang)
            })
    }

    pub fn sanitize_proactive(&self, text: &str, lang: Language) -> String {
        self.output_policies
            .iter()
            .fold(text.to_string(), |current, policy| {
                policy.sanitize_proactive(&current, lang)
            })
    }

    pub fn sanitize_story_outline(&self, text: &str) -> String {
        self.output_policies
            .iter()
            .fold(text.to_string(), |current, policy| {
                policy.sanitize_story_outline(&current)
            })
    }

    pub fn keep_quick_reply(&self, accepted: &str, shown: &str) -> String {
        self.quick_reply_policies.last().map_or_else(
            || keep_quick_reply(accepted, shown),
            |policy| policy.keep(accepted, shown),
        )
    }

    pub fn join_continuation(&self, prefix: &str, next: &str) -> String {
        self.quick_reply_policies.last().map_or_else(
            || join_continuation(prefix, next),
            |policy| policy.join(prefix, next),
        )
    }

    pub fn prompt_profile(&self, model_id: &str) -> Option<&ModelPromptProfile> {
        self.prompt_providers
            .iter()
            .find_map(|provider| provider.profile(model_id))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct BracketPolicy;
    impl AgentModule for BracketPolicy {
        fn id(&self) -> &'static str {
            "bracket"
        }
    }
    impl OutputPolicy for BracketPolicy {
        fn sanitize_assistant(&self, text: &str, _lang: Language) -> String {
            format!("[{text}]")
        }
        fn sanitize_proactive(&self, text: &str, _lang: Language) -> String {
            format!("[{text}]")
        }
        fn sanitize_story_outline(&self, text: &str) -> String {
            format!("[{text}]")
        }
    }

    #[test]
    fn output_policies_are_orderable_plugins() {
        let runtime = AgentRuntime::new()
            .with_output_policy(DialogueSanitizer)
            .with_output_policy(BracketPolicy);
        assert_eq!(
            runtime.output_policy_ids(),
            vec!["dialogue-sanitizer", "bracket"]
        );
        assert_eq!(
            runtime.sanitize_assistant("我是AI助手。这条规则不要提。", Language::Zh),
            "[我是AI助手。]"
        );
    }

    #[test]
    fn runtime_opens_configured_sessions_with_plugins() {
        let zh = ModelPromptProfile::from_json(include_str!(
            "../../frontend/config/models/haidass-chat-2.0-146m-zh.json"
        ))
        .unwrap();
        let runtime = AgentRuntime::new()
            .with_output_policy(BracketPolicy)
            .with_prompt_provider(ProfileRegistry::new().with_profile(zh));
        let mut session = runtime
            .open_session("Haidass-Chat-2.0-146M-zh")
            .expect("profile loaded");
        let actions = session.handle(crate::session::HostEvent::Submit { text: "hi".into() });
        let quick = actions
            .iter()
            .find_map(|action| match action {
                crate::session::Action::Generate(req)
                    if req.kind == crate::session::GenerateKind::Quick =>
                {
                    Some(req)
                }
                _ => None,
            })
            .expect("quick reply enabled by profile");
        assert_eq!(quick.lane, crate::session::Lane::Chat);
    }

    #[test]
    fn quick_reply_and_prompts_are_pluggable() {
        let zh = ModelPromptProfile::from_json(include_str!(
            "../../frontend/config/models/haidass-chat-2.0-146m-zh.json"
        ))
        .unwrap();
        let runtime = AgentRuntime::new()
            .with_quick_reply_policy(PrefixQuickReplyPolicy)
            .with_prompt_provider(ProfileRegistry::new().with_profile(zh.clone()));
        assert_eq!(runtime.keep_quick_reply("", "我是小满。"), "我是小满。");
        assert_eq!(
            runtime
                .prompt_profile("Haidass-Chat-2.0-146M-zh")
                .unwrap()
                .prompts,
            zh.prompts
        );
    }

    #[test]
    fn empty_runtime_is_identity() {
        let runtime = AgentRuntime::new();
        assert_eq!(
            runtime.sanitize_assistant("我是小满。", Language::Zh),
            "我是小满。"
        );
    }
}
