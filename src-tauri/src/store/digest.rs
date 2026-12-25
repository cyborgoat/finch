//! Local extractive memory. Source excerpts belong to the recording. References
//! learned from conversations belong only to their thread, scope and revision.
use super::*;
use serde_json::{json, Value};

#[derive(Default, Serialize, Deserialize)]
pub struct Digest {
    pub spoken: Vec<Value>,
    pub notes: Vec<Value>,
    pub spoken_shortened: bool,
    pub notes_shortened: bool,
}

fn excerpt(text: &str, limit: usize) -> (&str, bool) {
    match text.char_indices().nth(limit) {
        None => (text, false),
        Some((end, _)) => {
            let slice = &text[..end];
            let boundary = slice
                .rmatch_indices(['.', '!', '?', '。', '！', '？', '\n', ' '])
                .find(|(at, _)| *at > end / 2)
                .map_or(end, |(at, c)| at + c.len());
            (&text[..boundary], true)
        }
    }
}

fn turn(i: usize, s: &Segment) -> (Value, bool) {
    let (text, cut) = excerpt(&s.text, 300);
    let mut row = json!([format!("T{}", i + 1), s.start, s.speaker, text]);
    if s.approximate {
        row.as_array_mut().unwrap().push("estimated".into())
    }
    (row, cut)
}

impl Digest {
    fn build(r: &Recording) -> Self {
        let mut result = Self::default();
        let rows = &r.transcript.segments;
        let bins = rows.len().min(24);
        result.spoken_shortened = rows.len() > bins;
        // Preserve the opening and closing turns. Elsewhere favor substantive
        // statements, decisions and dates from each interval.
        for k in 0..bins {
            let range = k * rows.len() / bins..(k + 1) * rows.len() / bins;
            let best = range
                .max_by_key(|&i| {
                    let s = &rows[i];
                    if s.text.trim().is_empty() {
                        return 0;
                    }
                    if i == 0 || i + 1 == rows.len() {
                        return 1000;
                    }
                    let text = s.text[..s.text.floor_char_boundary(400)].to_ascii_lowercase();
                    let key = [
                        "agreed",
                        "decided",
                        "deadline",
                        "next step",
                        "will ",
                        "plan to",
                        "决定",
                        "计划",
                        "下一步",
                        "截止",
                        "负责",
                        "确认",
                        "议题",
                    ]
                    .iter()
                    .any(|term| text.contains(term));
                    text.len().min(100)
                        + 100 * usize::from(key)
                        + 25 * usize::from(text.contains(|c: char| c.is_ascii_digit()))
                })
                .unwrap();
            if !rows[best].text.trim().is_empty() {
                let (row, cut) = turn(best, &rows[best]);
                result.spoken_shortened |= cut;
                result.spoken.push(row);
            }
        }
        if result.spoken.is_empty() && !r.transcript.text.trim().is_empty() {
            // Untimed recordings have only a single citation. Preserve
            // separate excerpts rather than joining distant quotes.
            let text = &r.transcript.text;
            let count = text.len().div_ceil(900).min(12);
            for i in 0..count {
                let start = text.floor_char_boundary(i * text.len() / count);
                let end = text.floor_char_boundary((i + 1) * text.len() / count);
                let (passage, cut) = excerpt(&text[start..end], 600);
                result.spoken_shortened |= cut;
                result.spoken.push(json!({"id":"T0","text":passage}));
            }
        }
        result.notes_shortened = r.notes.len() > 6 || r.side_notes.len() > 8;
        for (i, n) in r.notes.iter().take(6).enumerate() {
            if n.body.trim().is_empty() {
                continue;
            }
            let (body, cut) = excerpt(&n.body, if i == 0 { 1400 } else { 300 });
            result.notes_shortened |= cut;
            result
                .notes
                .push(json!({"id":format!("N{}",i+1),"title":excerpt(&n.title,100).0,"text":body}));
        }
        for (i, n) in r.side_notes.iter().take(8).enumerate() {
            let (body, cut) = excerpt(&n.body, 160);
            let (quote, short) = excerpt(&n.quote, 100);
            result.notes_shortened |= cut || short;
            result
                .notes
                .push(json!({"id":format!("S{}",i+1),"text":body,"original_quote":quote}));
        }
        result
    }

    // Bring recently discussed passages back into the digest without treating
    // a generated answer or an unaccepted edit as a source.
    pub fn recall(&mut self, r: &Recording, ids: &[String]) {
        for id in ids.iter().take(12) {
            let Some(index) = id
                .get(1..)
                .and_then(|v| v.parse::<usize>().ok())
                .and_then(|v| v.checked_sub(1))
            else {
                continue;
            };
            if self.spoken.iter().any(|v| v[0] == *id) || self.notes.iter().any(|v| v["id"] == *id)
            {
                continue;
            }
            match id.as_bytes()[0] {
                b'T' => {
                    if let Some(s) = r.transcript.segments.get(index) {
                        self.spoken.push(turn(index, s).0)
                    }
                }
                b'N' => {
                    if let Some(n) = r.notes.get(index) {
                        self.notes.push(json!({"id":id,"title":excerpt(&n.title,100).0,"text":excerpt(&n.body,300).0}))
                    }
                }
                b'S' => {
                    if let Some(n) = r.side_notes.get(index) {
                        self.notes.push(json!({"id":id,"text":excerpt(&n.body,160).0,"original_quote":excerpt(&n.quote,100).0}))
                    }
                }
                _ => {}
            }
        }
    }
}

pub fn refresh(db: &Connection, r: &Recording, stamp: &[u8]) -> Result<()> {
    let valid: bool = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM recording_memory WHERE recording=? AND revision=?)",
            params![r.id, stamp],
            |row| row.get(0),
        )
        .map_err(err)?;
    if valid {
        return Ok(());
    }
    let data = serde_json::to_string(&Digest::build(r)).map_err(err)?;
    db.execute(
        "INSERT OR REPLACE INTO recording_memory(recording,revision,data) VALUES(?,?,?)",
        params![r.id, stamp, data],
    )
    .map_err(err)?;
    Ok(())
}

impl Store {
    pub fn digest(&self, r: &Recording, stamp: &[u8]) -> Result<Digest> {
        let db = self.db.lock().unwrap();
        let raw: Option<String> = db
            .query_row(
                "SELECT data FROM recording_memory WHERE recording=? AND revision=?",
                params![r.id, stamp],
                |row| row.get(0),
            )
            .optional()
            .map_err(err)?;
        if let Some(digest) = raw.and_then(|raw| serde_json::from_str(&raw).ok()) {
            return Ok(digest);
        }
        // Older libraries are populated on first use. Never overwrite a newer
        // revision when the recording changed while Chat was preparing.
        let current = Self::read(&db, &r.id)?;
        if chat::revision(&current)? != stamp {
            return Err(corrections::STALE.into());
        }
        let digest = Digest::build(r);
        db.execute(
            "INSERT OR REPLACE INTO recording_memory VALUES(?,?,?)",
            params![r.id, stamp, serde_json::to_string(&digest).map_err(err)?],
        )
        .map_err(err)?;
        Ok(digest)
    }
}
