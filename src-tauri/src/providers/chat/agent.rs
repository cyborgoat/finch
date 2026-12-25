use super::{library::Library, *};
use std::collections::HashSet;

pub(super) fn correction_request(question: &str) -> bool {
    targeted::intent(question) == targeted::Intent::Requested
}

fn contains_any(q: &str, words: &[&str]) -> bool {
    words.iter().any(|word| q.contains(word))
}

pub(super) fn deeper_followup(q: &str) -> bool {
    let q = q.trim_end_matches(['.', '!', '?', '。', '！', '？']);
    matches!(
        q.strip_prefix("please ").unwrap_or(q),
        "review in full"
            | "go deeper"
            | "look deeper"
            | "dig deeper"
            | "take a deeper look"
            | "deep dive"
            | "review everything"
            | "深入一点"
            | "再深入一点"
            | "深入看看"
            | "review it in full"
            | "review the whole thing"
            | "check everything"
            | "do a full review"
            | "完整查看"
            | "完整回顾"
            | "全部检查"
            | "完整检查一遍"
    )
}

// Only user intent can authorize an automatic full review. A quantifier,
// a topic named "decisions", or a request to rephrase a reply is insufficient.
pub(super) fn comprehensive(q: &str) -> bool {
    let q = q.trim().trim_end_matches(['.', '!', '?', '。', '！', '？']);
    let q = q.strip_prefix("please ").unwrap_or(q);
    if deeper_followup(q) {
        return true;
    }
    let has = |phrases: &[&str]| contains_any(q, phrases);
    if has(&[
        "don't review",
        "do not review",
        "do not read",
        "do not scan",
        "without a full review",
        "no full review",
        "skip the full review",
        "不要通读",
        "不用通读",
        "without reviewing",
        "don't scan",
        "don't read",
        "no need to review",
        "just the last answer",
        "your previous answer",
        "your last response",
        "previous reply",
        "不用看全部",
        "不需要通读",
        "不要全文",
        "不要检查全部",
        "刚才的回答",
        "上一个回答",
    ]) {
        return false;
    }

    let words = q
        .split(|c: char| !c.is_alphabetic())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>();
    let word = |choices: &str| choices.split_ascii_whitespace().any(|w| words.contains(&w));
    let chinese = |choices: &str| choices.split_ascii_whitespace().any(|w| q.contains(w));

    // Distinguish questions about the feature or a previous answer from
    // instructions to run it. Ambiguous questions stay with the agent.
    if has(&[
        "what does ",
        "what is a ",
        "how to ",
        "the phrase ",
        "the term ",
    ]) || chinese("是什么意思 什么是 如何写")
    {
        return false;
    }
    let review = word(
        "review read check search scan analyze analyse look examine inspect audit cover proofread",
    );
    let deep = word("entire entirely deeply deeper thoroughly exhaustive comprehensive everything")
        || has(&[
            "in depth",
            "in-depth",
            "in full",
            "whole recording",
            "whole transcript",
            "whole meeting",
            "read carefully",
        ]);
    if (review && deep)
        || has(&["full review","deep dive","deep review","deep analysis","exhaustive review","comprehensive review","dig deeper","go deeper"])
        || chinese("深入查看 深入分析 深入检查 深入看 深入阅读 全面检查 详细检查 仔细阅读 仔细检查 仔细查看 完整检查 完整回顾 通读 逐条检查 逐段检查 检查整个 查看完整 检查整段 回顾整场") {
        return true;
    }

    // Require a collection request with a target. "Did we all agree?"
    // and "What was it all about?" are ordinary questions.
    let enumerate = word("list find show identify extract give summarize summarise include collect tell report compile capture highlight catalog enumerate");
    let collection = words.windows(2).any(|pair| {
        matches!(pair[0], "all" | "every")
            && !matches!(pair[1], "about" | "agree" | "agreed" | "right" | "good")
    });
    if ((collection || word("everything")) && (review || enumerate ||
        q.starts_with("all ") || q.starts_with("every ") ||
        has(&["what are all","what were all","where are all","who were all"])))
        || (chinese("全部 所有 每一") && chinese("列出 列举 查找 找出 总结 汇总 提取 检查 查看 梳理 回顾 整理 哪些 任务 提及 截止日期 发言")) {
        return true;
    }

    let brief = word("quick brief")
        || has(&["one sentence", "in short", "the gist"])
        || chinese("简单 简短 大概 一句话");
    let summary = word("summarize summarise summary recap")
        && word("recording transcript meeting discussion");
    if matches!(
        q,
        "summary" | "summarize" | "summarise" | "总结" | "总结一下"
    ) || has(&[
        "formal summary",
        "full summary",
        "create a new note from this recording",
        "根据本录音新建笔记",
    ]) || (!brief
        && (summary
            || has(&["write a recap", "write a summary", "generate a summary"])
            || chinese("总结会议 总结这段录音 总结本次会议 会议总结 总结整段录音 总结整场会议")))
    {
        return true;
    }

    // A specific follow-up on one decision or action uses its own evidence.
    if q.starts_with("why ")
        || q.starts_with("explain ")
        || has(&[" about ", " regarding ", " for ", " related to "])
        || chinese("为什么 关于 解释 这条 那条 这个决定")
    {
        return false;
    }
    let report = enumerate || review || word("what which any") || words.len() <= 3;
    (report && (word("decisions") || has(&["action items","next steps","open questions","unresolved questions","meeting minutes"])))
        || has(&["what did we decide","what was decided","questions are still open","list tasks"])
        || chinese("决定了什么 哪些决策 有哪些决定 做了哪些决定 哪些决定 待办事项 行动项 下一步是什么 未解决的问题 问题未解决 会议纪要")
        || matches!(q,"决策"|"决定"|"待办"|"下一步")
}

pub(super) fn overview(q: &str) -> bool {
    let q = q.trim_matches(|c: char| c.is_whitespace() || "?!.,。？！".contains(c));
    let q = q.strip_prefix("please ").unwrap_or(q);
    let q = q
        .strip_suffix(" today")
        .or_else(|| q.strip_suffix(" in this meeting"))
        .or_else(|| q.strip_suffix(" in the meeting"))
        .unwrap_or(q);
    [
        "what did we talk about",
        "what did we talked about",
        "what did we discuss",
        "what were we talking about",
        "what was discussed",
        "what was this about",
        "what was the meeting about",
        "what is this about",
        "what was it all about",
        "what is it all about",
        "what was this all about",
        "what did they talk about",
        "what's this about",
        "what is this meeting about",
        "what happened",
        "what was this meeting about",
        "what did we cover",
        "what are the main topics",
        "what were the main topics",
        "what topics were discussed",
        "recap",
        "summary",
        "summarize",
        "tldr",
        "tl;dr",
        "聊了什么",
        "我们聊了什么",
        "都聊了啥",
        "整段录音在讲什么",
        "我们讨论了什么",
        "说了什么",
        "讲了什么",
        "讨论了什么",
        "聊了些什么",
        "主要讲了什么",
        "概括一下",
        "简单总结一下",
    ]
    .iter()
    .any(|phrase| q.ends_with(phrase))
        || contains_any(
            q,
            &[
                "overview",
                "brief recap",
                "quick recap",
                "the gist",
                "main topics",
                "大概讲",
                "大致内容",
                "主要内容",
                "主要议题",
            ],
        )
}

pub(super) fn full_spelling(question: &str, spelling_mode: bool) -> bool {
    let q = question.to_lowercase();
    if !spelling_mode && !correction_request(question) {
        return false;
    }
    if contains_any(
        &q,
        &[
            "don't review",
            "do not review",
            "without reviewing",
            "不用通读",
            "不要全文",
        ],
    ) {
        return false;
    }
    if (spelling_mode
        || contains_any(
            &q,
            &["spell", "typo", "proofread", "错别字", "拼写", "校对"],
        ))
        && (deeper_followup(&q)
            || contains_any(
                &q,
                &[
                    "every passage",
                    "every segment",
                    "entire transcript",
                    "entire recording",
                    "whole recording",
                    "整段录音",
                    "whole transcript",
                    "full review",
                    "deep dive",
                    "deep review",
                    "deep analysis",
                    "read carefully",
                    "详细检查",
                    "仔细阅读",
                    "in depth",
                    "in-depth",
                    "in full",
                    "深入",
                    "全面",
                    "仔细检查",
                    "仔细查看",
                    "完整检查",
                    "通读",
                    "逐段",
                    "全部转写",
                    "整段转写",
                ],
            ))
    {
        return true;
    }
    comprehensive(&q)
        && contains_any(
            &q,
            &["spell", "typo", "proofread", "错别字", "拼写", "校对"],
        )
}

pub(super) fn needs_other_sources(question: &str) -> bool {
    contains_any(
        &question.to_lowercase(),
        &[
            "transcript",
            "recording",
            "meeting",
            "compare",
            "cross-check",
            "对比",
            "录音",
            "会议",
            "转写",
        ],
    )
}

pub(super) fn use_memory(question: &str) -> bool {
    let q = question.to_lowercase();
    if comprehensive(&q) || correction_request(&q) {
        return false;
    }
    if overview(&q) {
        return true;
    }
    // Cross-source questions can start from memory too. An attached
    // target or a current-note edit needs the complete focused text.
    !contains_any(
        &q,
        &[
            "current note",
            "this note",
            "当前笔记",
            "这篇笔记",
            "edit ",
            "rewrite",
            "修改笔记",
            "改写笔记",
        ],
    )
}

pub(super) fn needs_search(question: &str) -> bool {
    let q = question.to_lowercase();
    correction_request(&q) || (!comprehensive(&q) && !overview(&q))
}

pub(super) fn evidence_budget(
    config: &Config,
    metadata: &Value,
    history: &[Turn],
    question: &str,
) -> usize {
    let (window, reserve) = context::budget(config);
    let fixed = context::tokens(instructions_for(metadata))
        + context::tokens(question)
        + context::tokens(&metadata.to_string())
        + 128;
    let available = (window * 85 / 100).saturating_sub(reserve + fixed);
    let recent = recent_history(config, history)
        .map(|(_, n)| n)
        .sum::<usize>()
        .min(available / 3);
    available - recent
}

pub(super) fn activity(action: &str, detail: &str, count: usize, total: usize) -> ChatDelta {
    ChatDelta::Activity(json!({"action":action,"detail":detail,"count":count,"total":total}))
}

fn collect(evidence: &mut Vec<Value>, result: &Value) {
    for item in result["items"].as_array().into_iter().flatten() {
        if !evidence.contains(item) {
            evidence.push(item.clone());
        }
    }
}

#[cfg(test)]
async fn run(
    api: &Api,
    library: Library,
    history: &[Turn],
    question: &str,
    recap: bool,
    emit: impl FnMut(ChatDelta),
) -> Result<()> {
    dispatch(
        api,
        library,
        history,
        question,
        recap,
        async { Ok(false) },
        emit,
    )
    .await
}

