use std::collections::{BTreeMap, VecDeque};

use crate::protocol::Lane;

#[derive(Clone, Debug, PartialEq)]
pub struct StreamMetric {
    pub turn_id: String,
    pub lane: Lane,
    pub first_token_ms: Option<f64>,
    pub total_ms: f64,
    pub cancel_ack_ms: Option<f64>,
    pub queue_wait_ms: f64,
    pub concurrent: bool,
    pub heap_mb: Option<f64>,
    pub dropped_tokens: u64,
}

#[derive(Debug)]
struct Active {
    started_at_ms: f64,
    first_token_at_ms: Option<f64>,
    queue_wait_ms: f64,
}

#[derive(Debug)]
pub struct StreamMetrics {
    recent: VecDeque<StreamMetric>,
    max_recent: usize,
    dropped_tokens: u64,
    in_flight: usize,
    active: BTreeMap<String, Active>,
}

impl StreamMetrics {
    pub fn new(max_recent: usize) -> Self {
        Self {
            recent: VecDeque::new(),
            max_recent: max_recent.max(1),
            dropped_tokens: 0,
            in_flight: 0,
            active: BTreeMap::new(),
        }
    }

    pub fn begin(&mut self, id: &str, queued_at_ms: f64, started_at_ms: f64) {
        self.in_flight += 1;
        self.active.insert(
            id.to_owned(),
            Active {
                started_at_ms,
                first_token_at_ms: None,
                queue_wait_ms: (started_at_ms - queued_at_ms).max(0.0),
            },
        );
    }

    pub fn mark_first_token(&mut self, id: &str, at_ms: f64) {
        if let Some(entry) = self.active.get_mut(id) {
            if entry.first_token_at_ms.is_none() {
                entry.first_token_at_ms = Some(at_ms);
            }
        }
    }

    pub fn record_dropped(&mut self, count: u64) {
        self.dropped_tokens = self.dropped_tokens.saturating_add(count);
    }

    pub fn finish(
        &mut self,
        id: &str,
        lane: Lane,
        now_ms: f64,
        cancel_ack_ms: Option<f64>,
        concurrent: Option<bool>,
        heap_mb: Option<f64>,
    ) -> StreamMetric {
        let entry = self.active.remove(id);
        if self.in_flight > 0 {
            self.in_flight -= 1;
        }
        let metric = StreamMetric {
            turn_id: id.to_owned(),
            lane,
            first_token_ms: entry.as_ref().and_then(|entry| {
                entry
                    .first_token_at_ms
                    .map(|at| (at - entry.started_at_ms).max(0.0))
            }),
            total_ms: entry
                .as_ref()
                .map(|entry| (now_ms - entry.started_at_ms).max(0.0))
                .unwrap_or(0.0),
            cancel_ack_ms,
            queue_wait_ms: entry.map(|entry| entry.queue_wait_ms).unwrap_or(0.0),
            concurrent: concurrent.unwrap_or(self.in_flight > 0),
            heap_mb,
            dropped_tokens: self.dropped_tokens,
        };
        self.recent.push_back(metric.clone());
        while self.recent.len() > self.max_recent {
            self.recent.pop_front();
        }
        metric
    }

    pub fn recent(&self) -> &VecDeque<StreamMetric> {
        &self.recent
    }

    pub fn dropped_tokens(&self) -> u64 {
        self.dropped_tokens
    }

    pub fn in_flight(&self) -> usize {
        self.in_flight
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_timing_and_keeps_recent_window() {
        let mut metrics = StreamMetrics::new(2);
        metrics.begin("a", 100.0, 125.0);
        metrics.mark_first_token("a", 175.0);
        let a = metrics.finish("a", Lane::Chat, 225.0, None, None, Some(12.5));
        assert_eq!(a.queue_wait_ms, 25.0);
        assert_eq!(a.first_token_ms, Some(50.0));
        assert_eq!(a.total_ms, 100.0);
        assert_eq!(a.heap_mb, Some(12.5));
        assert_eq!(metrics.in_flight(), 0);

        for (i, id) in ["b", "c"].iter().enumerate() {
            metrics.begin(id, 0.0, 10.0);
            metrics.finish(id, Lane::Stage, 20.0 + i as f64, None, None, None);
        }
        assert_eq!(metrics.recent().len(), 2);
        assert_eq!(metrics.recent().front().unwrap().turn_id, "b");
    }

    #[test]
    fn concurrent_flag_reflects_other_in_flight_work() {
        let mut metrics = StreamMetrics::new(4);
        metrics.begin("chat", 0.0, 0.0);
        metrics.begin("stage", 0.0, 1.0);
        let chat = metrics.finish("chat", Lane::Chat, 10.0, None, None, None);
        assert!(chat.concurrent);
        let stage = metrics.finish("stage", Lane::Stage, 20.0, None, None, None);
        assert!(!stage.concurrent);
    }

    #[test]
    fn cancel_latency_and_dropped_count_are_recorded() {
        let mut metrics = StreamMetrics::new(4);
        metrics.begin("x", 0.0, 0.0);
        metrics.record_dropped(2);
        let m = metrics.finish("x", Lane::Chat, 5.0, Some(174.0), Some(false), None);
        assert_eq!(m.cancel_ack_ms, Some(174.0));
        assert_eq!(m.dropped_tokens, 2);
        assert_eq!(m.first_token_ms, None);
    }
}
