use super::*;
use tauri::State;

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct SideNote {
    pub id: String,
    pub row: Option<usize>,
    pub start: f64,
    pub end: f64,
    pub quote: String,
    pub body: String,
    pub replaced: bool,
}

impl Recording {
    pub fn replace_transcript(&mut self, transcript: Transcript) {
        // Only restore unambiguous links. Timings alone can belong to different words.
        let mut claimed = HashMap::new();
        for note in &mut self.side_notes {
            note.row = None;
            if note.replaced {
                continue;
            }
            let mut candidates = transcript.segments.iter().enumerate().filter(|(_, s)| {
                s.text.trim() == note.quote.trim()
                    && ((s.start == note.start && s.end == note.end)
                        || (!s.text.trim().is_empty() && s.start < note.end && note.start < s.end))
            });
            if let (Some((i, _)), None) = (candidates.next(), candidates.next()) {
                note.row = Some(i);
                *claimed.entry(i).or_insert(0) += 1;
            }
        }
        for note in &mut self.side_notes {
            note.row = note.row.filter(|i| claimed[i] == 1);
        }
        self.transcript = transcript;
    }

    fn edit_side_note(&mut self, edit: Edit) -> Result<Option<SideNote>> {
        let Edit {
            previous,
            row,
            segment,
            body,
        } = edit;
        let changed = "The side note or transcript changed. Review it and try again.";
        let mut note = if let Some(old) = previous {
            let i = self
                .side_notes
                .iter()
                .position(|n| n == &old)
                .ok_or(changed)?;
            if body.is_none() {
                self.side_notes.remove(i);
                return Ok(None);
            }
            old
        } else {
            let i = row.ok_or(changed)?;
            let s = self.transcript.segments.get(i).ok_or(changed)?;
            if Some(s) != segment.as_ref() || self.side_notes.iter().any(|n| n.row == row) {
                return Err(changed.into());
            }
            SideNote {
                id: uid(),
                row,
                start: s.start,
                end: s.end,
                quote: s.text.clone(),
                body: String::new(),
                replaced: false,
            }
        };
        note.body = body
            .filter(|s| !s.trim().is_empty())
            .ok_or("Enter a side note.")?;
        if let Some(existing) = self.side_notes.iter_mut().find(|n| n.id == note.id) {
            *existing = note.clone();
        } else {
            self.side_notes.push(note.clone());
        }
        Ok(Some(note))
    }

    pub fn side_markdown(&self) -> String {
        let mut notes: Vec<_> = self.side_notes.iter().collect();
        notes.sort_by(|a, b| a.start.total_cmp(&b.start));
        let mut md = format!("# {}\n", self.title);
        for n in notes {
            let s = n.start as u64;
            let flag = if n.row.is_none() { " ⚠" } else { "" };
            md.push_str(&format!(
                "\n## {:02}:{:02}:{:02}{}\n\n",
                s / 3600,
                s / 60 % 60,
                s % 60,
                flag
            ));
            if !n.quote.is_empty() {
                md.push_str(&format!("> {}\n\n", n.quote.replace('\n', "\n> ")));
            }
            md.push_str(&n.body);
            md.push('\n');
        }
        md
    }
}

#[derive(Deserialize)]
pub struct Edit {
    previous: Option<SideNote>,
    row: Option<usize>,
    segment: Option<Segment>,
    body: Option<String>,
}

#[tauri::command]
pub fn edit_side_note(db: State<Store>, id: String, edit: Edit) -> Result<Option<SideNote>> {
    let mut saved = None;
    db.change(&id, |r| {
        saved = r.edit_side_note(edit)?;
        Ok(())
    })?;
    Ok(saved)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn annotations_survive_retranscription_and_reject_stale_writes() {
        let mut r: Recording = serde_json::from_str(r#"{"id":"a","title":"demo","created":0,"audio":{"file":"a.wav","duration":10,"peaks":[]},"notes":[],"transcript":{"language":null,"text":"Hello","segments":[{"start":2,"end":3,"text":"Hello"}]}}"#).unwrap();
        let stamp = chat::revision(&r).unwrap();
        let add = |s: Segment| Edit {
            row: Some(0),
            segment: Some(s),
            previous: None,
            body: Some("**check**".into()),
        };
        let s = r.transcript.segments[0].clone();
        let note = r.edit_side_note(add(s.clone())).unwrap().unwrap();
        assert!(r.edit_side_note(add(s.clone())).is_err());
        assert_ne!(stamp, chat::revision(&r).unwrap());
        assert!(r
            .side_markdown()
            .contains("00:00:02\n\n> Hello\n\n**check**"));
        let mut revised = r.transcript.clone();
        revised.segments.insert(0, Segment::default());
        r.replace_transcript(revised.clone());
        assert_eq!(r.side_notes[0].row, Some(1));
        assert!(r
            .edit_side_note(Edit {
                previous: Some(note),
                row: None,
                segment: None,
                body: None
            })
            .is_err());
        revised.segments.push(s);
        r.replace_transcript(revised);
        assert_eq!(r.side_notes[0].row, None);
        let previous = r.side_notes.first().cloned();
        r.edit_side_note(Edit {
            previous,
            row: None,
            segment: None,
            body: None,
        })
        .unwrap();
        assert!(r.side_notes.is_empty());
    }
}
