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

type Rows = Vec<(usize, Option<String>)>;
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
            &s.speaker == name
                && source
                    .is_none_or(|id| s.speaker_id.as_deref().or(s.speaker.as_deref()) == Some(id))
        })
        .map(|(i, s)| (i, s.speaker_id.clone()))
        .collect()
}

#[derive(Clone, Copy)]
enum Scope {
    Detected,
    Local,
    Undo,
}

fn relabel(
    segments: &mut [Segment],
    rows: &Rows,
    name: &Option<String>,
    scope: Scope,
) -> Result<()> {
    for (i, prior) in rows {
        let s = segments.get_mut(*i).ok_or(STALE)?;
        match scope {
            Scope::Undo => s.speaker_id.clone_from(prior),
            Scope::Local => s.speaker_id = Some(String::new()),
            Scope::Detected => {
                if s.speaker_id.is_none() {
                    s.speaker_id.clone_from(&s.speaker);
                }
            }
        }
        s.speaker.clone_from(name);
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
            .any(|(i, _)| turns.get(*i).is_none_or(|s| &s.speaker != old))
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
    relabel(
        &mut turns,
        &rows,
        name,
        if restore.is_some() {
            Scope::Undo
        } else {
            Scope::Detected
        },
    )?;
    tx.execute(
        "UPDATE analysis SET turns=? WHERE recording=?",
        params![serde_json::to_string(&turns).map_err(err)?, id],
    )
    .map_err(err)?;
    Ok(Some((stamp, rows)))
}

fn apply(
    r: &mut Recording,
    rows: &Rows,
    name: Option<String>,
    revision: Option<String>,
    scope: Scope,
) -> Result<()> {
    relabel(&mut r.transcript.segments, rows, &name, scope)?;
    if !r.transcript.text.is_empty() {
        r.transcript.text = r.transcript.plain();
    }
    r.transcript.correction = revision;
    Ok(())
}

impl Store {
    fn assign(&self, id: &str, edit: Assignment) -> Result<String> {
        let mut slot = self.speaker_undo.lock().unwrap();
        let revision = uid();
        let name = edit.name.trim();
        if name.is_empty() || name.contains(['\r', '\n']) || Some(name) == edit.old.as_deref() {
            return Err("Enter a different speaker name.".into());
        }
        let mut undo = Undo {
            revision: revision.clone(),
            previous: edit.correction,
            old: edit.old,
            rows: vec![],
            cache: None,
        };
        self.change_with_tx(id, |r, tx| {
            r.idle()?;
            if self.path(&r.audio).to_string_lossy() != edit.audio
                || r.transcript.correction != undo.previous
                || edit.count == 0
            {
                return Err(STALE.into());
            }
            let segments = &r.transcript.segments;
            let source = edit.source.as_deref();
            let scope = if let Some(first) = edit.first {
                if source.is_some() || first.saturating_add(edit.count) > segments.len() {
                    return Err(STALE.into());
                }
                undo.rows = (first..first + edit.count)
                    .map(|i| (i, segments[i].speaker_id.clone()))
                    .collect();
                Scope::Local
            } else {
                if undo.old.is_none() || source == Some("") {
                    return Err(STALE.into());
                }
                undo.rows = matching(segments, &undo.old, source);
                Scope::Detected
            };
            if undo.rows.len() != edit.count
                || undo
                    .rows
                    .iter()
                    .any(|(i, _)| segments[*i].speaker != undo.old)
                || segments[undo.rows[0].0].start != edit.start
                || segments[undo.rows.last().unwrap().0].end != edit.end
            {
                return Err(STALE.into());
            }
            let new = Some(name.to_owned());
            if edit.first.is_none() {
                undo.cache = update_cache(tx, id, &undo.old, &new, source, None)?;
            }
            apply(r, &undo.rows, new, Some(revision.clone()), scope)
        })?;
        *slot = Some(undo);
        Ok(revision)
    }

    fn undo_assignment(&self, id: &str, revision: &str) -> Result<()> {
        let mut slot = self.speaker_undo.lock().unwrap();
        let undo = slot
            .as_ref()
            .filter(|u| u.revision == revision)
            .ok_or(STALE)?;
        self.change_with_tx(id, |r, tx| {
            r.idle()?;
            if r.transcript.correction.as_deref() != Some(revision) {
                return Err(STALE.into());
            }
            if undo.cache.is_some() {
                let name = &r
                    .transcript
                    .segments
                    .get(undo.rows[0].0)
                    .ok_or(STALE)?
                    .speaker;
                update_cache(tx, id, name, &undo.old, None, undo.cache.as_ref())?;
            }
            apply(
                r,
                &undo.rows,
                undo.old.clone(),
                undo.previous.clone(),
                Scope::Undo,
            )
        })?;
        *slot = None;
        Ok(())
    }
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
                {"start":0,"end":1,"speaker":"Speaker 1","text":"Hi"},
                {"start":1,"end":2,"speaker":"Ada","speaker_id":"two","text":"Hey"},
                {"start":2,"end":3,"speaker":"Speaker 1","text":"Thanks"},
                {"start":3,"end":4,"speaker":"Speaker 1","speaker_id":"","text":"Override"}
            ]}
        })).unwrap();
        db.insert(&r).unwrap();
        db.save_analysis("x", "stamp", &r.transcript.segments[..3])
            .unwrap();
        let request = |old: &str, name: &str, correction| Assignment {
            audio: db.path(&r.audio).to_string_lossy().into_owned(),
            correction,
            source: Some("Speaker 1".into()),
            first: None,
            old: Some(old.into()),
            name: name.into(),
            count: 2,
            start: 0.,
            end: 3.,
        };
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
            Some("Speaker 1")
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
