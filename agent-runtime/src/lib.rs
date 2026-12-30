//! Agent runtime for the local conversation agent.
//!
//! The current browser Small Talk app is an experimental host for this
//! runtime. This crate owns platform-independent agent policy: dialogue
//! cleanup, prompt configuration and quick-reply continuation. Agent-agnostic
//! prompts are supplied externally as configuration, not compiled into the
//! runtime. The crate has no browser, React, storage or network dependencies
//! so the same logic can be compiled for native desktop and wasm targets.

pub mod dialogue;
pub mod language;
pub mod module;
pub mod prompts;
pub mod quick_reply;

pub use dialogue::{sanitize_assistant_reply, sanitize_proactive_reply, sanitize_story_outline};
pub use language::Language;
pub use module::{
    AgentModule, AgentRuntime, DialogueSanitizer, OutputPolicy, PrefixQuickReplyPolicy,
    ProfileRegistry, PromptProvider, QuickReplyPolicy,
};
pub use prompts::{ModelPromptProfile, PromptConfig};
pub use quick_reply::{join_continuation, keep_quick_reply};
