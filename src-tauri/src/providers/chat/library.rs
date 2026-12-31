//! Local index built from the existing, scope-filtered recording snapshot.
//! Model-supplied identifiers never address SQLite or the filesystem.
use super::*;
use crate::store::chat::Mention;
use std::collections::HashSet;

struct Piece {
    id: String,
    value: Value,
    searchable: String,
    text_start: usize,
    span: Option<(f64, f64)>,
    cost: usize,
    bytes: std::ops::Range<usize>,
}

pub(super) struct Library {
    pieces: Vec<Piece>,
    pub cancel: CancellationToken,
    locations: std::collections::HashMap<String, std::ops::Range<usize>>,
    focus: Option<String>,
    pub metadata: Value,
    pub priority: Vec<String>,
    pub pin_focus: bool,
    pub snapshot: Option<crate::variants::Snapshot>,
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

pub(super) fn terms(query: &str) -> HashSet<String> {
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
                | "we"
                | "is"
                | "in"
                | "a"
                | "of"
                | "on"
                | "to"
                | "it"
                | "who"
                | "say"
                | "said"
                | "they"
                | "discuss"
                | "talk"
                | "talked"
                | "when"
                | "please"
                | "tell"
                | "me"
                | "you"
                | "can"
                | "could"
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
        let mut locations = std::collections::HashMap::new();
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
            let label = label.to_lowercase();
            let chunks = review::split(&text, (limit * 3 / 4).max(32));
            let first = pieces.len();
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
                    text_start: label.len() + 1,
                    searchable: format!("{label} {}", chunk.to_lowercase()),
                    span: segment.map(|seg| (seg.start, seg.end)),
                    cost,
                    bytes: byte..byte + chunk.len(),
                });
                byte += chunk.len();
            }
            locations.insert(id, first..pieces.len());
        }
        let metadata = json!({"segments":counts[0],"notes":counts[1],"side_notes":counts[2],
            "seconds":record.audio.duration,"mentioned":named,"focus":focus});
        Self {
            pieces,
            cancel: CancellationToken::new(),
            locations,
            focus,
            metadata,
            priority,
            limit,
            pin_focus: false,
            snapshot: None,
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

    pub fn referenced(&self, ids: &HashSet<&str>) -> Vec<Value> {
        let mut ranges: Vec<_> = ids
            .iter()
            .filter_map(|id| self.locations.get(*id).cloned())
            .collect();
        ranges.sort_by_key(|range| range.start);
        ranges
            .into_iter()
            .flat_map(|range| &self.pieces[range])
            .map(|p| p.value.clone())
            .collect()
    }

    // Pack complete source fragments, preserving their original citation IDs.
    pub fn material(&self, recap: bool, spoken: bool) -> Vec<&Value> {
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
        let transcript = spoken && self.metadata["segments"] != 0;
        rows.filter(|p| !transcript || p.id.starts_with('T'))
            .map(|p| &p.value)
            .collect()
    }

    // Stratify by position. Prefer substantive topic/speaker changes within
    // each interval, keeping both ends and never joining nonadjacent quotes.
    pub fn overview(&self, limit: usize) -> (Vec<Value>, bool) {
        let rows: Vec<_> = self
            .pieces
            .iter()
            .filter(|p| self.metadata["segments"] == 0 || p.id.starts_with('T'))
            .collect();
        let total: usize = rows.iter().map(|p| p.cost).sum();
        if total <= limit {
            return (rows.iter().map(|p| p.value.clone()).collect(), false);
        }
        let mut left = limit.min(6144);
        let mut chosen = std::collections::BTreeSet::new();
        let mut speakers = HashSet::new();
        let add = |i: usize,
                   left: &mut usize,
                   chosen: &mut std::collections::BTreeSet<usize>,
                   speakers: &mut HashSet<String>| {
            if rows[i].cost <= *left && chosen.insert(i) {
                *left -= rows[i].cost;
                speakers.insert(
                    rows[i]
                        .value
                        .get(2)
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string(),
                );
            }
        };
        add(0, &mut left, &mut chosen, &mut speakers);
        add(rows.len() - 1, &mut left, &mut chosen, &mut speakers);
        let bins = (left / total.div_ceil(rows.len()).max(128))
            .clamp(1, 48)
            .min(rows.len());
        for k in 0..bins {
            let allowance = left / (bins - k);
            let span = (k * rows.len() / bins)..((k + 1) * rows.len() / bins);
            let best = span
                .filter(|i| rows[*i].cost <= allowance && !chosen.contains(i))
                .max_by_key(|i| {
                    let piece = rows[*i];
                    let speaker = piece.value.get(2).and_then(Value::as_str);
                    let transition = [
                        "next",
                        "decided",
                        "agreed",
                        "topic",
                        "接下来",
                        "决定",
                        "议题",
                        "另外",
                    ]
                    .iter()
                    .any(|t| piece.searchable.contains(t));
                    piece.cost.min(80)
                        + 40 * usize::from(transition)
                        + 30 * usize::from(!speakers.contains(speaker.unwrap_or("")))
                });
            if let Some(i) = best {
                add(i, &mut left, &mut chosen, &mut speakers);
            }
        }
        (
            chosen.into_iter().map(|i| rows[i].value.clone()).collect(),
            true,
        )
    }

    // Limit expansion to distinctive terms and keep every hit scoped to the
    // exact transcript piece the caller is allowed to read.
    fn variant_hits(
        &self,
        query: &str,
        keywords: &HashSet<String>,
    ) -> std::collections::HashMap<String, Vec<crate::variants::Hit>> {
        let mut rows = std::collections::HashMap::<String, Vec<crate::variants::Hit>>::new();
        let Some(snapshot) = &self.snapshot else {
            return rows;
        };
        let ix = snapshot.resolve();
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
            if self.cancel.is_cancelled() {
                break;
            }
            for hit in ix.search(&target, &self.vocabulary) {
                rows.entry(format!("T{}", hit.id)).or_default().push(hit)
            }
        }
        rows
    }

    // All IDs and ranges refer exclusively to this scope-filtered snapshot.
    pub fn passage(&self, id: &str, radius: usize, page: usize) -> Result<Value> {
        let range = self.locations.get(id).ok_or("Invalid source ID.")?;
        let mut pieces: Vec<_> = self.pieces[range.clone()].iter().collect();
        if let Some(row) = id.strip_prefix('T').and_then(|n| n.parse::<usize>().ok()) {
            for i in row.saturating_sub(radius)..=row.saturating_add(radius) {
                if i == row {
                    continue;
                }
                if let Some(r) = self.locations.get(&format!("T{i}")) {
                    pieces.extend(&self.pieces[r.clone()]);
                }
            }
        }
        self.page(pieces.into_iter(), page)
    }

    pub fn speaker_statistics(&self, page: usize) -> Result<Value> {
        let mut stats = std::collections::BTreeMap::new();
        for p in &self.pieces {
            self.check_cancelled()?;
            if p.bytes.start != 0 {
                continue;
            }
            let row = p.value.get("source").unwrap_or(&p.value);
            if let (Some((start, end)), Some(speaker)) =
                (p.span, row[2].as_str().filter(|s| !s.is_empty()))
            {
                let entry = stats.entry(speaker).or_insert((0usize, 0., &p.id));
                entry.0 += 1;
                entry.1 += (end - start).max(0.);
            }
        }
        let total = stats.len();
        let items:Vec<_>=stats.into_iter().skip(page*32).take(32).map(|(speaker,(segments,seconds,id))|json!({"speaker":speaker,"segments":segments,"seconds":seconds,"id":id})).collect();
        Ok(
            json!({"items":items,"total_speakers":total,"next_page":((page+1)*32<total).then_some(page+1)}),
        )
    }

    pub fn speaker(&self, query: &str, page: usize) -> Result<Value> {
        let query = query.to_lowercase();
        self.page(
            self.pieces.iter().filter(|p| {
                let row = p.value.get("source").unwrap_or(&p.value);
                row[2].as_str().is_some_and(|s| s.to_lowercase() == query)
            }),
            page,
        )
    }

    pub fn literal(&self, query: &str, quotes: bool, page: usize) -> Result<Value> {
        let query = query.to_lowercase();
        // Count once per original source, including matches across page boundaries.
        let mut count = 0;
        let mut matches = vec![];
        for group in self.pieces.chunk_by(|a, b| a.id == b.id) {
            self.check_cancelled()?;
            let first = &group[0];
            if !first.id.starts_with('T') && self.metadata["segments"] != 0 {
                continue;
            }
            let text = group
                .iter()
                .map(|p| {
                    let row = p.value.get("source").unwrap_or(&p.value);
                    row[3]
                        .as_str()
                        .or_else(|| row["text"].as_str())
                        .unwrap_or("")
                })
                .collect::<String>();
            let hits = text.to_lowercase().matches(&query).count();
            if hits == 0 {
                continue;
            }
            count += hits;
            if quotes || matches.len() < 3 {
                let before = matches.len();
                matches.extend(
                    group
                        .iter()
                        .filter(|p| {
                            let row = p.value.get("source").unwrap_or(&p.value);
                            row[3]
                                .as_str()
                                .or_else(|| row["text"].as_str())
                                .is_some_and(|s| s.to_lowercase().contains(&query))
                        })
                        .take(if quotes { usize::MAX } else { 1 }),
                );
                if matches.len() == before {
                    // A hit can straddle two text fragments of one source.
                    for pair in group.windows(2) {
                        let start = pair[0].bytes.start;
                        let end = pair[1].bytes.end;
                        if text
                            .get(start..end)
                            .is_some_and(|s| s.to_lowercase().contains(&query))
                        {
                            matches.extend(pair);
                            break;
                        }
                    }
                }
            }
        }
        let mut result = self.page(matches.into_iter(), page)?;
        result["literal_count"] = json!(count);
        result["scope"] = json!(if self.metadata["segments"] != 0 {
            "transcript"
        } else {
            "notes"
        });
        Ok(result)
    }

    fn page<'a>(&self, pieces: impl Iterator<Item = &'a Piece>, requested: usize) -> Result<Value> {
        let mut items = vec![];
        let (mut used, mut rows, mut page) = (0, 0, 0);
        for p in pieces {
            self.check_cancelled()?;
            if p.cost > self.limit {
                return Err("Source metadata exceeds the read limit.".into());
            }
            if used + p.cost > self.limit || rows == 8 {
                if page == requested {
                    return Ok(json!({"items":items,"next_page":page+1}));
                }
                used = 0;
                rows = 0;
                page += 1;
            }
            used += p.cost;
            rows += 1;
            if page == requested {
                items.push(&p.value)
            }
        }
        Ok(json!({"items":items}))
    }

    fn check_cancelled(&self) -> Result<()> {
        if self.cancel.is_cancelled() {
            return Err("Cancelled.".into());
        }
        Ok(())
    }

    pub fn focus(&self) -> Result<Value> {
        self.page(
            self.pieces.iter().filter(|p| {
                let source = p.value.get("source").unwrap_or(&p.value);
                self.focus
                    .as_ref()
                    .is_some_and(|f| &p.id == f || source["segment"].as_str() == Some(f.as_str()))
            }),
            0,
        )
    }

    pub fn timeline(
        &self,
        from: usize,
        to: usize,
        start: f64,
        end: f64,
        page: usize,
    ) -> Result<Value> {
        self.page(
            self.pieces.iter().filter(|p| {
                let Some(row) = p.id.strip_prefix('T').and_then(|s| s.parse::<usize>().ok()) else {
                    return false;
                };
                let (begin, finish) = p.span.unwrap_or_default();
                (from..=to).contains(&row) && finish >= start && begin <= end
            }),
            page,
        )
    }

    pub fn note_titles(&self, page: usize) -> Result<Value> {
        let mut entries = vec![];
        for p in self
            .pieces
            .iter()
            .filter(|p| p.id.starts_with('N') && p.bytes.start == 0)
        {
            self.check_cancelled()?;
            let source = p.value.get("source").unwrap_or(&p.value);
            let entry = json!({"id":p.id,"title":source["title"]});
            let cost = context::tokens(&entry.to_string()) + 2;
            entries.push((0, cost, std::borrow::Cow::Owned(entry), false));
        }
        self.ranked_page(entries, page)
    }

    pub fn search_terms(&self, input: &[Value], page: usize) -> Result<Value> {
        let mut terms = Vec::new();
        for item in input {
            let term = item.as_str().unwrap_or("").trim().to_lowercase();
            if !crate::variants::valid(&term) {
                return Err("Invalid term".into());
            }
            if !terms.contains(&term) {
                terms.push(term);
            }
        }
        let mut hits = std::collections::BTreeMap::<usize, (u16, u16)>::new();
        if let Some(snapshot) = &self.snapshot {
            let ix = snapshot.resolve();
            for (n, term) in terms.iter().enumerate() {
                self.check_cancelled()?;
                for hit in ix.search(term, &self.vocabulary) {
                    let Some(range) = self.locations.get(&format!("T{}", hit.id)) else {
                        continue;
                    };
                    let at = range.start
                        + self.pieces[range.clone()].partition_point(|p| p.bytes.end <= hit.byte);
                    if at >= range.end {
                        continue;
                    }
                    let entry = hits.entry(at).or_default();
                    if hit.category == "exact" {
                        entry.0 |= 1 << n;
                    } else {
                        entry.1 |= 1 << n;
                    }
                }
            }
        }
        // One pass over speech for literal text, including punctuation and identifiers.
        for (i, p) in self.pieces.iter().enumerate() {
            self.check_cancelled()?;
            if !p.id.starts_with('T') {
                continue;
            }
            let text = &p.searchable[p.text_start..];
            for (n, term) in terms.iter().enumerate() {
                if text.contains(term) {
                    hits.entry(i).or_default().0 |= 1 << n;
                }
            }
        }
        let mut ranked: Vec<_> = hits
            .iter()
            .map(|(&i, &(literal, similar))| {
                let p = &self.pieces[i];
                (
                    literal.count_ones() as usize * 4 + similar.count_ones() as usize,
                    p.cost,
                    std::borrow::Cow::Borrowed(&p.value),
                    literal == 0,
                )
            })
            .collect();
        ranked.sort_by_key(|item| std::cmp::Reverse(item.0));
        let mut result = self.ranked_page(ranked, page)?;
        let mut grouped = vec![];
        for (n, term) in terms.iter().enumerate() {
            let mut exact = vec![];
            let mut similar = vec![];
            for item in result["items"].as_array().unwrap() {
                let Some(id) = tools::source_id(item) else {
                    continue;
                };
                let Some(range) = self.locations.get(id) else {
                    continue;
                };
                let part = item["part"].as_u64().unwrap_or(1) as usize;
                if let Some((literal, variants)) = hits.get(&(range.start + part - 1)) {
                    if literal & (1 << n) != 0 && !exact.contains(&id) {
                        exact.push(id);
                    }
                    if variants & (1 << n) != 0 && !similar.contains(&id) {
                        similar.push(id);
                    }
                }
            }
            grouped.push(json!({"term":term,"literal":exact,"similar":similar}));
        }
        result["matches"] = json!(grouped);
        Ok(result)
    }

    pub fn search(&self, query: &str, id: &str, page: usize) -> Result<Value> {
        let query = query.trim().to_lowercase();
        let keywords = terms(&query);
        let times: Vec<_> = query
            .split(|c: char| !c.is_ascii_digit() && c != ':')
            .filter_map(timestamp)
            .collect();
        let mut ranked = vec![];
        let variants = if id.is_empty() || id.starts_with('T') {
            self.variant_hits(&query, &keywords)
        } else {
            Default::default()
        };
        let candidates = if id.is_empty() {
            &self.pieces[..]
        } else {
            let range = self.locations.get(id).ok_or("Invalid source ID.")?;
            &self.pieces[range.clone()]
        };
        for p in candidates {
            self.check_cancelled()?;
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
            let mut score = if p.searchable.contains(&query) {
                60 + lexical.min(9)
            } else {
                best + lexical.min(9)
            };
            let similar = best > 0 && best < 50 && score < 60;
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
            ranked.push((score, p.cost, std::borrow::Cow::Borrowed(&p.value), similar));
        }
        ranked.sort_by_key(|v| std::cmp::Reverse(v.0));
        self.ranked_page(ranked, page)
    }

    fn ranked_page(
        &self,
        mut ranked: Vec<(usize, usize, std::borrow::Cow<'_, Value>, bool)>,
        page: usize,
    ) -> Result<Value> {
        // Explicit source and time references outrank incidental word matches.
        if ranked.first().is_some_and(|item| item.0 >= 100) {
            ranked.retain(|item| item.0 >= 100);
        }
        let mut items = vec![];
        let mut used = 0;
        let mut index = 0;
        let mut rows = 0;
        let mut next = None;
        let mut approximate = 0;
        for (_, cost, value, similar) in ranked {
            if used > 0 && (used + cost > self.limit || rows == 8) {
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
