use super::{registry::Menu, *};
use crate::providers::context::tokens;
use std::{collections::HashMap, future::Future};
use tokio::task::JoinSet;

type Key = (&'static str, String);

fn key(tool: &AgentTool, args: &Value) -> Key {
    let mut normalized = args.clone();
    if normalized["page"] == 0 {
        normalized.as_object_mut().unwrap().remove("page");
    }
    if let Some(q) = normalized["query"].as_str() {
        normalized["query"] = q.trim().to_lowercase().into();
    }
    (tool.name, normalized.to_string())
}

/// One executor per immutable recording revision, source selection and turn.
/// The provider already has prior passages in the paired messages. Cache only
/// compact results for repeated reads, never resend those passages.
pub(in crate::providers::chat) struct Executor<'a, B, C> {
    ctx: ToolContext<'a>,
    build: Option<B>,
    confirm: Option<C>,
    library: Option<Arc<Library>>,
    cache: HashMap<Key, Value>,
    remaining: usize,
    searched: bool,
    phase: Phase,
    pub quote: bool,
}

impl<'a, B, C> Executor<'a, B, C>
where
    B: Future<Output = Result<Library>>,
    C: Future<Output = Result<bool>>,
{
    pub fn new(ctx: ToolContext<'a>, build: B, confirm: C, budget: usize) -> Self {
        Self {
            quote: ctx.required == Some("find_quotes"),
            ctx,
            build: Some(build),
            confirm: Some(confirm),
            library: None,
            cache: HashMap::new(),
            remaining: budget.min(8192),
            searched: false,
            phase: Phase::Start,
        }
    }

    pub fn phase(&self) -> Phase {
        self.phase
    }

    pub fn menu(&self, empty: bool) -> Menu {
        Menu::new(&self.ctx, self.phase, self.searched, empty)
    }

    async fn library(&mut self) -> Result<Arc<Library>> {
        if let Some(lib) = &self.library {
            return Ok(lib.clone());
        }
        let lib = Arc::new(self.build.take().ok_or(INVALID)?.await?);
        self.library = Some(lib.clone());
        Ok(lib)
    }

    pub async fn execute(
        &mut self,
        calls: &[Call],
        evidence: &mut Vec<Value>,
        mut activity: impl FnMut(&'static str),
    ) -> Result<ToolResult> {
        let menu = self.menu(evidence.len() == 1);
        let Some(tools) = menu.resolve(calls) else {
            if menu.required {
                return Ok(ToolResult::InvalidRequired);
            }
            if self.ctx.wants_spelling
                || (self.phase == Phase::Start
                    && self.ctx.can_correct
                    && calls.iter().any(|c| c.name == SPELLING))
            {
                return Ok(ToolResult::InvalidSpelling);
            }
            if self.phase == Phase::Conclude {
                return Err(super::super::INTERRUPTED.into());
            }
            // One scoped fallback for malformed provider calls. It uses the
            // same read policy and budget and can never escalate a review.
            if self.phase == Phase::Start && (!calls.is_empty() || menu.forced) {
                let fallback = Call {
                    id: String::new(),
                    name: "search_recording".into(),
                    args: json!({"query":self.ctx.question.chars().take(120).collect::<String>()}),
                };
                if let Some(tools) = menu.resolve(std::slice::from_ref(&fallback)) {
                    activity("search_recording");
                    self.reads(&tools, &[fallback], evidence).await?;
                    return Ok(ToolResult::Fallback);
                }
            }
            return Ok(ToolResult::Finish);
        };
        for tool in &tools {
            if !matches!(
                tool.policy,
                ToolPolicy::ConfirmReview | ToolPolicy::Spelling(_)
            ) {
                activity(tool.name);
            }
        }
        let args = &calls[0].args;
        match tools[0].policy {
            ToolPolicy::Read(..) | ToolPolicy::Recall(_) => {
                let results = self.reads(&tools, calls, evidence).await?;
                if menu.required {
                    for (tool, result) in tools.iter().zip(&results) {
                        let count = match tool.name {
                            "speaker_statistics" => &result["total_speakers"],
                            "count_occurrences" | "find_quotes" => &result["literal_count"],
                            _ => return Err(super::super::session::LOOKUP_FAILED.into()),
                        };
                        let has_evidence =
                            ["items", "already_read", "sources"].iter().any(|field| {
                                result[*field]
                                    .as_array()
                                    .is_some_and(|items| !items.is_empty())
                            });
                        if result.get("error").is_some()
                            || !count.is_u64()
                            || (tool.name != "count_occurrences" && count != 0 && !has_evidence)
                        {
                            return Err(super::super::session::LOOKUP_FAILED.into());
                        }
                    }
                }
                Ok(ToolResult::Results(results))
            }
            ToolPolicy::Proposal(run) => run(evidence, args).map(ToolResult::Answer),
            ToolPolicy::ConfirmReview => {
                if self.confirm.take().ok_or(INVALID)?.await? {
                    Ok(ToolResult::FullReview(self.library().await?))
                } else {
                    Ok(ToolResult::Finish)
                }
            }
            ToolPolicy::Spelling(parse) => {
                let Ok(task) = parse(&self.ctx, args) else {
                    return Ok(ToolResult::InvalidSpelling);
                };
                let lib = self.library().await?;
                Ok(ToolResult::Spelling(lib, task))
            }
        }
    }

    async fn reads(
        &mut self,
        tools: &[&AgentTool],
        calls: &[Call],
        evidence: &mut Vec<Value>,
    ) -> Result<Vec<Value>> {
        let mut jobs = JoinSet::new();
        let mut results = vec![None; tools.len()];
        let mut keys = Vec::with_capacity(tools.len());
        // Dropping this future aborts queued jobs and signals running scans.
        let mut guard = None;
        for (i, (tool, call)) in tools.iter().zip(calls).enumerate() {
            let k = key(tool, &call.args);
            let repeat = self.cache.contains_key(&k) || keys.contains(&k);
            keys.push(k);
            if repeat {
                continue;
            }
            match tool.policy {
                ToolPolicy::Recall(run) => results[i] = Some(Ok(run(self.ctx.history, &call.args))),
                ToolPolicy::Read(_, _, run) => {
                    let lib = self.library().await?;
                    guard.get_or_insert_with(|| lib.cancel.clone().drop_guard());
                    let args = call.args.clone();
                    jobs.spawn_blocking(move || (i, run(&lib, &args)));
                }
                _ => return Err(INVALID.into()),
            }
        }
        while let Some(job) = jobs.join_next().await {
            let (i, result) = job.map_err(super::super::err)?;
            results[i] = Some(result);
        }
        if let Some(guard) = guard {
            guard.disarm();
        }
        // Commit in call order so parallelism cannot change which evidence fits.
        let mut changed = false;
        let mut output = Vec::with_capacity(calls.len());
        for (i, (k, result)) in keys.into_iter().zip(results).enumerate() {
            let mut data = match result {
                None => {
                    output.push(self.cache[&k].clone());
                    continue;
                }
                Some(Err(_)) => {
                    let error = json!({"error":"Invalid arguments or ID outside selection."});
                    self.cache.insert(k, error.clone());
                    output.push(error);
                    continue;
                }
                Some(Ok(data)) => data,
            };
            let call = &calls[i];
            if let ToolPolicy::Read(_, kind, _) = tools[i].policy {
                self.quote |= kind == Evidence::Verbatim;
                self.searched |= kind != Evidence::NoteOrCatalog || call.args.get("id").is_some();
            }
            changed |= self.fit(&mut data, evidence);
            let mut cached = json!({"status":"Already read."});
            let ids: Vec<_> = data["items"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(source_id)
                .chain(
                    data["already_read"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(Value::as_str),
                )
                .collect();
            if !ids.is_empty() {
                cached["sources"] = json!(ids);
            }
            for field in ["next_page", "total_speakers", "scope", "truncated"] {
                if let Some(value) = data.get(field) {
                    cached[field] = value.clone();
                }
            }
            if let Some(count) = data["literal_count"].as_u64() {
                cached["literal_count"] = count.into();
                evidence.push(json!({"literal_count":count,"query":call.args["query"]}));
            }
            self.cache.insert(k, cached);
            output.push(data);
        }
        // One refinement only. A repeated or invalid batch ends retrieval
        // immediately, even if the model varies the query or tool name.
        self.phase = match self.phase {
            Phase::Start if changed && self.remaining > 0 => Phase::Refine,
            _ => Phase::Conclude,
        };
        evidence[0]["partial"] = true.into();
        Ok(output)
    }

    fn fit(&mut self, data: &mut Value, evidence: &mut Vec<Value>) -> bool {
        let mut already_read = Vec::new();
        let mut truncated = false;
        for field in ["items", "history"] {
            if let Some(items) = data[field].as_array_mut() {
                items.retain(|item| {
                    if field == "items" && evidence.contains(item) {
                        if let Some(id) = source_id(item) {
                            already_read.push(id.to_owned());
                        }
                        return false;
                    }
                    let cost = tokens(&item.to_string()) + 2;
                    if cost > self.remaining {
                        truncated = true;
                        return false;
                    }
                    self.remaining -= cost;
                    if field == "items" {
                        evidence.push(item.clone())
                    }
                    true
                });
            }
        }
        if let Some(groups) = data["matches"].as_array_mut() {
            for group in groups.iter_mut() {
                for key in ["literal", "similar"] {
                    if let Some(ids) = group[key].as_array_mut() {
                        ids.retain(|id| evidence.iter().any(|row| source_id(row) == id.as_str()));
                    }
                }
            }
            let cost = tokens(&json!(groups).to_string());
            if cost > self.remaining {
                data.as_object_mut().unwrap().remove("matches");
                truncated = true;
            } else {
                self.remaining -= cost;
            }
        }
        if truncated {
            data["truncated"] = true.into()
        }
        if !already_read.is_empty() {
            data["already_read"] = json!(already_read);
        }
        // A genuine miss permits a different search. Duplicate passages
        // alone do not justify another round.
        (!truncated && already_read.is_empty())
            || data.get("literal_count").is_some()
            || ["items", "history"]
                .iter()
                .any(|k| data[*k].as_array().is_some_and(|v| !v.is_empty()))
    }
}
