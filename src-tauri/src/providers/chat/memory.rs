//! Thread history helps resolve references. Only the current snapshot is evidence.
use super::*;
use crate::store::chat::TurnContext;
use std::collections::HashMap;

fn anchor(r: &Recording, id: &str) -> Option<String> {
    if id == "T0" && r.transcript.segments.is_empty() {
        return Some("untimed".into());
    }
    let i = id.get(1..)?.parse::<usize>().ok()?.checked_sub(1)?;
    match id.as_bytes()[0] {
        b'N' => Some(format!("note:{}", r.notes.get(i)?.id)),
        b'S' => Some(format!("side:{}", r.side_notes.get(i)?.id)),
        b'T' => {
            let s = r.transcript.segments.get(i)?;
            Some(format!("turn:{i}:{}:{}", s.start, s.end))
        }
        _ => None,
    }
}

pub(super) fn scope_key(
    r: &Recording,
    scope: Scope,
    focus: &Option<Focus>,
    timestamp: bool,
) -> Result<String> {
    if matches!(focus, Some(Focus::Draft(_))) {
        return Ok("draft".into());
    }
    match scope {
        Scope::All => Ok("all".into()),
        Scope::Transcript => Ok("transcript".into()),
        Scope::Notes => Ok("notes".into()),
        Scope::Focus => match focus {
            Some(Focus::Row(id) | Focus::Note(id)) => {
                let key = anchor(r, id).ok_or(corrections::STALE)?;
                Ok(if timestamp {
                    format!("timestamp:{key}")
                } else {
                    key
                })
            }
            _ => Err(corrections::STALE.into()),
        },
    }
}

pub(super) fn citations(text: &str) -> impl Iterator<Item = &str> {
    text.split("[[")
        .skip(1)
        .filter_map(|s| s.split_once("]]").map(|x| x.0))
        .filter(|id| {
            id.len() > 1
                && id.len() <= 12
                && matches!(id.as_bytes()[0], b'T' | b'S' | b'N')
                && id[1..].bytes().all(|b| b.is_ascii_digit())
        })
}

fn changes(answer: &str) -> Option<Vec<Value>> {
    let raw = answer
        .trim()
        .trim_start_matches("```json")
        .trim_end_matches("```")
        .trim();
    if !raw.starts_with('{') {
        return None;
    }
    let mut doc: Value = serde_json::from_str(raw).ok()?;
    let key = if doc.get("changes").is_some() {
        "changes"
    } else {
        "corrections"
    };
    match doc[key].take() {
        Value::Array(items) => Some(items),
        _ => None,
    }
}
fn target(item: &Value) -> Option<String> {
    if let Some(row) = item["id"].as_u64() {
        return Some(format!("T{row}"));
    }
    item["target"]
        .as_str()
        .filter(|s| s.starts_with('T'))
        .map(str::to_owned)
}

pub(super) fn metadata(
    r: &Recording,
    scope: String,
    answer: &str,
    partial: bool,
    focus: Option<&str>,
) -> TurnContext {
    let mut anchors = HashMap::new();
    let mut save = |id: &str| {
        if let Some(key) = anchor(r, id) {
            anchors.insert(id.to_string(), key);
        }
    };
    for id in citations(answer).take(256) {
        save(id)
    }
    if let Some(items) = changes(answer) {
        for item in items.iter().take(1024) {
            if let Some(id) = target(item) {
                save(&id)
            }
        }
        if let Some(id) = focus {
            save(id);
            anchors.insert("focus".into(), id.to_string());
        }
    }
    TurnContext {
        scope,
        anchors,
        spelling: None,
        partial,
    }
}

pub(super) fn new_subject(q: &str) -> bool {
    q.starts_with("what about ")
        || q.starts_with("how about ")
        || q.ends_with("呢")
        || q.ends_with("呢？")
}

pub(super) fn followup(q: &str) -> bool {
    new_subject(q)
        || agent::deeper_followup(q)
        || [
            "that",
            "those",
            "them",
            "it",
            "he",
            "she",
            "they",
            "second",
            "first",
            "third",
            "previous",
            "earlier",
            "above",
            "more",
            "again",
            "elaborate",
            "expand",
            "suggestion",
            "suggest",
            "proposal",
            "correction",
            "change",
            "discarded",
            "accepted",
            "rejected",
        ]
        .iter()
        .any(|s| q.split(|c: char| !c.is_alphabetic()).any(|word| word == *s))
        || matches!(
            q.trim_end_matches(['?', '？']),
            "why" | "how so" | "why so" | "why this"
        )
        || [
            "刚才",
            "上面",
            "那个",
            "这个",
            "他们",
            "第",
            "继续",
            "详细",
            "为什么",
            "建议",
            "更正",
            "修改",
            "呢",
        ]
        .iter()
        .any(|s| q.contains(s))
}

