//! Provider-independent recording tools. Each entry binds its public schema
//! to the only capability its handler receives. A turn owns one executor.
mod actions;
mod context;
mod executor;
mod registry;
mod retrieval;

use super::{agent, library::Library, memory, targeted, Result, Turn};
pub(super) use actions::{check_answer, source_id};
pub(super) use context::ToolContext;
pub(super) use executor::Executor;
use serde_json::{json, Value};
use std::sync::Arc;

pub(super) const MAX_CALLS: usize = 4;
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub(super) enum Phase {
    #[default]
    Start,
    Refine,
    Conclude,
}
const INVALID: &str = "Invalid tool arguments.";

pub(super) const SPELLING: &str = "check_spelling";

pub(super) struct Call {
    pub id: String,
    pub name: String,
    pub args: Value,
}

/// The caller owns the provider conversation and rendering. A tool cannot
/// start an expanded review or save a proposal by returning arbitrary JSON.
pub(super) enum ToolResult {
    Results(Vec<Value>),
    Answer(String),
    FullReview(Arc<Library>),
    Spelling(Arc<Library>, targeted::Task),
    InvalidSpelling,
    InvalidRequired,
    Fallback,
    Finish,
}

#[derive(Clone, Copy)]
enum Sources {
    Any,
    Transcript,
    Notes,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Evidence {
    Timeline,
    Speaker,
    Literal,
    Overview,
    MultiTerm,
    Verbatim,
    NoteOrCatalog,
}

/// Only source and history reads are cacheable and may share a batch.
/// Exclusive handlers have different capabilities, checked before execution.
#[derive(Clone, Copy)]
enum ToolPolicy {
    Read(Sources, Evidence, fn(&Library, &Value) -> Result<Value>),
    Recall(fn(&[Turn], &Value) -> Value),
    Spelling(fn(&ToolContext, &Value) -> Result<targeted::Task>),
    Proposal(fn(&[Value], &Value) -> Result<String>),
    ConfirmReview,
}

struct AgentTool {
    name: &'static str,
    spec: Value,
    policy: ToolPolicy,
}

impl AgentTool {
    fn new(
        name: &'static str,
        description: &str,
        properties: Value,
        required: &[&str],
        policy: ToolPolicy,
    ) -> Self {
        let spec = json!({"name":name,"description":description,"parameters":{
            "type":"object","properties":properties,"required":required,"additionalProperties":false
        }});
        Self { name, spec, policy }
    }
}

fn string() -> Value {
    json!({"type":"string","minLength":1,"maxLength":512})
}

#[cfg(test)]
pub(super) fn test_read(lib: &Library, name: &str, args: &Value) -> Result<Value> {
    let ctx = ToolContext::new("test", &[], &lib.metadata, false);
    let menu = registry::Menu::new(&ctx, Phase::Refine, false, false);
    let call = Call {
        id: "call".into(),
        name: name.into(),
        args: args.clone(),
    };
    let tools = menu.resolve(&[call]).ok_or(INVALID)?;
    match tools[0].policy {
        ToolPolicy::Read(_, _, run) => run(lib, args),
        _ => Err(INVALID.into()),
    }
}
