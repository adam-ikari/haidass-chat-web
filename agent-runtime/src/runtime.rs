use std::collections::HashMap;

use serde_json::Value;

use crate::module::AgentRuntime;
use crate::session::{Action, HostEvent, Session, SessionSnapshot};
use crate::specialized::{
    AgentModeModule, BackgroundMindModule, DuplexInputModule, ModuleRequest,
    SegmentedGenerationModule, SpecializedRegistry, TurnPlanModule,
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RuntimeError {
    UnknownSession(String),
    UnknownModel(String),
}

/// Event-driven runtime facade. Hosts open one or more sessions from external
/// model profiles, forward host events, and execute the returned actions.
pub struct Runtime {
    modules: AgentRuntime,
    sessions: HashMap<String, Session>,
    specialized: SpecializedRegistry,
}

impl Runtime {
    pub fn new(modules: AgentRuntime) -> Self {
        let mut specialized = SpecializedRegistry::new();
        specialized.register(AgentModeModule);
        specialized.register(BackgroundMindModule);
        specialized.register(SegmentedGenerationModule);
        specialized.register(DuplexInputModule);
        specialized.register(TurnPlanModule);
        Self {
            modules,
            sessions: HashMap::new(),
            specialized,
        }
    }

    pub fn open_session(
        &mut self,
        session_id: impl Into<String>,
        model_id: &str,
    ) -> Result<(), RuntimeError> {
        let session = self
            .modules
            .open_session(model_id)
            .ok_or_else(|| RuntimeError::UnknownModel(model_id.to_string()))?;
        self.sessions.insert(session_id.into(), session);
        Ok(())
    }

    pub fn restore_session(&mut self, session_id: impl Into<String>, snapshot: SessionSnapshot) {
        let session = self.modules.restore_session(snapshot);
        self.sessions.insert(session_id.into(), session);
    }

    pub fn close_session(&mut self, session_id: &str) -> Option<Session> {
        self.sessions.remove(session_id)
    }

    pub fn dispatch(
        &mut self,
        session_id: &str,
        event: HostEvent,
    ) -> Result<Vec<Action>, RuntimeError> {
        let session = self
            .sessions
            .get_mut(session_id)
            .ok_or_else(|| RuntimeError::UnknownSession(session_id.to_string()))?;
        Ok(session.handle(event))
    }

    pub fn session(&self, session_id: &str) -> Option<&Session> {
        self.sessions.get(session_id)
    }

    pub fn session_ids(&self) -> Vec<&str> {
        self.sessions.keys().map(String::as_str).collect()
    }

    pub fn specialized(&self) -> &SpecializedRegistry {
        &self.specialized
    }

    pub fn invoke_module(&self, request: &ModuleRequest) -> Result<Value, String> {
        self.specialized.handle(request)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::module::{AgentRuntime, ProfileRegistry};
    use crate::prompts::ModelPromptProfile;

    fn runtime() -> Runtime {
        let zh = ModelPromptProfile::from_json(include_str!(
            "../../frontend/config/models/haidass-chat-2.0-146m-zh.json"
        ))
        .unwrap();
        Runtime::new(
            AgentRuntime::new().with_prompt_provider(ProfileRegistry::new().with_profile(zh)),
        )
    }

    #[test]
    fn sessions_are_isolated_and_route_events() {
        let mut rt = runtime();
        rt.open_session("a", "Haidass-Chat-2.0-146M-zh").unwrap();
        rt.open_session("b", "Haidass-Chat-2.0-146M-zh").unwrap();
        let actions = rt
            .dispatch(
                "a",
                HostEvent::Submit {
                    text: "你好".into(),
                },
            )
            .unwrap();
        assert!(
            actions
                .iter()
                .any(|action| matches!(action, Action::Generate(_)))
        );
        assert!(rt.dispatch("b", HostEvent::Interrupt).unwrap().is_empty());
        assert_eq!(rt.session_ids().len(), 2);
        assert!(matches!(
            rt.dispatch("missing", HostEvent::Interrupt),
            Err(RuntimeError::UnknownSession(_))
        ));
    }

    #[test]
    fn unknown_model_is_rejected_without_creating_session() {
        let mut rt = runtime();
        assert_eq!(
            rt.open_session("x", "missing-model"),
            Err(RuntimeError::UnknownModel("missing-model".into()))
        );
        assert!(rt.session_ids().is_empty());
    }
}