// Never replay a machine-readable edit. Include a single referenced change as data.
fn proposal(turn: &Turn, q: &str, changes: &[Value]) -> Option<String> {
    let meta = turn.context.as_ref()?;
    let item = changes
        .iter()
        .find(|v| {
            ["before", "after", "title"].iter().any(|k| {
                v[k].as_str()
                    .is_some_and(|s| !s.is_empty() && q.contains(&s.to_lowercase()))
            })
        })
        .or_else(|| changes.get(ordinal(q)?))
        .or_else(|| (changes.len() == 1).then(|| &changes[0]))
        .or_else(|| {
            changes.iter().find(|item| {
                let key = format!("{}:{}", item["id"], item["start"]);
                turn.decisions
                    .get(&key)
                    .is_some_and(|d| q.contains(d) || (d == "discarded" && q.contains("discard")))
            })
        })?;
    let key = item["target"]
        .as_str()
        .map(String::from)
        .unwrap_or_else(|| format!("{}:{}", item["id"], item["start"]));
    let status = turn
        .decisions
        .get(&key)
        .or_else(|| turn.decisions.get("batch").filter(|v| *v == "rejected"));
    let source = target(item)
        .or_else(|| meta.anchors.get("focus").cloned())
        .map(|id| format!("[[{id}]]"));
    let mut summary = json!({"decision":status,"source":source});
    for field in ["target", "before", "after", "title", "body"] {
        if let Some(text) = item[field].as_str() {
            summary[field] = text
                .chars()
                .take(if field == "body" { 1200 } else { 160 })
                .collect::<String>()
                .into();
        }
    }
    Some(format!("Earlier proposal (historical only): {summary}"))
}

fn ordinal(q: &str) -> Option<usize> {
    [
        ("first", "第一"),
        ("second", "第二"),
        ("third", "第三"),
        ("fourth", "第四"),
        ("fifth", "第五"),
    ]
    .iter()
    .position(|(en, zh)| q.contains(en) || q.contains(zh))
}

pub(super) fn history(
    mut turns: Vec<Turn>,
    r: &Recording,
    scope: &str,
    question: &str,
) -> Vec<Turn> {
    if scope == "draft" {
        return vec![];
    }
    let q = question.to_lowercase();
    let reference = followup(&q);
    let keywords = library::terms(&q);
    let proposal_question = [
        "suggest",
        "propos",
        "correction",
        "that change",
        "first change",
        "second change",
        "discard",
        "reject",
        "accept",
        "建议",
        "更正",
        "修改",
        "放弃",
        "接受",
    ]
    .iter()
    .any(|s| q.contains(s));
    let mut included = vec![];
    for mut turn in turns.drain(..).rev() {
        let Some(meta) = &turn.context else { continue };
        if turn.status != "complete" || meta.scope != scope {
            continue;
        }
        let structured = changes(&turn.answer);
        if let Some(items) = &structured {
            if !reference || !included.is_empty() {
                continue;
            }
            let Some(summary) = proposal(&turn, &q, items) else {
                continue;
            };
            turn.answer = summary;
            turn.question = "Previous edit request".into();
        } else if proposal_question && included.is_empty() && reference {
            continue;
        } else if reference && included.is_empty() {
            if let Some(i) = ordinal(&q) {
                if let Some(point) = turn
                    .answer
                    .lines()
                    .filter(|line| line.contains("[["))
                    .nth(i)
                {
                    turn.answer = format!("Referenced point {}: {point}", i + 1);
                }
            }
        } else {
            let previous = format!("{} {}", turn.question, turn.answer).to_lowercase();
            if !keywords
                .iter()
                .any(|term| term.chars().count() > 1 && previous.contains(term))
            {
                continue;
            }
        }
        if turn.stale {
            if !reference || !included.is_empty() {
                continue;
            }
            // Re-resolve stable anchors. Neither previous quotations nor obsolete
            // positional citations may become evidence after an edit.
            let refs = citations(&turn.answer)
                .filter_map(|id| {
                    let key = meta.anchors.get(id)?;
                    if anchor(r, id).as_ref() == Some(key) {
                        return Some(format!("[[{id}]]"));
                    }
                    if let Some(note) = key.strip_prefix("note:") {
                        let i = r.notes.iter().position(|n| n.id == note)?;
                        return Some(format!("[[N{}]]", i + 1));
                    }
                    let side = key.strip_prefix("side:")?;
                    let i = r.side_notes.iter().position(|s| s.id == side)?;
                    Some(format!("[[S{}]]", i + 1))
                })
                .take(16)
                .collect::<Vec<_>>();
            if refs.is_empty() {
                continue;
            }
            let historical = if structured.is_some() {
                // Retain the relevant edit and decision, never obsolete links.
                turn.answer.replace("[[", "(").replace("]]", ")")
            } else {
                String::new()
            };
            turn.answer = format!(
                "{historical} Sources edited. Recheck current passages: {}",
                refs.join(" ")
            );
            turn.question = "Previous topic".into();
            turn.stale = false;
        }
        if structured.is_some() {
            included.push(turn);
            break;
        }
        if meta.partial {
            turn.answer
                .insert_str(0, "[Earlier answer based on excerpts] ");
        }
        included.push(turn);
        if included.len() == 8 {
            break;
        }
    }
    included.reverse();
    included
}

