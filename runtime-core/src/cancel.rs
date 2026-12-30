use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

/// Cooperative cancellation flag shared between the runtime and its engine loop.
///
/// Cancellation is checked between forward passes; a cancelled request must stop
/// performing work rather than only hiding its output.
#[derive(Debug, Default)]
pub struct CancelToken {
    cancelled: AtomicBool,
    requested_at: Mutex<Option<Instant>>,
}

impl CancelToken {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        if !self.cancelled.swap(true, Ordering::AcqRel) {
            if let Ok(mut slot) = self.requested_at.lock() {
                *slot = Some(Instant::now());
            }
        }
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Acquire)
    }

    /// Milliseconds since cancellation was requested, if it was requested.
    pub fn latency_ms(&self) -> Option<f64> {
        self.requested_at
            .lock()
            .ok()
            .and_then(|slot| slot.map(|at| at.elapsed().as_secs_f64() * 1000.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_is_sticky_and_records_request_time() {
        let token = CancelToken::new();
        assert!(!token.is_cancelled());
        assert_eq!(token.latency_ms(), None);

        token.cancel();
        assert!(token.is_cancelled());
        token.cancel();
        assert!(token.latency_ms().is_some());
    }
}
