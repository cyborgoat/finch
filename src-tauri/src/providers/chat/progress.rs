//! Timeouts for interactive Chat only. Do not time a user's confirmation,
//! a whole multi-batch review, or the separate Notes pipeline.
use super::*;
use tokio::time::{timeout, Instant};

pub(super) const IDLE: Duration = Duration::from_secs(60);
pub(super) const REPEATING: &str =
    "The model kept repeating itself without answering. Retry or choose another model.";

impl Api {
    pub(super) async fn send_chat(
        &self,
        body: Value,
    ) -> Result<(tokio::sync::SemaphorePermit<'_>, LlmOutcome)> {
        timeout(IDLE, async {
            let permit = self.slots.acquire().await.map_err(err)?;
            let outcome = self.send_llm(body, None).await?;
            Ok((permit, outcome))
        })
        .await
        .map_err(|_| STALLED)?
    }
}

pub(super) struct Progress {
    pub deadline: Instant,
    reasoning: Vec<u8>,
    checked: usize,
}

impl Progress {
    pub fn new() -> Self {
        Self {
            deadline: Instant::now() + IDLE,
            reasoning: vec![],
            checked: 0,
        }
    }

    fn advance(&mut self) {
        self.deadline = Instant::now() + IDLE;
        self.reasoning.clear();
        self.checked = 0;
    }

    pub fn tool(&mut self, part: &Value) {
        let present = |field: &Value| field.as_str().is_some_and(|s| !s.trim().is_empty());
        if present(&part["partial_json"])
            || part["type"] == "tool_use"
            || part["tool_calls"].as_array().is_some_and(|calls| {
                calls.iter().any(|call| {
                    present(&call["function"]["name"]) || present(&call["function"]["arguments"])
                })
            })
        {
            self.advance();
        }
    }

    // An agent step must produce an answer or tool call. Continuous
    // reasoning alone cannot keep the recording locked indefinitely.
    pub fn observe(&mut self, delta: &ChatDelta, agent: bool) -> Result<()> {
        match delta {
            ChatDelta::Answer(s) if !s.trim().is_empty() => self.advance(),
            ChatDelta::Thinking(s) => {
                if !agent && !s.trim().is_empty() {
                    self.deadline = Instant::now() + IDLE;
                }
                self.thought(s.as_bytes())?;
            }
            _ => (),
        }
        Ok(())
    }

    fn thought(&mut self, bytes: &[u8]) -> Result<()> {
        // Require four identical consecutive blocks, at least 1 KiB in all.
        // Never apply this heuristic to answers, transcripts or tool arguments.
        const WINDOW: usize = 4096;
        self.reasoning
            .extend_from_slice(&bytes[bytes.len().saturating_sub(WINDOW)..]);
        self.checked += bytes.len();
        if self.checked < 128 {
            return Ok(());
        }
        self.checked = 0;
        let excess = self.reasoning.len().saturating_sub(WINDOW);
        self.reasoning.drain(..excess);
        let data = &self.reasoning;
        for width in 256..=data.len() / 4 {
            let tail = &data[data.len() - 4 * width..];
            if tail[width..] == tail[..3 * width] {
                return Err(REPEATING.into());
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn heartbeats_cannot_hide_a_stall_or_repeated_reasoning() {
        let mut p = Progress::new();
        let deadline = p.deadline;
        for event in [
            json!({}),
            json!({"type":"ping"}),
            json!({"tool_calls":[{}]}),
        ] {
            p.tool(&event);
        }
        p.observe(&ChatDelta::Answer(" ".into()), true).unwrap();
        p.observe(&ChatDelta::Thinking("working".into()), true)
            .unwrap();
        assert_eq!(p.deadline, deadline);
        p.observe(&ChatDelta::Answer("answer ".repeat(500)), true)
            .unwrap();
        p.tool(&json!({"partial_json":"new data"}));
        let delta = ChatDelta::Thinking("still thinking. ".repeat(16));
        for _ in 0..3 {
            p.observe(&delta, true).unwrap();
        }
        assert_eq!(p.observe(&delta, true).unwrap_err(), REPEATING);
    }

    #[test]
    fn inline_thinking_does_not_hide_a_stalled_agent() {
        let mut native = native::Native::default();
        let mut stream = ChatStream {
            progress: Some(Progress::new()),
            native: Some(&mut native),
            ..Default::default()
        };
        let before = stream.progress.as_ref().unwrap().deadline;
        for s in ["<thi", "nk>", "still thinking"] {
            stream.fields(&json!({"content":s}), &mut |_| {}).unwrap();
        }
        assert_eq!(stream.progress.as_ref().unwrap().deadline, before);
        let mut answer = String::new();
        stream
            .fields(&json!({"content":"</think>Done"}), &mut |d| {
                if let ChatDelta::Answer(s) = d {
                    answer += &s
                }
            })
            .unwrap();
        assert_eq!(answer, "Done");
    }
}
