//! Platform-neutral runtime core for the local inference application.
//!
//! This crate intentionally has no JavaScript, browser, or UI dependencies.
//! The same types can be compiled to native targets and wasm32, then bridged
//! to the web worker protocol, native hosts, or future embedded runtimes.

pub mod cancel;
pub mod commit;
pub mod engine;
pub mod metrics;
pub mod protocol;
pub mod turn;

pub use cancel::CancelToken;
pub use commit::CommitLog;
pub use engine::{BackendKind, Engine, EngineCapabilities, EngineError, Model, Session};
pub use metrics::{StreamMetric, StreamMetrics};
pub use protocol::{
    CancelRequest, FinishReason, Lane, StreamEvent, StreamRequest, WorkerCommand, WorkerEvent,
};
pub use turn::{TurnEvent, TurnPhase, TurnState, initial_turn, transition_turn, visible_text};
