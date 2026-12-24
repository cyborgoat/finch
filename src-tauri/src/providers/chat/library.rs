//! Local index built from the existing, scope-filtered recording snapshot.
//! Model-supplied identifiers never address SQLite or the filesystem.
use super::*;
use crate::store::chat::Mention;
use std::collections::HashSet;

struct Piece {
    id: String,
    value: Value,
    searchable: String,
    span: Option<(f64, f64)>,
    cost: usize,
    bytes: std::ops::Range<usize>,
}

pub(super) struct Library {
    pieces: Vec<Piece>,
    pub index: Option<std::sync::Arc<crate::variants::Index>>,
    focus: Option<String>,
    pub metadata: Value,
    pub priority: Vec<String>,
    pub pin_focus: bool,
    pub limit: usize,
    pub proofread: proofread::Mode,
    pub vocabulary: Vec<vocabulary::Spelling>,
}

// Accept the same minute:second and hour:minute:second labels used by the player.
fn timestamp(word: &str) -> Option<f64> {
    let mut parts = word.split(':').rev();
    let seconds = parts.next()?.parse::<u32>().ok()?;
    let minutes = parts.next()?.parse::<u32>().ok()?;
    let hours = parts.next().map(str::parse::<u32>).transpose().ok()?;
    if seconds >= 60 || (hours.is_some() && minutes >= 60) || parts.next().is_some() {
        return None;
    }
    Some(hours.unwrap_or(0) as f64 * 3600. + minutes as f64 * 60. + seconds as f64)
}

fn terms(query: &str) -> HashSet<String> {
    let mut terms = HashSet::new();
    for word in query.unicode_words() {
        let word = word.to_lowercase();
        if !matches!(
            word.as_str(),
            "the"
                | "and"
                | "are"
                | "how"
                | "was"
                | "did"
                | "for"
                | "what"
                | "were"
                | "about"
                | "this"
                | "的"
                | "了"
                | "是"
                | "吗"
                | "有"
                | "么"
                | "什"
        ) {
            terms.insert(word);
        }
    }
    for (a, b) in query.chars().zip(query.chars().skip(1)) {
        if ('一'..='鿿').contains(&a) && ('一'..='鿿').contains(&b) {
            terms.insert(format!("{a}{b}"));
        }
    }
    terms
}

pub(super) fn mentions(record: &Recording, scope: Scope, ids: &[String]) -> Result<Vec<Mention>> {
    if !ids.is_empty() && !matches!(scope, Scope::All | Scope::Notes) {
        return Err("Switch to a scope that includes notes.".into());
    }
    let mut seen = HashSet::new();
    ids.iter()
        .filter(|id| seen.insert(*id))
        .map(|id| {
            let note = record
                .notes
                .iter()
                .find(|n| &n.id == id && !n.body.trim().is_empty())
                .ok_or("A referenced note is no longer available.")?;
            Ok(Mention {
                id: id.clone(),
                title: note.title.clone(),
            })
        })
        .collect()
}