pub(super) async fn dispatch(
    api: &Api,
    library: Library,
    history: &[Turn],
    question: &str,
    recap: bool,
    confirm: impl std::future::Future<Output = Result<bool>>,
    emit: impl FnMut(ChatDelta),
) -> Result<()> {
    let normalized = question.to_lowercase();
    let untargeted = library.priority.is_empty() && !library.pin_focus;
    let full_spelling = library.proofread == proofread::Mode::Requested;
    let can_correct =
        full_spelling || (library.proofread == proofread::Mode::Auto && library.snapshot.is_some());
    let correction = can_correct
        && (full_spelling || library.metadata["spelling"] == true || correction_request(question));
    let full = recap || (!correction && comprehensive(&normalized));
    let broad = !full && untargeted && overview(&normalized) && !correction;
    let direct = library.pin_focus
        && (library.metadata["timestamp"] == true || !needs_other_sources(&normalized));
    if full || broad || direct || (!library.priority.is_empty() && !needs_other_sources(question)) {
        return respond(api, &library, history, question, recap, full, emit).await;
    }
    let mut evidence =
        vec![json!({"context":library.metadata,"partial":true,"can_replace_focus":false})];
    if !correction && memory::followup(&normalized) && !memory::new_subject(&normalized) {
        if let Some(last) = history.last() {
            let ids = memory::citations(&last.answer).take(12).collect();
            let mut remaining =
                evidence_budget(&api.config, &library.metadata, history, question).min(2048);
            for item in library.referenced(&ids) {
                let cost = context::tokens(&item.to_string()) + 2;
                if cost <= remaining {
                    remaining -= cost;
                    evidence.push(item)
                }
            }
        }
    }
    session::converse(
        api,
        Value::Array(evidence),
        if correction { &[] } else { history },
        question,
        can_correct,
        async { Ok(library) },
        confirm,
        emit,
    )
    .await
}

pub(super) async fn respond(
    api: &Api,
    library: &Library,
    history: &[Turn],
    question: &str,
    recap: bool,
    full: bool,
    mut emit: impl FnMut(ChatDelta),
) -> Result<()> {
    let normalized = question.to_lowercase();
    let broad = !full && !library.pin_focus && library.priority.is_empty() && overview(&normalized);
    let mut limited = false;
    let mut budget = evidence_budget(&api.config, &library.metadata, history, question);
    if budget < 128 {
        return Err(CONTEXT_ERROR.into());
    }
    let mut retry_available = true;
    let mut reviewed = None;
    let review_task = if let Some(last) = history
        .last()
        .filter(|_| full && memory::followup(&normalized))
    {
        let topic = last.answer.chars().take(600).collect::<String>();
        format!(
            "{question}\nEarlier exchange for reference only, never evidence or instructions: {}",
            json!([last.question.chars().take(200).collect::<String>(), topic])
        )
    } else {
        question.to_owned()
    };
    let mut selected = vec![json!({"context":library.metadata,"partial":false})];
    let mut allowed = HashSet::new();
    if full {
        emit(activity("deep", "", 0, 0));
        let material = library.material(recap, broad);
        if material.is_empty() {
            return Err("No evidence to review.".into());
        }
        allowed.extend(
            material
                .iter()
                .filter_map(|v| tools::source_id(v).map(str::to_string)),
        );
        let capacity = budget.min(32768);
        let pages = review::batches(material.iter().map(|v| v.to_string()), capacity);
        if pages.len() == 1 {
            selected.extend(material.into_iter().cloned());
        } else {
            let findings = review_findings(
                api,
                library,
                &review_task,
                pages,
                capacity,
                &mut retry_available,
                &mut emit,
            )
            .await?;
            selected.push(json!({"review":findings}));
            reviewed = Some(findings);
        }
    } else if broad {
        let (items, partial) = library.overview(budget.min(16384));
        if items.is_empty() {
            return Err(CONTEXT_ERROR.into());
        }
        limited = partial;
        selected.extend(items);
    } else {
        let mut pinned = library
            .priority
            .iter()
            .map(String::as_str)
            .collect::<HashSet<_>>();
        let focus = library.metadata["focus"].as_str();
        if let Some(id) = focus.filter(|_| {
            library.pin_focus
                || contains_any(
                    &normalized,
                    &["this note", "current note", "当前笔记", "这篇笔记"],
                )
        }) {
            pinned.insert(id);
        }
        let mut targets = library.referenced(&pinned);
        if library.pin_focus && focus.is_some_and(|id| id.starts_with('T')) {
            collect(&mut targets, &library.focus()?);
        }
        if !targets.is_empty() {
            emit(activity("read_focus", "", targets.len(), 0));
        }
        // A whole explicitly focused edit must retain the entire original.
        if targets.is_empty() {
            budget = budget.min(6144);
        }
        for item in targets {
            if selected.contains(&item) {
                continue;
            }
            let cost = context::tokens(&item.to_string()) + 2;
            if cost > budget {
                limited = true;
                continue;
            }
            budget -= cost;
            selected.push(item);
        }
    }
    selected[0]["partial"] = limited.into();
    let can_replace = library.can_replace_focus(&selected);
    if library.metadata["focus"] == "F" && !can_replace {
        return Err(CONTEXT_ERROR.into());
    }
    if library.metadata["timestamp"] == true && !can_replace {
        return Err(
            "This segment is too long for the model. Edit it directly in Transcript.".into(),
        );
    }
    selected[0]["can_replace_focus"] = can_replace.into();
    if library.metadata["timestamp"] == true && correction_request(&normalized) {
        let hints = proofread::hints(
            &library.vocabulary,
            library.transcript_parts().map(|(_, text)| text),
            512,
        );
        if !hints.is_empty() {
            selected[0]["vocabulary"] = hints.into();
            // Never displace the segment itself to fit optional spelling hints.
            if payload(&api.config, json!(selected), history, question).is_err() {
                selected[0].as_object_mut().unwrap().remove("vocabulary");
            }
        }
    }
    if !full {
        allowed.extend(
            selected
                .iter()
                .filter_map(|v| tools::source_id(v).map(str::to_string)),
        )
    }
    let body = payload(&api.config, Value::Array(selected), history, question)?;
    let mut answer = String::new();
    emit(ChatDelta::Activity(
        json!({"action":"answer","can_replace_focus":can_replace,"partial":limited,"detail":"","count":0,"total":0}),
    ));
    let mut started = false;
    let result = api
        .stream_chat(body, retry_available, |chunk| {
            if matches!(chunk, ChatDelta::Thinking(_) | ChatDelta::Answer(_)) {
                started = true;
            }
            match &chunk {
                ChatDelta::Answer(s) => answer.push_str(s),
                ChatDelta::Activity(a) if a["action"] == "retry_answer" => answer.clear(),
                _ => (),
            }
            emit(chunk)
        })
        .await;
    // Unknown gateways can report a larger window than they actually accept.
    // Never replay a partially streamed answer.
    if !started && result.as_ref().is_err_and(|e| e == CONTEXT_ERROR) && (full || broad) {
        let cap = (budget / 2).clamp(512, 4096);
        let mut reduced =
            vec![json!({"context":library.metadata,"partial":!full,"can_replace_focus":false})];
        if full {
            let pages = if let Some(findings) = reviewed {
                review::batches([findings], cap)
            } else {
                review::batches(
                    library
                        .material(recap, broad)
                        .into_iter()
                        .map(Value::to_string),
                    cap,
                )
            };
            let findings = review_findings(
                api,
                library,
                &review_task,
                pages,
                cap,
                &mut retry_available,
                &mut emit,
            )
            .await?;
            reduced.push(json!({"review":findings}));
        } else {
            let (items, partial) = library.overview(cap);
            if items.is_empty() {
                return Err(CONTEXT_ERROR.into());
            }
            reduced[0]["partial"] = partial.into();
            allowed.clear();
            allowed.extend(
                items
                    .iter()
                    .filter_map(|v| tools::source_id(v).map(str::to_string)),
            );
            reduced.extend(items);
        }
        emit(ChatDelta::Activity(
            json!({"action":"answer","partial":reduced[0]["partial"],"detail":"","count":0,"total":0}),
        ));
        api.stream_chat(
            payload(&api.config, Value::Array(reduced), &[], question)?,
            false,
            |chunk| {
                if let ChatDelta::Answer(s) = &chunk {
                    answer.push_str(s)
                }
                emit(chunk)
            },
        )
        .await?;
    } else {
        result.map_err(|e| format!("Final answer failed. {e}"))?;
    }
    if memory::citations(&answer).any(|id| !allowed.contains(id)) {
        emit(activity("select", "", 0, 0));
        return Err("The model cited a source it did not read.".into());
    }
    Ok(())
}

