//! Each pass runs independent batches. Only ordered, complete results are
//! handed to the next pass. Dropping this future cancels all its requests.
use super::*;
use futures_util::{stream::FuturesUnordered, StreamExt};
use std::sync::Mutex;
use tokio::{sync::SemaphorePermit, time::Instant};

pub(super) struct Dispatch {
    slots: Semaphore,
    capacity: usize,
    state: Mutex<Throttle>,
}

struct Throttle {
    limit: usize,
    until: Option<Instant>,
}

impl Dispatch {
    pub(super) fn new(limit: usize) -> Self {
        Self {
            slots: Semaphore::new(limit),
            capacity: limit,
            state: Mutex::new(Throttle { limit, until: None }),
        }
    }

    fn limit(&self) -> usize {
        self.state.lock().unwrap().limit
    }

    pub(super) fn pause(&self, headers: &reqwest::header::HeaderMap) -> Result<()> {
        let delay = retry_delay(
            headers
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|s| s.to_str().ok()),
        );
        if delay > std::time::Duration::from_secs(60) {
            return Err("HTTP 429 · Rate limit reached. Resume generation when the gateway allows requests again.".into());
        }
        let until = Instant::now()
            .checked_add(delay)
            .ok_or("HTTP 429 · Check rate limits or billing")?;
        let mut state = self.state.lock().unwrap();
        state.limit = (state.limit / 2).max(1);
        state.until = Some(state.until.map_or(until, |previous| previous.max(until)));
        Ok(())
    }

    pub(super) fn activity<'a>(&self, normal: &'a str) -> &'a str {
        if self.state.lock().unwrap().until.is_some() {
            "rate_limit"
        } else {
            normal
        }
    }

    // Require enough spare slots for the current limit, then keep just one.
    // This also counts in-flight requests admitted before a 429. Recheck
    // after waiting since another response may have throttled us again.
    pub(super) async fn acquire<'a>(
        &'a self,
        writer: &Writer<'_>,
        stage: &str,
    ) -> Result<(SemaphorePermit<'a>, SemaphorePermit<'static>)> {
        loop {
            let (limit, until) = {
                let state = self.state.lock().unwrap();
                (state.limit, state.until)
            };
            if let Some(deadline) = until {
                tokio::time::sleep_until(deadline).await;
                let resume = {
                    let mut state = self.state.lock().unwrap();
                    if state.until == Some(deadline) {
                        state.until = None;
                        true
                    } else {
                        false
                    }
                };
                if resume {
                    writer.track.activity(stage);
                }
                continue;
            }
            let mut available = self
                .slots
                .acquire_many((self.capacity - limit + 1) as u32)
                .await
                .map_err(err)?;
            let local = available.split(1).unwrap();
            drop(available);
            let waiting = writer.api.slots.available_permits() == 0;
            if waiting {
                writer.track.activity(self.activity("waiting_model"));
            }
            let global = writer.api.slots.acquire().await.map_err(err)?;
            if waiting {
                writer.track.activity(self.activity(stage));
            }
            if writer.track.cancel.is_cancelled() {
                return Err("Cancelled".into());
            }
            let state = self.state.lock().unwrap();
            if state.limit == limit && state.until.is_none() {
                return Ok((local, global));
            }
        }
    }
}

impl Writer<'_> {
    pub(super) async fn batches(
        &self,
        stage: &str,
        template: &str,
        inputs: &[String],
        merge_capacity: Option<usize>,
    ) -> Result<Vec<String>> {
        let total = inputs.len();
        let mut ordered = vec![String::new(); total];
        let mut queued = inputs.iter().enumerate();
        let mut active = FuturesUnordered::new();
        self.track.note(stage, 0, total);
        for done in 0..total {
            while active.len() < self.dispatch.limit() && !self.track.cancel.is_cancelled() {
                let Some((index, input)) = queued.next() else {
                    break;
                };
                active.push(async move {
                    let bound = merge_capacity.map(|cap| (context::tokens(input), cap));
                    if matches!(bound, Some((0..128, _))) {
                        return Ok((index, input.clone()));
                    }
                    let answer = self.step(stage, index, template, input).await?;
                    let text = match bound {
                        Some((tokens, cap)) => {
                            compact_findings(self.plan, &answer, (tokens / 2).min(cap / 3))
                        }
                        None => answer,
                    };
                    Ok::<_, String>((index, text))
                });
            }
            let result = tokio::select! {
                biased;
                _ = self.track.cancel.cancelled() => return Err("Cancelled".into()),
                item = active.next() => item.ok_or("Cancelled")?,
            };
            let (index, text) = result.map_err(|error| {
                let label = if stage == "extract" {
                    "Reviewing transcript"
                } else {
                    "Consolidating findings"
                };
                format!(
                    "{} · {label} · {done}/{total} complete · {error}",
                    self.api.config.model
                )
            })?;
            ordered[index] = text;
            self.track
                .note(self.dispatch.activity(stage), done + 1, total);
            if self.track.cancel.is_cancelled() {
                return Err("Cancelled".into());
            }
        }
        Ok(ordered)
    }
}

#[test]
fn reject_excessive_retry_after_without_blocking_the_queue() {
    let dispatch = Dispatch::new(2);
    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert(reqwest::header::RETRY_AFTER, "61".parse().unwrap());
    assert!(dispatch.pause(&headers).unwrap_err().contains("429"));
    assert_eq!(dispatch.activity("compose"), "compose");
    assert_eq!(dispatch.limit(), 2);
    headers.insert(reqwest::header::RETRY_AFTER, "60".parse().unwrap());
    dispatch.pause(&headers).unwrap();
    assert_eq!(dispatch.activity("compose"), "rate_limit");
    assert_eq!(dispatch.limit(), 1);
}
