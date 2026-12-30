//! JSON command bridge used by native and wasm shells.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::module::{AgentRuntime, ProfileRegistry};
use crate::prompts::ModelPromptProfile;
use crate::runtime::Runtime;
use crate::session::{
    Action, BackgroundInsights, HostEvent, RuntimeStatus, SessionSnapshot, VisibleMessage,
};
use crate::specialized::ModuleRequest;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum Command {
    Init {
        profiles: Vec<ModelPromptProfile>,
    },
    Open {
        session: String,
        model_id: String,
    },
    Dispatch {
        session: String,
        event: HostEvent,
    },
    Close {
        session: String,
    },
    Snapshot {
        session: String,
    },
    Export {
        session: String,
    },
    Restore {
        session: String,
        snapshot: SessionSnapshot,
    },
    Module {
        capability: String,
        action: String,
        #[serde(default)]
        payload: Value,
    },
}

#[derive(Serialize)]
struct Response {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    actions: Vec<Action>,
    #[serde(skip_serializing_if = "Option::is_none")]
    status: Option<RuntimeStatus>,
    #[serde(skip_serializing_if = "Option::is_none")]
    visible: Option<Vec<VisibleMessage>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    active_requests: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    insights: Option<BackgroundInsights>,
    #[serde(skip_serializing_if = "Option::is_none")]
    state: Option<SessionSnapshot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<Value>,
}

impl Response {
    fn error(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            error: Some(message.into()),
            actions: Vec::new(),
            status: None,
            visible: None,
            active_requests: Vec::new(),
            insights: None,
            state: None,
            result: None,
        }
    }
}

fn snapshot(runtime: &Runtime, session: &str, actions: Vec<Action>) -> Response {
    let Some(session) = runtime.session(session) else {
        return Response::error("session not found");
    };
    Response {
        ok: true,
        error: None,
        actions,
        status: Some(session.status()),
        visible: Some(session.visible_messages().to_vec()),
        active_requests: session.active_request_ids(),
        insights: Some(session.insights().clone()),
        state: None,
        result: None,
    }
}

/// Process one JSON command. The shell owns the runtime slot and can replace it
/// with an initialized runtime without compiling any prompt or policy in ui.
pub fn handle_command(runtime: &mut Option<Runtime>, input: &[u8]) -> Vec<u8> {
    let command: Command = match serde_json::from_slice(input) {
        Ok(command) => command,
        Err(err) => {
            return serde_json::to_vec(&Response::error(format!("invalid command: {err}")))
                .unwrap_or_default();
        }
    };
    let response = match command {
        Command::Init { profiles } => {
            let mut registry = ProfileRegistry::new();
            for profile in profiles {
                registry.register(profile);
            }
            *runtime = Some(Runtime::new(
                AgentRuntime::new().with_prompt_provider(registry),
            ));
            Response {
                ok: true,
                error: None,
                actions: Vec::new(),
                status: None,
                visible: None,
                active_requests: Vec::new(),
                insights: None,
                state: None,
                result: None,
            }
        }
        Command::Open { session, model_id } => {
            let Some(rt) = runtime.as_mut() else {
                return serde_json::to_vec(&Response::error("runtime not initialized"))
                    .unwrap_or_default();
            };
            match rt.open_session(session.clone(), &model_id) {
                Ok(()) => snapshot(rt, &session, Vec::new()),
                Err(err) => Response::error(format!("{err:?}")),
            }
        }
        Command::Dispatch { session, event } => {
            let Some(rt) = runtime.as_mut() else {
                return serde_json::to_vec(&Response::error("runtime not initialized"))
                    .unwrap_or_default();
            };
            match rt.dispatch(&session, event) {
                Ok(actions) => snapshot(rt, &session, actions),
                Err(err) => Response::error(format!("{err:?}")),
            }
        }
        Command::Close { session } => {
            let Some(rt) = runtime.as_mut() else {
                return serde_json::to_vec(&Response::error("runtime not initialized"))
                    .unwrap_or_default();
            };
            let closed = rt.close_session(&session).is_some();
            if closed {
                Response {
                    ok: true,
                    error: None,
                    actions: Vec::new(),
                    status: None,
                    visible: None,
                    active_requests: Vec::new(),
                    insights: None,
                    state: None,
                    result: None,
                }
            } else {
                Response::error("session not found")
            }
        }
        Command::Snapshot { session } => {
            let Some(rt) = runtime.as_ref() else {
                return serde_json::to_vec(&Response::error("runtime not initialized"))
                    .unwrap_or_default();
            };
            snapshot(rt, &session, Vec::new())
        }
        Command::Export { session } => {
            let Some(rt) = runtime.as_ref() else {
                return serde_json::to_vec(&Response::error("runtime not initialized"))
                    .unwrap_or_default();
            };
            match rt.session(&session) {
                Some(session) => Response {
                    ok: true,
                    error: None,
                    actions: Vec::new(),
                    status: Some(session.status()),
                    visible: None,
                    active_requests: Vec::new(),
                    insights: None,
                    state: Some(session.snapshot()),
                    result: None,
                },
                None => Response::error("session not found"),
            }
        }
        Command::Restore {
            session,
            snapshot: state,
        } => {
            let Some(rt) = runtime.as_mut() else {
                return serde_json::to_vec(&Response::error("runtime not initialized"))
                    .unwrap_or_default();
            };
            rt.restore_session(session.clone(), state);
            snapshot(rt, &session, Vec::new())
        }
        Command::Module {
            capability,
            action,
            payload,
        } => {
            let Some(rt) = runtime.as_ref() else {
                return serde_json::to_vec(&Response::error("runtime not initialized"))
                    .unwrap_or_default();
            };
            match rt.invoke_module(&ModuleRequest {
                capability,
                action,
                payload,
            }) {
                Ok(result) => Response {
                    ok: true,
                    error: None,
                    actions: Vec::new(),
                    status: None,
                    visible: None,
                    active_requests: Vec::new(),
                    insights: None,
                    state: None,
                    result: Some(result),
                },
                Err(err) => Response::error(err),
            }
        }
    };
    serde_json::to_vec(&response).unwrap_or_default()
}

