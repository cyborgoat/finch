use super::*;
use std::sync::LazyLock;

static TOOLS: LazyLock<Vec<AgentTool>> = LazyLock::new(|| {
    let mut tools = vec![];
    retrieval::register(&mut tools);
    actions::register(&mut tools);
    tools
});

/// The same filtered entries produce the provider schemas and authorize calls.
/// The model never supplies a scope, capability, or revision.
pub(in crate::providers::chat) struct Menu {
    entries: Vec<&'static AgentTool>,
    pub forced: bool,
    pub required: bool,
}

impl Menu {
    pub(super) fn new(ctx: &ToolContext, phase: Phase, searched: bool, empty: bool) -> Self {
        let required = ctx.required.filter(|_| phase == Phase::Start);
        let forced = phase == Phase::Start
            && !ctx.wants_spelling
            && (required.is_some() || (empty && ctx.source_request));
        let entries = TOOLS
            .iter()
            .filter(|tool| {
                if tool.name == "preview_replacements" {
                    return phase == Phase::Start
                        && ctx.wants_spelling
                        && matches!(
                            targeted::parse(ctx.question, ctx.spelling),
                            Some(targeted::Task::Replace(_) | targeted::Task::Interpret)
                        );
                }
                if ctx.wants_spelling {
                    return phase == Phase::Start && matches!(tool.policy, ToolPolicy::Spelling(_));
                }
                if required.is_some_and(|name| tool.name != name) {
                    return false;
                }
                match tool.policy {
                    ToolPolicy::Read(scope, kind, _) => {
                        phase != Phase::Conclude
                            && (phase == Phase::Refine || required.is_some() || ctx.relevant(kind))
                            && match scope {
                                Sources::Transcript => ctx.transcript,
                                Sources::Notes => ctx.notes,
                                Sources::Any => true,
                            }
                    }
                    ToolPolicy::Recall(_) => {
                        phase != Phase::Conclude
                            && !forced
                            && !ctx.overview
                            && !ctx.history.is_empty()
                    }
                    ToolPolicy::Spelling(_) => phase == Phase::Start && ctx.can_correct,
                    ToolPolicy::Proposal(_) => !forced && ctx.note_task,
                    ToolPolicy::ConfirmReview => searched,
                }
            })
            .collect();
        Self {
            entries,
            forced,
            required: required.is_some(),
        }
    }

    pub fn specs(&self) -> Vec<&Value> {
        self.entries.iter().map(|t| &t.spec).collect()
    }

    pub(super) fn resolve(&self, calls: &[Call]) -> Option<Vec<&'static AgentTool>> {
        if calls.is_empty() || calls.len() > MAX_CALLS {
            return None;
        }
        calls
            .iter()
            .map(|call| {
                let tool = *self.entries.iter().find(|t| t.name == call.name)?;
                if calls.len() != 1
                    && !matches!(tool.policy, ToolPolicy::Read(..) | ToolPolicy::Recall(_))
                {
                    return None;
                }
                valid(&tool.spec["parameters"], &call.args).then_some(tool)
            })
            .collect()
    }
}

