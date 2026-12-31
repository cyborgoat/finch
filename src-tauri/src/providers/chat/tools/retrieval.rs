use super::{Evidence::*, Sources::*, ToolPolicy::Read, *};

pub(super) fn register(tools: &mut Vec<AgentTool>) {
    let page = json!({"type":"integer","minimum":0,"maximum":9999});
    let seconds = json!({"type":"number","minimum":0});
    let row = json!({"type":"integer","minimum":0});
    tools.push(AgentTool::new(
        "search_recording",
        "Find keywords or similar spellings in selected sources. Optional exact ID.",
        json!({"query":string(),"id":string(),"page":page}),
        &["query"],
        Read(Any, Overview, search),
    ));
    tools.push(AgentTool::new(
        "search_transcript_terms",
        "Look up several names or phrases together in speech. Returns shared passages once and matching IDs per term, including spelling variants. Not exact counts.",
        json!({"terms":{"type":"array","minItems":1,"maxItems":12,"items":{"type":"string","minLength":1,"maxLength":100}},"page":page}),
        &["terms"],
        Read(Transcript, MultiTerm, |lib,args|lib.search_terms(args["terms"].as_array().ok_or(INVALID)?,self::page(args))),
    ));
    tools.push(AgentTool::new(
        "read_passage",
        "Read a source by ID with up to four neighboring transcript rows on each side.",
        json!({"id":string(),"radius":{"type":"integer","minimum":0,"maximum":4},"page":page}),
        &["id"],
        Read(Any, Overview, passage),
    ));
    tools.push(AgentTool::new(
        "read_timeline",
        "Specify start and end seconds, or inclusive segment numbers from and to.",
        json!({"start":seconds,"end":seconds,"from":row,"to":row,"page":page}),
        &[],
        Read(Transcript, Timeline, timeline),
    ));
    tools.push(AgentTool::new(
        "read_notes",
        "List notes, or read a note or side note by N/S ID.",
        json!({"id":string(),"page":page}),
        &[],
        Read(Notes, NoteOrCatalog, notes),
    ));
    tools.push(AgentTool::new(
        "find_speaker",
        "Read turns for an exact speaker label.",
        json!({"query":string(),"page":page}),
        &["query"],
        Read(Transcript, Speaker, speaker),
    ));
    tools.push(AgentTool::new(
        "speaker_statistics",
        "Total labeled segments and speaking seconds per speaker.",
        json!({"page":page}),
        &[],
        Read(Transcript, Speaker, statistics),
    ));
    tools.push(AgentTool::new(
        "count_occurrences",
        "Count non-overlapping literal text, case insensitive, in transcript or notes-only scope.",
        json!({"query":string()}),
        &["query"],
        Read(Any, Literal, count),
    ));
    tools.push(AgentTool::new(
        "find_quotes",
        "Get original timestamped wording containing a literal phrase.",
        json!({"query":string(),"page":page}),
        &["query"],
        Read(Any, Verbatim, quotes),
    ));
}

fn page(args: &Value) -> usize {
    args["page"].as_u64().unwrap_or(0) as usize
}
fn query(args: &Value) -> &str {
    args["query"].as_str().unwrap().trim()
}

fn search(lib: &Library, args: &Value) -> Result<Value> {
    lib.search(query(args), args["id"].as_str().unwrap_or(""), page(args))
}

fn passage(lib: &Library, args: &Value) -> Result<Value> {
    lib.passage(
        args["id"].as_str().ok_or(INVALID)?,
        args["radius"].as_u64().unwrap_or(1) as usize,
        page(args),
    )
}

fn timeline(lib: &Library, args: &Value) -> Result<Value> {
    let bounds = (
        args["from"].as_u64(),
        args["to"].as_u64(),
        args["start"].as_f64(),
        args["end"].as_f64(),
    );
    match bounds {
        (Some(from), Some(to), None, None) if from <= to => {
            lib.timeline(from as usize, to as usize, 0., f64::MAX, page(args))
        }
        (None, None, Some(start), Some(end)) if start <= end => {
            lib.timeline(0, usize::MAX, start, end, page(args))
        }
        _ => Err(INVALID.into()),
    }
}

fn notes(lib: &Library, args: &Value) -> Result<Value> {
    match args["id"].as_str() {
        None => lib.note_titles(page(args)),
        Some(id) if id.starts_with(['N', 'S']) => lib.passage(id, 0, page(args)),
        _ => Err(INVALID.into()),
    }
}

fn speaker(lib: &Library, args: &Value) -> Result<Value> {
    lib.speaker(query(args), page(args))
}
fn statistics(lib: &Library, args: &Value) -> Result<Value> {
    lib.speaker_statistics(page(args))
}
fn count(lib: &Library, args: &Value) -> Result<Value> {
    lib.literal(query(args), false, 0)
}
fn quotes(lib: &Library, args: &Value) -> Result<Value> {
    lib.literal(query(args), true, page(args))
}
