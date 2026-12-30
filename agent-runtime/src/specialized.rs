//! Generic specialized-module framework.
//!
//! Platform-independent capabilities that are specific to one agent behavior
//! (segmented output, duplex steering, background mind pacing) register here as
//! modules behind one capability/action contract. Hosts invoke modules through
//! the bridge and remain responsible for clocks, storage, model inference and
//! UI. The runtime owns the reusable policy logic, not just prompt text.

use std::collections::HashMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::module::AgentModule;
use crate::prompts::{ModeConfig, PromptConfig};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ModuleRequest {
    pub capability: String,
    pub action: String,
    #[serde(default)]
    pub payload: Value,
}

pub trait SpecializedModule: AgentModule + Send + Sync {
    fn capability(&self) -> &'static str;
    fn handle(&self, action: &str, payload: &Value) -> Result<Value, String>;
}

/// Capability registry shared by runtime hosts. Modules are selected by
/// capability name; adding a specialized behavior does not add branches to the
/// turn state machine.
#[derive(Default)]
pub struct SpecializedRegistry {
    modules: HashMap<&'static str, Arc<dyn SpecializedModule>>,
}

impl SpecializedRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&mut self, module: impl SpecializedModule + 'static) {
        self.modules.insert(module.capability(), Arc::new(module));
    }

    pub fn with(mut self, module: impl SpecializedModule + 'static) -> Self {
        self.register(module);
        self
    }

    pub fn capabilities(&self) -> Vec<&'static str> {
        let mut ids: Vec<&'static str> = self.modules.keys().copied().collect();
        ids.sort_unstable();
        ids
    }

    pub fn handle(&self, request: &ModuleRequest) -> Result<Value, String> {
        let module = self
            .modules
            .get(request.capability.as_str())
            .ok_or_else(|| format!("unknown capability: {}", request.capability))?;
        module.handle(&request.action, &request.payload)
    }
}

fn field_f64(payload: &Value, key: &str) -> Result<f64, String> {
    payload
        .get(key)
        .and_then(Value::as_f64)
        .ok_or_else(|| format!("missing numeric field: {key}"))
}

fn field_u64(payload: &Value, key: &str) -> Result<u64, String> {
    payload
        .get(key)
        .and_then(Value::as_u64)
        .ok_or_else(|| format!("missing integer field: {key}"))
}

fn clamp_energy(level: f64) -> f64 {
    level.clamp(0.0, 100.0)
}

/// Background mind pacing policy: energy relaxation, stimulation, spending,
/// tiering and the next wake delay. Timers and persistence stay with the host.
pub struct BackgroundMindModule;

impl AgentModule for BackgroundMindModule {
    fn id(&self) -> &'static str {
        "background-mind-policy"
    }
}

