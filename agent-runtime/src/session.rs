//! Sans-I/O duplex session state machine.
//!
//! The shell delivers host events and executes returned actions. The runtime
//! owns turn concurrency, cancellation, append-only visible output, private
//! long-chain thinking and quick-reply continuation; it never touches clocks,
//! storage, network or model engines.

use std::sync::Arc;

use serde::{Deserialize, Serialize};

use crate::language::Language;
use crate::module::{DialogueSanitizer, OutputPolicy, PrefixQuickReplyPolicy, QuickReplyPolicy};
use crate::prompts::PromptConfig;

const QUICK_MAX_NEW_TOKENS: u32 = 28;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct ThinkingPolicy {
    /// Number of private reasoning steps before the full reply may start.
    /// Zero disables the thinking lane.
    pub steps: u32,
    pub max_new_tokens: u32,
    /// If true, full reply waits for private reasoning to finish. If false,
    /// full reply may run concurrently on the chat lane.
    pub required: bool,
}

impl Default for ThinkingPolicy {
    fn default() -> Self {
        Self {
            steps: 0,
            max_new_tokens: 0,
            required: true,
        }
    }
}

impl ThinkingPolicy {
    pub fn disabled() -> Self {
        Self::default()
    }

    pub fn required(steps: u32, max_new_tokens: u32) -> Self {
        Self {
            steps: steps.max(1),
            max_new_tokens,
            required: true,
        }
    }

