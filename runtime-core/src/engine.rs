use std::fmt;

use crate::cancel::CancelToken;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum BackendKind {
    Native,
    WebGpu,
    Wasm,
    Onnx,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EngineCapabilities {
    pub backend: BackendKind,
    pub max_seq: usize,
    pub stage_max_seq: usize,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum EngineError {
    NotReady(String),
    InvalidArgument(String),
    Cancelled,
    Backend(String),
    Io(String),
}

impl fmt::Display for EngineError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotReady(message) => write!(f, "engine not ready: {message}"),
            Self::InvalidArgument(message) => write!(f, "invalid argument: {message}"),
            Self::Cancelled => write!(f, "cancelled"),
            Self::Backend(message) => write!(f, "backend error: {message}"),
            Self::Io(message) => write!(f, "io error: {message}"),
        }
    }
}

impl std::error::Error for EngineError {}

/// A platform-specific engine factory.
pub trait Engine {
    type Model: Model;

    fn capabilities(&self) -> EngineCapabilities;

    /// Load one model weight set; sessions created by that model share it.
    fn load_model(&mut self, weights: &[u8]) -> Result<Self::Model, EngineError>;
}

/// A loaded model that can create independent sessions over shared weights.
pub trait Model {
    type Session: Session;

    fn create_session(&self, max_seq: usize) -> Result<Self::Session, EngineError>;
}

/// One inference session with its own KV cache and position state.
pub trait Session {
    fn reset(&mut self) -> Result<(), EngineError>;

    /// Consume prompt tokens and return logits for the last token, or `None`
    /// when cancellation interrupted prefill.
    fn prefill(
        &mut self,
        tokens: &[u32],
        cancel: &CancelToken,
    ) -> Result<Option<Vec<f32>>, EngineError>;

    /// Run one decode step and return logits, or `None` when cancelled.
    fn step(&mut self, token: u32, cancel: &CancelToken) -> Result<Option<Vec<f32>>, EngineError>;
}

#[cfg(test)]
mod tests {
    use super::*;

    struct MockSession {
        seen: Vec<u32>,
    }

    impl Session for MockSession {
        fn reset(&mut self) -> Result<(), EngineError> {
            self.seen.clear();
            Ok(())
        }

        fn prefill(
            &mut self,
            tokens: &[u32],
            cancel: &CancelToken,
        ) -> Result<Option<Vec<f32>>, EngineError> {
            if cancel.is_cancelled() {
                return Ok(None);
            }
            self.seen.extend_from_slice(tokens);
            Ok(Some(vec![0.0; 2]))
        }

        fn step(
            &mut self,
            token: u32,
            cancel: &CancelToken,
        ) -> Result<Option<Vec<f32>>, EngineError> {
            if cancel.is_cancelled() {
                return Ok(None);
            }
            self.seen.push(token);
            Ok(Some(vec![0.0; 2]))
        }
    }

    struct MockModel {
        shared_weights: usize,
    }

    impl Model for MockModel {
        type Session = MockSession;

        fn create_session(&self, _max_seq: usize) -> Result<Self::Session, EngineError> {
            Ok(MockSession {
                seen: Vec::with_capacity(self.shared_weights),
            })
        }
    }

    struct MockEngine;

    impl Engine for MockEngine {
        type Model = MockModel;

        fn capabilities(&self) -> EngineCapabilities {
            EngineCapabilities {
                backend: BackendKind::Native,
                max_seq: 512,
                stage_max_seq: 256,
            }
        }

        fn load_model(&mut self, weights: &[u8]) -> Result<Self::Model, EngineError> {
            if weights.is_empty() {
                return Err(EngineError::InvalidArgument("empty weights".into()));
            }
            Ok(MockModel {
                shared_weights: weights.len(),
            })
        }
    }

    #[test]
    fn sessions_share_model_weights_but_not_state() {
        let mut engine = MockEngine;
        let model = engine.load_model(&[1, 2, 3]).unwrap();
        let mut chat = model.create_session(512).unwrap();
        let mut stage = model.create_session(256).unwrap();
        let cancel = CancelToken::new();

        assert!(chat.prefill(&[7, 8], &cancel).unwrap().is_some());
        assert!(stage.step(9, &cancel).unwrap().is_some());

        chat.reset().unwrap();
        assert!(chat.step(10, &cancel).unwrap().is_some());
        assert!(stage.reset().is_ok());
    }

    #[test]
    fn cancelled_prefill_returns_none() {
        let mut engine = MockEngine;
        let model = engine.load_model(&[1]).unwrap();
        let mut session = model.create_session(64).unwrap();
        let cancel = CancelToken::new();
        cancel.cancel();
        assert_eq!(session.prefill(&[1, 2], &cancel), Ok(None));
    }
}