impl Library {
    pub fn new(record: &Recording, evidence: Value, mentions: &[Mention], limit: usize) -> Self {
        let mut pieces = vec![];
        let mut focus = None;
        let mut counts = [0usize; 3];
        let mut priority = vec![];
        let mut named = vec![];
        for mention in mentions {
            if let Some(i) = record.notes.iter().position(|n| n.id == mention.id) {
                let id = format!("N{}", i + 1);
                named.push(json!({"id":id,"title":mention.title}));
                priority.push(id);
            }
        }
        let Value::Array(items) = evidence else {
            unreachable!()
        };
        for mut item in items {
            let id = if let Some(f) = item.get("focus") {
                if let Some(id) = f["note"].as_str().or_else(|| f["row"].as_str()) {
                    focus = Some(id.to_owned());
                    continue;
                }
                focus = Some("F".into());
                "F".to_owned()
            } else {
                item[0]
                    .as_str()
                    .or_else(|| item["id"].as_str())
                    .unwrap()
                    .to_owned()
            };
            match id.as_bytes()[0] {
                b'T' => counts[0] += 1,
                b'N' => counts[1] += 1,
                b'S' => counts[2] += 1,
                _ => {}
            }
            // Keep the source ID on every page, including an unsegmented T0.
            let text = if item.is_array() {
                item[3].take()
            } else if id == "F" {
                item["focus"]["draft"].take()
            } else {
                item["text"].take()
            };
            let mut text = text.as_str().unwrap_or("").to_owned();
            if let Some(quote) = item
                .as_object_mut()
                .and_then(|o| o.remove("original_quote"))
            {
                text.push_str("\nOriginal quote: ");
                text.push_str(quote.as_str().unwrap_or(""));
            }
            let segment = id
                .strip_prefix('T')
                .and_then(|row| row.parse::<usize>().ok()?.checked_sub(1))
                .and_then(|index| record.transcript.segments.get(index));
            let label = segment
                .and_then(|seg| seg.speaker.as_deref())
                .or_else(|| item["title"].as_str())
                .unwrap_or("");
            let chunks = review::split(&text, (limit * 3 / 4).max(32));
            let mut byte = 0;
            for (i, chunk) in chunks
                .iter()
                .copied()
                .chain(text.is_empty().then_some(""))
                .enumerate()
            {
                let mut data = item.clone();
                if item.is_array() {
                    data[3] = chunk.into();
                } else if id == "F" {
                    data["focus"]["draft"] = chunk.into();
                } else {
                    data["text"] = chunk.into();
                }
                if chunks.len() > 1 {
                    data = json!({"part":i+1,"parts":chunks.len(),"source":data});
                }
                let cost = context::tokens(&data.to_string()) + 2;
                pieces.push(Piece {
                    id: id.clone(),
                    value: data,
                    searchable: format!("{label} {chunk}").to_lowercase(),
                    span: segment.map(|seg| (seg.start, seg.end)),
                    cost,
                    bytes: byte..byte + chunk.len(),
                });
                byte += chunk.len();
            }
        }
        let metadata = json!({"segments":counts[0],"notes":counts[1],"side_notes":counts[2],
            "seconds":record.audio.duration,"mentioned":named,"focus":focus});
        Self {
            pieces,
            index: None,
            focus,
            metadata,
            priority,
            limit,
            pin_focus: false,
            proofread: proofread::Mode::Disabled,
            vocabulary: vec![],
        }
    }

    pub fn can_replace_focus(&self, selected: &[Value]) -> bool {
        let Some(id) = self.focus.as_ref() else {
            return false;
        };
        let mut target = self.pieces.iter().filter(|p| &p.id == id).peekable();
        target.peek().is_some() && target.all(|p| selected.contains(&p.value))
    }

    pub fn transcript_parts(&self) -> impl Iterator<Item = (usize, &str)> {
        self.pieces.iter().filter_map(|p| {
            let id = p.id.strip_prefix('T')?.parse().ok()?;
            let value = p.value.get("source").unwrap_or(&p.value);
            let text = value.get(3).or_else(|| value.get("text"))?.as_str()?;
            Some((id, text))
        })
    }

    pub fn review_pages(&self, recap: bool) -> Vec<String> {
        // The side-note shortcut only needs annotations and their spoken context.
        let linked: HashSet<_> = self
            .pieces
            .iter()
            .filter_map(|p| {
                let source = p.value.get("source").unwrap_or(&p.value);
                source["segment"].as_str()
            })
            .collect();
        let rows = self.pieces.iter().filter(|p| {
            !recap
                || p.id.starts_with('S')
                || linked.contains(p.id.as_str())
                || self.priority.contains(&p.id)
        });
        review::batches(rows.map(|p| p.value.to_string()), self.limit)
    }