// The recording digest is shared. Its conversational additions come only from
// completed turns in this thread and scope. Re-read the cited sources instead
// of copying chat prose into future evidence.
pub(super) fn recent_ids(turns: &[Turn], scope: &str) -> Vec<String> {
    let mut ids = vec![];
    for turn in turns.iter().rev().filter(|t| {
        !t.stale && t.status == "complete" && t.context.as_ref().is_some_and(|m| m.scope == scope)
    }) {
        if turn.answer.trim_start().starts_with(['{', '`']) {
            continue;
        }
        for id in citations(&turn.answer).take(4) {
            if !ids.iter().any(|s| s == id) {
                ids.push(id.to_owned())
            }
            if ids.len() == 12 {
                return ids;
            }
        }
    }
    ids
}

pub(super) enum Route {
    Direct,
    Tools,
    Memory(Value),
}

pub(super) fn route(
    digest: crate::store::digest::Digest,
    scope: Scope,
    question: &str,
    history: &[Turn],
    config: &Config,
) -> Route {
    let q = question.to_lowercase();
    let overview = agent::overview(&q);
    let terms = library::terms(&q);
    let followup = followup(&q) && !new_subject(&q);
    let refs: std::collections::HashSet<_> = history
        .last()
        .into_iter()
        .flat_map(|turn| citations(&turn.answer))
        .take(12)
        .collect();
    let mut rows = Vec::new();
    let mut shortened = false;
    if matches!(scope, Scope::All | Scope::Transcript) {
        shortened |= digest.spoken_shortened;
        rows.extend(digest.spoken);
    }
    if matches!(scope, Scope::All | Scope::Notes) {
        shortened |= digest.notes_shortened;
        rows.extend(digest.notes);
    }
    if rows.is_empty() {
        return Route::Direct;
    }
    let available = agent::evidence_budget(config, &json!({"memory":true}), history, question);
    let mut budget = available.min(if overview { 4096 } else { 2048 });
    let mut ranked = vec![];
    let total = rows.len();
    for (i, row) in rows.into_iter().enumerate() {
        let id = row[0].as_str().or_else(|| row["id"].as_str()).unwrap_or("");
        let score = if overview {
            1
        } else if followup && refs.contains(id) {
            100
        } else {
            let text = if row.is_array() {
                format!("{} {}", row[2], row[3])
            } else {
                format!("{} {} {}", row["title"], row["text"], row["original_quote"])
            }
            .to_lowercase();
            terms
                .iter()
                .filter(|term| term.chars().count() >= 2 && text.contains(term.as_str()))
                .count()
        };
        if score > 0 {
            ranked.push((i, score, row))
        }
    }
    if ranked.is_empty() {
        return Route::Tools;
    }
    // Give the closing passage, summary and timeline intervals a chance to
    // fit even for small context windows.
    if overview {
        let closing = ranked
            .iter()
            .rposition(|(_, _, row)| row.is_array())
            .unwrap_or(total - 1);
        let note = ranked
            .iter()
            .position(|(_, _, row)| row["title"].is_string());
        ranked.sort_by_key(|(i, _, _)| {
            if *i == 0 || *i == closing || Some(*i) == note {
                0
            } else {
                i.reverse_bits()
            }
        });
    } else {
        ranked.sort_by_key(|(_, score, _)| std::cmp::Reverse(*score));
    }
    let mut picked = vec![];
    for (i, _, row) in ranked {
        let cost = context::tokens(&row.to_string()) + 2;
        if cost <= budget {
            picked.push((i, row));
            budget -= cost
        }
    }
    if picked.is_empty() {
        return Route::Tools;
    }
    picked.sort_by_key(|(i, _)| *i);
    let partial = shortened || picked.len() < total;
    let mut evidence =
        vec![json!({"context":{"memory":true},"partial":partial,"can_replace_focus":false})];
    evidence.extend(picked.into_iter().map(|(_, row)| row));
    Route::Memory(Value::Array(evidence))
}
