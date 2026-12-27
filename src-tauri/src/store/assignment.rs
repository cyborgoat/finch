use super::*;
use corrections::STALE;
use tauri::State;

#[derive(Deserialize)]
pub struct Assignment {
    audio: String,
    correction: Option<String>,
    old: Option<String>,
    name: String,
    // Source targets one detected speaker, first targets a local range.
    // Omitting both explicitly renames the displayed name across the recording.
    source: Option<String>,
    first: Option<usize>,
    count: usize,
    start: f64,
    end: f64,
}

type Rows = Vec<usize>;
type CachedRows = (String, Rows);

pub(super) struct Undo {
    revision: String,
    previous: Option<String>,
    old: Option<String>,
    rows: Rows,
    cache: Option<CachedRows>,
}

fn matching(turns: &[Segment], name: &Option<String>, source: Option<&str>) -> Rows {
    turns
        .iter()
        .enumerate()
        .filter(|(_, s)| {
            &s.speaker == name && source.is_none_or(|id| s.speaker_id.as_deref() == Some(id))
        })
        .map(|(i, _)| i)
        .collect()
}

// A rename changes the displayed group, never the underlying detected voice.
fn relabel(segments: &mut [Segment], rows: &[usize], name: &Option<String>) -> Result<()> {
    for &i in rows {
        segments.get_mut(i).ok_or(STALE)?.speaker.clone_from(name);
    }
    Ok(())
}