    // Limit expansion to distinctive terms and keep every hit scoped to the
    // exact transcript piece the caller is allowed to read.
    fn variant_hits(
        &self,
        query: &str,
        keywords: &HashSet<String>,
    ) -> std::collections::HashMap<String, Vec<crate::variants::Hit>> {
        let mut rows = std::collections::HashMap::<String, Vec<crate::variants::Hit>>::new();
        let Some(ix) = &self.index else { return rows };
        let mut targets = Vec::new();
        let mut add = |term: &str| {
            if targets.len() < 12
                && crate::variants::valid(term)
                && !targets.iter().any(|s| s == term)
            {
                targets.push(term.to_owned());
            }
        };
        for quoted in query.split(['"', '“', '”', '「', '」']).skip(1).step_by(2) {
            add(quoted.trim())
        }
        for e in &self.vocabulary {
            let term = e.term.to_lowercase();
            if keywords.contains(&term)
                || query == term
                || (term.chars().count() >= 2
                    && term.contains(|c| ('一'..='鿿').contains(&c))
                    && query.contains(&term))
            {
                add(&term);
            }
        }
        if query.split_whitespace().count() <= 3 && query.chars().count() >= 2 && keywords.len() > 1
        {
            add(query)
        }
        for word in query.unicode_words() {
            if keywords.contains(word)
                && word.len() >= 4
                && word.is_ascii()
                && word.chars().any(char::is_alphabetic)
                && !matches!(
                    word,
                    "would"
                        | "could"
                        | "please"
                        | "discuss"
                        | "said"
                        | "tell"
                        | "from"
                        | "they"
                        | "have"
                        | "with"
                        | "will"
                        | "were"
                        | "when"
                        | "their"
                        | "there"
                        | "which"
                )
            {
                add(word)
            }
        }
        for (a, b) in query.chars().zip(query.chars().skip(1)) {
            if ('一'..='鿿').contains(&a)
                && ('一'..='鿿').contains(&b)
                && !matches!(a, '的' | '是' | '在' | '了' | '吗')
            {
                add(&format!("{a}{b}"))
            }
        }
        for target in targets {
            for hit in ix.search(&target, &self.vocabulary) {
                rows.entry(format!("T{}", hit.id)).or_default().push(hit)
            }
        }
        rows
    }