impl SpecializedModule for BackgroundMindModule {
    fn capability(&self) -> &'static str {
        "background_mind"
    }

    fn handle(&self, action: &str, payload: &Value) -> Result<Value, String> {
        match action {
            "clamp" => {
                let level = field_f64(payload, "level")?;
                Ok(serde_json::json!({ "level": clamp_energy(level) }))
            }
            "relax" => {
                let level = field_f64(payload, "level")?;
                let elapsed_ms = field_f64(payload, "elapsed_ms")?;
                let target = field_f64(payload, "target")?;
                let tau_ms = field_f64(payload, "tau_ms")?;
                let next = if elapsed_ms <= 0.0 || tau_ms <= 0.0 {
                    clamp_energy(level)
                } else {
                    let decay = (-elapsed_ms / tau_ms).exp();
                    clamp_energy(target + (level - target) * decay)
                };
                Ok(serde_json::json!({ "level": next }))
            }
            "stimulate" => {
                let level = field_f64(payload, "level")?;
                let stimulus = field_f64(payload, "stimulus")?.max(0.0);
                Ok(serde_json::json!({ "level": clamp_energy(level + stimulus) }))
            }
            "spend" => {
                let level = field_f64(payload, "level")?;
                let cost = field_f64(payload, "cost")?.max(0.0);
                Ok(serde_json::json!({ "level": clamp_energy(level - cost) }))
            }
            "reset_for_message" => {
                let think = field_f64(payload, "think_threshold")?;
                let stimulus = field_f64(payload, "message_stimulus")?.max(0.0);
                Ok(serde_json::json!({ "level": clamp_energy(think + stimulus) }))
            }
            "tier" => {
                let level = field_f64(payload, "level")?;
                let tier = if level >= 60.0 {
                    "high"
                } else if level >= 40.0 {
                    "medium"
                } else if level >= 20.0 {
                    "low"
                } else {
                    "dormant"
                };
                Ok(serde_json::json!({ "tier": tier, "level": clamp_energy(level) }))
            }
            "next_delay" => {
                let level = field_f64(payload, "level")?;
                let target = field_f64(payload, "target")?;
                let tau_ms = field_f64(payload, "tau_ms")?;
                let think_threshold = field_f64(payload, "think_threshold")?;
                let speak_threshold = field_f64(payload, "speak_threshold")?;
                let has_candidate = payload
                    .get("has_candidate")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                let min_delay = payload
                    .get("min_delay_ms")
                    .and_then(Value::as_f64)
                    .unwrap_or(1_800.0)
                    .clamp(100.0, 30.0 * 60_000.0);
                let threshold = if has_candidate {
                    speak_threshold
                } else {
                    think_threshold
                };
                let crossing = if level >= threshold {
                    0.0
                } else if threshold >= target || level >= target || tau_ms <= 0.0 {
                    f64::INFINITY
                } else {
                    tau_ms * ((target - level) / (target - threshold)).ln()
                };
                let delay = if !crossing.is_finite() {
                    30.0 * 60_000.0
                } else if crossing <= 0.0 {
                    min_delay
                } else {
                    (crossing + 800.0).clamp(min_delay, 30.0 * 60_000.0)
                };
                Ok(serde_json::json!({ "delay_ms": delay.round() as u64 }))
            }
            _ => Err(format!("unknown background_mind action: {action}")),
        }
    }
}

/// Generic segmented-generation continuation policy: decides whether another
/// segment should run after a model result and how the next prompt should be
/// assembled. Used by long stories and any other segmented output capability.
pub struct SegmentedGenerationModule;

impl AgentModule for SegmentedGenerationModule {
    fn id(&self) -> &'static str {
        "segmented-generation-policy"
    }
}

impl SpecializedModule for SegmentedGenerationModule {
    fn capability(&self) -> &'static str {
        "segmented_generation"
    }

    fn handle(&self, action: &str, payload: &Value) -> Result<Value, String> {
        match action {
            "plan" => {
                let segment = field_u64(payload, "segment")?;
                let max_segments = field_u64(payload, "max_segments")?;
                let finished = payload
                    .get("finished")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                let continue_generation = !finished && segment + 1 < max_segments;
                Ok(serde_json::json!({
                    "continue": continue_generation,
                    "next_segment": segment + 1,
                    "finished": finished,
                }))
            }
            "next_prompt" => {
                let prompt = payload
                    .get("prompt")
                    .and_then(Value::as_str)
                    .ok_or_else(|| "missing prompt".to_string())?;
                let segment = payload
                    .get("segment")
                    .and_then(Value::as_str)
                    .ok_or_else(|| "missing segment".to_string())?;
                let max_chars = payload
                    .get("max_chars")
                    .and_then(Value::as_u64)
                    .unwrap_or(650) as usize;
                let joined = format!(
                    "{} {}",
                    prompt.split_whitespace().collect::<Vec<_>>().join(" "),
                    segment.split_whitespace().collect::<Vec<_>>().join(" ")
                )
                .trim()
                .to_string();
                let next = if joined.chars().count() > max_chars {
                    joined
                        .chars()
                        .rev()
                        .take(max_chars)
                        .collect::<String>()
                        .chars()
                        .rev()
                        .collect()
                } else {
                    joined
                };
                Ok(serde_json::json!({ "prompt": next }))
            }
            _ => Err(format!("unknown segmented_generation action: {action}")),
        }
    }
}

/// Scenario-mode orchestration policy. A mode is an external configuration
/// bundle of skill + model orchestration + thinking chain + output policy.
/// This module resolves the active mode for a route and composes its prompts;
/// hosts only execute the returned plan with their model adapters.
pub struct AgentModeModule;

impl AgentModule for AgentModeModule {
    fn id(&self) -> &'static str {
        "agent-mode-policy"
    }
}