// Recognition results and transcript rows can have different boundaries.
// Preserve the affected indices separately, even when two names coalesce.
fn update_cache(
    tx: &rusqlite::Transaction<'_>,
    id: &str,
    old: &Option<String>,
    name: &Option<String>,
    source: Option<&str>,
    restore: Option<&CachedRows>,
) -> Result<Option<CachedRows>> {
    let cached: Option<(String, String)> = tx
        .query_row(
            "SELECT stamp,turns FROM analysis WHERE recording=?",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    let Some((stamp, raw)) = cached else {
        return Ok(None);
    };
    let mut turns: Vec<Segment> = serde_json::from_str(&raw).map_err(err)?;
    let rows = if let Some((prior, indices)) = restore {
        if prior != &stamp {
            return Ok(None);
        }
        if indices
            .iter()
            .any(|i| turns.get(*i).is_none_or(|s| &s.speaker != old))
        {
            return Err(STALE.into());
        }
        indices.clone()
    } else {
        matching(&turns, old, source)
    };
    if rows.is_empty() {
        return Ok(None);
    }
    relabel(&mut turns, &rows, name)?;
    tx.execute(
        "UPDATE analysis SET turns=? WHERE recording=?",
        params![serde_json::to_string(&turns).map_err(err)?, id],
    )
    .map_err(err)?;
    Ok(Some((stamp, rows)))
}

fn finish(r: &mut Recording, revision: Option<String>) {
    if !r.transcript.text.is_empty() {
        r.transcript.text = r.transcript.plain();
    }
    r.transcript.correction = revision;
}

impl Store {
    fn assign(&self, id: &str, edit: Assignment) -> Result<String> {
        self.assign_many(id, vec![edit])
    }
    fn assign_many(&self, id: &str, edits: Vec<Assignment>) -> Result<String> {
        let mut slot = self.speaker_undo.lock().unwrap();
        let revision = uid();
        let mut history = Vec::new();
        self.change_with_tx(id, |r, tx| {
            r.idle()?;
            let previous = r.transcript.correction.clone();
            let mut seen = std::collections::HashSet::new();
            for edit in edits {
                let name = edit.name.trim();
                if crate::speakers::is_speaker_label(name) {
                    return Err(crate::speakers::NAME_REQUIRED.into());
                }
                if name.is_empty()
                    || name.contains(['\r', '\n'])
                    || Some(name) == edit.old.as_deref()
                {
                    return Err("Enter a different speaker name.".into());
                }
                let mut undo = Undo {
                    revision: revision.clone(),
                    previous: edit.correction,
                    old: edit.old,
                    rows: vec![],
                    cache: None,
                };
                if self.path(&r.audio).to_string_lossy() != edit.audio
                    || previous != undo.previous
                    || edit.count == 0
                {
                    return Err(STALE.into());
                }
                let segments = &r.transcript.segments;
                let source = edit.source.as_deref();
                undo.rows = if let Some(first) = edit.first {
                    if source.is_some() || first.saturating_add(edit.count) > segments.len() {
                        return Err(STALE.into());
                    }
                    (first..first + edit.count).collect()
                } else {
                    if undo.old.is_none() || source == Some("") {
                        return Err(STALE.into());
                    }
                    matching(segments, &undo.old, source)
                };
                if undo.rows.len() != edit.count
                    || undo.rows.iter().any(|i| segments[*i].speaker != undo.old)
                    || segments[undo.rows[0]].start != edit.start
                    || segments[*undo.rows.last().unwrap()].end != edit.end
                {
                    return Err(STALE.into());
                }
                let new = Some(name.to_owned());
                if edit.first.is_none() {
                    undo.cache = update_cache(tx, id, &undo.old, &new, source, None)?;
                }
                if undo.rows.iter().any(|i| !seen.insert(*i)) {
                    return Err(STALE.into());
                }
                relabel(&mut r.transcript.segments, &undo.rows, &new)?;
                history.push(undo);
            }
            if history.is_empty() {
                return Err(STALE.into());
            }
            finish(r, Some(revision.clone()));
            Ok(())
        })?;
        *slot = Some(history);
        Ok(revision)
    }

    fn undo_assignment(&self, id: &str, revision: &str) -> Result<()> {
        let mut slot = self.speaker_undo.lock().unwrap();
        let history = slot
            .as_ref()
            .filter(|u| u[0].revision == revision)
            .ok_or(STALE)?;
        self.change_with_tx(id, |r, tx| {
            r.idle()?;
            if r.transcript.correction.as_deref() != Some(revision) {
                return Err(STALE.into());
            }
            for undo in history.iter().rev() {
                if undo.cache.is_some() {
                    let name = &r
                        .transcript
                        .segments
                        .get(undo.rows[0])
                        .ok_or(STALE)?
                        .speaker;
                    update_cache(tx, id, name, &undo.old, None, undo.cache.as_ref())?;
                }
                relabel(&mut r.transcript.segments, &undo.rows, &undo.old)?;
            }
            finish(r, history[0].previous.clone());
            Ok(())
        })?;
        *slot = None;
        Ok(())
    }
}

#[tauri::command]
pub fn apply_speakers(db: State<Store>, id: String, edits: Vec<Assignment>) -> Result<String> {
    if edits
        .iter()
        .any(|e| e.source.is_none() || e.first.is_some())
    {
        return Err(STALE.into());
    }
    db.assign_many(&id, edits)
}

#[tauri::command]
pub fn speaker(db: State<'_, Store>, id: String, edit: Assignment) -> Result<String> {
    db.assign(&id, edit)
}
#[tauri::command]
pub fn undo_speaker(db: State<'_, Store>, id: String, revision: String) -> Result<()> {
    db.undo_assignment(&id, &revision)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn naming_a_detected_voice_updates_nonadjacent_rows_only() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let r: Recording = serde_json::from_value(serde_json::json!({
            "id":"x","title":"demo","created":0,"audio":{"file":"demo.wav","duration":4,"peaks":[]},"notes":[],
            "transcript":{"text":"test","segments":[
                {"start":0,"end":1,"speaker":"Speaker 1","speaker_id":"one","text":"Hi"},
                {"start":1,"end":2,"speaker":"Ada","speaker_id":"two","text":"Hey"},
                {"start":2,"end":3,"speaker":"Speaker 1","speaker_id":"one","text":"Thanks"},
                {"start":3,"end":4,"speaker":"Speaker 1","speaker_id":"","text":"Override"}
            ]}
        })).unwrap();
        db.insert(&r).unwrap();
        db.save_analysis("x", "stamp", &r.transcript.segments[..3])
            .unwrap();
        let request = |old: &str, name: &str, correction| Assignment {
            audio: db.path(&r.audio).to_string_lossy().into_owned(),
            correction,
            source: Some("one".into()),
            first: None,
            old: Some(old.into()),
            name: name.into(),
            count: 2,
            start: 0.,
            end: 3.,
        };
        for label in [
            "Speaker 2",
            "speaker A",
            "SPK_01",
            "说话人 2",
            "2 · Speaker 1",
        ] {
            assert_eq!(
                db.assign("x", request("Speaker 1", label, None))
                    .unwrap_err(),
                crate::speakers::NAME_REQUIRED
            );
        }
        let other = |count| Assignment {
            source: Some("two".into()),
            count,
            start: 1.,
            end: 2.,
            ..request("Ada", "林", None)
        };
        assert!(db
            .assign_many("x", vec![request("Speaker 1", "Sam", None), other(2)])
            .is_err());
        assert_eq!(
            db.get("x").unwrap().transcript.segments,
            r.transcript.segments
        );
        let batch = db
            .assign_many("x", vec![request("Speaker 1", "Sam", None), other(1)])
            .unwrap();
        assert_eq!(
            db.get("x").unwrap().transcript.segments[1]
                .speaker
                .as_deref(),
            Some("林")
        );
        db.undo_assignment("x", &batch).unwrap();
        assert_eq!(
            db.get("x").unwrap().transcript.segments,
            r.transcript.segments
        );
        assert_eq!(
            db.analysis("x", "stamp").unwrap().unwrap(),
            r.transcript.segments[..3]
        );
        let first = db.assign("x", request("Speaker 1", "Ada", None)).unwrap();
        let second = db.assign("x", request("Ada", "Bee", Some(first))).unwrap();
        let saved = db.get("x").unwrap();
        assert_eq!(
            saved.transcript.text,
            "Bee: Hi\nAda: Hey\nBee: Thanks\nSpeaker 1: Override"
        );
        assert_eq!(
            db.analysis("x", "stamp").unwrap().unwrap(),
            &saved.transcript.segments[..3]
        );
        db.undo_assignment("x", &second).unwrap();
        let restored = db.get("x").unwrap();
        assert_eq!(
            restored.transcript.text,
            "Ada: Hi\nAda: Hey\nAda: Thanks\nSpeaker 1: Override"
        );
        assert_eq!(
            restored.transcript.segments[0].speaker_id.as_deref(),
            Some("one")
        );
    }
    #[test]
    fn naming_two_speakers_alike_combines_them_and_undo_restores_only_the_second() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let mut r: Recording = serde_json::from_value(serde_json::json!({
            "id":"m", "title":"demo","created":0,"audio":{"file":"demo.wav","duration":3,"peaks":[]},"notes":[],
            "transcript":{"text":"demo","segments":[
                {"start":0,"end":1,"speaker":"Speaker 1","speaker_id":"one","text":"A"},
                {"start":1,"end":2,"speaker":"Speaker 2","speaker_id":"two","text":"B"},
                {"start":2,"end":3,"speaker":"Speaker 1","speaker_id":"one","text":"C"}
            ]}
        })).unwrap();
        r.transcript.text = r.transcript.plain();
        db.insert(&r).unwrap();
        db.save_analysis("m", "stamp", &r.transcript.segments)
            .unwrap();
        let request = |old: &str, name: &str, correction, count, start, end| Assignment {
            audio: db.path(&r.audio).to_string_lossy().into_owned(),
            correction,
            old: Some(old.into()),
            name: name.into(),
            source: None,
            first: None,
            count,
            start,
            end,
        };
        assert!(db
            .assign("m", request("Speaker 1", "Speaker 2", None, 2, 0., 3.))
            .is_err());
        let one = db
            .assign("m", request("Speaker 1", "林", None, 2, 0., 3.))
            .unwrap();
        let two = db
            .assign(
                "m",
                request("Speaker 2", " 林 ", Some(one.clone()), 1, 1., 2.),
            )
            .unwrap();
        let merged = db.get("m").unwrap().transcript;
        assert_eq!(
            merged.text,
            "林: A
林: B
林: C"
        );
        assert_eq!(merged.segments[1].speaker_id.as_deref(), Some("two"));
        assert_eq!(db.analysis("m", "stamp").unwrap().unwrap(), merged.segments);
        db.undo_assignment("m", &two).unwrap();
        let restored = db.get("m").unwrap().transcript;
        assert_eq!(
            restored.text,
            "林: A
Speaker 2: B
林: C"
        );
        assert_eq!(restored.correction, Some(one));
        assert_eq!(
            db.analysis("m", "stamp").unwrap().unwrap(),
            restored.segments
        );
    }

    #[test]
    fn scoped_assignment_and_rename_undo_preserve_existing_names() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let mut r: Recording=serde_json::from_value(serde_json::json!({
            "id":"a","title":"demo","created":0,"audio":{"file":"demo.wav","duration":3,"peaks":[]},"notes":[],
            "transcript":{"text":"","segments":[
                {"start":0,"end":1,"speaker":"Lee","text":""},
                {"start":1,"end":2,"speaker":"Lee","text":""},
                {"start":2,"end":3,"speaker":"Kim","text":""}
            ]}
        })).unwrap();
        db.insert(&r).unwrap();
        db.save_analysis("a", "s", &r.transcript.segments).unwrap();
        let request = |first, count| Assignment {
            audio: db.path(&r.audio).to_string_lossy().into_owned(),
            correction: None,
            source: None,
            old: Some("Lee".into()),
            name: "Kim".into(),
            first,
            count,
            start: 0.,
            end: count as f64,
        };
        let token = db.assign("a", request(Some(0), 1)).unwrap();
        let saved = db.get("a").unwrap();
        assert_eq!(saved.transcript.text, "");
        assert_eq!(saved.transcript.segments[0].speaker.as_deref(), Some("Kim"));
        assert_eq!(saved.transcript.segments[1].speaker.as_deref(), Some("Lee"));
        assert_eq!(
            db.analysis("a", "s").unwrap().unwrap(),
            r.transcript.segments
        );
        assert!(db.assign("a", request(Some(0), 2)).is_err());
        db.undo_assignment("a", &token).unwrap();
        assert!(db.assign("a", request(Some(0), 3)).is_err());
        let token = db.assign("a", request(None, 2)).unwrap();
        assert!(db
            .analysis("a", "s")
            .unwrap()
            .unwrap()
            .iter()
            .all(|s| s.speaker.as_deref() == Some("Kim")));
        db.undo_assignment("a", &token).unwrap();
        assert_eq!(
            db.analysis("a", "s").unwrap().unwrap(),
            r.transcript.segments
        );
        assert_eq!(
            db.get("a").unwrap().transcript.segments,
            r.transcript.segments
        );
        r.transcript.segments[0].text = "Hi".into();
        r.transcript.text = r.transcript.plain();
        db.change("a", |saved| {
            saved.transcript = r.transcript.clone();
            Ok(())
        })
        .unwrap();
        let token = db.assign("a", request(Some(0), 2)).unwrap();
        assert!(db.get("a").unwrap().transcript.text.starts_with("Kim: Hi"));
        db.change("a", |saved| {
            saved.transcript.correction = Some(uid());
            Ok(())
        })
        .unwrap();
        assert!(db.undo_assignment("a", &token).is_err());
    }
}
