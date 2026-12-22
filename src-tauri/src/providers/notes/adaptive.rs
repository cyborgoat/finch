//! Per-request budgeting and bounded recovery. A cached attempt replays the
//! same budget observation and split decision as the original request.
use super::*;
use serde::{Deserialize, Serialize};

const MAX_CALLS: usize = 5;
const MAX_DEPTH: usize = 3;
const MIN_INPUT: usize = 128;
const FRAMING: usize = 32;

#[derive(Serialize, Deserialize)]
enum Reply {
    Text(String),
    Context,
    Limited { empty: bool },
    Reasoning,
    Empty,
}

#[derive(Serialize, Deserialize)]
struct Attempt {
    reply: Reply,
    retried: bool,
    window: usize,
    scale: usize,
}

impl Writer<'_> {
    fn available(&self) -> usize {
        self.window
            .saturating_sub(SAFETY.max(self.window * 15 / 100) + FRAMING)
    }

    fn estimate(&self, prompt: &str) -> usize {
        (context::tokens(prompt) * self.scale).div_ceil(100)
    }

    pub(super) fn capacity(&self, template: &str) -> usize {
        let reserve = self.output.min(self.window / 2);
        (self.available().saturating_sub(reserve) * 100 / self.scale)
            .saturating_sub(context::tokens(template) + 8)
    }

    // A small visible response still needs room for hidden reasoning.
    fn ceiling(&self, input: usize, compact: bool) -> Option<usize> {
        let room = self.available().checked_sub(input)?;
        let (_, reserve) = context::budget(&self.api.config);
        let goal = if compact { 16384 } else { self.output };
        let max = context::output_limit(&self.api.config).unwrap_or(goal);
        let limit = room.min(goal).min(max);
        (limit > 0 && limit >= reserve.min(self.window / 4).max(1)).then_some(limit)
    }

    async fn send_note(&mut self, prompt: &str, limit: usize, stream: bool) -> Result<Reply> {
        let anthropic = self.api.config.protocol == "anthropic";
        let mut body = self.api.completion_payload(prompt, Some(limit))?;
        if stream {
            body["stream"] = true.into();
            let mut text = String::new();
            let mut reasoning = false;
            let result = self
                .api
                .chat_attempt(body, &mut |chunk| match chunk {
                    chat::ChatDelta::Answer(part) => text.push_str(&part),
                    chat::ChatDelta::Thinking(part) => reasoning |= !part.trim().is_empty(),
                    _ => {}
                })
                .await;
            return match result {
                Ok(true) => Ok(Reply::Text(text)),
                Ok(false) if reasoning => Ok(Reply::Reasoning),
                Ok(false) => Ok(Reply::Empty),
                Err(e) if e == chat::LIMIT => Ok(Reply::Limited {
                    empty: text.trim().is_empty(),
                }),
                Err(e) if e == chat::CONTEXT_ERROR => Ok(Reply::Context),
                Err(e) => Err(e),
            };
        }

        let _permit = self.api.slots.acquire().await.map_err(err)?;
        let res = self
            .api
            .request(self.api.llm_request(body))
            .await
            .map_err(network_error)?;
        let status = res.status().as_u16();
        if matches!(status, 400 | 413 | 422) {
            let detail = res.text().await.unwrap_or_default().to_ascii_lowercase();
            if status == 413 || chat::context_rejection(&detail) {
                return Ok(Reply::Context);
            }
            return Err(format!(
                "HTTP {status} · Check model ID, token parameters and gateway compatibility."
            ));
        }
        if status >= 500 {
            return Err(format!(
                "HTTP {status} · Provider unavailable. Check the gateway status and resume later."
            ));
        }
        let response = self.api.decode(res).await?;
        let usage = &response["usage"];
        if let Some(actual) = usage["prompt_tokens"]
            .as_u64()
            .or_else(|| usage["input_tokens"].as_u64())
        {
            let ratio = actual
                .saturating_mul(100)
                .div_ceil(context::tokens(prompt).max(1) as u64);
            self.scale = self.scale.max(ratio.min(400) as usize);
        }
        let text = reply_text(&response, anthropic);
        match chat::completion(&response, anthropic) {
            Err(e) if e == chat::CONTEXT_ERROR => return Ok(Reply::Context),
            Err(e) if e == chat::LIMIT => {
                return Ok(Reply::Limited {
                    empty: text.is_err(),
                })
            }
            Err(e) => {
                return Err(format!(
                    "{e} Check for a refusal, filter or incompatible response."
                ))
            }
            Ok(_) => {}
        }
        match text {
            Ok(text) => Ok(Reply::Text(text)),
            Err(e) if e == EMPTY_REPLY => {
                let message = &response["choices"][0]["message"];
                let reasoning = ["reasoning_content", "reasoning", "thinking"]
                    .iter()
                    .any(|field| message[*field].as_str().is_some_and(|s| !s.is_empty()))
                    || visible_text(&message["content"])
                        .trim_start()
                        .starts_with("<think>")
                    || response["content"]
                        .as_array()
                        .is_some_and(|blocks| blocks.iter().any(|b| b["type"] == "thinking"))
                    || usage["completion_tokens_details"]["reasoning_tokens"]
                        .as_u64()
                        .unwrap_or(0)
                        > 0;
                Ok(if reasoning {
                    Reply::Reasoning
                } else {
                    Reply::Empty
                })
            }
            Err(e) => Err(e),
        }
    }

    async fn attempt(
        &mut self,
        stage: &str,
        key: &str,
        prompt: &str,
        stream: bool,
        compact: bool,
        calls: &mut usize,
    ) -> Result<Reply> {
        if *calls >= MAX_CALLS {
            return Ok(Reply::Context);
        }
        *calls += 1;
        if let Some(saved) = self.run.read(key)? {
            let attempt: Attempt = serde_json::from_str(&saved).map_err(err)?;
            self.window = self.window.min(attempt.window);
            self.scale = self.scale.max(attempt.scale);
            self.retried |= attempt.retried;
            *calls += usize::from(attempt.retried);
            return Ok(attempt.reply);
        }
        let input = self.estimate(prompt);
        let Some(limit) = self.ceiling(input, compact) else {
            return Ok(Reply::Context);
        };
        let mut reply = self.send_note(prompt, limit, stream).await?;
        let retried =
            matches!(reply, Reply::Empty) && !stream && !self.retried && *calls < MAX_CALLS;
        if retried {
            self.retried = true;
            self.track.retry_note(false);
            *calls += 1;
            let Some(next) = self.ceiling(self.estimate(prompt), compact) else {
                return Ok(Reply::Context);
            };
            reply = self.send_note(prompt, next, true).await?;
        }
        match &mut reply {
            Reply::Text(text) if stage == "compose" => {
                *text = markdown::normalize(text, self.kind);
                parse_note(text, &self.api.config.model, self.language)?;
            }
            Reply::Text(text) => {
                *text = markdown::findings(text);
                if text.trim().is_empty() {
                    return Err(EMPTY_REPLY.into());
                }
            }
            Reply::Context => {
                // Shrink the total request (including output) even if discovery
                // overstates the gateway's window.
                self.window = self.window.min((input + limit + FRAMING) * 3 / 4);
            }
            Reply::Empty => {
                return Err(
                    "Empty response. Check the gateway's answer format and model availability."
                        .into(),
                )
            }
            _ => {}
        }
        let saved = Attempt {
            reply,
            retried,
            window: self.window,
            scale: self.scale,
        };
        self.run
            .save(key, &serde_json::to_string(&saved).map_err(err)?)?;
        Ok(saved.reply)
    }

    pub(super) async fn step(
        &mut self,
        stage: &str,
        index: usize,
        total: usize,
        template: &str,
        evidence: &str,
    ) -> Result<String> {
        self.track.note(stage, index, total);
        self.adapt(stage, index, template, evidence)
            .await
            .map_err(|error| {
                let label = match stage {
                    "extract" => "Reviewing transcript",
                    "merge" => "Consolidating findings",
                    _ => "Writing note",
                };
                format!(
                    "{} · {label} · {index}/{total} complete · {error}",
                    self.api.config.model
                )
            })
    }

    // One shared request allowance per original batch. Process children in
    // source order and fall back locally even for siblings left in the queue.
    async fn adapt(
        &mut self,
        stage: &str,
        index: usize,
        template: &str,
        evidence: &str,
    ) -> Result<String> {
        let root = template.replace(SOURCE, evidence);
        let hash = format!("{:02x?}", Sha256::digest(root.as_bytes()).as_slice());
        // Reuse matching successful steps saved by the previous planner.
        if let Some(text) = self.run.read(&format!("{stage}/{index}/{hash}"))? {
            return Ok(text);
        }
        let mut pending = vec![(evidence.to_owned(), 0, false)];
        let mut answers = Vec::new();
        let mut calls = 0;
        while let Some((input, depth, stream)) = pending.pop() {
            let tokens = context::tokens(&input);
            let compact = depth > 0;
            let mut prompt = template.replace(SOURCE, &input);
            if compact {
                let goal = (self.output / 4).clamp(1, if stage == "compose" { 192 } else { 96 });
                let language = language_rule(self.language);
                let instruction = if self.language == "zh" {
                    format!("精简模式。{language} 在 {goal} 个 token 以内完成。只保留要点、更正和承诺，遵循要求的格式。")
                } else {
                    format!("Compact mode. {language} Use at most {goal} tokens. Keep key facts, corrections and commitments in the requested format.")
                };
                prompt = format!("{instruction}\n{prompt}");
            }
            let key = format!(
                "adaptive/{stage}/{index}/{hash}/{calls}/{:02x?}",
                Sha256::digest(prompt.as_bytes()).as_slice()
            );
            let reply = self
                .attempt(stage, &key, &prompt, stream, compact, &mut calls)
                .await?;
            if let Reply::Text(text) = reply {
                if stage == "compose" {
                    return Ok(text);
                }
                answers.push(text);
                continue;
            }
            self.track.retry_note(true);
            let stream = matches!(reply, Reply::Reasoning | Reply::Limited { empty: true });
            let context = matches!(reply, Reply::Context);
            if calls < MAX_CALLS && depth < MAX_DEPTH {
                if stage == "extract" || (stage == "merge" && context) {
                    if tokens > MIN_INPUT {
                        let budget = (tokens / 2).min(self.capacity(template)).max(MIN_INPUT);
                        let parts = split_batch(&input, budget);
                        if parts.len() > 1 {
                            pending.extend(
                                parts
                                    .into_iter()
                                    .rev()
                                    .map(|part| (part, depth + 1, stream)),
                            );
                            continue;
                        }
                    }
                } else if !compact || tokens > MIN_INPUT {
                    let budget = (tokens / 2)
                        .clamp(MIN_INPUT, 512)
                        .min(self.capacity(template));
                    if budget >= 32 {
                        let shorter = compact_findings(&input, budget);
                        if !shorter.is_empty() && (!compact || context::tokens(&shorter) < tokens) {
                            self.reduced |= stage == "compose" && self.direct && shorter != input;
                            pending.push((shorter, depth + 1, stream));
                            continue;
                        }
                    }
                }
            }
            if stage == "compose" {
                self.condensed = true;
                return Ok(String::new());
            }
            self.reduced |= stage == "extract";
            let local = local_findings(&input, (tokens / 2).clamp(64, 240));
            answers.push(local);
        }
        Ok(selected_findings(answers, self.language))
    }
}

// Reattach speaker labels when an individual turn spans multiple requests.
fn split_batch(input: &str, budget: usize) -> Vec<String> {
    let mut parts = vec![];
    for line in input.lines() {
        let label = line
            .split_once(": ")
            .filter(|(s, _)| s.len() <= 64)
            .map_or("", |(s, _)| &line[..s.len() + 2]);
        let room = budget.saturating_sub(context::tokens(label) + 2).max(16);
        for part in review::split(&line[label.len()..], room) {
            parts.push(format!("{label}{part}"));
        }
    }
    review::batches(parts, budget)
}