/// Prompt keys are data, not a fixed enum: any field present in the external
/// prompt profile can be referenced by a mode without touching the runtime.
fn prompt_for(prompts: &PromptConfig, key: &str) -> Result<String, String> {
    let map = serde_json::to_value(prompts)
        .map_err(|err| format!("invalid prompts config: {err}"))?;
    map.get(key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| format!("unknown mode prompt key: {key}"))
}

fn with_skill(base: &str, skill: &str) -> String {
    let skill = skill.trim();
    if skill.is_empty() {
        base.to_string()
    } else if base.trim().is_empty() {
        skill.to_string()
    } else {
        format!("{}\n{}", base.trim(), skill)
    }
}

impl SpecializedModule for AgentModeModule {
    fn capability(&self) -> &'static str {
        "agent_mode"
    }

    fn handle(&self, action: &str, payload: &Value) -> Result<Value, String> {
        match action {
            "resolve" => {
                let route = payload
                    .get("route")
                    .and_then(Value::as_str)
                    .unwrap_or("chat");
                let modes_value = payload
                    .get("modes")
                    .cloned()
                    .ok_or_else(|| "missing modes".to_string())?;
                let modes: std::collections::BTreeMap<String, ModeConfig> =
                    serde_json::from_value(modes_value)
                        .map_err(|err| format!("invalid modes config: {err}"))?;
                let mode_id = modes
                    .iter()
                    .find(|(_, mode)| mode.routes.iter().any(|r| r == route))
                    .map(|(id, _)| id.clone())
                    .or_else(|| modes.contains_key(route).then(|| route.to_string()))
                    .ok_or_else(|| format!("no agent mode configured for route: {route}"))?;
                let mode = modes
                    .get(&mode_id)
                    .ok_or_else(|| format!("unknown agent mode: {mode_id}"))?;
                let prompts_value = payload
                    .get("prompts")
                    .cloned()
                    .ok_or_else(|| "missing prompts".to_string())?;
                let prompts: PromptConfig = serde_json::from_value(prompts_value)
                    .map_err(|err| format!("invalid prompts config: {err}"))?;
                let available: Vec<&str> = payload
                    .get("available_models")
                    .and_then(Value::as_array)
                    .map(|items| items.iter().filter_map(Value::as_str).collect())
                    .unwrap_or_default();
                let preferred = mode.orchestration.model.as_str();
                let fallback = mode.orchestration.fallback.as_str();
                let (model, fallback_used) = if available.contains(&preferred) {
                    (preferred, false)
                } else if !fallback.is_empty() && available.contains(&fallback) {
                    (fallback, true)
                } else if let Some(first) = available.first() {
                    (*first, true)
                } else {
                    return Err("no available model for agent mode".into());
                };
                let reply_base = prompt_for(&prompts, &mode.reply.prompt_key)?;
                let reply_system = with_skill(&reply_base, &mode.skill);
                let reply_template = if mode.reply.template_key.trim().is_empty() {
                    String::new()
                } else {
                    prompt_for(&prompts, &mode.reply.template_key)?
                        .replace("{{reply_system}}", &reply_system)
                };
                let thinking_system = if mode.thinking.enabled {
                    let base = if mode.thinking.prompt_key.trim().is_empty() {
                        String::new()
                    } else {
                        prompt_for(&prompts, &mode.thinking.prompt_key)?
                    };
                    with_skill(&base, &mode.skill)
                } else {
                    String::new()
                };
                Ok(serde_json::json!({
                    "id": mode_id,
                    "skill": mode.skill,
                    "model": model,
                    "preferred_model": preferred,
                    "fallback_used": fallback_used,
                    "thinking": {
                        "enabled": mode.thinking.enabled,
                        "required": mode.thinking.required,
                        "kind": mode.thinking.kind,
                        "max_new_tokens": mode.thinking.max_new_tokens,
                        "system": thinking_system,
                    },
                    "reply_system": reply_system,
                    "reply_template": reply_template,
                    "output": {
                        "kind": mode.output.kind,
                        "max_segments": mode.output.max_segments,
                        "segment_tokens": mode.output.segment_tokens,
                        "stop_on_eos": mode.output.stop_on_eos,
                        "continuation_max_chars": mode.output.continuation_max_chars,
                        "continuation_interval_ms": mode.output.continuation_interval_ms,
                    }
                }))
            }
            _ => Err(format!("unknown agent_mode action: {action}")),
        }
    }
}