    pub fn read(&self, name: &str, args: &Value) -> Result<Value> {
        let invalid = "Invalid tool arguments.";
        let page = args
            .get("page")
            .map_or(Some(0), Value::as_u64)
            .ok_or(invalid)?;
        let query = args["query"].as_str().unwrap_or("").trim().to_lowercase();
        if args.get("id").is_some_and(|id| !id.is_string())
            || args.as_object().is_none_or(|obj| {
                obj.keys().any(|key| match key.as_str() {
                    "page" => false,
                    "id" => !matches!(name, "read_note" | "read_side_notes" | "search_recording"),
                    "query" => name != "search_recording",
                    "from" | "to" | "start" | "end" => name != "read_transcript",
                    _ => true,
                })
            })
        {
            return Err(invalid.into());
        }
        let keywords = terms(&query);
        let times: Vec<_> = query
            .split(|c: char| !c.is_ascii_digit() && c != ':')
            .filter_map(timestamp)
            .collect();
        let id = args["id"].as_str().unwrap_or("");
        let mut ranked = Vec::new();
        let mut listed = HashSet::new();
        let bound = |key: &str, default| {
            args.get(key)
                .map_or(Some(default), Value::as_f64)
                .filter(|n| *n >= 0.)
                .ok_or(invalid)
        };
        let (start, end) = (bound("start", 0.)?, bound("end", f64::MAX)?);
        let (from, to) = (bound("from", 0.)?, bound("to", f64::MAX)?);
        if start > end
            || from > to
            || !args.is_object()
            || (name == "search_recording" && (query.is_empty() || query.len() > 512))
            || (name == "read_note" && !id.starts_with('N'))
            || !matches!(
                name,
                "list_notes"
                    | "read_note"
                    | "read_focus"
                    | "read_transcript"
                    | "read_side_notes"
                    | "search_recording"
            )
        {
            return Err(invalid.into());
        }
        let variants = if name == "search_recording" && (id.is_empty() || id.starts_with('T')) {
            self.variant_hits(&query, &keywords)
        } else {
            Default::default()
        };
        for p in &self.pieces {
            let mut similar = false;
            let source = p.value.get("source").unwrap_or(&p.value);
            let mut score = 0;
            match name {
                "list_notes" if p.id.starts_with('N') && listed.insert(&p.id) => {
                    let entry = json!({"id":p.id,"title":source["title"]});
                    let cost = context::tokens(&entry.to_string()) + 2;
                    ranked.push((score, cost, std::borrow::Cow::Owned(entry), false));
                    continue;
                }
                "read_note" if p.id == id => {}
                "read_side_notes"
                    if p.id.starts_with('S')
                        && (id.is_empty() || p.id == id || source["segment"] == id) => {}
                "read_focus"
                    if self.focus.as_ref().is_some_and(|f| {
                        &p.id == f || source["segment"].as_str() == Some(f.as_str())
                    }) => {}
                "read_transcript" if p.id.starts_with('T') => {
                    let (begin, finish) = p.span.unwrap_or_default();
                    let row = p.id[1..].parse::<f64>().unwrap_or_default();
                    if finish < start || begin > end || row < from || row > to {
                        continue;
                    }
                }
                "search_recording" => {
                    if !id.is_empty() && p.id != id {
                        continue;
                    }
                    let lexical = keywords
                        .iter()
                        .filter(|k| p.searchable.contains(k.as_str()))
                        .count()
                        + if p.searchable.contains(&query) { 10 } else { 0 };
                    let best = variants
                        .get(&p.id)
                        .into_iter()
                        .flatten()
                        .filter(|hit| p.bytes.contains(&hit.byte))
                        .map(|hit| match hit.category {
                            "exact" => 50,
                            "format" | "vocabulary" => 40,
                            "spelling" => 30,
                            _ => 20,
                        })
                        .max()
                        .unwrap_or(0);
                    score = if p.searchable.contains(&query) {
                        60 + lexical.min(9)
                    } else {
                        best + lexical.min(9)
                    };
                    similar = best > 0 && best < 50 && score < 60;
                    if keywords.contains(&p.id.to_ascii_lowercase())
                        || p.span.is_some_and(|(start, end)| {
                            times.iter().any(|&at| start.floor() <= at && at <= end)
                        })
                    {
                        score += 100;
                    }
                    if score == 0 {
                        continue;
                    }
                }
                _ => continue,
            }
            ranked.push((score, p.cost, std::borrow::Cow::Borrowed(&p.value), similar));
        }
        if name == "search_recording" {
            ranked.sort_by_key(|v| std::cmp::Reverse(v.0));
        }
        let mut items = vec![];
        let mut used = 0;
        let mut index = 0;
        let mut rows = 0;
        let mut next = None;
        let mut approximate = 0;
        for (_, cost, value, similar) in ranked {
            if used > 0 && (used + cost > self.limit || (name == "search_recording" && rows == 8)) {
                if index == page {
                    next = Some(index + 1);
                    break;
                }
                index += 1;
                used = 0;
                rows = 0;
            }
            rows += 1;
            used += cost;
            if index == page {
                if cost > self.limit {
                    return Err("Source metadata exceeds the read limit.".into());
                }
                if similar {
                    approximate += 1;
                }
                items.push(value.into_owned());
            }
        }
        let mut result = json!({"items":items,"next_page":next});
        if approximate > 0 {
            result["similar"] = json!(approximate)
        }
        Ok(result)
    }
}
