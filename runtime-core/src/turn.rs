#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum TurnPhase {
    Idle,
    Listening,
    Preparing,
    Drafting,
    Generating,
    Verifying,
    Committing,
    Done,
    Cancelled,
    Error,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum TurnEvent {
    Start { id: String },
    DraftDelta { text: String },
    SegmentStable { text: String },
    Phase { phase: TurnPhase },
    Cancel,
    Commit,
    Fail,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TurnState {
    pub id: String,
    pub phase: TurnPhase,
    pub committed_text: String,
    pub draft_text: String,
    pub terminal: bool,
    pub invalid_transitions: u32,
}

pub fn initial_turn(id: impl Into<String>) -> TurnState {
    TurnState {
        id: id.into(),
        phase: TurnPhase::Idle,
        committed_text: String::new(),
        draft_text: String::new(),
        terminal: false,
        invalid_transitions: 0,
    }
}

fn next_phases(phase: TurnPhase) -> &'static [TurnPhase] {
    use TurnPhase::*;
    match phase {
        Idle => &[Listening, Preparing],
        Listening => &[Preparing, Cancelled],
        Preparing => &[Drafting, Generating, Cancelled, Error],
        Drafting => &[Generating, Verifying, Cancelled, Error],
        Generating => &[Verifying, Committing, Cancelled, Error],
        Verifying => &[Committing, Generating, Cancelled, Error],
        Committing => &[Done, Error],
        Done | Cancelled | Error => &[],
    }
}

pub fn transition_turn(turn: &TurnState, event: &TurnEvent) -> TurnState {
    if turn.terminal {
        return TurnState {
            invalid_transitions: turn.invalid_transitions + 1,
            ..turn.clone()
        };
    }
    if let TurnEvent::Start { id } = event {
        return TurnState {
            phase: TurnPhase::Preparing,
            ..initial_turn(id.clone())
        };
    }
    if let TurnEvent::DraftDelta { text } = event {
        return TurnState {
            draft_text: text.clone(),
            ..turn.clone()
        };
    }
    if let TurnEvent::SegmentStable { text } = event {
        if text.is_empty() || turn.committed_text.ends_with(text) {
            return turn.clone();
        }
        return TurnState {
            committed_text: format!("{}{}", turn.committed_text, text),
            ..turn.clone()
        };
    }

    let next = match event {
        TurnEvent::Phase { phase } => *phase,
        TurnEvent::Cancel => TurnPhase::Cancelled,
        TurnEvent::Commit => TurnPhase::Done,
        TurnEvent::Fail => TurnPhase::Error,
        TurnEvent::Start { .. }
        | TurnEvent::DraftDelta { .. }
        | TurnEvent::SegmentStable { .. } => turn.phase,
    };
    if next == turn.phase {
        return turn.clone();
    }
    if !next_phases(turn.phase).contains(&next) {
        return TurnState {
            invalid_transitions: turn.invalid_transitions + 1,
            ..turn.clone()
        };
    }
    TurnState {
        phase: next,
        terminal: matches!(
            next,
            TurnPhase::Done | TurnPhase::Cancelled | TurnPhase::Error
        ),
        draft_text: if next == TurnPhase::Cancelled {
            String::new()
        } else {
            turn.draft_text.clone()
        },
        ..turn.clone()
    }
}

pub fn visible_text(turn: &TurnState) -> &str {
    &turn.committed_text
}

#[cfg(test)]
mod tests {
    use super::*;

    fn start(id: &str) -> TurnState {
        transition_turn(&initial_turn(""), &TurnEvent::Start { id: id.into() })
    }

    #[test]
    fn stable_segments_are_append_only_and_visible() {
        let turn = start("t1");
        let turn = transition_turn(
            &turn,
            &TurnEvent::DraftDelta {
                text: "草稿".into(),
            },
        );
        assert_eq!(visible_text(&turn), "");
        let turn = transition_turn(
            &turn,
            &TurnEvent::SegmentStable {
                text: "你好".into(),
            },
        );
        let turn = transition_turn(
            &turn,
            &TurnEvent::SegmentStable {
                text: "世界".into(),
            },
        );
        assert_eq!(visible_text(&turn), "你好世界");
        assert_eq!(turn.draft_text, "草稿");
        assert_eq!(turn.invalid_transitions, 0);
    }

    #[test]
    fn cancel_clears_draft_and_is_terminal() {
        let turn = start("t1");
        let turn = transition_turn(
            &turn,
            &TurnEvent::DraftDelta {
                text: "草稿".into(),
            },
        );
        let turn = transition_turn(&turn, &TurnEvent::Cancel);
        assert_eq!(turn.phase, TurnPhase::Cancelled);
        assert!(turn.terminal);
        assert_eq!(turn.draft_text, "");
        let invalid = transition_turn(&turn, &TurnEvent::Commit);
        assert_eq!(invalid.phase, TurnPhase::Cancelled);
        assert_eq!(invalid.invalid_transitions, 1);
    }

    #[test]
    fn invalid_phase_transition_is_counted() {
        let turn = start("t1");
        let turn = transition_turn(&turn, &TurnEvent::Commit);
        assert_eq!(turn.phase, TurnPhase::Preparing);
        assert_eq!(turn.invalid_transitions, 1);
    }

    #[test]
    fn happy_path_reaches_done() {
        let mut turn = start("t1");
        for phase in [
            TurnPhase::Generating,
            TurnPhase::Verifying,
            TurnPhase::Committing,
        ] {
            turn = transition_turn(&turn, &TurnEvent::Phase { phase });
        }
        turn = transition_turn(&turn, &TurnEvent::Commit);
        assert_eq!(turn.phase, TurnPhase::Done);
        assert!(turn.terminal);
        assert_eq!(turn.invalid_transitions, 0);
    }
}