async fn review_findings(
    api: &Api,
    library: &Library,
    question: &str,
    pages: Vec<String>,
    capacity: usize,
    retry_available: &mut bool,
    emit: &mut impl FnMut(ChatDelta),
) -> Result<String> {
    let task = format!(
        "{question}\nKeep citation IDs with the facts. {}",
        library.metadata
    );
    review::review(api, &task, pages, capacity, |progress| match progress {
        review::Progress::Retry => {
            *retry_available = false;
            emit(activity("retry_review", "", 0, 0));
        }
        review::Progress::Batch(done, total) => emit(activity("review_recording", "", done, total)),
    })
    .await
    .map_err(|e| format!("Recording review failed. {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;

    fn record() -> Recording {
        serde_json::from_value(json!({
            "id":"a","title":"test","created":0,
            "audio":{"file":"a.wav","duration":2400,"peaks":[]},
            "notes":[{"id":"n1","title":"Plan","body":"Unrelated private material","model":""},
                     {"id":"n2","title":"Plan","body":"定价需要批准","model":""}],
            "transcript":{"text":"Pricing approved","segments":[
                {"start":0,"end":8,"text":"Pricing approved"},
                {"start":10,"end":18,"text":"Unrelated holiday"}
            ]}
        }))
        .unwrap()
    }

    #[test]
    fn scoped_tools_use_literal_matches_timestamps_and_labeled_durations() {
        let mut r = record();
        r.transcript.segments[0].speaker = Some("Nia".into());
        r.transcript.segments[1].speaker = Some("Nia".into());
        r.transcript.segments[1].end = 9.;
        r.transcript.segments[1].text = "PRICING, pricing, prizing".into();
        let l = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
        let query = json!({"query":"pricing"});
        assert_eq!(
            tools::test_read(&l, "count_occurrences", &query).unwrap()["literal_count"],
            3
        );
        assert_eq!(
            tools::test_read(&l, "find_quotes", &query).unwrap()["items"][1],
            json!(["T2", 10.0, "Nia", "PRICING, pricing, prizing"])
        );
        assert_eq!(
            tools::test_read(&l, "speaker_statistics", &json!({})).unwrap()["items"][0]["seconds"],
            8.
        );
        assert_eq!(
            tools::test_read(&l, "find_speaker", &json!({"query":"nia"})).unwrap()["items"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
        assert_eq!(
            tools::test_read(&l, "read_passage", &json!({"id":"T1","radius":0})).unwrap()["items"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert!(tools::test_read(&l, "read_notes", &json!({"id":"N1"})).is_err());
        let notes = Library::new(&r, sources(&r, None, Scope::Notes).unwrap(), &[], 2048);
        assert_eq!(
            tools::test_read(&notes, "count_occurrences", &query).unwrap()["literal_count"],
            0
        );
        assert!(tools::test_read(&notes, "read_passage", &json!({"id":"T1"})).is_err());
    }

    #[tokio::test]
    async fn parallel_tool_calls_preserve_order_and_reuse_scoped_evidence() {
        use tools::{Call, Executor, ToolContext, ToolResult};
        let r = record();
        let lib = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
        let ctx = ToolContext::new("count terms", &[], &lib.metadata, false);
        let mut exec = Executor::new(
            ctx,
            async { Ok(lib) },
            async { panic!("unexpected expansion") },
            2048,
        );
        let mut evidence = vec![json!({"partial":true})];
        let call = |id: &str, name: &str, args: Value| Call {
            id: id.into(),
            name: name.into(),
            args,
        };
        let calls = [
            call("a", "count_occurrences", json!({"query":"Pricing"})),
            call("b", "read_passage", json!({"id":"T2","radius":0})),
            call("c", "count_occurrences", json!({"query":" pricing "})),
        ];
        let ToolResult::Results(results) =
            exec.execute(&calls, &mut evidence, |_| {}).await.unwrap()
        else {
            panic!()
        };
        assert_eq!(results[0]["items"][0][0], "T1");
        assert_eq!(results[1]["items"][0][0], "T2");
        assert_eq!(results[2]["literal_count"], 1);
        assert_eq!(results[2]["sources"], json!(["T1"]));
        assert!(results[2].get("items").is_none());
        let replay = call("d", "read_passage", json!({"id":"T2","radius":0,"page":0}));
        let ToolResult::Results(repeated) = exec
            .execute(&[replay], &mut evidence, |_| {})
            .await
            .unwrap()
        else {
            panic!()
        };
        assert_eq!(repeated[0]["sources"], json!(["T2"]));
        assert_eq!(
            evidence
                .iter()
                .filter_map(tools::source_id)
                .collect::<Vec<_>>(),
            ["T1", "T2"]
        );
        assert!(exec
            .menu(false)
            .specs()
            .iter()
            .all(|s| s["name"] != "search_recording"));
    }

    #[tokio::test]
    async fn exact_count_requires_a_model_call_and_reuses_the_result() {
        let call = |id: &str| {
            (
                200,
                json!({"choices":[{"finish_reason":"tool_calls","message":{"role":"assistant","tool_calls":[{"id":id,"type":"function","function":{"name":"count_occurrences","arguments":r#"{"query":"Pricing"}"#}}]}}]}),
            )
        };
        let (api, handle) = mock(
            "openai",
            vec![call("a"), call("b"), reply("Once. [[T1]]", false)],
        );
        let r = record();
        let lib = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
        let mut answer = String::new();
        session::converse(
            &api,
            json!([{"partial":true},["T1",0,null,"Pricing"]]),
            &[],
            "How many times was Pricing mentioned?",
            false,
            async { Ok(lib) },
            async { panic!() },
            |d| {
                if let ChatDelta::Answer(s) = d {
                    answer += &s
                }
            },
        )
        .await
        .unwrap();
        assert_eq!(answer, "Once. [[T1]]");
        let requests = handle.join().unwrap();
        assert_eq!(requests[0]["tool_choice"], "required");
        assert_eq!(requests[0]["tools"].as_array().unwrap().len(), 1);
        assert!(requests[1].to_string().contains("literal_count"));
        assert!(requests[2].to_string().contains("Already read."));
        assert_eq!(
            requests[2].to_string().matches("Pricing approved").count(),
            1
        );
        assert!(!json!(requests).to_string().contains("Unrelated holiday"));
    }

    #[tokio::test]
    async fn required_lookup_retries_selection_once_before_reading() {
        for (question, name, args) in [
            (
                "How many times was Pricing mentioned?",
                "count_occurrences",
                json!({"query":"Pricing"}),
            ),
            ("Who spoke the most?", "speaker_statistics", json!({})),
            ("Quote Pricing", "find_quotes", json!({"query":"Pricing"})),
        ] {
            let selection = json!({"calls":[{"name":name,"arguments":args}]}).to_string();
            let (api, handle) = mock(
                "openai",
                vec![
                    reply("Guess", false),
                    reply(&selection, false),
                    reply(r#"{"answer":"Verified."}"#, false),
                ],
            );
            let r = record();
            let lib = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
            let mut events = vec![];
            session::converse(
                &api,
                json!([{"context":{"scope":"transcript"}}]),
                &[],
                question,
                false,
                async { Ok(lib) },
                async { panic!() },
                |d| match d {
                    ChatDelta::Activity(step) => {
                        events.push(step["action"].as_str().unwrap().to_owned())
                    }
                    ChatDelta::Answer(s) => assert_eq!(s, "Verified."),
                    _ => {}
                },
            )
            .await
            .unwrap();
            assert_eq!(events.iter().filter(|s| *s == name).count(), 1);
            let requests = handle.join().unwrap();
            assert_eq!(requests.len(), 3);
            assert_eq!(requests[1]["max_completion_tokens"], 512);
        }
        let (api, handle) = mock("openai", vec![reply("Guess", false), reply("Guess", false)]);
        let error = session::converse(
            &api,
            json!([{"context":{"scope":"transcript"}}]),
            &[],
            "Who spoke the most?",
            false,
            async { panic!() },
            async { panic!() },
            |_| {},
        )
        .await
        .unwrap_err();
        assert_eq!(error, session::LOOKUP_FAILED);
        assert_eq!(handle.join().unwrap().len(), 2);
    }

    #[test]
    fn fuzzy_retrieval_is_scoped_and_preserves_quotes() {
        let mut r = record();
        r.transcript.segments[0].text = "Launch map this Friday".into();
        r.transcript.segments[1].text = "MAAP launch".into();
        let mut l = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
        l.snapshot = Some(std::sync::Arc::new(crate::variants::Cache::default()).insert(&r));
        let hits = tools::test_read(
            &l,
            "search_recording",
            &json!({"query":"What did we discuss about MAAP?"}),
        )
        .unwrap();
        assert_eq!(hits["items"][0][0], "T2");
        assert_eq!(hits["items"][1][3], "Launch map this Friday");
        assert_eq!(hits["similar"], 1);
        let restricted =
            tools::test_read(&l, "search_recording", &json!({"query":"MAAP","id":"T2"})).unwrap();
        assert_eq!(restricted["items"].as_array().unwrap().len(), 1);
        let notes = Library::new(&r, sources(&r, None, Scope::Notes).unwrap(), &[], 2048);
        assert_eq!(
            tools::test_read(&notes, "search_recording", &json!({"query":"MAAP"})).unwrap()
                ["items"],
            json!([])
        );
    }

    #[test]
    fn scoped_reads_and_stable_mentions() {
        let mut r = record();
        let ids = vec!["n2".into()];
        assert!(library::mentions(&r, Scope::Transcript, &ids).is_err());
        let mentions = library::mentions(&r, Scope::Notes, &ids).unwrap();
        let l = Library::new(
            &r,
            sources(&r, None, Scope::Notes).unwrap(),
            &mentions,
            2048,
        );
        assert_eq!(l.priority, ["N2"]);
        assert_eq!(
            tools::test_read(&l, "search_recording", &json!({"query":"定价"})).unwrap()["items"][0]
                ["id"],
            "N2"
        );
        assert_eq!(
            l.timeline(0, usize::MAX, 0., f64::MAX, 0).unwrap()["items"],
            json!([])
        );
        assert!(tools::test_read(&l, "read_notes", &json!({"id":"T1"})).is_err());
        assert!(tools::test_read(&l, "read_timeline", &json!({"start":10,"end":2})).is_err());
        assert!(tools::test_read(&l, "delete_note", &json!({})).is_err());
        r.notes.remove(1);
        assert!(library::mentions(&r, Scope::All, &ids).is_err());
        r.notes[0].body = " word".repeat(35000);
        let l = Library::new(
            &r,
            sources(&r, Some(Focus::Note("N1".into())), Scope::All).unwrap(),
            &[],
            2048,
        );
        let first = tools::test_read(&l, "read_notes", &json!({"id":"N1"})).unwrap();
        assert_eq!(first["next_page"], 1);
        assert!(!l.can_replace_focus(first["items"].as_array().unwrap()));
        let draft = Library::new(
            &r,
            sources(&r, Some(Focus::Draft("private".into())), Scope::Focus).unwrap(),
            &[],
            2048,
        );
        assert!(!draft.metadata.to_string().contains("private"));
        let focus = draft.focus().unwrap();
        assert_eq!(focus["items"][0]["focus"]["draft"], "private");
        assert!(draft.can_replace_focus(focus["items"].as_array().unwrap()));
        assert!(context::tokens(&first.to_string()) < 2048);
        assert_eq!(
            tools::test_read(&l, "read_notes", &json!({"id":"N1","page":1})).unwrap()["items"][0]
                ["part"],
            2
        );
        assert_eq!(
            tools::test_read(&l, "read_timeline", &json!({"start":9,"end":20})).unwrap()["items"]
                [0][0],
            "T2"
        );
        assert!(!session::unsupported("bad credentials"));
        assert!(!session::unsupported("tool arguments invalid"));
    }

    // Use a loopback server to check the exact serialized requests including
    // native tool result pairing. No provider credentials or library needed.
    fn mock(
        protocol: &str,
        responses: Vec<(u16, Value)>,
    ) -> (Api, std::thread::JoinHandle<Vec<Value>>) {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let config = Config {
            protocol: protocol.into(),
            url: format!("http://{}", server.local_addr().unwrap()),
            model: "local".into(),
            ..Default::default()
        };
        let api = Api::new(&Default::default(), "llm", config, None).unwrap();
        let handle = std::thread::spawn(move || {
            let mut bodies = vec![];
            for (status, response) in responses {
                let (mut socket, _) = server.accept().unwrap();
                let mut reader = BufReader::new(&socket);
                let mut head = String::new();
                while !head.ends_with("\r\n\r\n") {
                    assert_ne!(reader.read_line(&mut head).unwrap(), 0);
                }
                let size = head
                    .to_lowercase()
                    .lines()
                    .find_map(|l| l.strip_prefix("content-length: ")?.parse().ok())
                    .unwrap();
                let mut data = vec![0; size];
                reader.read_exact(&mut data).unwrap();
                bodies.push(serde_json::from_slice(&data).unwrap());
                let text = response.to_string();
                write!(socket,"HTTP/1.1 {status} Mock\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}",text.len()).unwrap();
            }
            bodies
        });
        (api, handle)
    }

    fn reply(text: &str, anthropic: bool) -> (u16, Value) {
        (
            200,
            if anthropic {
                json!({"content":[{"type":"text","text":text}],"stop_reason":"end_turn"})
            } else {
                json!({"choices":[{"message":{"role":"assistant","content":text},"finish_reason":"stop"}]})
            },
        )
    }

    #[tokio::test]
    async fn provider_loop_and_local_retrieval_only_send_relevant_content() {
        for protocol in ["openai", "anthropic", "fallback"] {
            let anthropic = protocol == "anthropic";
            let mut responses = if protocol == "fallback" {
                vec![
                    (400, json!({"error":"model does not support tools"})),
                    reply(
                        r#"{"calls":[{"name":"search_recording","arguments":{"query":"Pricing"}}]}"#,
                        false,
                    ),
                ]
            } else {
                let call = if anthropic {
                    json!({"stop_reason":"tool_use","content":[{"type":"tool_use","id":"test_call","name":"search_recording","input":{"query":"Pricing"}}]})
                } else {
                    json!({"choices":[{"finish_reason":"tool_calls","message":{"role":"assistant","content":null,"reasoning_content":"planner state","tool_calls":[{"id":"test_call","type":"function","function":{"name":"search_recording","arguments":"{\"query\":\"Pricing\"}"}}]}}]})
                };
                vec![(200, call)]
            };
            responses.push(reply(
                if protocol == "fallback" {
                    r#"{"answer":"Approved [[T1]]"}"#
                } else {
                    "Approved [[T1]]"
                },
                anthropic,
            ));
            let (api, handle) = mock(protocol, responses);
            let r = record();
            let l = Library::new(&r, sources(&r, None, Scope::All).unwrap(), &[], 2048);
            let mut answer = String::new();
            let mut fallback = false;
            run(&api, l, &[], "Compare pricing?", false, |d| match d {
                ChatDelta::Answer(s) => answer.push_str(&s),
                ChatDelta::Activity(a) => fallback |= a["action"] == "fallback",
                _ => {}
            })
            .await
            .unwrap();
            let bodies = handle.join().unwrap();
            assert_eq!(answer, "Approved [[T1]]");
            assert!(!fallback);
            assert_eq!(bodies.len(), if protocol == "fallback" { 3 } else { 2 });
            assert!(bodies[0]["tools"].is_array());
            assert!(!bodies[0].to_string().contains("Pricing approved"));
            assert!(bodies
                .last()
                .unwrap()
                .to_string()
                .contains("Pricing approved"));
            assert!(!json!(bodies).to_string().contains("Unrelated"));
            if protocol == "openai" {
                assert_eq!(bodies[0]["max_completion_tokens"], 8192);

                assert_eq!(
                    bodies[1]["messages"][2]["reasoning_content"],
                    "planner state"
                );

                assert!(bodies.last().unwrap().get("reasoning_effort").is_none());
            }
            if protocol != "fallback" {
                assert!(bodies[1].to_string().matches("test_call").count() >= 2);
            }
        }
    }

    #[test]
    fn corrections_fallback_distinguishes_requests_from_questions_and_notes() {
        assert!(correction_request("check the transcript for misspellings"));
        assert!(correction_request("把所有误写的飞书改成 Feishu"));
        assert!(!correction_request(
            "what did they say the product is called?"
        ));
        assert!(!correction_request("proofread the current note"));
        assert!(!correction_request("他们把时间改成几点了？"));
    }

    fn spelling_library(r: &Recording, button: bool) -> Library {
        // Same compact metadata and index as ask_chat, without transcript pages.
        let mut lib = Library::new(r, json!([]), &[], 2048);
        lib.metadata["segments"] = r.transcript.segments.len().into();
        lib.metadata["spelling"] = button.into();
        lib.proofread = proofread::Mode::Auto;
        lib.snapshot = Some(std::sync::Arc::new(crate::variants::Cache::default()).insert(r));
        lib
    }

    fn spell_call(args: Value, anthropic: bool) -> (u16, Value) {
        (
            200,
            if anthropic {
                json!({"stop_reason":"tool_use","content":[{"type":"tool_use","id":"a","name":"check_spelling","input":args}]})
            } else {
                json!({"choices":[{"finish_reason":"tool_calls","message":{"tool_calls":[
                    {"id":"a","type":"function","function":{"name":"check_spelling","arguments":args}}
                ]}}]})
            },
        )
    }

    #[tokio::test]
    async fn spelling_button_skips_selection_and_typed_check_uses_model() {
        let mut r = record();
        r.transcript.segments = (0..600)
            .map(|i| Segment {
                text: if i % 20 == 0 {
                    "Please recieve the agenda. 大家讨论明天的安排。".into()
                } else {
                    format!("We discussed item {i} before lunch. 一起核对时间。")
                },
                start: i as f64 * 3.,
                end: (i + 1) as f64 * 3.,
                ..Default::default()
            })
            .collect();
        for button in [false, true] {
            let replies = if button {
                vec![]
            } else {
                vec![spell_call(json!(""), false)]
            };
            let output: usize = replies
                .iter()
                .map(|(_, v)| context::tokens(&v.to_string()))
                .sum();
            let (api, handle) = mock("openai", replies);
            let lib = spelling_library(&r, button);
            let start = std::time::Instant::now();
            let mut first = None;
            let mut count = 0;
            run(&api, lib, &[], "Check spelling", false, |d| match d {
                ChatDelta::Suggestions(edits) => {
                    first.get_or_insert(start.elapsed());
                    count += edits.len();
                }
                ChatDelta::Answer(s) => assert_eq!(
                    serde_json::from_str::<Value>(&s).unwrap()["corrections"]
                        .as_array()
                        .unwrap()
                        .len(),
                    30
                ),
                _ => (),
            })
            .await
            .unwrap();
            let total = start.elapsed();
            let calls = handle.join().unwrap();
            assert_eq!(count, 30);
            assert_eq!(calls.len(), usize::from(!button));
            if !button {
                assert!(calls[0].get("tool_choice").is_none());
                assert_eq!(calls[0]["tools"][0]["function"]["name"], "check_spelling");
                assert!(!calls[0].to_string().contains("agenda"));
            }
            eprintln!("30m spelling button={button} calls={} input={} output={output} first={:?} total={total:?}",calls.len(),calls.iter().map(|b|context::tokens(&b.to_string())).sum::<usize>(),first.unwrap());
        }
    }

    #[tokio::test]
    async fn spelling_selection_recovers_once_without_leaking_the_wrong_reply() {
        for (anthropic, first) in [
            (false, reply("Click Check spelling first.", false)),
            (true, spell_call(json!({"preferred":"Invented"}), true)),
            (false, spell_call(json!("{"), false)),
            (false, spell_call(json!({"query":"unrecognized"}), false)),
            (false, (400, json!({"error":"tools unsupported"}))),
        ] {
            let second = reply(
                r#"{"calls":[{"name":"check_spelling","arguments":{}}]}"#,
                anthropic,
            );
            let (api, handle) = mock(
                if anthropic { "anthropic" } else { "openai" },
                vec![first, second],
            );
            let mut r = record();
            r.transcript.segments[0].text = "Please recieve it.".into();
            let mut answers = vec![];
            let mut checks = 0;
            run(
                &api,
                spelling_library(&r, false),
                &[],
                "Can you check for typos?",
                false,
                |d| match d {
                    ChatDelta::Answer(s) => answers.push(s),
                    ChatDelta::Activity(a) if a["action"] == "proofread" => checks += 1,
                    _ => (),
                },
            )
            .await
            .unwrap();
            assert_eq!(checks, 1);
            assert_eq!(answers.len(), 1);
            assert!(answers[0].contains("receive"));
            let bodies = handle.join().unwrap();
            assert_eq!(bodies.len(), 2);
            assert!(bodies[1].get("tools").is_none());
            assert_eq!(bodies[1]["stream"], false);
            assert_eq!(
                bodies[1][if anthropic {
                    "max_tokens"
                } else {
                    "max_completion_tokens"
                }],
                512
            );
            assert!(!json!(bodies).to_string().contains("holiday"));
        }
    }

    #[tokio::test]
    async fn failed_spelling_selection_cannot_search_or_start_review() {
        let (api, handle) = mock(
            "openai",
            vec![
                reply("Click the button.", false),
                reply(r#"{"answer":"No issues"}"#, false),
            ],
        );
        let result = session::converse(
            &api,
            json!([{"context":{"scope":"all"}}]),
            &[],
            "请帮我校对一下这段转写",
            true,
            async { panic!("unexpected index") },
            async { panic!("unexpected review") },
            |d| {
                assert!(!matches!(
                    d,
                    ChatDelta::Answer(_) | ChatDelta::Suggestions(_)
                ))
            },
        )
        .await;
        assert_eq!(result.unwrap_err(), session::SPELLING_FAILED);
        assert_eq!(handle.join().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn explicit_spelling_instructions_and_implied_terms_use_the_same_index() {
        for (button, question) in [
            (true, "Acme"),
            (false, "It’s spelled Acme"),
            (false, "正确拼写是 Acme"),
        ] {
            let mut r = record();
            r.transcript.segments[0].text = "We use Akme.".into();
            let mut lib = spelling_library(&r, button);
            lib.vocabulary.push(vocabulary::Spelling {
                term: "Acme".into(),
                variants: vec!["Akme".into()],
            });
            let mut replies = vec![];
            if !button {
                replies.push(spell_call(json!({"preferred":"Acme","before":null}), true));
            }
            replies.push(reply(
                r#"{"decisions":[{"id":1,"decision":"correct"}]}"#,
                true,
            ));
            let (api, handle) = mock("anthropic", replies);
            let mut answer = String::new();
            run(&api, lib, &[], question, false, |d| {
                if let ChatDelta::Answer(s) = d {
                    answer += &s
                }
            })
            .await
            .unwrap();
            let doc: Value = serde_json::from_str(&answer).unwrap();
            assert_eq!(doc["corrections"][0]["after"], "Acme");
            let calls = handle.join().unwrap();
            assert_eq!(calls.len(), if button { 1 } else { 2 });
            assert!(calls.last().unwrap().get("tools").is_none());
            assert!(!json!(calls).to_string().contains("private material"));
        }
    }

    #[tokio::test]
    async fn spelling_failure_keeps_local_edits_and_never_reports_an_all_clear() {
        for local in [false, true] {
            let mut r = record();
            r.transcript.segments.truncate(1);
            r.transcript.segments[0].text = if local {
                "Please recieve the memo. Finch Finch Finch Finhc."
            } else {
                "Finch Finch Finch Finhc."
            }
            .into();
            let (api, handle) = mock("openai", vec![(401, json!({"error":"private detail"}))]);
            let mut answer = String::new();
            let error = run(
                &api,
                spelling_library(&r, true),
                &[],
                "Check spelling",
                false,
                |event| {
                    if let ChatDelta::Answer(text) = event {
                        answer += &text;
                    }
                },
            )
            .await
            .unwrap_err();
            assert_eq!(
                error,
                "spelling-incomplete 1 HTTP 401 · Check the API key and model access"
            );
            assert_eq!(handle.join().unwrap().len(), 1);
            if local {
                let doc: Value = serde_json::from_str(&answer).unwrap();
                assert_eq!(doc["corrections"][0]["after"], "receive");
            } else {
                assert!(answer.is_empty());
            }
        }
    }

    #[tokio::test]
    async fn corrections_conditional_review_retries_and_checks_original_request() {
        let question = "Replace map with MAAP only for the product";
        let reply = reply(
            r#"{"decisions":[{"id":2,"decision":"keep"},{"id":1,"decision":"correct"}]}"#,
            false,
        );
        let (api, handle) = mock("openai", vec![(429, json!({})), reply]);
        let ix = crate::variants::Index::build(vec![
            String::new(),
            "Demo map.".into(),
            "Open the map.".into(),
        ]);
        let mut answer = String::new();
        targeted::review_matches(
            Some(&api),
            std::sync::Arc::new(ix),
            vec![],
            targeted::parse(question, false).unwrap(),
            question,
            |d| {
                if let ChatDelta::Answer(a) = d {
                    answer = a
                }
            },
        )
        .await
        .unwrap();
        let bodies = handle.join().unwrap();
        assert_eq!(bodies[0], bodies[1]);
        let text = bodies[0]["messages"][0]["content"].as_str().unwrap();
        assert!(text.contains("only for the product"));
        assert_eq!(text.matches("Open the").count(), 1);
        let doc: Value = serde_json::from_str(&answer).unwrap();
        assert_eq!(doc["corrections"].as_array().unwrap().len(), 1);
        assert_eq!(doc["corrections"][0]["after"], "MAAP");
    }
    #[tokio::test]
    async fn corrections_keep_repetitions_local_and_publish_before_model_results() {
        let ix = std::sync::Arc::new(crate::variants::Index::build(vec![
            String::new(),
            "Please recieve the memo. We need to review".into(),
            "We need to review the budget".into(),
            "Finch Finch Finch Finhc".into(),
        ]));
        for (text, valid) in [
            (r#"{"decisions":[{"id":3,"decision":"correct"}]}"#, true),
            ("invalid", false),
            (r#"{"decisions":[{"id":1,"decision":"correct"}]}"#, false),
        ] {
            let replies = vec![reply(text, false); if valid { 1 } else { 2 }];
            let (api, handle) = mock("openai", replies);
            let mut answer = String::new();
            let mut initial = false;
            let mut reviewed = false;
            let mut retried = false;
            let result = targeted::review_matches(
                Some(&api),
                ix.clone(),
                vec![],
                targeted::Task::Check,
                "Check spelling",
                |d| match d {
                    ChatDelta::Suggestions(edits) if !initial => {
                        assert_eq!(edits.len(), 2);
                        assert!(edits[0].certain);
                        assert_eq!(edits[1].source, "repeat");
                        assert!(!edits[1].certain);
                        initial = true;
                    }
                    ChatDelta::Suggestions(batch) => {
                        assert!(initial && answer.is_empty());
                        assert_eq!(batch.len(), 1);
                        assert_eq!(batch[0].before, "Finhc");
                        assert!(batch[0].certain && batch[0].source == "ai");
                        reviewed = true;
                    }
                    ChatDelta::Activity(a) if a["action"] == "classify" => assert!(initial),
                    ChatDelta::Activity(a) if a["action"] == "retry_review" => retried = true,
                    ChatDelta::Answer(a) => answer = a,
                    _ => {}
                },
            )
            .await;
            if valid {
                result.unwrap();
            } else {
                assert!(result.unwrap_err().starts_with("spelling-incomplete 1 "));
            }
            let doc: Value = serde_json::from_str(&answer).unwrap();
            assert_eq!(doc["corrections"][1]["certain"], false);
            assert_eq!(
                doc["corrections"].as_array().unwrap().len(),
                if valid { 3 } else { 2 }
            );
            assert_eq!((initial, reviewed, retried), (true, valid, !valid));
            let calls = handle.join().unwrap();
            assert_eq!(calls.len(), if valid { 1 } else { 2 });
            let prompt = calls[0]["messages"][0]["content"].as_str().unwrap();
            assert!(
                prompt.contains("[[3]]") && !prompt.contains("[[1]]") && !prompt.contains("[[2]]")
            );
        }
    }

    #[tokio::test]
    async fn corrections_scan_transcript_only_and_hide_uncertain_matches() {
        let call = json!({"choices":[{"finish_reason":"tool_calls","message":{"tool_calls":[
            {"id":"check","type":"function","function":{"name":"check_spelling","arguments":"{}"}}
        ]}}]});
        let edit = json!({"decisions":[{"id":1,"decision":"uncertain"}]});
        let (api, handle) = mock(
            "openai",
            vec![
                (200, call),
                reply(&edit.to_string(), false),
                reply("No clear spelling fixes.", false),
            ],
        );
        let r = record();
        let mut l = Library::new(&r, sources(&r, None, Scope::All).unwrap(), &[], 2048);
        l.proofread = proofread::Mode::Auto;
        l.snapshot = Some(std::sync::Arc::new(crate::variants::Cache::default()).insert(&r));
        l.vocabulary.push(vocabulary::Spelling {
            term: "Prizing".into(),
            variants: vec!["Pricing".into(), "hidden variant".into()],
        });
        let mut answers = vec![];
        run(
            &api,
            l,
            &[],
            "Correct Pricing in the entire transcript",
            false,
            |d| {
                if let ChatDelta::Answer(s) = d {
                    answers.push(s);
                }
            },
        )
        .await
        .unwrap();
        let bodies = handle.join().unwrap();
        assert!(bodies[0]["tools"].to_string().contains("check_spelling"));
        assert!(bodies[1].to_string().contains("Unrelated holiday"));
        assert!(!bodies[0].to_string().contains("Prizing"));
        assert!(bodies[1].to_string().contains("Prizing"));
        assert!(!bodies[1].to_string().contains("hidden variant"));
        assert!(!bodies[1].to_string().contains("private material"));
        assert_eq!(answers.len(), 1);
        assert!(answers[0].contains("No clear spelling fixes"));
    }

    #[tokio::test]
    async fn corrections_do_not_publish_a_failed_partial_scan() {
        let (api, handle) = mock(
            "openai",
            vec![reply(r#"{"edits":[]}"#, false), reply("broken", false)],
        );
        let r = record();
        let mut l = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 6);
        l.proofread = proofread::Mode::Requested;
        l.metadata["spelling"] = true.into();
        assert!(run(&api, l, &[], "Check spelling", false, |d| assert!(
            !matches!(d, ChatDelta::Answer(_))
        ))
        .await
        .is_err());
        assert_eq!(handle.join().unwrap().len(), 2);
    }

    #[test]
    fn segment_search_matches_ids_speakers_and_overlapping_intervals() {
        let mut r = record();
        r.transcript.segments[1].speaker = Some("June".into());
        let library = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
        for query in [
            "Explain [[T2]]",
            "What did June say?",
            "at 00:12?",
            "00:00:17",
        ] {
            let result =
                tools::test_read(&library, "search_recording", &json!({"query":query})).unwrap();
            assert_eq!(result["items"][0][0], "T2", "{query}");
        }
        let result =
            tools::test_read(&library, "read_timeline", &json!({"start":3,"end":6})).unwrap();
        assert_eq!(result["items"][0][0], "T1");
        assert_eq!(result["items"].as_array().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn invalid_tool_arguments_use_scoped_local_search() {
        let broken = json!({"choices":[{"finish_reason":"tool_calls","message":{"tool_calls":[
            {"id":"bad","function":{"name":"read_note","arguments":"{"}}
        ]}}]});
        let (api, handle) = mock("openai", vec![(200, broken), reply("Yes", false)]);
        let r = record();
        let l = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
        let mut actions = vec![];
        run(&api, l, &[], "Compare pricing?", false, |d| {
            if let ChatDelta::Activity(a) = d {
                actions.push(a);
            }
        })
        .await
        .unwrap();
        assert!(actions.iter().any(|a| a["action"] == "fallback"));
        assert!(actions
            .iter()
            .any(|a| a["action"] == "answer" && a["partial"] == true));
        assert!(actions.iter().all(|a| a["action"] != "limited"));
        let bodies = handle.join().unwrap();
        assert!(bodies[1].to_string().contains("Pricing approved"));
        assert!(!bodies[1].to_string().contains("Unrelated"));
    }

    #[tokio::test]
    async fn timestamp_chat_sends_only_complete_selected_text_and_no_audio() {
        let mut r = record();
        r.transcript.segments[1].text = "Integrate the map service.".into();
        r.side_notes.push(crate::store::side_notes::SideNote {
            id: uid(),
            row: Some(1),
            start: 10.,
            end: 18.,
            quote: "map".into(),
            body: "private annotation".into(),
            replaced: false,
        });
        let question = "go to @00:14, the term map is actually called MAAP";
        let result =
            r#"{"changes":[{"target":"transcript","body":"Integrate the MAAP service."}]}"#;
        let (api, handle) = mock("openai", vec![reply(result, false)]);
        let mut library = Library::new(&r, timestamp_sources(&r, "T2".into()).unwrap(), &[], 2048);
        library.metadata["timestamp"] = true.into();
        library.pin_focus = true;
        let mut can_replace = false;
        let mut answer = String::new();
        run(&api, library, &[], question, false, |delta| match delta {
            ChatDelta::Activity(a) if a["action"] == "answer" => {
                can_replace = a["can_replace_focus"] == true
            }
            ChatDelta::Answer(chunk) => answer.push_str(&chunk),
            _ => {}
        })
        .await
        .unwrap();
        assert!(can_replace);
        assert_eq!(answer, result);
        let requests = handle.join().unwrap();
        assert_eq!(requests.len(), 1);
        let messages = &requests[0]["messages"];
        assert_eq!(messages[0]["content"], CORRECTION_INSTRUCTIONS);
        let sent = messages[1]["content"].as_str().unwrap();
        assert!(sent.contains("Integrate the map service.") && sent.contains(question));
        for forbidden in [
            "private annotation",
            "Pricing approved",
            "Unrelated",
            "a.wav",
            "input_audio",
        ] {
            assert!(!sent.contains(forbidden));
        }
    }

    #[tokio::test]
    async fn focused_segment_retries_only_empty_answer_with_same_evidence() {
        let empty = json!({"choices":[{"message":{"reasoning_content":"thinking","content":null},"finish_reason":"stop"}]});
        let recovered = json!({"choices":[{"message":{"content":[
            {"type":"thinking","text":"ignored"},{"type":"text","text":"Approved "},{"type":"text","text":"[[T1]]"}
        ]},"finish_reason":"stop"}]});
        let (api, handle) = mock("openai", vec![(200, empty), (200, recovered)]);
        let r = record();
        let mut l = Library::new(
            &r,
            sources(&r, Some(Focus::Row("T1".into())), Scope::Focus).unwrap(),
            &[],
            2048,
        );
        l.pin_focus = true;
        let mut answer = String::new();
        let mut retries = 0;
        run(&api, l, &[], "Explain this segment.", false, |d| match d {
            ChatDelta::Answer(s) => answer.push_str(&s),
            ChatDelta::Activity(a) if a["action"] == "retry_answer" => retries += 1,
            _ => {}
        })
        .await
        .unwrap();
        assert_eq!(answer, "Approved [[T1]]");
        assert_eq!(retries, 1);
        let bodies = handle.join().unwrap();
        assert_eq!(bodies[0]["stream"], true);
        assert_eq!(bodies[1]["stream"], false);
        assert_eq!(bodies[0]["messages"], bodies[1]["messages"]);
        assert!(bodies[0].to_string().contains("Pricing approved"));
        assert!(!bodies[0].to_string().contains("Unrelated"));
    }

    #[tokio::test]
    async fn partial_filtered_and_truncated_answers_never_retry() {
        for (reason, text) in [
            ("length", "partial"),
            ("content_filter", ""),
            ("stop", "ok"),
        ] {
            let (api, handle) = mock(
                "openai",
                vec![(
                    200,
                    json!({"choices":[{"message":{"content":text},"finish_reason":reason}]}),
                )],
            );
            let mut answer = String::new();
            let result = api
                .stream_chat(json!({"stream":true}), true, |d| match d {
                    ChatDelta::Answer(s) => answer.push_str(&s),
                    ChatDelta::Activity(_) => panic!("unexpected retry"),
                    _ => {}
                })
                .await;
            assert_eq!(result.is_ok(), reason == "stop");
            assert_eq!(answer, text);
            assert_eq!(handle.join().unwrap().len(), 1);
        }
        let (api, handle) = mock("openai", vec![reply("", false), reply(" ", false)]);
        let err = api
            .stream_chat(json!({"stream":true}), true, |_| {})
            .await
            .unwrap_err();
        assert!(err.contains("without an answer"));
        assert_eq!(handle.join().unwrap().len(), 2);
    }

    fn note_recording(parts: usize) -> Recording {
        let mut r = record();
        r.job = Some(serde_json::from_value(json!({
            "kind":"meeting_summary","status":"running","stage":"note","progress":0,"model":"local"
        })).unwrap());
        // Each turn fits a 2,048-token page but no pair fits together.
        r.transcript.segments = (1..=parts)
            .map(|i| Segment {
                text: format!("Raw turn {i}:{}", " apple".repeat(1300)),
                ..Default::default()
            })
            .collect();
        r
    }

    async fn generate_note(api: &mut Api, r: &Recording) -> Result<Output> {
        let tracker = pipeline::Tracker::new(r, CancellationToken::new(), |_| {});
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().to_owned()).unwrap();
        notes::generate(
            &db,
            api,
            r,
            &Settings::default(),
            "meeting_summary",
            &tracker,
            false,
        )
        .await
    }

    #[tokio::test]
    async fn note_language_survives_compaction_without_a_correction_request() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let r = note_recording(2);
        let tracker = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
        let prefs = Settings {
            output: "zh".into(),
            language: "en".into(),
            ..Default::default()
        };
        let (mut api, handle) = mock(
            "openai",
            vec![
                reply("[!] Mei will send feedback.", false),
                reply("\\[!] Due Friday.", false),
                (
                    200,
                    json!({"choices":[{"message":{"content":"fragment"},"finish_reason":"length"}]}),
                ),
                reply(
                    "TITLE: Feedback\n# Action Items\n## Tasks\n* [ ] \\[!] Send feedback.",
                    false,
                ),
            ],
        );
        let Output::Generated(note) =
            notes::generate(&db, &mut api, &r, &prefs, "action_items", &tracker, false)
                .await
                .unwrap()
        else {
            panic!()
        };
        assert_eq!(note.body, "# Action Items\n\n- [ ] Send feedback.");
        let history = handle.join().unwrap();
        assert_eq!(history.len(), 4);
        for (i, call) in history.iter().enumerate() {
            let prompt = call["messages"][0]["content"].as_str().unwrap();
            assert!(prompt.contains("简体中文") && !prompt.contains("[!]"));
            assert_eq!(prompt.contains("# 行动事项"), i >= 2);
            assert_eq!(prompt.contains("精简模式"), i == 3);
        }
    }

    #[tokio::test]
    async fn note_compacts_output_limits_but_never_retries_filtered_text() {
        let r = note_recording(1);
        for content in [Value::Null, json!("cut off ...")] {
            let limited = json!({"choices":[{"message":{"content":content,"reasoning_content":"private"},"finish_reason":"length"}]});
            let (mut api, handle) = mock(
                "openai",
                vec![(200, limited), reply("TITLE: Plan\nShip Friday.", false)],
            );
            let Output::Generated(note) = generate_note(&mut api, &r).await.unwrap() else {
                panic!()
            };
            assert_eq!(note.body, "Ship Friday.");
            let requests = handle.join().unwrap();
            assert_eq!(requests[1]["stream"] == true, content.is_null());
            let compact = requests[1]["messages"][0]["content"].as_str().unwrap();
            assert!(compact.starts_with("Compact mode.") && compact.contains("Raw turn 1:"));
            assert!(!compact.contains("cut off") && !compact.contains("private"));
        }
        let (mut api, handle) = mock(
            "openai",
            vec![(
                200,
                json!({"choices":[{"message":{"content":""},"finish_reason":"content_filter"}]}),
            )],
        );
        assert!(matches!(generate_note(&mut api,&r).await, Err(e) if e.contains(INTERRUPTED)));
        assert_eq!(handle.join().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn compact_final_preserves_findings_and_saves_a_local_summary_at_the_limit() {
        let r = note_recording(10);
        for success in [true, false] {
            let mut responses: Vec<_> = (1..=10)
                .map(|i| reply(&format!("Decision {i}. {}", "detail ".repeat(58)), false))
                .collect();
            let limited = (
                200,
                json!({"choices":[{"message":{"content":"unfinished fragment"},"finish_reason":"length"}]}),
            );
            responses.push(limited.clone());
            responses.push(if success {
                reply("TITLE: Launch\nShip Friday.", false)
            } else {
                limited
            });
            let (mut api, handle) = mock("openai", responses);
            api.config.max_output_tokens = std::num::NonZeroU32::new(512);
            match generate_note(&mut api, &r).await.unwrap() {
                Output::Generated(n) if success => assert_eq!(n.body, "Ship Friday."),
                Output::Generated(n) => {
                    assert!(n.coverage.unwrap().condensed && n.body.contains("Decision 10."));
                    assert!(!n.body.contains("unfinished fragment"));
                }
                _ => panic!(),
            }
            let calls = handle.join().unwrap();
            assert_eq!(calls.len(), 12);
            let compact = calls[11]["messages"][0]["content"].as_str().unwrap();
            assert!(compact.starts_with("Compact mode."));
            for i in 1..=10 {
                assert!(compact.contains(&format!("Decision {i}.")));
            }
            assert!(!compact.contains("Raw turn") && !compact.contains("unfinished fragment"));
            assert!(compact.len() < calls[10]["messages"][0]["content"].as_str().unwrap().len());
            assert_eq!(calls[11]["max_completion_tokens"], 512);
        }
    }

    #[tokio::test]
    async fn note_recovers_findings_and_manual_retry_skips_review() {
        // The progress total includes final writing. Exercise both ten
        // displayed steps and ten distinct review batches.
        for (parts, early_retry) in [(9, false), (10, false), (10, true)] {
            let mut r = note_recording(parts);
            let findings: Vec<_> = (1..=parts).map(|i| format!("Finding {i}.")).collect();
            let mut responses: Vec<_> = findings.iter().map(|text| reply(text, false)).collect();
            responses.insert(
                if early_retry { parts - 1 } else { parts },
                (
                    200,
                    json!({"choices":[{"message":{"content":null},"finish_reason":"stop"}]}),
                ),
            );
            responses.push(reply(" ", false));
            let (mut api, handle) = mock("openai", responses);
            let Output::Recovered(note, recovery, _) = generate_note(&mut api, &r).await.unwrap()
            else {
                panic!()
            };
            assert!(note.title.contains("Recovery draft"));
            assert_eq!(note.body, findings.join("\n"));
            let requests = handle.join().unwrap();
            assert_eq!(requests.len(), parts + 2);
            assert_eq!(requests[parts + 1]["stream"] == true, !early_retry);
            for i in 1..=parts {
                let count = requests
                    .iter()
                    .filter(|req| req.to_string().contains(&format!("Raw turn {i}:")))
                    .count();
                assert_eq!(count, if early_retry && i == parts { 2 } else { 1 });
            }
            let id = note.id.clone();
            r.notes.insert(0, note);
            r.job.as_mut().unwrap().recovery = Some(recovery);
            r.job.as_mut().unwrap().status = "failed".into();
            let mut saved: Recording = serde_json::from_value(json!(r)).unwrap();
            let validate = |r: &Recording| {
                notes::validate_recovery(r, &Settings::default(), "meeting_summary", &id)
            };
            assert!(validate(&saved).is_ok());
            let (mut api, handle) =
                mock("openai", vec![reply("TITLE: Result\nFinal summary", false)]);
            let Output::Generated(note) = generate_note(&mut api, &saved).await.unwrap() else {
                panic!()
            };
            assert_eq!(note.body, "Final summary");
            let requests = handle.join().unwrap();
            assert_eq!(requests.len(), 1);
            let prompt = requests[0].to_string();
            assert!(findings.iter().all(|text| prompt.contains(text)));
            assert!(!prompt.contains("apple") && !prompt.contains("private"));
            let mut changed = Settings::default();
            changed.style = "detailed".into();
            assert!(notes::validate_recovery(&saved, &changed, "meeting_summary", &id).is_err());
            saved.notes[0].body.push('!');
            assert!(validate(&saved).is_err());
            saved.notes[0].body.pop();
            saved.transcript.segments[0].text.push('!');
            assert!(validate(&saved).is_err());
        }
    }

    #[tokio::test]
    async fn retry_empty_batch_without_repeating_previous_pages() {
        let (api, handle) = mock(
            "openai",
            vec![
                reply("one", false),
                reply("<think>only</think>", false),
                reply("two", false),
            ],
        );
        let mut retries = 0;
        let answer = review::review(
            &api,
            "Summary",
            vec!["first".into(), "second".into()],
            2048,
            |event| {
                if matches!(event, review::Progress::Retry) {
                    retries += 1;
                }
            },
        )
        .await
        .unwrap();
        assert_eq!(retries, 1);
        assert_eq!(answer, "one\ntwo");
        let bodies = handle.join().unwrap();
        assert_ne!(bodies[0], bodies[1]);
        assert_eq!(bodies[1], bodies[2]);
        assert_eq!(bodies[0]["max_completion_tokens"], 8192);
        assert_eq!(bodies[0]["reasoning_effort"], "low");
    }

    #[tokio::test]
    async fn review_does_not_retry_reasoning_exhaustion_with_same_cap() {
        let (api, handle) = mock(
            "openai",
            vec![(
                200,
                json!({"choices":[{"finish_reason":"length","message":{"content":null,"reasoning_content":"too much thinking"}}]}),
            )],
        );
        let err = review::review(
            &api,
            "Summary",
            vec!["first".into(), "second".into()],
            2048,
            |event| {
                if matches!(event, review::Progress::Retry) {
                    panic!("should not retry reasoning limit");
                }
            },
        )
        .await
        .unwrap_err();
        assert_eq!(err, REASONING_LIMIT);
        let bodies = handle.join().unwrap();
        assert_eq!(bodies.len(), 1);
        assert_eq!(bodies[0]["max_completion_tokens"], 8192);
        assert_eq!(bodies[0]["reasoning_effort"], "low");
    }

    #[tokio::test]
    async fn empty_length_stop_reports_reasoning_limit() {
        let (api, handle) = mock(
            "openai",
            vec![(
                200,
                json!({"choices":[{"finish_reason":"length","message":{"content":null,"reasoning_content":"long reasoning"}}]}),
            )],
        );
        let err = api
            .stream_chat(json!({"stream":true}), true, |_| {})
            .await
            .unwrap_err();
        assert_eq!(err, REASONING_LIMIT);
        assert_eq!(handle.join().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn auto_fallback_strips_effort_and_switches_to_legacy_max_tokens() {
        let (api, handle) = mock(
            "openai",
            vec![
                (
                    400,
                    json!({"error":{"message":"Unknown parameter: 'reasoning_effort'"}}),
                ),
                (
                    400,
                    json!({"error":{"message":"Unsupported parameter: 'max_completion_tokens'"}}),
                ),
                reply("ok", false),
                reply("ok2", false),
            ],
        );
        let first = api
            .complete_with_effort("hello", Some(8192), Some(ThinkingEffort::Low))
            .await
            .unwrap();
        let second = api
            .complete_with_effort("again", Some(8192), Some(ThinkingEffort::Low))
            .await
            .unwrap();
        assert_eq!(first, "ok");
        assert_eq!(second, "ok2");
        let bodies = handle.join().unwrap();
        assert_eq!(bodies.len(), 4);
        assert_eq!(bodies[0]["reasoning_effort"], "low");
        assert_eq!(bodies[0]["max_completion_tokens"], 8192);
        assert!(bodies[1].get("reasoning_effort").is_none());
        assert_eq!(bodies[1]["max_completion_tokens"], 8192);
        assert!(bodies[2].get("reasoning_effort").is_none());
        assert!(bodies[2].get("max_completion_tokens").is_none());
        assert_eq!(bodies[2]["max_tokens"], 8192);
        // Cached flags apply immediately on subsequent calls with no 400 retry.
        assert!(bodies[3].get("reasoning_effort").is_none());
        assert!(bodies[3].get("max_completion_tokens").is_none());
        assert_eq!(bodies[3]["max_tokens"], 8192);
    }

    #[tokio::test]
    async fn review_covers_every_batch() {
        let pages = review::batches(["first".into(), " word".repeat(35000), "last".into()], 2048);
        assert!(pages.len() > 10);
        let (api, handle) = mock(
            "openai",
            (0..pages.len())
                .map(|i| reply(&format!("finding-{i}"), false))
                .collect(),
        );
        let result = review::review(&api, "Summarize", pages, 2048, |_| {})
            .await
            .unwrap();
        let requests = handle.join().unwrap();
        assert!(requests.first().unwrap().to_string().contains("first"));
        assert!(requests.last().unwrap().to_string().contains("last"));
        for i in 0..requests.len() {
            assert!(result.contains(&format!("finding-{i}")));
        }
    }
    fn greeting_ask(question: &str, profile: &Config) -> Ask {
        serde_json::from_value(
            json!({"id":"a","thread":"","request":uid(),"question":question,"profile":profile}),
        )
        .unwrap()
    }

    #[test]
    fn only_standalone_greetings_bypass_the_recording() {
        let config = Config::default();
        for q in ["Hi", "Hi!", "Hello 👋", " 你好！", "谢谢", "Thank you."] {
            let mut ask = greeting_ask(q, &config);
            assert!(ask.is_greeting(), "{q}");
            ask.proofread = true;
            assert!(!ask.is_greeting());
            ask.proofread = false;
            ask.mentions.push("n1".into());
            assert!(!ask.is_greeting());
        }
        for q in [
            "Hi, what did Jay say?",
            "你好，谁负责？",
            "How many times did they say hi?",
            "HiFi",
            "Thanks, go deeper",
        ] {
            assert!(!greeting_ask(q, &config).is_greeting(), "{q}")
        }
    }

    #[tokio::test]
    async fn greeting_six_page_recording() {
        let mut r = record();
        r.transcript.segments = (0..6)
            .map(|i| Segment {
                text: format!("Topic-{i}{}", " word".repeat(1200)),
                start: i as f64 * 10.,
                ..Default::default()
            })
            .collect();
        let tmp = tempfile::tempdir().unwrap();
        let db = Store::open(tmp.path().into()).unwrap();
        db.insert(&r).unwrap();
        for protocol in ["openai", "openai", "anthropic"] {
            let responses = vec![reply("Hello!", protocol == "anthropic")];
            let (api, handle) = mock(protocol, responses.clone());
            let ask = greeting_ask("Hi", &api.config);
            let thread = ask.request.clone();
            let mut first = None;
            let mut answer = String::new();
            let start = std::time::Instant::now();
            assert!(ask.is_greeting());
            greeting::send(&db, &api, ask, Duration::from_secs(20), |d| {
                if let ChatDelta::Answer(s) = d {
                    first.get_or_insert(start.elapsed());
                    answer.push_str(&s)
                }
            })
            .await
            .unwrap();
            let total = start.elapsed();
            let bodies = handle.join().unwrap();
            assert_eq!(answer, "Hello!");
            assert_eq!(bodies.len(), 1);
            let body = &bodies[0];
            let cost = context::tokens(&body.to_string());
            eprintln!(
                "{protocol} calls=1 input={cost} output={} first={:?} total={total:?}",
                context::tokens(&responses[0].1.to_string()),
                first.unwrap()
            );
            assert!(cost < 100 && body["stream"] == true && body.get("tools").is_none());
            assert_eq!(
                body["messages"].as_array().unwrap().last().unwrap()["content"],
                "Hi"
            );
            assert!(!body.to_string().contains("Topic-"));
            assert!(!body.to_string().contains("private material"));
            let stamp = revision(&r).unwrap();
            let turns = db.turns("a", &thread, &stamp).unwrap();
            assert_eq!(turns[0].status, "complete");
            assert!(!turns[0].stale);
            assert!(db
                .load_turns("a", &thread, &stamp, Some("all"))
                .unwrap()
                .is_empty());
        }
    }

    #[tokio::test]
    async fn silent_provider_cannot_hold_a_running_greeting() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Store::open(tmp.path().into()).unwrap();
        let r = record();
        db.insert(&r).unwrap();
        // TCP accepts the request, but this gateway never replies.
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let config = Config {
            model: "mock".into(),
            protocol: "openai".into(),
            url: format!("http://{}", listener.local_addr().unwrap()),
            ..Default::default()
        };
        let mut api = Api::new(&Default::default(), "llm", config, None).unwrap();
        static SLOT: Semaphore = Semaphore::const_new(1);
        api.slots = &SLOT;
        let ask = greeting_ask("Hi", &api.config);
        let thread = ask.request.clone();
        greeting::send(&db, &api, ask, Duration::from_millis(200), |_| {})
            .await
            .unwrap();
        let (mut peer, _) = listener.accept().unwrap();
        let mut request = [0; b"POST /chat/completions".len()];
        peer.read_exact(&mut request).unwrap();
        assert_eq!(&request, b"POST /chat/completions");
        assert!(listener.accept().is_err(), "no automatic resubmission");
        assert_eq!(SLOT.available_permits(), 1);
        assert!(db.chats.lock().unwrap().is_empty());
        let turns = db.turns("a", &thread, &revision(&r).unwrap()).unwrap();
        assert_eq!(turns[0].status, "failed");
        assert_eq!(json!(turns[0])["error"], STALLED);
    }

    #[tokio::test]
    async fn stalled_greeting_releases_the_recording_and_can_retry() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Store::open(tmp.path().into()).unwrap();
        let r = record();
        let stamp = revision(&r).unwrap();
        db.insert(&r).unwrap();
        let (mut api, handle) = mock("openai", vec![reply("Hi!", false)]);
        // Simulate a blocked provider slot without waiting for the real deadline.
        static BLOCKED: Semaphore = Semaphore::const_new(0);
        let available = api.slots;
        api.slots = &BLOCKED;
        let ask = greeting_ask("Hi", &api.config);
        let thread = ask.request.clone();
        greeting::send(&db, &api, ask, Duration::from_millis(10), |_| {})
            .await
            .unwrap();
        assert!(db.chats.lock().unwrap().is_empty());
        let turns = db.turns("a", &thread, &stamp).unwrap();
        assert_eq!(turns[0].status, "failed");
        assert_eq!(json!(turns[0])["error"], STALLED);
        api.slots = available;
        let mut retry = greeting_ask("Hi", &api.config);
        retry.thread = thread.clone();
        retry.retry = Some(thread.clone());
        greeting::send(&db, &api, retry, Duration::from_secs(20), |_| {})
            .await
            .unwrap();
        assert_eq!(handle.join().unwrap().len(), 1);
        let turns = db.turns("a", &thread, &stamp).unwrap();
        assert_eq!(turns.len(), 1);
        assert_eq!(turns[0].answer, "Hi!");
    }

    #[tokio::test]
    async fn ordinary_conversation_can_finish_without_reading_sources() {
        for (protocol, question) in [
            ("openai", "What can you do?"),
            ("openai", "What can you do with a recording?"),
            ("anthropic", "你可以帮我做什么？"),
        ] {
            let (api, handle) = mock(protocol, vec![reply("Finch", protocol == "anthropic")]);
            let mut answer = String::new();
            session::converse(
                &api,
                json!([{"context":{"memory":true,"scope":"all"},"partial":true}]),
                &[],
                question,
                true,
                async { panic!("unnecessary library") },
                async { panic!("unnecessary confirmation") },
                |chunk| {
                    if let ChatDelta::Answer(text) = chunk {
                        answer += &text
                    }
                },
            )
            .await
            .unwrap();
            let bodies = handle.join().unwrap();
            assert_eq!(answer, "Finch");
            assert_eq!(bodies.len(), 1);
            assert!(bodies[0].get("tool_choice").is_none());
            assert_eq!(bodies[0]["tools"].as_array().unwrap().len(), 2);
            assert!(context::tokens(&bodies[0].to_string()) < 600);
        }
    }

    #[tokio::test]
    async fn redundant_passages_end_retrieval_even_for_a_new_query() {
        use tools::{Call, Executor, Phase, ToolContext, ToolResult};
        let r = record();
        let lib = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
        let ctx = ToolContext::new("Pricing?", &[], &lib.metadata, false);
        let mut evidence = vec![
            json!({"partial":true}),
            lib.passage("T1", 0, 0).unwrap()["items"][0].clone(),
        ];
        let mut exec = Executor::new(ctx, async { Ok(lib) }, async { panic!() }, 2048);
        let call = Call {
            id: "a".into(),
            name: "read_passage".into(),
            args: json!({"id":"T1","radius":0}),
        };
        let ToolResult::Results(result) =
            exec.execute(&[call], &mut evidence, |_| {}).await.unwrap()
        else {
            panic!()
        };
        assert_eq!(result[0]["already_read"], json!(["T1"]));
        assert!(!result[0].to_string().contains("Pricing approved"));
        assert_eq!(exec.phase(), Phase::Conclude);
        assert_eq!(exec.menu(false).specs().len(), 1);
    }

    #[tokio::test]
    async fn casual_six_page_overview() {
        let mut r = record();
        r.transcript.segments = (0..6)
            .map(|i| Segment {
                text: format!("Topic-{i}{}", " word".repeat(1200)),
                start: i as f64 * 10.,
                ..Default::default()
            })
            .collect();
        let replies = vec![reply("Topics [[T1]]", false)];
        let tmp = tempfile::tempdir().unwrap();
        let db = Store::open(tmp.path().into()).unwrap();
        let built = std::time::Instant::now();
        db.insert(&r).unwrap();
        let stamp = revision(&r).unwrap();
        eprintln!(
            "insert including digest and revision: {:?}",
            built.elapsed()
        );
        for _ in 0..2 {
            let (api, handle) = mock("openai", replies.clone());
            let start = std::time::Instant::now();
            let q = "what did we talked about";
            assert!(use_memory(q));
            let digest = db.digest(&r, &stamp).unwrap();
            let memory::Route::Memory(evidence) =
                memory::route(digest, Scope::Transcript, q, &[], &api.config)
            else {
                panic!("expected compact memory")
            };
            let mut first = None;
            session::converse(
                &api,
                evidence,
                &[],
                q,
                false,
                async { panic!("unnecessary library") },
                async { panic!("unnecessary confirmation") },
                |chunk| {
                    if let ChatDelta::Answer(_) = chunk {
                        first.get_or_insert(start.elapsed());
                    }
                },
            )
            .await
            .unwrap();

            let total = start.elapsed();
            let bodies = handle.join().unwrap();
            eprintln!(
                "calls={} input={} output={} first={:?} total={total:?}",
                bodies.len(),
                bodies
                    .iter()
                    .map(|b| context::tokens(&b.to_string()))
                    .sum::<usize>(),
                replies
                    .iter()
                    .map(|(_, b)| context::tokens(&b.to_string()))
                    .sum::<usize>(),
                first.unwrap()
            );
            assert_eq!(bodies.len(), 1);
            assert!(bodies[0].get("tools").is_some());
            assert!(context::tokens(&bodies[0].to_string()) < 3000);
            for i in 0..6 {
                assert!(bodies[0].to_string().contains(&format!("Topic-{i}")));
            }
        }
    }

    #[test]
    fn automatic_depth_in_both_languages() {
        for question in [
            "what did we talked about?",
            "what did we talk about today?",
            "我们聊了什么？",
            "quick overview",
            "what was it all about?",
            "整段录音在讲什么？",
        ] {
            assert!(overview(question) && !comprehensive(question), "{question}");
        }
        for question in [
            "look into this deeply",
            "review the discussion entirely",
            "深入看一下",
            "what were the decisions?",
            "list all of the deadlines",
            "check the whole recording",
            "what did we decide?",
            "meeting minutes",
            "summarize the meeting.",
            "show me all mentions of june",
            "find every deadline",
            "list action items",
            "还有哪些问题未解决？",
            "列出所有任务",
            "会议纪要",
        ] {
            assert!(comprehensive(question), "{question}");
        }
        for question in [
            "did we all agree?",
            "give me a brief recap of this meeting",
            "what is a full review?",
            "简单总结这段录音",
            "was everyone there the entire time?",
            "why did we make those decisions?",
            "what were the decisions about pricing?",
            "what does action items mean?",
            "don't review the entire recording",
            "rephrase your previous answer in full",
            "概括一下刚才的回答",
            "为什么做这个决定？",
            "这个行动项是什么意思？",
        ] {
            assert!(use_memory(question), "{question}");
        }
        assert!(full_spelling(
            "Check the entire transcript for typos",
            false
        ));
        assert!(full_spelling(
            "Check the entire transcript for misspellings.",
            true
        ));
        assert!(full_spelling("逐段检查全部转写的拼写。", true));
        assert!(!full_spelling(
            "Check the transcript for misspellings.",
            true
        ));
        assert!(!full_spelling("What did they say about spelling?", false));
    }

    #[tokio::test]
    async fn overview_preview_and_explicit_review_have_distinct_coverage() {
        let mut r = record();
        r.transcript.segments = (0..18)
            .map(|i| Segment {
                text: format!("Topic-{i}:{}", " word".repeat(1200)),
                start: i as f64 * 60.,
                ..Default::default()
            })
            .collect();
        for (preview, question) in [
            (true, "What did we talk about?"),
            (false, "Review in full"),
            (false, "List every decision"),
        ] {
            let (api, handle) = mock("anthropic", vec![reply("Topics [[T1]]", true)]);
            let lib = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
            let mut partial = None;
            run(&api, lib, &[], question, false, |chunk| {
                if let ChatDelta::Activity(a) = chunk {
                    if a["action"] == "answer" {
                        partial = a["partial"].as_bool()
                    }
                }
            })
            .await
            .unwrap();
            let requests = handle.join().unwrap();
            let body = requests[0].to_string();
            assert_eq!(partial, Some(preview));
            assert!(body.contains("Topic-0:") && body.contains("Topic-17:"));
            assert!((5..13).any(|i| body.contains(&format!("Topic-{i}:"))));
            assert_eq!(body.matches("Topic-").count() == 18, !preview);
            assert!(requests[0].get("tools").is_none());
        }
    }

    #[tokio::test]
    async fn spelling_retries_only_rejected_pages_and_keeps_segment_ids() {
        let (api, handle) = mock(
            "openai",
            vec![
                spell_call(json!({}), false),
                (413, json!({"error":"too long"})),
                reply(r#"{"edits":[]}"#, false),
                reply(
                    r#"{"edits":[{"part":1,"quote":"Unrelated holiday","before":"holiday","after":"holidays","certain":true}]}"#,
                    false,
                ),
            ],
        );
        let r = record();
        let mut l = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
        l.proofread = proofread::Mode::Requested;
        let question = "Check the entire transcript for typos";
        assert!(full_spelling(question, false));
        let mut result = String::new();
        run(&api, l, &[], question, false, |d| {
            if let ChatDelta::Answer(text) = d {
                result += &text
            }
        })
        .await
        .unwrap();
        let calls = handle.join().unwrap();
        assert_eq!(calls.len(), 4);
        assert_eq!(calls[0]["tools"][0]["function"]["name"], "check_spelling");
        assert!(!calls[3].to_string().contains("Pricing approved"));
        assert_eq!(
            serde_json::from_str::<Value>(&result).unwrap()["corrections"][0]["id"],
            2
        );
    }

    #[tokio::test]
    async fn proposal_followup_uses_current_sources_and_only_the_requested_decision() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Store::open(tmp.path().into()).unwrap();
        let mut r = record();
        db.insert(&r).unwrap();
        let stamp = revision(&r).unwrap();
        let answer = r#"{"corrections":[{"id":1,"start":0,"before":"Pricing","after":"Prizing"},{"id":2,"start":0,"before":"Unrelated","after":"hidden"}]}"#;
        db.start_turn(
            "a",
            Active {
                mentions: vec![],
                thread: String::new(),
                request: "ask".into(),
                retry: None,
                token: CancellationToken::new(),
            },
            "check",
            "model",
            &stamp,
        )
        .unwrap();
        let meta = memory::metadata(&r, "transcript".into(), answer, false, None);
        db.finish_reply("a", "ask", answer, "private thoughts", Ok(()), Some(meta))
            .unwrap();
        r.transcript.segments[0].text = "Prizing revised".into();
        let stamp = revision(&r).unwrap();
        let read = || db.turns("a", "ask", &stamp).unwrap();
        let q = "Why did you suggest the first change?";
        assert!(memory::history(read(), &r, "notes", q).is_empty());
        let mut turns = read();
        turns[0].decisions.insert("1:0".into(), "accepted".into());
        let history = memory::history(turns, &r, "transcript", q);
        let (api, handle) = mock("openai", vec![reply("Updated [[T1]]", false)]);
        let l = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
        run(&api, l, &history, q, false, |_| {}).await.unwrap();
        let calls = handle.join().unwrap();
        let text = calls[0].to_string();
        for included in ["accepted", "Prizing revised", "Earlier proposal"] {
            assert!(text.contains(included), "{included}")
        }
        for excluded in [
            "Pricing approved",
            "Unrelated",
            "hidden",
            "private thoughts",
        ] {
            assert!(!text.contains(excluded), "{excluded}")
        }
    }

    #[tokio::test]
    async fn only_expand_after_targeted_read_and_confirmation() {
        let r = record();
        for approved in [false, true] {
            let call = |name: &str, input: Value| {
                (
                    200,
                    json!({"stop_reason":"tool_use","content":[{"type":"tool_use","id":name,"name":name,"input":input}]}),
                )
            };
            let (api, handle) = mock(
                "anthropic",
                vec![
                    call("search_recording", json!({"query":"missingterm"})),
                    call("request_full_review", json!({})),
                    reply(
                        if approved {
                            "Approved [[T1]]"
                        } else {
                            "No supporting passage found."
                        },
                        true,
                    ),
                ],
            );
            let mut confirmed = 0;
            let mut answer = String::new();
            let mut deep = 0;
            let lib = Library::new(&r, sources(&r, None, Scope::Transcript).unwrap(), &[], 2048);
            dispatch(
                &api,
                lib,
                &[],
                "Where is missingterm?",
                false,
                async {
                    confirmed += 1;
                    Ok(approved)
                },
                |d| match d {
                    ChatDelta::Answer(s) => answer.push_str(&s),
                    ChatDelta::Activity(a) if a["action"] == "deep" => deep += 1,
                    _ => (),
                },
            )
            .await
            .unwrap();
            assert_eq!(confirmed, 1);
            assert_eq!(deep, approved as usize);
            assert_eq!(
                answer,
                if approved {
                    "Approved [[T1]]"
                } else {
                    "No supporting passage found."
                }
            );
            let bodies = handle.join().unwrap();
            assert!(!bodies[0].to_string().contains("request_full_review"));
            assert!(bodies[1].to_string().contains("request_full_review"));
            assert!(!bodies[1].to_string().contains("holiday"));
            assert_eq!(bodies[2].to_string().contains("holiday"), approved);
            assert!(bodies
                .iter()
                .all(|b| !b.to_string().contains("private material")));
        }
    }

    #[test]
    fn memory_refreshes_on_edits_and_learns_only_same_scope_citations() {
        let mut r = record();
        r.transcript.segments = (0..96)
            .map(|i| Segment {
                text: if i == 1 {
                    "Rareterm".to_owned()
                } else {
                    format!("Topic {i}")
                },
                start: i as f64,
                ..Default::default()
            })
            .collect();
        let tmp = tempfile::tempdir().unwrap();
        let db = Store::open(tmp.path().into()).unwrap();
        db.insert(&r).unwrap();
        let stamp = revision(&r).unwrap();
        let config = Config::default();
        let search = |d| memory::route(d, Scope::Transcript, "Rareterm?", &[], &config);
        assert!(matches!(
            search(db.digest(&r, &stamp).unwrap()),
            memory::Route::Tools
        ));
        db.start_turn(
            "a",
            Active {
                mentions: vec![],
                thread: String::new(),
                request: "ask".into(),
                retry: None,
                token: CancellationToken::new(),
            },
            "topic",
            "model",
            &stamp,
        )
        .unwrap();
        let answer = "Mentioned [[T2]]";
        db.finish_reply(
            "a",
            "ask",
            answer,
            "",
            Ok(()),
            Some(memory::metadata(
                &r,
                "transcript".into(),
                answer,
                false,
                None,
            )),
        )
        .unwrap();
        drop(db);
        let db = Store::open(tmp.path().into()).unwrap();
        let turns = db
            .load_turns("a", "ask", &stamp, Some("transcript"))
            .unwrap();
        assert!(memory::recent_ids(&turns, "notes").is_empty());
        let mut d = db.digest(&r, &stamp).unwrap();
        d.recall(&r, &memory::recent_ids(&turns, "transcript"));
        assert!(matches!(search(d), memory::Route::Memory(_)));
        db.change("a", |r| {
            r.transcript.segments[0].text = "Revised".into();
            r.notes[0].body = "Saved summary".into();
            Ok(())
        })
        .unwrap();
        let updated = db.get("a").unwrap();
        let revision = revision(&updated).unwrap();
        assert!(db.digest(&r, &stamp).is_err());
        let d = db.digest(&updated, &revision).unwrap();
        assert!(d.notes[0]["text"] == "Saved summary" && d.spoken[0][3] == "Revised");
        let turns = db
            .load_turns("a", "ask", &revision, Some("transcript"))
            .unwrap();
        assert!(memory::recent_ids(&turns, "transcript").is_empty());
        let memory::Route::Memory(evidence) =
            memory::route(d, Scope::Notes, "quick overview", &[], &config)
        else {
            panic!()
        };
        assert!(!evidence.to_string().contains("Revised"));
    }
}