/// Turn execution policy. Converts the semantic decision's requested
/// orchestration, the resolved mode and host capabilities into one plan the
/// host executes: which executor runs the turn, whether quick draft/thinking
/// run, and whether the turn is a direct answer or segmented story.
pub struct TurnPlanModule;

impl AgentModule for TurnPlanModule {
    fn id(&self) -> &'static str {
        "turn-plan-policy"
    }
}

fn payload_str<'a>(payload: &'a Value, key: &str, default: &'a str) -> &'a str {
    payload
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or(default)
}

fn payload_bool(payload: &Value, key: &str) -> bool {
    payload.get(key).and_then(Value::as_bool).unwrap_or(false)
}

fn payload_f64(payload: &Value, key: &str, default: f64) -> f64 {
    payload.get(key).and_then(Value::as_f64).unwrap_or(default)
}

impl SpecializedModule for TurnPlanModule {
    fn capability(&self) -> &'static str {
        "turn_plan"
    }

    fn handle(&self, action: &str, payload: &Value) -> Result<Value, String> {
        match action {
            "compile" => {
                let route = payload_str(payload, "route", "chat");
                let model = payload_str(payload, "mode_model", "chat");
                let output_kind = payload_str(payload, "output_kind", "stream");
                let requested = payload_str(payload, "requested_orchestration", "quick_then_full");
                let confidence = payload_f64(payload, "orchestration_confidence", 1.0);
                let margin = payload_f64(payload, "orchestration_margin", 1.0);
                let supports_quick = payload_bool(payload, "supports_quick_reply");
                let has_local_answer = payload_bool(payload, "has_local_answer");
                let use_knowledge = payload_bool(payload, "use_knowledge");
                let image_observe = payload_bool(payload, "image_observe");

                let mut orchestration = if confidence >= 0.55 && margin >= 0.02 {
                    requested
                } else {
                    "quick_then_full"
                };
                let story = route == "story" || (model == "story-expert" && output_kind == "segmented");
                if story {
                    orchestration = "story_serial";
                } else if route == "calc" {
                    // Deterministic calculation is settled before any draft.
                    orchestration = "full_direct";
                } else if orchestration == "story_serial" {
                    orchestration = "full_direct";
                } else if orchestration == "full_direct" && (use_knowledge || image_observe) {
                    // Knowledge/image tools run in the background while a fast
                    // answer is shown first.
                    orchestration = "quick_then_full";
                }

                let story_executor = model == "story-expert" && output_kind == "segmented";
                let direct_answer = has_local_answer;
                let executor = if direct_answer || story_executor {
                    "host"
                } else if model == "chat" {
                    "runtime"
                } else {
                    "host"
                };
                let quick_enabled = executor == "runtime"
                    && supports_quick
                    && !direct_answer
                    && !story_executor
                    && orchestration != "full_direct"
                    && orchestration != "story_serial";
                Ok(serde_json::json!({
                    "orchestration": orchestration,
                    "executor": executor,
                    "story": story_executor,
                    "direct_answer": direct_answer,
                    "quick": {
                        "enabled": quick_enabled,
                        "keep_on_accept": orchestration == "quick_only",
                    },
                }))
            }
            _ => Err(format!("unknown turn_plan action: {action}")),
        }
    }
}

/// Full-duplex steering policy for input arriving while an answer is active:
/// accept immediately, interrupt current generation, retain the unfinished
/// partial text and mark the next turn to continue/supplement it.
pub struct DuplexInputModule;

impl AgentModule for DuplexInputModule {
    fn id(&self) -> &'static str {
        "duplex-input-policy"
    }
}

