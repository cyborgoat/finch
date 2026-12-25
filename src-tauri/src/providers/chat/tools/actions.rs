use super::*;

pub(super) fn register(tools: &mut Vec<AgentTool>) {
    tools.push(AgentTool::new(
        "check_spelling",
        "Use alone for requested transcript corrections. Copy preferred spelling and optional before verbatim from the user. Omit both for a quick check.",
        json!({"preferred":string(),"before":string()}),
        &[],
        ToolPolicy::Spelling(spelling),
    ));
    let change = json!({
        "type":"object",
        "properties":{"target":string(),"title":string(),"body":{"type":"string","minLength":1}},
        "required":["target","body"],
        "additionalProperties":false
    });
    tools.push(AgentTool::new(
        "propose_changes",
        "Submit a complete note proposal alone for user review. Never writes.",
        json!({"changes":{"type":"array","minItems":1,"maxItems":32,"items":change}}),
        &["changes"],
        ToolPolicy::Proposal(proposal),
    ));
    tools.push(AgentTool::new(
        "request_full_review",
        "Use alone only if relevant searches and passages could not answer.",
        json!({}),
        &[],
        ToolPolicy::ConfirmReview,
    ));
    tools.push(AgentTool::new(
        "recall_conversation",
        "Look up a relevant exchange in this scope. Recheck facts in sources.",
        json!({"query":string()}),
        &["query"],
        ToolPolicy::Recall(recall),
    ));
}

fn recall(history: &[Turn], args: &Value) -> Value {
    let query = args["query"].as_str().unwrap().trim().to_lowercase();
    let turns: Vec<_> = history
        .iter()
        .rev()
        .filter(|t| {
            t.question.to_lowercase().contains(&query) || t.answer.to_lowercase().contains(&query)
        })
        .take(3)
        .map(|t| {
            json!([
                t.question.chars().take(200).collect::<String>(),
                t.answer.chars().take(500).collect::<String>()
            ])
        })
        .collect();
    json!({"history":turns})
}

fn spelling(ctx: &ToolContext, args: &Value) -> Result<targeted::Task> {
    match targeted::parse(ctx.question, ctx.spelling) {
        None | Some(targeted::Task::Interpret) => {
            targeted::arguments(ctx.question, args).ok_or_else(|| INVALID.into())
        }
        Some(task) => Ok(task),
    }
}

fn proposal(evidence: &[Value], args: &Value) -> Result<String> {
    let proposal = args.to_string();
    check_answer(&proposal, evidence, false)?;
    Ok(proposal)
}

pub(in crate::providers::chat) fn source_id(v: &Value) -> Option<&str> {
    let row = v.get("source").unwrap_or(v);
    row[0].as_str().or_else(|| row["id"].as_str())
}

pub(in crate::providers::chat) fn check_answer(
    text: &str,
    evidence: &[Value],
    quote: bool,
) -> Result<()> {
    let visible = |id: &str| evidence.iter().any(|v| source_id(v) == Some(id));
    if memory::citations(text).any(|id| !visible(id)) {
        return Err("The model cited a source it did not read.".into());
    }
    if quote {
        for (open, close) in [('"', '"'), ('“', '”'), ('「', '」')] {
            let mut rest = text;
            while let Some((_, after)) = rest.split_once(open) {
                let Some((phrase, tail)) = after.split_once(close) else {
                    break;
                };
                if !phrase.is_empty()
                    && !evidence.iter().any(|v| {
                        let row = v.get("source").unwrap_or(v);
                        row[3]
                            .as_str()
                            .or_else(|| row["text"].as_str())
                            .is_some_and(|s| s.contains(phrase))
                    })
                {
                    return Err(
                        "The model returned a quote that does not match the sources.".into(),
                    );
                }
                rest = tail
            }
        }
    }
    if let Ok(doc) = serde_json::from_str::<Value>(text) {
        if let Some(changes) = doc["changes"].as_array() {
            let mut seen = std::collections::HashSet::new();
            for c in changes {
                let target = c["target"].as_str().unwrap_or("");
                if !seen.insert(target)
                    || (target != "new" && c.get("title").is_some())
                    || !(target == "new" || (target.starts_with('T') && visible(target)))
                    || !c["body"].as_str().is_some_and(|s| !s.trim().is_empty())
                {
                    return Err("Invalid proposal target.".into());
                }
            }
        }
    }
    Ok(())
}