    pub fn concurrent(steps: u32, max_new_tokens: u32) -> Self {
        Self {
            steps: steps.max(1),
            max_new_tokens,
            required: false,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BackgroundPurpose {
    PredictInput,
    PredictReply,
    Summarize,
    ProactiveCandidate,
    Reflect,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct BackgroundStep {
    pub purpose: BackgroundPurpose,
    /// Optional local model override; None uses the session profile model.
    #[serde(default)]
    pub model_id: Option<String>,
    #[serde(default)]
    pub max_new_tokens: u32,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct BackgroundPolicy {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub idle_after_ms: u64,
    #[serde(default)]
    pub steps: Vec<BackgroundStep>,
}

impl BackgroundPolicy {
    pub fn disabled() -> Self {
        Self::default()
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct BackgroundInsights {
    pub prediction_input: Option<String>,
    pub prediction_reply: Option<String>,
    pub summary: Option<String>,
    pub proactive_candidate: Option<String>,
    pub reflection: Option<String>,
    pub completed_cycles: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct SessionConfig {
    pub model_id: String,
    pub language: Language,
    pub supports_quick_reply: bool,
    pub thinking: ThinkingPolicy,
    #[serde(default)]
    pub background: BackgroundPolicy,
    #[serde(default)]
    pub prompts: PromptConfig,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub enum RuntimeStatus {
    Idle,
    Thinking,
    Generating,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub enum Lane {
    Chat,
    Stage,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub enum GenerateKind {
    Quick,
    Full,
    Thinking,
    Background,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct GenerateRequest {
    pub request_id: String,
    pub turn_id: String,
    pub model_id: String,
    pub lane: Lane,
    pub kind: GenerateKind,
    pub input: String,
    pub continuation_of: Option<String>,
    /// Private reasoning chain available to the model adapter; never visible
    /// to the user unless the host debug UI chooses to show thought actions.
    pub thought_context: Option<String>,
    /// 1-based step number inside an idle background cycle.
    pub background_step: Option<u32>,
    pub background_purpose: Option<BackgroundPurpose>,
    /// External system prompt selected by the runtime from the model profile.
    pub system_prompt: Option<String>,
    pub max_new_tokens: Option<u32>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Action {
    Generate(GenerateRequest),
    Cancel {
        request_id: String,
    },
    /// Mutable uncommitted text shown for an assistant message. The host must
    /// keep the committed prefix underneath and discard this draft on drop.
    VisibleDraft {
        message_id: String,
        text: String,
    },
    DropDraft {
        message_id: String,
    },
    /// Extends or creates immutable visible text. Existing committed text can
    /// only grow by prefix extension; it can never be shortened or removed.
    CommitMessage {
        message_id: String,
        text: String,
    },
    /// Private thought stream for debug UI; never written into visible chat.
    ThoughtDelta {
        message_id: String,
        step: u32,
        text: String,
    },
    /// Final private thought chain, still separate from visible messages.
    ThoughtFinished {
        message_id: String,
        text: String,
    },
    /// Real-time private background thought delta; never visible chat text.
    BackgroundDelta {
        cycle_id: u64,
        step: u32,
        purpose: BackgroundPurpose,
        text: String,
    },
    /// One completed background thinking/prediction/summary step.
    BackgroundStepFinished {
        cycle_id: u64,
        step: u32,
        purpose: BackgroundPurpose,
        text: String,
    },
    /// Full idle-cycle output; never written to visible chat automatically.
    BackgroundFinished {
        cycle_id: u64,
        insights: BackgroundInsights,
    },
    BackgroundFailed {
        cycle_id: u64,
        message: String,
    },
    SetStatus(RuntimeStatus),
    Failed {
        request_id: String,
        message: String,
    },
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum HostEvent {
    Submit {
        text: String,
    },
    Interrupt,
    ModelDelta {
        request_id: String,
        delta: String,
    },
    ModelDone {
        request_id: String,
        text: Option<String>,
    },
    ModelError {
        request_id: String,
        message: String,
    },
    /// Host emits when the user has been idle for `idle_ms`.
    BackgroundTick {
        idle_ms: u64,
    },
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct VisibleMessage {
    pub id: String,
    pub text: String,
}

/// Serializable state that survives host restarts. In-flight model requests
/// are intentionally not resumed; restored sessions start idle and keep
/// committed visible history and background insights.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct SessionSnapshot {
    pub config: SessionConfig,
    pub visible: Vec<VisibleMessage>,
    pub insights: BackgroundInsights,
    pub last_user_input: Option<String>,
}

impl SessionConfig {
    pub fn background_system_prompt(&self, purpose: BackgroundPurpose) -> String {
        match purpose {
            BackgroundPurpose::PredictInput => self.prompts.background_predict_input_system.clone(),
            BackgroundPurpose::PredictReply => self.prompts.background_predict_reply_system.clone(),
            BackgroundPurpose::Summarize => self.prompts.background_summarize_system.clone(),
            BackgroundPurpose::ProactiveCandidate => {
                self.prompts.proactive_candidate_system.clone()
            }
            BackgroundPurpose::Reflect => self.prompts.background_reflect_system.clone(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct PendingTask {
    request_id: String,
    raw: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct ThinkingTask {
    request_id: String,
    step: u32,
    raw: String,
    last_debug: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Draft {
    message_id: String,
    text: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct BackgroundState {
    cycle_id: u64,
    step_index: usize,
    request_id: String,
    raw: String,
    last_debug: String,
}

struct ActiveTurn {
    turn_id: String,
    input: String,
    reply_message_id: String,
    quick: Option<PendingTask>,
    quick_done: bool,
    quick_committed: Option<String>,
    full: Option<PendingTask>,
    thinking: Option<ThinkingTask>,
    chain: Vec<String>,
    thought_context: Option<String>,
    draft: Option<Draft>,
}

pub struct Session {
    config: SessionConfig,
    output_policy: Arc<dyn OutputPolicy>,
    quick_reply_policy: Arc<dyn QuickReplyPolicy>,
    status: RuntimeStatus,
    visible: Vec<VisibleMessage>,
    active: Option<ActiveTurn>,
    background: Option<BackgroundState>,
    insights: BackgroundInsights,
    last_user_input: Option<String>,
    next_turn: u64,
    next_request: u64,
    next_message: u64,
    next_cycle: u64,
}

impl SessionConfig {
    /// Build session settings from an external model profile.
    pub fn from_profile(profile: &crate::prompts::ModelPromptProfile) -> Self {
        Self {
            model_id: profile.model_id.clone(),
            language: profile.language,
            supports_quick_reply: profile.supports_quick_reply,
            thinking: profile.thinking.clone(),
            background: profile.background.clone(),
            prompts: profile.prompts.clone(),
        }
    }

    pub fn with_thinking(mut self, thinking: ThinkingPolicy) -> Self {
        self.thinking = thinking;
        self
    }
}

impl Session {
    pub fn new(config: SessionConfig) -> Self {
        Self::with_plugins(
            config,
            Arc::new(DialogueSanitizer),
            Arc::new(PrefixQuickReplyPolicy),
        )
    }

    pub fn with_plugins(
        config: SessionConfig,
        output_policy: Arc<dyn OutputPolicy>,
        quick_reply_policy: Arc<dyn QuickReplyPolicy>,
    ) -> Self {
        Self {
            config,
            output_policy,
            quick_reply_policy,
            status: RuntimeStatus::Idle,
            visible: Vec::new(),
            active: None,
            background: None,
            insights: BackgroundInsights::default(),
            last_user_input: None,
            next_turn: 0,
            next_request: 0,
            next_message: 0,
            next_cycle: 0,
        }
    }

    pub fn status(&self) -> RuntimeStatus {
        self.status
    }

    pub fn visible_messages(&self) -> &[VisibleMessage] {
        &self.visible
    }

    pub fn insights(&self) -> &BackgroundInsights {
        &self.insights
    }

    pub fn is_background_active(&self) -> bool {
        self.background.is_some()
    }

    pub fn snapshot(&self) -> SessionSnapshot {
        SessionSnapshot {
            config: self.config.clone(),
            visible: self.visible.clone(),
            insights: self.insights.clone(),
            last_user_input: self.last_user_input.clone(),
        }
    }

    pub fn restore_defaults(snapshot: SessionSnapshot) -> Self {
        Self::restore(
            snapshot,
            Arc::new(DialogueSanitizer),
            Arc::new(PrefixQuickReplyPolicy),
        )
    }

    pub fn restore(
        snapshot: SessionSnapshot,
        output_policy: Arc<dyn OutputPolicy>,
        quick_reply_policy: Arc<dyn QuickReplyPolicy>,
    ) -> Self {
        let next_message = snapshot
            .visible
            .iter()
            .filter_map(|message| {
                message
                    .id
                    .strip_prefix("msg-")
                    .and_then(|suffix| suffix.parse::<u64>().ok())
            })
            .max()
            .unwrap_or(0);
        Self {
            config: snapshot.config,
            output_policy,
            quick_reply_policy,
            status: RuntimeStatus::Idle,
            visible: snapshot.visible,
            active: None,
            background: None,
            insights: snapshot.insights,
            last_user_input: snapshot.last_user_input,
            next_turn: 0,
            next_request: 0,
            next_message,
            next_cycle: 0,
        }
    }

    pub fn active_request_ids(&self) -> Vec<String> {
        let mut ids = Vec::new();
        if let Some(active) = &self.active {
            if let Some(task) = &active.quick {
                ids.push(task.request_id.clone());
            }
            if let Some(task) = &active.full {
                ids.push(task.request_id.clone());
            }
            if let Some(task) = &active.thinking {
                ids.push(task.request_id.clone());
            }
        }
        if let Some(background) = &self.background {
            ids.push(background.request_id.clone());
        }
        ids
    }

    pub fn handle(&mut self, event: HostEvent) -> Vec<Action> {
        match event {
            HostEvent::Submit { text } => self.submit(text),
            HostEvent::Interrupt => self.interrupt(),
            HostEvent::ModelDelta { request_id, delta } => self.model_delta(&request_id, &delta),
            HostEvent::ModelDone { request_id, text } => self.model_done(&request_id, text),
            HostEvent::ModelError {
                request_id,
                message,
            } => self.model_error(&request_id, &message),
            HostEvent::BackgroundTick { idle_ms } => self.background_tick(idle_ms),
        }
    }

    fn submit(&mut self, text: String) -> Vec<Action> {
        let text = text.trim().to_string();
        if text.is_empty() {
            return Vec::new();
        }
        let mut actions = Vec::new();
        self.cancel_background(&mut actions);
        if self.active.is_some() {
            self.interrupt_into(&mut actions);
        }
        self.start_turn(text, &mut actions);
        actions
    }

    fn interrupt(&mut self) -> Vec<Action> {
        let mut actions = Vec::new();
        self.cancel_background(&mut actions);
        if self.active.is_some() {
            self.interrupt_into(&mut actions);
        }
        actions
    }

    fn interrupt_into(&mut self, actions: &mut Vec<Action>) {
        let Some(active) = self.active.take() else {
            return;
        };
        if let Some(draft) = &active.draft {
            self.commit_if_extends(actions, &draft.message_id, &draft.text);
        }
        if let Some(task) = &active.quick {
            actions.push(Action::Cancel {
                request_id: task.request_id.clone(),
            });
        }
        if let Some(task) = &active.full {
            actions.push(Action::Cancel {
                request_id: task.request_id.clone(),
            });
        }
        if let Some(task) = &active.thinking {
            actions.push(Action::Cancel {
                request_id: task.request_id.clone(),
            });
        }
        self.set_status(actions, RuntimeStatus::Idle);
    }

    fn start_turn(&mut self, input: String, actions: &mut Vec<Action>) {
        self.last_user_input = Some(input.clone());
        self.next_turn += 1;
        let turn_id = format!("turn-{}", self.next_turn);
        self.next_message += 1;
        let reply_message_id = format!("msg-{}", self.next_message);
        let thinking_policy = self.config.thinking.clone();
        let has_quick = self.config.supports_quick_reply;
        self.active = Some(ActiveTurn {
            turn_id: turn_id.clone(),
            input: input.clone(),
            reply_message_id,
            quick: None,
            quick_done: !has_quick,
            quick_committed: None,
            full: None,
            thinking: None,
            chain: Vec::new(),
            thought_context: None,
            draft: None,
        });

        if thinking_policy.steps > 0 {
            self.start_thinking_step(actions, &turn_id, &input, 1, &[]);
        }
        if has_quick {
            self.set_status(actions, RuntimeStatus::Thinking);
            let request_id = self.next_request_id();
            if let Some(active) = self.active.as_mut() {
                active.quick = Some(PendingTask {
                    request_id: request_id.clone(),
                    raw: String::new(),
                });
            }
            actions.push(Action::Generate(GenerateRequest {
                request_id,
                turn_id,
                model_id: self.config.model_id.clone(),
                lane: Lane::Chat,
                kind: GenerateKind::Quick,
                input,
                continuation_of: None,
                thought_context: None,
                background_step: None,
                background_purpose: None,
                system_prompt: Some(self.config.prompts.reply_system.clone()),
                max_new_tokens: Some(QUICK_MAX_NEW_TOKENS),
            }));
        } else {
            self.maybe_start_full(actions);
        }
    }

    fn start_thinking_step(
        &mut self,
        actions: &mut Vec<Action>,
        turn_id: &str,
        input: &str,
        step: u32,
        chain: &[String],
    ) {
        let request_id = self.next_request_id();
        let context = if chain.is_empty() {
            None
        } else {
            Some(chain.join("\n"))
        };
        let policy = self.config.thinking.clone();
        if let Some(active) = self.active.as_mut() {
            active.thinking = Some(ThinkingTask {
                request_id: request_id.clone(),
                step,
                raw: String::new(),
                last_debug: String::new(),
            });
        }
        self.set_status(actions, RuntimeStatus::Thinking);
        actions.push(Action::Generate(GenerateRequest {
            request_id,
            turn_id: turn_id.to_string(),
            model_id: self.config.model_id.clone(),
            lane: Lane::Stage,
            kind: GenerateKind::Thinking,
            input: input.to_string(),
            continuation_of: None,
            thought_context: context,
            background_step: None,
            background_purpose: None,
            system_prompt: Some(self.config.prompts.inner_system.clone()),
            max_new_tokens: Some(policy.max_new_tokens),
        }));
    }

    fn maybe_start_full(&mut self, actions: &mut Vec<Action>) {
        let Some(active) = self.active.as_ref() else {
            return;
        };
        if active.quick.is_some()
            || !active.quick_done
            || active.full.is_some()
            || (self.config.thinking.required && active.thinking.is_some())
        {
            return;
        }
        let turn_id = active.turn_id.clone();
        let input = active.input.clone();
        let continuation = active.quick_committed.clone();
        let thought = active.thought_context.clone();
        self.start_full(actions, &turn_id, input, continuation, thought);
    }

    fn start_full(
        &mut self,
        actions: &mut Vec<Action>,
        turn_id: &str,
        input: String,
        continuation_of: Option<String>,
        thought_context: Option<String>,
    ) {
        let request_id = self.next_request_id();
        if let Some(active) = self.active.as_mut() {
            active.full = Some(PendingTask {
                request_id: request_id.clone(),
                raw: String::new(),
            });
        }
        if continuation_of.is_none() {
            self.set_status(actions, RuntimeStatus::Thinking);
        }
        actions.push(Action::Generate(GenerateRequest {
            request_id,
            turn_id: turn_id.to_string(),
            model_id: self.config.model_id.clone(),
            lane: Lane::Chat,
            kind: GenerateKind::Full,
            input,
            continuation_of,
            thought_context,
            background_step: None,
            background_purpose: None,
            system_prompt: Some(self.config.prompts.reply_system.clone()),
            max_new_tokens: None,
        }));
    }

    fn cancel_background(&mut self, actions: &mut Vec<Action>) {
        if let Some(background) = self.background.take() {
            actions.push(Action::Cancel {
                request_id: background.request_id,
            });
        }
    }

    fn background_tick(&mut self, idle_ms: u64) -> Vec<Action> {
        if self.background.is_some() || self.active.is_some() {
            return Vec::new();
        }
        let policy = &self.config.background;
        if !policy.enabled || policy.steps.is_empty() || idle_ms < policy.idle_after_ms {
            return Vec::new();
        }
        self.next_cycle += 1;
        let cycle_id = self.next_cycle;
        let mut actions = Vec::new();
        self.start_background_step(cycle_id, 0, &mut actions);
        actions
    }

    fn start_background_step(
        &mut self,
        cycle_id: u64,
        step_index: usize,
        actions: &mut Vec<Action>,
    ) {
        let Some(step) = self.config.background.steps.get(step_index).cloned() else {
            self.finish_background(cycle_id, actions);
            return;
        };
        let request_id = self.next_request_id();
        let model_id = step
            .model_id
            .clone()
            .unwrap_or_else(|| self.config.model_id.clone());
        let input = self.last_user_input.clone().unwrap_or_default();
        let thought_context = match step.purpose {
            BackgroundPurpose::PredictReply => self.insights.prediction_input.clone(),
            BackgroundPurpose::Summarize | BackgroundPurpose::Reflect => {
                self.insights.summary.clone()
            }
            BackgroundPurpose::ProactiveCandidate => self
                .insights
                .summary
                .clone()
                .or_else(|| self.insights.prediction_input.clone()),
            BackgroundPurpose::PredictInput => None,
        };
        self.background = Some(BackgroundState {
            cycle_id,
            step_index,
            request_id: request_id.clone(),
            raw: String::new(),
            last_debug: String::new(),
        });
        actions.push(Action::Generate(GenerateRequest {
            request_id,
            turn_id: format!("background-{cycle_id}"),
            model_id,
            lane: Lane::Stage,
            kind: GenerateKind::Background,
            input,
            continuation_of: None,
            thought_context,
            background_step: Some(step_index as u32 + 1),
            background_purpose: Some(step.purpose),
            system_prompt: Some(self.config.background_system_prompt(step.purpose)),
            max_new_tokens: Some(step.max_new_tokens),
        }));
    }

    fn finish_background(&mut self, cycle_id: u64, actions: &mut Vec<Action>) {
        self.background = None;
        self.insights.completed_cycles += 1;
        actions.push(Action::BackgroundFinished {
            cycle_id,
            insights: self.insights.clone(),
        });
    }

    fn background_done(&mut self, final_text: Option<String>) -> Vec<Action> {
        let Some(background) = self.background.clone() else {
            return Vec::new();
        };
        let Some(step) = self
            .config
            .background
            .steps
            .get(background.step_index)
            .cloned()
        else {
            let mut actions = Vec::new();
            self.finish_background(background.cycle_id, &mut actions);
            return actions;
        };
        let raw = final_text.unwrap_or(background.raw);
        let clean = match step.purpose {
            BackgroundPurpose::ProactiveCandidate => self
                .output_policy
                .sanitize_proactive(raw.trim(), self.config.language),
            _ => self
                .output_policy
                .sanitize_assistant(raw.trim(), self.config.language),
        };
        let mut actions = Vec::new();
        if !clean.is_empty() {
            match step.purpose {
                BackgroundPurpose::PredictInput => {
                    self.insights.prediction_input = Some(clean.clone());
                }
                BackgroundPurpose::PredictReply => {
                    self.insights.prediction_reply = Some(clean.clone());
                }
                BackgroundPurpose::Summarize => {
                    self.insights.summary = Some(clean.clone());
                }
                BackgroundPurpose::ProactiveCandidate => {
                    self.insights.proactive_candidate = Some(clean.clone());
                }
                BackgroundPurpose::Reflect => {
                    self.insights.reflection = Some(clean.clone());
                }
            }
        }
        actions.push(Action::BackgroundStepFinished {
            cycle_id: background.cycle_id,
            step: background.step_index as u32 + 1,
            purpose: step.purpose,
            text: clean,
        });
        let next = background.step_index + 1;
        if next < self.config.background.steps.len() {
            self.start_background_step(background.cycle_id, next, &mut actions);
        } else {
            self.finish_background(background.cycle_id, &mut actions);
        }
        actions
    }

    fn background_error(&mut self, message: &str) -> Vec<Action> {
        let Some(background) = self.background.take() else {
            return Vec::new();
        };
        vec![Action::BackgroundFailed {
            cycle_id: background.cycle_id,
            message: message.to_string(),
        }]
    }

    fn model_delta(&mut self, request_id: &str, delta: &str) -> Vec<Action> {
        if self
            .background
            .as_ref()
            .is_some_and(|background| background.request_id == request_id)
        {
            let policy = self.output_policy.clone();
            let lang = self.config.language;
            let purpose = self
                .background
                .as_ref()
                .and_then(|background| self.config.background.steps.get(background.step_index))
                .map(|step| step.purpose);
            let background = self.background.as_mut().expect("checked above");
            background.raw.push_str(delta);
            let Some(purpose) = purpose else {
                return Vec::new();
            };
            let clean = match purpose {
                BackgroundPurpose::ProactiveCandidate => {
                    policy.sanitize_proactive(background.raw.trim(), lang)
                }
                _ => policy.sanitize_assistant(background.raw.trim(), lang),
            };
            if !clean.is_empty() && clean != background.last_debug {
                background.last_debug = clean.clone();
                return vec![Action::BackgroundDelta {
                    cycle_id: background.cycle_id,
                    step: background.step_index as u32 + 1,
                    purpose,
                    text: clean,
                }];
            }
            return Vec::new();
        }
        let Some(active) = self.active.as_mut() else {
            return Vec::new();
        };
        if active
            .quick
            .as_mut()
            .is_some_and(|task| task.request_id == request_id)
        {
            let raw = {
                let task = active.quick.as_mut().expect("checked above");
                task.raw.push_str(delta);
                task.raw.clone()
            };
            let clean = self
                .output_policy
                .sanitize_assistant(raw.trim(), self.config.language);
            let mut actions = Vec::new();
            if !clean.is_empty() {
                let message_id = active.reply_message_id.clone();
                if active
                    .draft
                    .as_ref()
                    .is_none_or(|draft| draft.message_id != message_id || draft.text != clean)
                {
                    active.draft = Some(Draft {
                        message_id: message_id.clone(),
                        text: clean.clone(),
                    });
                    self.status = RuntimeStatus::Generating;
                    actions.push(Action::SetStatus(RuntimeStatus::Generating));
                    actions.push(Action::VisibleDraft {
                        message_id,
                        text: clean,
                    });
                }
            }
            return actions;
        }
        if active
            .full
            .as_mut()
            .is_some_and(|task| task.request_id == request_id)
        {
            let raw = {
                let task = active.full.as_mut().expect("checked above");
                task.raw.push_str(delta);
                task.raw.clone()
            };
            let clean = self
                .output_policy
                .sanitize_assistant(raw.trim(), self.config.language);
            let quick = active.quick_committed.clone();
            let visible = match (quick.as_deref(), clean.is_empty()) {
                (_, true) => None,
                (Some(prefix), false) => Some(self.quick_reply_policy.join(prefix, &clean)),
                (None, false) => Some(clean),
            };
            let mut actions = Vec::new();
            if let Some(text) = visible {
                let message_id = active.reply_message_id.clone();
                if active
                    .draft
                    .as_ref()
                    .is_none_or(|draft| draft.message_id != message_id || draft.text != text)
                {
                    active.draft = Some(Draft {
                        message_id: message_id.clone(),
                        text: text.clone(),
                    });
                    self.status = RuntimeStatus::Generating;
                    actions.push(Action::SetStatus(RuntimeStatus::Generating));
                    actions.push(Action::VisibleDraft { message_id, text });
                }
            }
            return actions;
        }
        if active
            .thinking
            .as_mut()
            .is_some_and(|task| task.request_id == request_id)
        {
            let (step, clean, changed) = {
                let task = active.thinking.as_mut().expect("checked above");
                task.raw.push_str(delta);
                let clean = self
                    .output_policy
                    .sanitize_assistant(task.raw.trim(), self.config.language);
                let changed = clean != task.last_debug;
                if changed {
                    task.last_debug = clean.clone();
                }
                (task.step, clean, changed)
            };
            if changed && !clean.is_empty() {
                return vec![Action::ThoughtDelta {
                    message_id: active.reply_message_id.clone(),
                    step,
                    text: clean,
                }];
            }
        }
        Vec::new()
    }

    fn model_done(&mut self, request_id: &str, final_text: Option<String>) -> Vec<Action> {
        if self
            .background
            .as_ref()
            .is_some_and(|background| background.request_id == request_id)
        {
            return self.background_done(final_text);
        }
        let Some(active) = self.active.as_ref() else {
            return Vec::new();
        };
        if active
            .quick
            .as_ref()
            .is_some_and(|task| task.request_id == request_id)
        {
            let raw = active
                .quick
                .as_ref()
                .map(|task| final_text.clone().unwrap_or_else(|| task.raw.clone()))
                .unwrap_or_default();
            let message_id = active.reply_message_id.clone();
            let clean = self
                .output_policy
                .sanitize_assistant(raw.trim(), self.config.language);
            let draft = active.draft.clone();
            let resolved = Self::resolve_visible_final("", draft.as_ref(), clean);
            let mut actions = Vec::new();
            if let Some(active) = self.active.as_mut() {
                active.quick = None;
                active.quick_done = true;
                active.quick_committed = if resolved.is_empty() {
                    None
                } else {
                    Some(resolved.clone())
                };
                active.draft = None;
            }
            if !resolved.is_empty() {
                self.commit_if_extends(&mut actions, &message_id, &resolved);
            }
            self.maybe_start_full(&mut actions);
            return actions;
        }
        if active
            .full
            .as_ref()
            .is_some_and(|task| task.request_id == request_id)
        {
            let raw = active
                .full
                .as_ref()
                .map(|task| final_text.clone().unwrap_or_else(|| task.raw.clone()))
                .unwrap_or_default();
            let quick = active.quick_committed.clone();
            let message_id = active.reply_message_id.clone();
            let clean = self
                .output_policy
                .sanitize_assistant(raw.trim(), self.config.language);
            let candidate = match (quick.as_deref(), clean.is_empty()) {
                (_, true) => quick.clone().unwrap_or_default(),
                (Some(prefix), false) => self.quick_reply_policy.join(prefix, &clean),
                (None, false) => clean,
            };
            let base = quick.as_deref().unwrap_or("");
            let final_visible = Self::resolve_visible_final(base, active.draft.as_ref(), candidate);
            let mut actions = Vec::new();
            let mut thinking_to_cancel = None;
            if let Some(active) = self.active.as_mut() {
                active.draft = None;
                thinking_to_cancel = active.thinking.take().map(|task| task.request_id);
            }
            if !final_visible.is_empty() {
                self.commit_if_extends(&mut actions, &message_id, &final_visible);
            }
            if let Some(request_id) = thinking_to_cancel {
                actions.push(Action::Cancel { request_id });
            }
            self.active = None;
            self.set_status(&mut actions, RuntimeStatus::Idle);
            return actions;
        }
        if active
            .thinking
            .as_ref()
            .is_some_and(|task| task.request_id == request_id)
        {
            let raw = active
                .thinking
                .as_ref()
                .map(|task| final_text.clone().unwrap_or_else(|| task.raw.clone()))
                .unwrap_or_default();
            let step = active
                .thinking
                .as_ref()
                .map(|task| task.step)
                .unwrap_or_default();
            let turn_id = active.turn_id.clone();
            let input = active.input.clone();
            let message_id = active.reply_message_id.clone();
            let clean = self
                .output_policy
                .sanitize_assistant(raw.trim(), self.config.language);
            let policy = self.config.thinking.clone();
            let mut actions = Vec::new();
            let (chain, thought_context) = {
                let active = self.active.as_mut().expect("active checked above");
                active.thinking = None;
                if !clean.is_empty() {
                    active.chain.push(clean);
                }
                let context = if active.chain.is_empty() {
                    None
                } else {
                    Some(active.chain.join("\n"))
                };
                active.thought_context = context.clone();
                (active.chain.clone(), context)
            };
            if step < policy.steps {
                self.start_thinking_step(&mut actions, &turn_id, &input, step + 1, &chain);
            } else if let Some(thought) = thought_context {
                actions.push(Action::ThoughtFinished {
                    message_id,
                    text: thought,
                });
            }
            self.maybe_start_full(&mut actions);
            return actions;
        }
        Vec::new()
    }

    fn model_error(&mut self, request_id: &str, message: &str) -> Vec<Action> {
        if self
            .background
            .as_ref()
            .is_some_and(|background| background.request_id == request_id)
        {
            return self.background_error(message);
        }
        let Some(active) = self.active.as_mut() else {
            return Vec::new();
        };
        if active
            .quick
            .as_ref()
            .is_some_and(|task| task.request_id == request_id)
        {
            let message_id = active.reply_message_id.clone();
            let draft = active.draft.clone();
            let resolved = Self::resolve_visible_final("", draft.as_ref(), String::new());
            active.quick = None;
            active.quick_done = true;
            active.quick_committed = if resolved.is_empty() {
                None
            } else {
                Some(resolved.clone())
            };
            active.draft = None;
            let mut actions = Vec::new();
            if !resolved.is_empty() {
                self.commit_if_extends(&mut actions, &message_id, &resolved);
            }
            self.maybe_start_full(&mut actions);
            return actions;
        }
        if active
            .thinking
            .as_ref()
            .is_some_and(|task| task.request_id == request_id)
        {
            let mut actions = vec![Action::Failed {
                request_id: request_id.to_string(),
                message: message.to_string(),
            }];
            active.thinking = None;
            active.thought_context = if active.chain.is_empty() {
                None
            } else {
                Some(active.chain.join("\n"))
            };
            self.maybe_start_full(&mut actions);
            return actions;
        }
        if active
            .full
            .as_ref()
            .is_some_and(|task| task.request_id == request_id)
        {
            let draft = active.draft.take();
            let thinking = active.thinking.take();
            let mut actions = Vec::new();
            if let Some(thinking) = thinking {
                actions.push(Action::Cancel {
                    request_id: thinking.request_id,
                });
            }
            if let Some(draft) = draft {
                self.commit_if_extends(&mut actions, &draft.message_id, &draft.text);
            }
            actions.push(Action::Failed {
                request_id: request_id.to_string(),
                message: message.to_string(),
            });
            self.active = None;
            self.set_status(&mut actions, RuntimeStatus::Idle);
            return actions;
        }
        Vec::new()
    }

    fn resolve_visible_final(base: &str, draft: Option<&Draft>, candidate: String) -> String {
        if let Some(draft) = draft {
            if draft.text.starts_with(base)
                && (candidate.is_empty() || !candidate.starts_with(&draft.text))
            {
                return draft.text.clone();
            }
        }
        if candidate.is_empty() {
            return base.to_string();
        }
        if !candidate.starts_with(base) {
            return draft
                .map(|draft| draft.text.clone())
                .filter(|text| text.starts_with(base))
                .unwrap_or_else(|| base.to_string());
        }
        candidate
    }

    fn commit_if_extends(&mut self, actions: &mut Vec<Action>, message_id: &str, text: &str) {
        if text.is_empty() {
            return;
        }
        if let Some(existing) = self.visible.iter().find(|msg| msg.id == message_id) {
            if text == existing.text {
                return;
            }
            if !text.starts_with(&existing.text) {
                debug_assert!(false, "committed visible text cannot be rewritten");
                return;
            }
        }
        if let Some(existing) = self.visible.iter_mut().find(|msg| msg.id == message_id) {
            existing.text = text.to_string();
        } else {
            self.visible.push(VisibleMessage {
                id: message_id.to_string(),
                text: text.to_string(),
            });
        }
        actions.push(Action::CommitMessage {
            message_id: message_id.to_string(),
            text: text.to_string(),
        });
    }

    fn set_status(&mut self, actions: &mut Vec<Action>, status: RuntimeStatus) {
        if self.status != status {
            self.status = status;
            actions.push(Action::SetStatus(status));
        }
    }

    fn next_request_id(&mut self) -> String {
        self.next_request += 1;
        format!("req-{}", self.next_request)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::module::AgentModule;

    fn config(quick: bool) -> SessionConfig {
        SessionConfig {
            model_id: "test-model".into(),
            language: Language::Zh,
            supports_quick_reply: quick,
            thinking: ThinkingPolicy::disabled(),
            background: BackgroundPolicy::disabled(),
            prompts: PromptConfig::default(),
        }
    }

    fn session(quick: bool) -> Session {
        Session::new(config(quick))
    }

    fn generate_action(actions: &[Action], kind: GenerateKind) -> GenerateRequest {
        actions
            .iter()
            .find_map(|action| match action {
                Action::Generate(req) if req.kind == kind => Some(req.clone()),
                _ => None,
            })
            .expect("expected generate action")
    }

    #[test]
    fn quick_reply_is_committed_and_full_continues_append_only() {
        let mut s = session(true);
        let submitted = s.handle(HostEvent::Submit {
            text: "你是谁".into(),
        });
        let quick = generate_action(&submitted, GenerateKind::Quick);
        assert_eq!(quick.request_id, "req-1");
        assert_eq!(quick.continuation_of, None);
        assert_eq!(quick.lane, Lane::Chat);

        let delta = s.handle(HostEvent::ModelDelta {
            request_id: quick.request_id.clone(),
            delta: "我是小满。".into(),
        });
        assert!(delta.iter().any(|a| matches!(
            a,
            Action::VisibleDraft { message_id, text }
                if message_id == "msg-1" && text == "我是小满。"
        )));

        let done = s.handle(HostEvent::ModelDone {
            request_id: quick.request_id,
            text: None,
        });
        assert!(done.iter().any(|a| matches!(
            a,
            Action::CommitMessage { message_id, text }
                if message_id == "msg-1" && text == "我是小满。"
        )));
        let full = generate_action(&done, GenerateKind::Full);
        assert_eq!(full.continuation_of.as_deref(), Some("我是小满。"));

        let full_delta = s.handle(HostEvent::ModelDelta {
            request_id: full.request_id.clone(),
            delta: "很高兴认识你。".into(),
        });
        assert!(full_delta.iter().any(|a| matches!(
            a,
            Action::VisibleDraft { message_id, text }
                if message_id == "msg-1" && text == "我是小满。很高兴认识你。"
        )));

        let full_done = s.handle(HostEvent::ModelDone {
            request_id: full.request_id,
            text: None,
        });
        assert!(full_done.iter().any(|a| matches!(
            a,
            Action::CommitMessage { message_id, text }
                if message_id == "msg-1" && text == "我是小满。很高兴认识你。"
        )));
        assert_eq!(s.status(), RuntimeStatus::Idle);
        assert_eq!(s.visible_messages().len(), 1);
        assert_eq!(s.visible_messages()[0].text, "我是小满。很高兴认识你。");
    }

    #[test]
    fn interrupt_preserves_visible_draft_and_cancels_active_request() {
        let mut s = session(true);
        let submitted = s.handle(HostEvent::Submit {
            text: "你好".into(),
        });
        let quick = generate_action(&submitted, GenerateKind::Quick);
        s.handle(HostEvent::ModelDelta {
            request_id: quick.request_id.clone(),
            delta: "嗨".into(),
        });
        let interrupted = s.handle(HostEvent::Interrupt);
        assert!(
            interrupted
                .iter()
                .any(|a| matches!(a, Action::Cancel { request_id } if request_id == "req-1"))
        );
        assert!(interrupted.iter().any(|a| matches!(
            a,
            Action::CommitMessage { message_id, text }
                if message_id == "msg-1" && text == "嗨"
        )));
        assert_eq!(s.visible_messages()[0].text, "嗨");
        assert_eq!(s.status(), RuntimeStatus::Idle);
        assert!(s.active_request_ids().is_empty());

        assert!(
            s.handle(HostEvent::ModelDelta {
                request_id: "req-1".into(),
                delta: "不应该显示".into(),
            })
            .is_empty()
        );
    }

    #[test]
    fn new_submit_cancels_old_tasks_and_keeps_old_partial_visible() {
        let mut s = session(true);
        let first = s.handle(HostEvent::Submit {
            text: "第一句".into(),
        });
        let first_quick = generate_action(&first, GenerateKind::Quick);
        s.handle(HostEvent::ModelDelta {
            request_id: first_quick.request_id.clone(),
            delta: "第一答".into(),
        });
        let second = s.handle(HostEvent::Submit {
            text: "第二句".into(),
        });
        assert!(second.iter().any(|a| matches!(
            a,
            Action::Cancel { request_id } if request_id == "req-1"
        )));
        assert!(second.iter().any(|a| matches!(
            a,
            Action::CommitMessage { message_id, text }
                if message_id == "msg-1" && text == "第一答"
        )));
        let second_quick = generate_action(&second, GenerateKind::Quick);
        assert_eq!(second_quick.input, "第二句");
        assert_eq!(s.visible_messages().len(), 1);
        assert_eq!(s.visible_messages()[0].id, "msg-1");

        assert!(
            s.handle(HostEvent::ModelDelta {
                request_id: "req-1".into(),
                delta: "串台".into(),
            })
            .is_empty()
        );
    }

    #[test]
    fn quick_reply_is_kept_when_full_model_fails() {
        let mut s = session(true);
        let submitted = s.handle(HostEvent::Submit {
            text: "你是谁".into(),
        });
        let quick = generate_action(&submitted, GenerateKind::Quick);
        let done = s.handle(HostEvent::ModelDone {
            request_id: quick.request_id,
            text: Some("我是AI助手。".into()),
        });
        let full = generate_action(&done, GenerateKind::Full);
        let full_delta = s.handle(HostEvent::ModelDelta {
            request_id: full.request_id.clone(),
            delta: "继续回答".into(),
        });
        assert!(full_delta.iter().any(|a| matches!(
            a,
            Action::VisibleDraft { message_id, text }
                if message_id == "msg-1" && text == "我是AI助手。继续回答"
        )));
        let failed = s.handle(HostEvent::ModelError {
            request_id: full.request_id,
            message: "model error".into(),
        });
        assert!(failed.iter().any(|a| matches!(
            a,
            Action::CommitMessage { message_id, text }
                if message_id == "msg-1" && text == "我是AI助手。继续回答"
        )));
        assert!(failed.iter().any(|a| matches!(a, Action::Failed { .. })));
        assert_eq!(s.status(), RuntimeStatus::Idle);
        assert_eq!(s.visible_messages()[0].text, "我是AI助手。继续回答");
    }

    #[test]
    fn quick_error_falls_back_to_full_without_visible_quick() {
        let mut s = session(true);
        let submitted = s.handle(HostEvent::Submit {
            text: "你好".into(),
        });
        let quick = generate_action(&submitted, GenerateKind::Quick);
        s.handle(HostEvent::ModelDelta {
            request_id: quick.request_id.clone(),
            delta: "嗯".into(),
        });
        let error = s.handle(HostEvent::ModelError {
            request_id: quick.request_id,
            message: "quick failed".into(),
        });
        assert!(error.iter().any(|a| matches!(
            a,
            Action::CommitMessage { message_id, text }
                if message_id == "msg-1" && text == "嗯"
        )));
        let full = generate_action(&error, GenerateKind::Full);
        assert_eq!(full.continuation_of.as_deref(), Some("嗯"));
        assert_eq!(s.visible_messages()[0].text, "嗯");
    }

    #[test]
    fn shorter_final_quick_text_cannot_erase_displayed_draft() {
        let mut s = session(true);
        let submitted = s.handle(HostEvent::Submit {
            text: "自我介绍".into(),
        });
        let quick = generate_action(&submitted, GenerateKind::Quick);
        s.handle(HostEvent::ModelDelta {
            request_id: quick.request_id.clone(),
            delta: "我是小满".into(),
        });
        let done = s.handle(HostEvent::ModelDone {
            request_id: quick.request_id,
            text: Some("嗯".into()),
        });
        assert!(done.iter().any(|a| matches!(
            a,
            Action::CommitMessage { message_id, text }
                if message_id == "msg-1" && text == "我是小满"
        )));
        let full = generate_action(&done, GenerateKind::Full);
        assert_eq!(full.continuation_of.as_deref(), Some("我是小满"));
        assert_eq!(s.visible_messages()[0].text, "我是小满");
    }

    #[test]
    fn full_done_without_quick_commits_single_message() {
        let mut s = session(false);
        let submitted = s.handle(HostEvent::Submit {
            text: "hello".into(),
        });
        let full = generate_action(&submitted, GenerateKind::Full);
        assert!(
            !submitted
                .iter()
                .any(|a| matches!(a, Action::Generate(req) if req.kind == GenerateKind::Quick))
        );
        s.handle(HostEvent::ModelDelta {
            request_id: full.request_id.clone(),
            delta: "hello there".into(),
        });
        let done = s.handle(HostEvent::ModelDone {
            request_id: full.request_id,
            text: Some("hello there".into()),
        });
        assert!(done.iter().any(|a| matches!(
            a,
            Action::CommitMessage { message_id, text }
                if message_id == "msg-1" && text == "hello there"
        )));
        assert_eq!(s.visible_messages()[0].text, "hello there");
    }

    #[test]
    fn empty_quick_reply_does_not_block_full_answer() {
        let mut s = session(true);
        let submitted = s.handle(HostEvent::Submit {
            text: "说点什么".into(),
        });
        let quick = generate_action(&submitted, GenerateKind::Quick);
        let done = s.handle(HostEvent::ModelDone {
            request_id: quick.request_id,
            text: Some("   ".into()),
        });
        let full = generate_action(&done, GenerateKind::Full);
        assert_eq!(full.continuation_of, None);
        assert!(s.visible_messages().is_empty());
    }

    #[test]
    fn stale_model_events_do_not_emit_actions() {
        let mut s = session(true);
        s.handle(HostEvent::Submit {
            text: "你好".into(),
        });
        assert!(
            s.handle(HostEvent::ModelDelta {
                request_id: "unknown".into(),
                delta: "x".into(),
            })
            .is_empty()
        );
        assert!(
            s.handle(HostEvent::ModelDone {
                request_id: "unknown".into(),
                text: Some("x".into()),
            })
            .is_empty()
        );
        assert!(
            s.handle(HostEvent::ModelError {
                request_id: "unknown".into(),
                message: "x".into(),
            })
            .is_empty()
        );
    }

    #[test]
    fn visible_commit_never_rewrites_existing_prefix() {
        let mut s = session(false);
        let submitted = s.handle(HostEvent::Submit { text: "hi".into() });
        let full = generate_action(&submitted, GenerateKind::Full);
        s.handle(HostEvent::ModelDelta {
            request_id: full.request_id.clone(),
            delta: "hello".into(),
        });
        s.handle(HostEvent::Interrupt);
        assert_eq!(s.visible_messages()[0].text, "hello");
        let next = s.handle(HostEvent::Submit {
            text: "again".into(),
        });
        let next_full = generate_action(&next, GenerateKind::Full);
        let done = s.handle(HostEvent::ModelDone {
            request_id: next_full.request_id,
            text: Some("second".into()),
        });
        assert!(done.iter().any(|a| matches!(
            a,
            Action::CommitMessage { message_id, text }
                if message_id == "msg-2" && text == "second"
        )));
        assert_eq!(s.visible_messages().len(), 2);
        assert_eq!(s.visible_messages()[0].text, "hello");
        assert_eq!(s.visible_messages()[1].text, "second");
    }

    #[test]
    fn required_thinking_chain_runs_on_stage_lane_before_full() {
        let mut cfg = config(false);
        cfg.thinking = ThinkingPolicy::required(2, 120);
        let mut s = Session::new(cfg);
        let submitted = s.handle(HostEvent::Submit {
            text: "解释一下".into(),
        });
        let first = generate_action(&submitted, GenerateKind::Thinking);
        assert_eq!(first.lane, Lane::Stage);
        assert_eq!(first.thought_context, None);
        assert!(
            submitted
                .iter()
                .all(|a| !matches!(a, Action::Generate(req) if req.kind == GenerateKind::Full))
        );

        let thought_delta = s.handle(HostEvent::ModelDelta {
            request_id: first.request_id.clone(),
            delta: "先拆解问题".into(),
        });
        assert!(thought_delta.iter().any(|a| matches!(
            a,
            Action::ThoughtDelta { message_id, step: 1, text }
                if message_id == "msg-1" && text == "先拆解问题"
        )));
        assert!(
            thought_delta
                .iter()
                .all(|a| !matches!(a, Action::VisibleDraft { .. }))
        );

        let step_done = s.handle(HostEvent::ModelDone {
            request_id: first.request_id,
            text: None,
        });
        let second = generate_action(&step_done, GenerateKind::Thinking);
        assert_eq!(second.thought_context.as_deref(), Some("先拆解问题"));
        assert!(
            step_done
                .iter()
                .all(|a| !matches!(a, Action::Generate(req) if req.kind == GenerateKind::Full))
        );

        let final_done = s.handle(HostEvent::ModelDone {
            request_id: second.request_id,
            text: Some("再给出结论".into()),
        });
        assert!(final_done.iter().any(|a| matches!(
            a,
            Action::ThoughtFinished { message_id, text }
                if message_id == "msg-1" && text == "先拆解问题\n再给出结论"
        )));
        let full = generate_action(&final_done, GenerateKind::Full);
        assert_eq!(
            full.thought_context.as_deref(),
            Some("先拆解问题\n再给出结论")
        );
        assert_eq!(s.visible_messages().len(), 0);

        let done = s.handle(HostEvent::ModelDone {
            request_id: full.request_id,
            text: Some("答案是……".into()),
        });
        assert!(done.iter().any(|a| matches!(
            a,
            Action::CommitMessage { message_id, text }
                if message_id == "msg-1" && text == "答案是……"
        )));
        assert_eq!(s.visible_messages()[0].text, "答案是……");
    }

    #[test]
    fn concurrent_thinking_does_not_block_quick_or_full() {
        let mut cfg = config(true);
        cfg.thinking = ThinkingPolicy::concurrent(1, 80);
        let mut s = Session::new(cfg);
        let submitted = s.handle(HostEvent::Submit {
            text: "你好".into(),
        });
        let quick = generate_action(&submitted, GenerateKind::Quick);
        let thinking = generate_action(&submitted, GenerateKind::Thinking);
        assert_eq!(thinking.lane, Lane::Stage);
        let quick_done = s.handle(HostEvent::ModelDone {
            request_id: quick.request_id,
            text: Some("嗨。".into()),
        });
        let full = generate_action(&quick_done, GenerateKind::Full);
        assert_eq!(full.continuation_of.as_deref(), Some("嗨。"));
        assert_eq!(full.thought_context, None);

        let full_done = s.handle(HostEvent::ModelDone {
            request_id: full.request_id,
            text: Some("今天怎么样？".into()),
        });
        assert!(full_done.iter().any(|a| matches!(
            a,
            Action::Cancel { request_id } if request_id == &thinking.request_id
        )));
        assert_eq!(s.visible_messages()[0].text, "嗨。今天怎么样？");
    }

    #[test]
    fn interrupt_cancels_all_lanes_and_preserves_committed_reply() {
        let mut cfg = config(true);
        cfg.thinking = ThinkingPolicy::concurrent(2, 60);
        let mut s = Session::new(cfg);
        let submitted = s.handle(HostEvent::Submit {
            text: "你好".into(),
        });
        let quick = generate_action(&submitted, GenerateKind::Quick);
        let thinking = generate_action(&submitted, GenerateKind::Thinking);
        let quick_done = s.handle(HostEvent::ModelDone {
            request_id: quick.request_id,
            text: Some("你好呀。".into()),
        });
        let full = generate_action(&quick_done, GenerateKind::Full);
        s.handle(HostEvent::ModelDelta {
            request_id: full.request_id.clone(),
            delta: "我在。".into(),
        });
        let interrupted = s.handle(HostEvent::Interrupt);
        assert!(interrupted.iter().any(|a| matches!(
            a,
            Action::Cancel { request_id } if request_id == &thinking.request_id
        )));
        assert!(interrupted.iter().any(|a| matches!(
            a,
            Action::Cancel { request_id } if request_id == &full.request_id
        )));
        assert!(s.visible_messages()[0].text == "你好呀。我在。");
        assert_eq!(s.status(), RuntimeStatus::Idle);
    }

    fn background_config() -> SessionConfig {
        SessionConfig {
            model_id: "chat-model".into(),
            language: Language::Zh,
            supports_quick_reply: false,
            thinking: ThinkingPolicy::disabled(),
            prompts: PromptConfig {
                background_predict_input_system: "predict-system".into(),
                background_predict_reply_system: "reply-system".into(),
                background_summarize_system: "summarize-system".into(),
                proactive_candidate_system: "proactive-system".into(),
                background_reflect_system: "reflect-system".into(),
                ..PromptConfig::default()
            },
            background: BackgroundPolicy {
                enabled: true,
                idle_after_ms: 500,
                steps: vec![
                    BackgroundStep {
                        purpose: BackgroundPurpose::PredictInput,
                        model_id: None,
                        max_new_tokens: 24,
                    },
                    BackgroundStep {
                        purpose: BackgroundPurpose::PredictReply,
                        model_id: Some("local-reply-model".into()),
                        max_new_tokens: 28,
                    },
                    BackgroundStep {
                        purpose: BackgroundPurpose::Summarize,
                        model_id: None,
                        max_new_tokens: 64,
                    },
                    BackgroundStep {
                        purpose: BackgroundPurpose::ProactiveCandidate,
                        model_id: None,
                        max_new_tokens: 36,
                    },
                ],
            },
        }
    }

    #[test]
    fn idle_background_runs_local_model_combination_without_visible_leak() {
        let mut s = Session::new(background_config());
        assert!(
            s.handle(HostEvent::BackgroundTick { idle_ms: 499 })
                .is_empty()
        );
        let tick = s.handle(HostEvent::BackgroundTick { idle_ms: 500 });
        let first = generate_action(&tick, GenerateKind::Background);
        assert_eq!(first.lane, Lane::Stage);
        assert_eq!(first.model_id, "chat-model");
        assert_eq!(
            first.background_purpose,
            Some(BackgroundPurpose::PredictInput)
        );
        assert_eq!(first.background_step, Some(1));
        assert_eq!(first.system_prompt.as_deref(), Some("predict-system"));
        assert_eq!(s.status(), RuntimeStatus::Idle);
        assert_eq!(s.visible_messages().len(), 0);

        let delta = s.handle(HostEvent::ModelDelta {
            request_id: first.request_id.clone(),
            delta: "你好".into(),
        });
        assert!(delta.iter().any(|a| matches!(
            a,
            Action::BackgroundDelta { cycle_id: 1, step: 1, purpose: BackgroundPurpose::PredictInput, text } if text == "你好"
        )));
        assert!(delta.iter().all(|a| !matches!(
            a,
            Action::VisibleDraft { .. } | Action::CommitMessage { .. }
        )));
        let done = s.handle(HostEvent::ModelDone {
            request_id: first.request_id,
            text: Some("你好吗".into()),
        });
        assert!(done.iter().any(|a| matches!(
            a,
            Action::BackgroundStepFinished { step: 1, purpose: BackgroundPurpose::PredictInput, text, .. } if text == "你好吗"
        )));
        let second = generate_action(&done, GenerateKind::Background);
        assert_eq!(second.model_id, "local-reply-model");
        assert_eq!(
            second.background_purpose,
            Some(BackgroundPurpose::PredictReply)
        );
        assert_eq!(second.thought_context.as_deref(), Some("你好吗"));

        let done = s.handle(HostEvent::ModelDone {
            request_id: second.request_id,
            text: Some("我很好。".into()),
        });
        let third = generate_action(&done, GenerateKind::Background);
        assert_eq!(third.background_purpose, Some(BackgroundPurpose::Summarize));

        let done = s.handle(HostEvent::ModelDone {
            request_id: third.request_id,
            text: Some("对方在打招呼。".into()),
        });
        let fourth = generate_action(&done, GenerateKind::Background);
        assert_eq!(
            fourth.background_purpose,
            Some(BackgroundPurpose::ProactiveCandidate)
        );
        assert_eq!(fourth.thought_context.as_deref(), Some("对方在打招呼。"));

        let done = s.handle(HostEvent::ModelDone {
            request_id: fourth.request_id,
            text: Some("今天过得怎么样？".into()),
        });
        let finished = done
            .iter()
            .find_map(|a| match a {
                Action::BackgroundFinished { cycle_id, insights } => {
                    Some((*cycle_id, insights.clone()))
                }
                _ => None,
            })
            .expect("background finished action");
        assert_eq!(finished.0, 1);
        assert_eq!(finished.1.prediction_input.as_deref(), Some("你好吗"));
        assert_eq!(finished.1.prediction_reply.as_deref(), Some("我很好。"));
        assert_eq!(finished.1.summary.as_deref(), Some("对方在打招呼。"));
        assert_eq!(
            finished.1.proactive_candidate.as_deref(),
            Some("今天过得怎么样？")
        );
        assert_eq!(finished.1.completed_cycles, 1);
        assert_eq!(s.insights().completed_cycles, 1);
        assert!(!s.is_background_active());
        assert_eq!(s.visible_messages().len(), 0);
        assert_eq!(s.status(), RuntimeStatus::Idle);
    }

    #[test]
    fn user_submit_cancels_idle_background_and_stale_reply_is_ignored() {
        let mut s = Session::new(background_config());
        let tick = s.handle(HostEvent::BackgroundTick { idle_ms: 600 });
        let background = generate_action(&tick, GenerateKind::Background);
        s.handle(HostEvent::ModelDelta {
            request_id: background.request_id.clone(),
            delta: "半截预测".into(),
        });
        assert!(s.is_background_active());
        let submitted = s.handle(HostEvent::Submit {
            text: "我回来了".into(),
        });
        assert!(submitted.iter().any(|a| matches!(
            a,
            Action::Cancel { request_id } if request_id == &background.request_id
        )));
        assert!(
            submitted
                .iter()
                .any(|a| matches!(a, Action::Generate(req) if req.kind == GenerateKind::Full))
        );
        assert!(!s.is_background_active());
        assert!(
            s.handle(HostEvent::ModelDone {
                request_id: background.request_id,
                text: Some("旧预测".into()),
            })
            .is_empty()
        );
        assert_eq!(s.insights().prediction_input, None);
        assert_eq!(s.visible_messages().len(), 0);
    }

    #[test]
    fn background_tick_is_ignored_while_foreground_turn_active() {
        let mut s = session(true);
        s.handle(HostEvent::Submit {
            text: "你好".into(),
        });
        assert!(
            s.handle(HostEvent::BackgroundTick { idle_ms: 10_000 })
                .is_empty()
        );
        assert_eq!(s.active_request_ids().len(), 1);
    }

    #[test]
    fn background_model_error_is_private_and_clears_cycle() {
        let mut s = Session::new(background_config());
        let tick = s.handle(HostEvent::BackgroundTick { idle_ms: 600 });
        let background = generate_action(&tick, GenerateKind::Background);
        let failed = s.handle(HostEvent::ModelError {
            request_id: background.request_id,
            message: "model failed".into(),
        });
        assert!(failed.iter().any(|a| matches!(
            a,
            Action::BackgroundFailed { cycle_id: 1, message } if message == "model failed"
        )));
        assert!(!s.is_background_active());
        assert!(!failed.iter().any(|a| matches!(
            a,
            Action::VisibleDraft { .. } | Action::CommitMessage { .. }
        )));
    }

    #[test]
    fn snapshot_restore_preserves_visible_and_insights_without_reusing_ids() {
        let mut s = session(true);
        let submitted = s.handle(HostEvent::Submit {
            text: "你好".into(),
        });
        let quick = generate_action(&submitted, GenerateKind::Quick);
        let done = s.handle(HostEvent::ModelDone {
            request_id: quick.request_id,
            text: Some("你好呀。".into()),
        });
        let full = generate_action(&done, GenerateKind::Full);
        let done = s.handle(HostEvent::ModelDone {
            request_id: full.request_id,
            text: Some("今天怎么样？".into()),
        });
        assert!(
            done.iter()
                .any(|a| matches!(a, Action::CommitMessage { .. }))
        );
        let mut snapshot = s.snapshot();
        snapshot.insights.summary = Some("已保存摘要".into());
        let mut restored = Session::restore_defaults(snapshot);
        assert_eq!(restored.visible_messages()[0].text, "你好呀。今天怎么样？");
        assert_eq!(restored.insights().summary.as_deref(), Some("已保存摘要"));
        assert_eq!(restored.status(), RuntimeStatus::Idle);
        let next = restored.handle(HostEvent::Submit {
            text: "继续".into(),
        });
        let quick = generate_action(&next, GenerateKind::Quick);
        let done = restored.handle(HostEvent::ModelDone {
            request_id: quick.request_id,
            text: Some("好的。".into()),
        });
        let _ = done;
        assert_eq!(restored.visible_messages().len(), 2);
        assert_eq!(restored.visible_messages()[1].id, "msg-2");
        assert_eq!(restored.visible_messages()[1].text, "好的。");
    }

    fn custom_output() -> Arc<dyn OutputPolicy> {
        struct Upper;
        impl AgentModule for Upper {
            fn id(&self) -> &'static str {
                "upper"
            }
        }
        impl OutputPolicy for Upper {
            fn sanitize_assistant(&self, text: &str, _lang: Language) -> String {
                text.to_uppercase()
            }
            fn sanitize_proactive(&self, text: &str, _lang: Language) -> String {
                text.to_string()
            }
            fn sanitize_story_outline(&self, text: &str) -> String {
                text.to_string()
            }
        }
        Arc::new(Upper)
    }

    #[test]
    fn session_uses_pluggable_output_and_quick_policies() {
        struct JoinSlash;
        impl AgentModule for JoinSlash {
            fn id(&self) -> &'static str {
                "slash"
            }
        }
        impl QuickReplyPolicy for JoinSlash {
            fn keep(&self, accepted: &str, shown: &str) -> String {
                if accepted.is_empty() {
                    shown.to_string()
                } else {
                    accepted.to_string()
                }
            }
            fn join(&self, prefix: &str, next: &str) -> String {
                format!("{prefix}/{next}")
            }
        }
        let mut s = Session::with_plugins(config(true), custom_output(), Arc::new(JoinSlash));
        let submitted = s.handle(HostEvent::Submit { text: "hi".into() });
        let quick = generate_action(&submitted, GenerateKind::Quick);
        let done = s.handle(HostEvent::ModelDone {
            request_id: quick.request_id,
            text: Some("I am an AI assistant.".into()),
        });
        let full = generate_action(&done, GenerateKind::Full);
        let done = s.handle(HostEvent::ModelDone {
            request_id: full.request_id,
            text: Some("Hello.".into()),
        });
        assert!(done.iter().any(|a| matches!(
            a,
            Action::CommitMessage { text, .. } if text == "I AM AN AI ASSISTANT./HELLO."
        )));
    }
}