impl SpecializedModule for DuplexInputModule {
    fn capability(&self) -> &'static str {
        "duplex_input"
    }

    fn handle(&self, action: &str, payload: &Value) -> Result<Value, String> {
        match action {
            "plan_submit" => {
                let active = payload
                    .get("active")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                let partial = payload
                    .get("partial")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim();
                let queue = payload
                    .get("queued_count")
                    .and_then(Value::as_u64)
                    .unwrap_or(0);
                Ok(serde_json::json!({
                    "accept": true,
                    "interrupt": active,
                    "queue": active,
                    "supplement": if active { partial } else { "" },
                    "queue_position": queue,
                }))
            }
            _ => Err(format!("unknown duplex_input action: {action}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn registry() -> SpecializedRegistry {
        SpecializedRegistry::new()
            .with(BackgroundMindModule)
            .with(SegmentedGenerationModule)
            .with(DuplexInputModule)
            .with(AgentModeModule)
            .with(TurnPlanModule)
    }

    fn call(capability: &str, action: &str, payload: Value) -> Value {
        registry()
            .handle(&ModuleRequest {
                capability: capability.into(),
                action: action.into(),
                payload,
            })
            .unwrap()
    }

    #[test]
    fn modules_are_dispatched_by_capability() {
        let registry = registry();
        assert_eq!(
            registry.capabilities(),
            vec![
                "agent_mode",
                "background_mind",
                "duplex_input",
                "segmented_generation",
                "turn_plan"
            ]
        );
        assert!(registry
            .handle(&ModuleRequest {
                capability: "missing".into(),
                action: "x".into(),
                payload: Value::Null,
            })
            .is_err());
    }

    #[test]
    fn background_mind_relaxes_clamps_and_schedules() {
        let relaxed = call(
            "background_mind",
            "relax",
            json!({ "level": 20.0, "elapsed_ms": 55_000.0, "target": 78.0, "tau_ms": 55_000.0 }),
        );
        let level = relaxed["level"].as_f64().unwrap();
        assert!(level > 56.0 && level < 57.5);
        let spent = call("background_mind", "spend", json!({ "level": 10.0, "cost": 26.0 }));
        assert_eq!(spent["level"], 0.0);
        let delay = call(
            "background_mind",
            "next_delay",
            json!({
                "level": 64.0,
                "target": 78.0,
                "tau_ms": 55_000.0,
                "think_threshold": 56.0,
                "speak_threshold": 58.0,
                "has_candidate": true
            }),
        );
        assert_eq!(delay["delay_ms"], 1_800.0);
        let live = call(
            "background_mind",
            "next_delay",
            json!({
                "level": 74.0,
                "target": 100.0,
                "tau_ms": 9_000.0,
                "think_threshold": 32.0,
                "speak_threshold": 40.0,
                "has_candidate": false,
                "min_delay_ms": 600.0
            }),
        );
        assert_eq!(live["delay_ms"], 600.0);
    }

    #[test]
    fn segmented_generation_stops_on_eos_or_budget() {
        let next = call(
            "segmented_generation",
            "plan",
            json!({ "segment": 0, "max_segments": 5, "finished": false }),
        );
        assert_eq!(next["continue"], true);
        assert_eq!(next["next_segment"], 1);
        let eos = call(
            "segmented_generation",
            "plan",
            json!({ "segment": 1, "max_segments": 5, "finished": true }),
        );
        assert_eq!(eos["continue"], false);
        let budget = call(
            "segmented_generation",
            "plan",
            json!({ "segment": 4, "max_segments": 5, "finished": false }),
        );
        assert_eq!(budget["continue"], false);
        let prompt = call(
            "segmented_generation",
            "next_prompt",
            json!({ "prompt": "从前 有只猫", "segment": "它 去 旅行", "max_chars": 20 }),
        );
        assert_eq!(prompt["prompt"], "从前 有只猫 它 去 旅行");
    }

    #[test]
    fn agent_mode_resolves_skill_thinking_and_fallback() {
        let payload = json!({
            "route": "story",
            "modes": {
                "chat": {
                    "routes": ["chat"],
                    "skill": "",
                    "orchestration": {"model": "chat"},
                    "thinking": {"enabled": true, "prompt_key": "inner_system", "kind": "message"},
                    "reply": {"prompt_key": "reply_system"},
                    "output": {"kind": "stream"}
                },
                "story": {
                    "routes": ["story"],
                    "skill": "STORY_SKILL",
                    "orchestration": {"model": "story-expert", "fallback": "chat"},
                    "thinking": {"enabled": true, "required": true, "prompt_key": "story_outline_system", "kind": "outline", "max_new_tokens": 180},
                    "reply": {"prompt_key": "reply_system", "template_key": "story_reply_template"},
                    "output": {"kind": "segmented", "max_segments": 5, "segment_tokens": 220, "stop_on_eos": true}
                }
            },
            "prompts": {
                "reply_system": "REPLY",
                "inner_system": "INNER",
                "story_outline_system": "OUTLINE",
                "story_reply_template": "{{reply_system}}\n{{outline}}",
                "proactive_candidate_system": "",
                "quick_reply_note": "",
                "continue_cue": "",
                "revision_note_leak": "",
                "revision_note_revise": ""
            },
            "available_models": ["chat", "story-expert"]
        });
        let plan = call("agent_mode", "resolve", payload.clone());
        assert_eq!(plan["id"], "story");
        assert_eq!(plan["model"], "story-expert");
        assert_eq!(plan["fallback_used"], false);
        assert!(plan["reply_system"].as_str().unwrap().contains("STORY_SKILL"));
        assert!(plan["reply_template"].as_str().unwrap().contains("STORY_SKILL"));
        assert_eq!(plan["thinking"]["kind"], "outline");
        assert_eq!(plan["output"]["kind"], "segmented");
        assert_eq!(plan["output"]["max_segments"], 5);

        let mut fallback = payload;
        fallback["available_models"] = json!(["chat"]);
        let plan = call("agent_mode", "resolve", fallback);
        assert_eq!(plan["model"], "chat");
        assert_eq!(plan["fallback_used"], true);
    }

    #[test]
    fn turn_plan_resolves_execution_policy() {
        let chat = call(
            "turn_plan",
            "compile",
            json!({
                "route": "chat",
                "mode_model": "chat",
                "output_kind": "stream",
                "requested_orchestration": "quick_then_full",
                "orchestration_confidence": 0.9,
                "orchestration_margin": 0.2,
                "supports_quick_reply": true
            }),
        );
        assert_eq!(chat["orchestration"], "quick_then_full");
        assert_eq!(chat["executor"], "runtime");
        assert_eq!(chat["quick"]["enabled"], true);
        assert_eq!(chat["quick"]["keep_on_accept"], false);
        assert_eq!(chat["direct_answer"], false);

        let direct = call(
            "turn_plan",
            "compile",
            json!({
                "route": "calc",
                "mode_model": "chat",
                "requested_orchestration": "quick_only",
                "supports_quick_reply": true,
                "has_local_answer": true
            }),
        );
        assert_eq!(direct["orchestration"], "full_direct");
        assert_eq!(direct["executor"], "host");
        assert_eq!(direct["direct_answer"], true);
        assert_eq!(direct["quick"]["enabled"], false);

        let knowledge = call(
            "turn_plan",
            "compile",
            json!({
                "route": "chat",
                "mode_model": "chat",
                "requested_orchestration": "full_direct",
                "orchestration_confidence": 0.9,
                "orchestration_margin": 0.3,
                "supports_quick_reply": true,
                "use_knowledge": true
            }),
        );
        assert_eq!(knowledge["orchestration"], "quick_then_full");
        assert_eq!(knowledge["quick"]["enabled"], true);

        let story = call(
            "turn_plan",
            "compile",
            json!({
                "route": "story",
                "mode_model": "story-expert",
                "output_kind": "segmented",
                "requested_orchestration": "full_direct",
                "supports_quick_reply": true
            }),
        );
        assert_eq!(story["orchestration"], "story_serial");
        assert_eq!(story["executor"], "host");
        assert_eq!(story["story"], true);
        assert_eq!(story["quick"]["enabled"], false);

        let quick_only = call(
            "turn_plan",
            "compile",
            json!({
                "route": "chat",
                "mode_model": "chat",
                "requested_orchestration": "quick_only",
                "orchestration_confidence": 0.9,
                "orchestration_margin": 0.2,
                "supports_quick_reply": true
            }),
        );
        assert_eq!(quick_only["quick"]["keep_on_accept"], true);
    }

    #[test]
    fn duplex_submit_steers_partial_answer() {
        let plan = call(
            "duplex_input",
            "plan_submit",
            json!({ "active": true, "partial": " 从前有一只猫 ", "queued_count": 0 }),
        );
        assert_eq!(plan["accept"], true);
        assert_eq!(plan["interrupt"], true);
        assert_eq!(plan["queue"], true);
        assert_eq!(plan["supplement"], "从前有一只猫");
    }
}
