use crate::engine::BackendKind;

#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
pub enum Lane {
    Chat,
    Stage,
}

impl Lane {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Chat => "chat",
            Self::Stage => "stage",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct StreamRequest {
    pub id: String,
    pub lane: Lane,
    pub input_ids: Vec<u32>,
    pub max_new_tokens: usize,
    pub temperature: f32,
    pub top_p: f32,
    pub rep_penalty: f32,
    pub stop_at_sentence: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CancelRequest {
    pub id: String,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum FinishReason {
    Stop,
    Max,
    Sentence,
}

#[derive(Clone, Debug, PartialEq)]
pub enum StreamEvent {
    Started {
        id: String,
        lane: Lane,
        started_at_ms: u64,
    },
    Token {
        id: String,
        lane: Lane,
        index: usize,
        token_id: Option<u32>,
        delta_text: Option<String>,
    },
    Done {
        id: String,
        lane: Lane,
        reason: FinishReason,
        text: Option<String>,
        token_ids: Vec<u32>,
        tokens: usize,
    },
    Cancelled {
        id: String,
        lane: Lane,
        text: Option<String>,
        token_ids: Vec<u32>,
        tokens: usize,
        cancel_latency_ms: f64,
    },
    Error {
        id: String,
        lane: Lane,
        message: String,
    },
}

impl StreamEvent {
    pub fn id(&self) -> &str {
        match self {
            Self::Started { id, .. }
            | Self::Token { id, .. }
            | Self::Done { id, .. }
            | Self::Cancelled { id, .. }
            | Self::Error { id, .. } => id,
        }
    }

    pub fn lane(&self) -> Lane {
        match self {
            Self::Started { lane, .. }
            | Self::Token { lane, .. }
            | Self::Done { lane, .. }
            | Self::Cancelled { lane, .. }
            | Self::Error { lane, .. } => *lane,
        }
    }

    pub fn is_terminal(&self) -> bool {
        matches!(
            self,
            Self::Done { .. } | Self::Cancelled { .. } | Self::Error { .. }
        )
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum WorkerEvent {
    Ready {
        kind: BackendKind,
        fallback_reason: Option<String>,
        max_seq: usize,
        stage_max_seq: usize,
    },
    InitError {
        message: String,
    },
    Stream(StreamEvent),
}

#[derive(Clone, Debug, PartialEq)]
pub enum WorkerCommand {
    Generate(StreamRequest),
    Cancel(CancelRequest),
}
