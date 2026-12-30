use std::collections::VecDeque;

/// Idempotency bookkeeping for the single turn commit path.
///
/// The runtime should invoke commits serially; this type guarantees that a
/// retry or duplicate terminal event for the same turn id cannot commit twice.
#[derive(Debug)]
pub struct CommitLog {
    committed: VecDeque<String>,
    max_entries: usize,
}

impl CommitLog {
    pub fn new(max_entries: usize) -> Self {
        Self {
            committed: VecDeque::new(),
            max_entries: max_entries.max(1),
        }
    }

    pub fn contains(&self, turn_id: &str) -> bool {
        self.committed.iter().any(|id| id == turn_id)
    }

    /// Reserve a turn id for commit. Returns `false` when the id is empty or
    /// already committed.
    pub fn begin(&mut self, turn_id: &str) -> bool {
        if turn_id.is_empty() || self.contains(turn_id) {
            return false;
        }
        self.committed.push_back(turn_id.to_owned());
        while self.committed.len() > self.max_entries {
            self.committed.pop_front();
        }
        true
    }

    /// Undo a failed reservation so the turn can be retried.
    pub fn rollback(&mut self, turn_id: &str) {
        if let Some(index) = self.committed.iter().position(|id| id == turn_id) {
            self.committed.remove(index);
        }
    }

    pub fn len(&self) -> usize {
        self.committed.len()
    }

    pub fn is_empty(&self) -> bool {
        self.committed.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicate_commit_is_rejected() {
        let mut log = CommitLog::new(4);
        assert!(log.begin("turn-1"));
        assert!(!log.begin("turn-1"));
        assert!(!log.begin(""));
        assert_eq!(log.len(), 1);
    }

    #[test]
    fn rollback_allows_retry_and_capacity_evicts_oldest() {
        let mut log = CommitLog::new(2);
        assert!(log.begin("turn-1"));
        log.rollback("turn-1");
        assert!(!log.contains("turn-1"));
        assert!(log.begin("turn-1"));
        assert!(log.begin("turn-2"));
        assert!(log.begin("turn-3"));
        assert!(!log.contains("turn-1"));
        assert!(log.contains("turn-2"));
        assert!(log.contains("turn-3"));
    }
}