/// Process one JSON command text.
pub fn handle_command_str(runtime: &mut Option<Runtime>, input: &str) -> String {
    String::from_utf8(handle_command(runtime, input.as_bytes())).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::{GenerateKind, GenerateRequest};

    fn zh_profile() -> ModelPromptProfile {
        ModelPromptProfile::from_json(include_str!(
            "../../frontend/config/models/haidass-chat-2.0-146m-zh.json"
        ))
        .unwrap()
    }

    #[test]
    fn bridge_initializes_opens_and_dispatches_events() {
        let mut runtime = None;
        let init = serde_json::json!({
            "op": "init",
            "profiles": [zh_profile()],
        });
        let out = handle_command_str(&mut runtime, &init.to_string());
        assert!(out.contains("\"ok\":true"));

        let open = handle_command_str(
            &mut runtime,
            &serde_json::json!({
                "op": "open",
                "session": "main",
                "model_id": "Haidass-Chat-2.0-146M-zh",
            })
            .to_string(),
        );
        assert!(open.contains("\"ok\":true"));

        let dispatch = handle_command_str(
            &mut runtime,
            &serde_json::json!({
                "op": "dispatch",
                "session": "main",
                "event": {"type": "submit", "text": "你是谁"},
            })
            .to_string(),
        );
        let value: serde_json::Value = serde_json::from_str(&dispatch).unwrap();
        assert_eq!(value["ok"], true);
        let generate: GenerateRequest = value["actions"]
            .as_array()
            .unwrap()
            .iter()
            .find_map(|action| {
                if action["type"] == "generate" && action["kind"] == "Quick" {
                    serde_json::from_value(action.clone()).ok()
                } else {
                    None
                }
            })
            .expect("type-tagged generate action");
        assert_eq!(generate.kind, GenerateKind::Quick);
        assert_eq!(generate.input, "你是谁");
        assert_eq!(value["status"], "Thinking");
        assert_eq!(value["active_requests"].as_array().unwrap().len(), 2);

        let snapshot = handle_command_str(
            &mut runtime,
            &serde_json::json!({"op": "snapshot", "session": "main"}).to_string(),
        );
        assert!(snapshot.contains("\"ok\":true"));
    }

    #[test]
    fn bridge_exports_and_restores_session() {
        let mut runtime = None;
        handle_command_str(
            &mut runtime,
            &serde_json::json!({"op": "init", "profiles": [zh_profile()]}).to_string(),
        );
        handle_command_str(
            &mut runtime,
            &serde_json::json!({
                "op": "open",
                "session": "main",
                "model_id": "Haidass-Chat-2.0-146M-zh",
            })
            .to_string(),
        );
        let exported = handle_command_str(
            &mut runtime,
            &serde_json::json!({"op": "export", "session": "main"}).to_string(),
        );
        let value: serde_json::Value = serde_json::from_str(&exported).unwrap();
        assert_eq!(value["ok"], true);
        let state = value["state"].clone();
        assert_eq!(state["visible"].as_array().unwrap().len(), 0);
        let restored = handle_command_str(
            &mut runtime,
            &serde_json::json!({
                "op": "restore",
                "session": "restored",
                "snapshot": state,
            })
            .to_string(),
        );
        assert!(restored.contains("\"ok\":true"));
        let snapshot = handle_command_str(
            &mut runtime,
            &serde_json::json!({"op": "snapshot", "session": "restored"}).to_string(),
        );
        assert!(snapshot.contains("\"ok\":true"));
    }

    #[test]
    fn bridge_returns_errors_for_bad_commands() {
        let mut runtime = None;
        let out = handle_command_str(&mut runtime, "not-json");
        assert!(out.contains("\"ok\":false"));
        let out = handle_command_str(
            &mut runtime,
            &serde_json::json!({"op": "dispatch", "session": "main", "event": {"type": "interrupt"}}).to_string(),
        );
        assert!(out.contains("runtime not initialized"));
    }
}