// Only the JSON Schema subset used in the registry is accepted. Validate
// nested proposal objects as strictly as top-level tool arguments.
fn valid(schema: &Value, v: &Value) -> bool {
    match schema["type"].as_str() {
        Some("object") => v.as_object().is_some_and(|args| {
            schema["required"]
                .as_array()
                .into_iter()
                .flatten()
                .all(|k| args.contains_key(k.as_str().unwrap()))
                && args
                    .iter()
                    .all(|(key, value)| valid(&schema["properties"][key], value))
        }),
        Some("string") => v.as_str().is_some_and(|s| {
            !s.trim().is_empty()
                && schema["maxLength"]
                    .as_u64()
                    .is_none_or(|n| s.chars().count() <= n as usize)
        }),
        Some("integer") => v
            .as_u64()
            .is_some_and(|n| n <= schema["maximum"].as_u64().unwrap_or(u64::MAX)),
        Some("number") => v.as_f64().is_some_and(|n| n >= 0.),
        Some("array") => v.as_array().is_some_and(|items| {
            !items.is_empty()
                && items.len() <= schema["maxItems"].as_u64().unwrap_or(0) as usize
                && items.iter().all(|item| valid(&schema["items"], item))
        }),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn call(name: &str, args: Value) -> Call {
        Call {
            id: "call".into(),
            name: name.into(),
            args,
        }
    }
    #[test]
    fn spelling_availability_tracks_the_request_and_source_scope() {
        let meta = json!({"scope":"all"});
        for q in [
            "spell check",
            "spellcheck this transcript",
            "Can you proofread this?",
            "Can you check for typos?",
            "It’s spelled Acme",
            "请帮我校对一下这段转写",
            "检查错别字",
            "应该写成飞书",
            "Spell check the entire recording",
        ] {
            let ctx = ToolContext::new(q, &[], &meta, true);
            let menu = Menu::new(&ctx, Phase::Start, false, true);
            assert!(ctx.wants_spelling && !ctx.spelling && !menu.forced, "{q}");
            assert_eq!(menu.specs().len(), 1);
            assert_eq!(menu.specs()[0]["name"], SPELLING);
            assert!(menu
                .resolve(&[call(SPELLING, json!({"unexpected":""}))])
                .is_none());
        }
        for q in [
            "What did they say about spelling?",
            "Check the transcript for the price",
            "How do you spell Acme?",
            "Proofread my note",
            "Why did you suggest that change?",
            "帮我校对笔记",
            "这个词怎么拼？",
            "Don't check spelling",
        ] {
            let ctx = ToolContext::new(q, &[], &meta, true);
            assert!(!ctx.can_correct, "{q}");
        }
        let ctx = ToolContext::new("That name needs fixing", &[], &meta, true);
        assert!(!ctx.wants_spelling && ctx.can_correct);
        for (allow, scope) in [(false, "transcript"), (true, "notes")] {
            let ctx = ToolContext::new("spell check", &[], &json!({"scope":scope}), allow);
            assert!(Menu::new(&ctx, Phase::Start, false, true)
                .resolve(&[call(SPELLING, json!({}))])
                .is_none());
        }
    }

    #[test]
    fn unique_names_and_scoped_capabilities() {
        let names: std::collections::HashSet<_> = TOOLS.iter().map(|t| t.name).collect();
        assert_eq!(names.len(), TOOLS.len());
        let ctx = ToolContext::new("hello", &[], &json!({"scope":"notes"}), true);
        let menu = Menu::new(&ctx, Phase::Start, false, false);
        for (name, args) in [
            ("speaker_statistics", json!({})),
            ("request_full_review", json!({})),
            ("check_spelling", json!({})),
            ("read_passage", json!({"id":"T2","radius":9})),
            ("search_recording", json!({"query":"x","path":"file"})),
            ("read_timeline", json!({"start":-10,"end":1})),
            (
                "propose_changes",
                json!({"changes":[{"target":"new","body":"ok","save":true}]}),
            ),
        ] {
            assert!(menu.resolve(&[call(name, args)]).is_none(), "{name}")
        }
        let edit = ToolContext::new("Create a note", &[], &json!({"scope":"notes"}), false);
        let edits = Menu::new(&edit, Phase::Start, false, false);
        assert!(edits
            .resolve(&[call(
                "propose_changes",
                json!({"changes":[{"target":"new","body":"ok"}]})
            )])
            .is_some());
        assert!(edits
            .resolve(&[call(
                "propose_changes",
                json!({"changes":[{"target":"new","body":"ok","save":true}]})
            )])
            .is_none());
        let review = || call("request_full_review", json!({}));
        let read = || call("read_notes", json!({}));
        let after = Menu::new(&ctx, Phase::Refine, true, false);
        assert!(after.resolve(&[read(), review()]).is_none());
        assert!(after.resolve(&[review()]).is_some());
        assert!(Menu::new(&ctx, Phase::Conclude, true, false)
            .resolve(&[read()])
            .is_none());
    }
}
