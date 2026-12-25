use super::*;
use tauri::State;

pub const STALE: &str = "The transcript changed. Review the current text and try again.";

// Use the same snapshot to bind a manual edit, a Chat request and its acceptance.
#[derive(Deserialize, Clone)]
pub struct Target {
    audio: String,
    correction: Option<String>,
    pub row: Option<usize>,
    segment: Option<Segment>,
    text: Option<String>,
}

impl Target {
    pub fn check(&self, db: &Store, r: &Recording) -> Result<()> {
        let transcript = &r.transcript;
        if db.path(&r.audio).to_string_lossy() != self.audio
            || transcript.correction != self.correction
            || transcript.text.trim().is_empty()
        {
            return Err(STALE.into());
        }
        match (&self.segment, self.row) {
            (Some(expected), Some(i))
                if !expected.text.trim().is_empty()
                    && transcript.segments.get(i) == Some(expected) =>
            {
                Ok(())
            }
            (None, None)
                if transcript.segments.is_empty()
                    && self.text.as_ref() == Some(&transcript.text) =>
            {
                Ok(())
            }
            _ => Err(STALE.into()),
        }
    }
}

#[derive(Deserialize)]
pub struct Edit {
    target: Target,
    body: String,
    // Undo restores the previous correction marker only if the new snapshot still matches.
    undo: Option<Undo>,
}
#[derive(Deserialize, PartialEq)]
struct Undo {
    correction: Option<String>,
}

impl Store {
    fn correct(&self, id: &str, edit: Edit) -> Result<Option<String>> {
        self.correct_batch(id, vec![edit])
    }

    fn correct_batch(&self, id: &str, edits: Vec<Edit>) -> Result<Option<String>> {
        let mut revision = None;
        let first = edits.first().ok_or(STALE)?;
        self.change(id, |r| {
            r.idle()?;
            // Validate the entire selection against one unchanged snapshot.
            let mut rows = std::collections::HashSet::new();
            for edit in &edits {
                edit.target.check(self, r)?;
                if edit.body.trim().is_empty() {
                    return Err("Enter transcript text.".into());
                }
                if !rows.insert(edit.target.row) || edit.undo != first.undo {
                    return Err(STALE.into());
                }
            }
            let transcript = &mut r.transcript;
            let mut changed = false;
            for edit in &edits {
                let text = match edit.target.row {
                    Some(i) => &mut transcript.segments[i].text,
                    None => &mut transcript.text,
                };
                if *text != edit.body {
                    let key = edit.target.row.map_or(0, |i| i + 1);
                    let original = transcript
                        .originals
                        .entry(key)
                        .or_insert_with(|| text.clone());
                    if *original == edit.body {
                        transcript.originals.remove(&key);
                    }
                    text.clone_from(&edit.body);
                    changed = true;
                }
            }
            if !changed {
                revision = transcript.correction.clone();
                return Ok(());
            }
            for note in &mut r.side_notes {
                if let Some(i) = note.row.filter(|_| rows.contains(&note.row)) {
                    note.quote.clone_from(&transcript.segments[i].text);
                }
            }
            transcript.text = transcript.plain();
            transcript.correction = match &first.undo {
                Some(previous) => previous.correction.clone(),
                None => Some(uid()),
            };
            revision = transcript.correction.clone();
            // The draft itself stays in Notes. Its old resume action is no longer valid.
            if r.job.as_ref().is_some_and(|j| {
                j.status == "failed" && !matches!(j.kind.as_str(), "speech" | "speakers")
            }) {
                r.job = None;
            }
            Ok(())
        })?;
        Ok(revision)
    }
}

#[tauri::command]
pub fn edit_transcript(db: State<'_, Store>, id: String, edit: Edit) -> Result<Option<String>> {
    db.correct(&id, edit)
}

#[tauri::command]
pub fn edit_transcript_batch(
    db: State<'_, Store>,
    id: String,
    edits: Vec<Edit>,
) -> Result<Option<String>> {
    db.correct_batch(&id, edits)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn recording() -> Recording {
        serde_json::from_value(serde_json::json!({
            "id":"demo", "title":"Interview", "created":0,
            "audio":{"file":"audio.wav","duration":20,"peaks":[]},
            "transcript":{"text":"A: map\nB: use map","language":"en","segments":[
                {"start":0,"end":10,"speaker":"A","text":"map"},
                {"start":10.25,"end":19.5,"speaker":"B","approximate":true,"text":"use map"}
            ]},
            "side_notes":[{"id":"s","row":1,"start":10.25,"end":19.5,"quote":"use map","body":"Verify spelling","replaced":false}],
            "notes":[{"id":"n","title":"Review","body":"Keep this","model":"demo"}]
        })).unwrap()
    }
    fn target(db: &Store, r: &Recording) -> Target {
        let segment = r.transcript.segments.get(1).cloned();
        Target {
            audio: db.path(&r.audio).to_string_lossy().into_owned(),
            correction: r.transcript.correction.clone(),
            row: segment.as_ref().map(|_| 1),
            text: segment.is_none().then(|| r.transcript.text.clone()),
            segment,
        }
    }
    fn change(target: &Target, text: &str) -> Edit {
        Edit {
            target: target.clone(),
            body: text.into(),
            undo: None,
        }
    }

    #[test]
    fn correction_survives_restart_updates_linked_quote_and_undo_checks_revision() {
        let temp = tempfile::tempdir().unwrap();
        let db = Store::open(temp.path().into()).unwrap();
        let r = recording();
        let stamp = chat::revision(&r).unwrap();
        db.insert(&r).unwrap();
        let original = target(&db, &r);
        db.correct("demo", change(&original, "use MAAP")).unwrap();
        drop(db);
        let db = Store::open(temp.path().into()).unwrap();
        let saved = db.get("demo").unwrap();
        let mut expected = r.transcript.segments.clone();
        expected[1].text = "use MAAP".into();
        assert_eq!(saved.transcript.segments, expected);
        assert_eq!(saved.transcript.text, "A: map\nB: use MAAP");
        assert_eq!(saved.transcript.plain(), saved.transcript.text);
        assert_eq!(saved.transcript.language.as_deref(), Some("en"));
        assert!(saved.transcript.correction.is_some());
        assert!(saved
            .side_markdown()
            .contains("> use MAAP\n\nVerify spelling"));
        assert_eq!(saved.notes[0].body, "Keep this");
        assert_ne!(stamp, chat::revision(&saved).unwrap());
        assert_eq!(
            db.correct("demo", change(&original, "old")),
            Err(STALE.into())
        );
        let mut undo = change(&target(&db, &saved), "use map");
        undo.undo = Some(Undo { correction: None });
        db.correct("demo", undo).unwrap();
        assert_eq!(stamp, chat::revision(&db.get("demo").unwrap()).unwrap());
        assert!(db
            .correct("demo", change(&target(&db, &saved), "stale"))
            .is_err());
    }

    #[test]
    fn search_cache_shares_builds_and_rejects_stale_generations() {
        use std::sync::Arc;
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let r = recording();
        db.insert(&r).unwrap();
        let snapshot = || db.search_snapshot("demo", true).unwrap();
        let old = snapshot();
        db.correct("demo", change(&target(&db, &r), "use MAAP"))
            .unwrap();
        let current = snapshot();
        let other = db.chat_snapshot("demo", true).unwrap().1.unwrap();
        let worker = std::thread::spawn(move || other.resolve());
        let first = current.resolve();
        assert!(Arc::ptr_eq(&first, &worker.join().unwrap()));
        assert!(!Arc::ptr_eq(&first, &old.resolve()));
        db.change("demo", |r| {
            r.notes[0].body = "changed".into();
            Ok(())
        })
        .unwrap();
        assert!(Arc::ptr_eq(&first, &snapshot().resolve()));
        assert!(db.chat_snapshot("demo", false).unwrap().1.is_none());
        let mut undo = change(&target(&db, &db.get("demo").unwrap()), "use map");
        undo.undo = Some(Undo { correction: None });
        db.correct("demo", undo).unwrap();
        let restored = snapshot().resolve();
        assert!(!Arc::ptr_eq(&first, &restored));
        assert!(restored
            .search("MAAP", &[])
            .iter()
            .all(|m| m.category != "exact"));
        db.change("demo", |r| {
            r.audio.file = "replacement.wav".into();
            Ok(())
        })
        .unwrap();
        assert!(!Arc::ptr_eq(&restored, &snapshot().resolve()));
        db.delete("demo").unwrap();
        assert!(db.search_snapshot("demo", true).is_err());
    }

    #[test]
    fn search_cache_meeting_benchmark() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        use tauri::{
            ipc::{CallbackFn, InvokeBody},
            test, Manager,
        };
        let app = test::mock_builder()
            .manage(db)
            .invoke_handler(tauri::generate_handler![crate::variants::search_transcript])
            .build(test::mock_context(test::noop_assets()))
            .unwrap();
        let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        let db = app.state::<Store>();
        for hours in [1, 6] {
            let mut r = recording();
            r.id = format!("meeting-{hours}");
            r.audio.duration = hours as f64 * 3600.;
            r.transcript.segments = (0..hours * 1200)
                .map(|i| Segment {
                    start: (i * 3) as f64,
                    end: (i * 3 + 3) as f64,
                    text: if i % 200 == 10 {
                        "Demo map with 飞叔 tomorrow.".into()
                    } else {
                        format!("The team discussed item {i}. 大家讨论了交付计划。")
                    },
                    ..Default::default()
                })
                .collect();
            r.transcript.text = r.transcript.plain();
            db.insert(&r).unwrap();
            let now = std::time::Instant::now();
            let ix = db.search_snapshot(&r.id, true).unwrap().resolve();
            let build = now.elapsed();
            let now = std::time::Instant::now();
            let hits = ix.search("MAAP", &[]);
            let matcher = now.elapsed();
            assert_eq!(hits.len(), hours * 6);
            let now = std::time::Instant::now();
            let result = test::get_ipc_response(
                &window,
                tauri::webview::InvokeRequest {
                    cmd: "search_transcript".into(),
                    callback: CallbackFn(0),
                    error: CallbackFn(1),
                    url: if cfg!(windows) {
                        "http://tauri.localhost"
                    } else {
                        "tauri://localhost"
                    }
                    .parse()
                    .unwrap(),
                    body: InvokeBody::Json(serde_json::json!({"id":r.id,"query":"MAAP"})),
                    headers: Default::default(),
                    invoke_key: test::INVOKE_KEY.into(),
                },
            )
            .unwrap()
            .deserialize::<serde_json::Value>()
            .unwrap();
            let ipc = now.elapsed();
            assert_eq!(result, serde_json::json!(hits));
            eprintln!(
                "{hours}h cold build {build:?}, matcher {matcher:?}, cached Tauri mock IPC {ipc:?}"
            );
        }
    }

    #[test]
    fn batch_is_atomic_and_undo_restores_both_rows_and_quotes() {
        let temp = tempfile::tempdir().unwrap();
        let db = Store::open(temp.path().into()).unwrap();
        let r = recording();
        db.insert(&r).unwrap();
        let targets = |r: &Recording| {
            let second = target(&db, r);
            let first = Target {
                row: Some(0),
                segment: Some(r.transcript.segments[0].clone()),
                ..second.clone()
            };
            (first, second)
        };
        let (a, b) = targets(&r);
        let mut stale = b.clone();
        stale.segment.as_mut().unwrap().text = "old".into();
        for invalid in [&stale, &a] {
            assert!(db
                .correct_batch(
                    "demo",
                    vec![change(&a, "MAAP"), change(invalid, "use MAAP")]
                )
                .is_err());
            assert_eq!(
                chat::revision(&db.get("demo").unwrap()).unwrap(),
                chat::revision(&r).unwrap()
            );
        }
        db.correct_batch("demo", vec![change(&a, "MAAP"), change(&b, "use MAAP")])
            .unwrap();
        let saved = db.get("demo").unwrap();
        assert_eq!(saved.transcript.text, "A: MAAP\nB: use MAAP");
        assert_eq!(saved.side_notes[0].quote, "use MAAP");
        assert_eq!(saved.transcript.originals[&1], "map");
        assert_eq!(saved.transcript.originals[&2], "use map");
        assert!(db.correct("demo", change(&a, "old")).is_err());
        let (c, d) = targets(&saved);
        let mut undo = vec![change(&c, "map"), change(&d, "use map")];
        for edit in &mut undo {
            edit.undo = Some(Undo { correction: None });
        }
        db.correct_batch("demo", undo).unwrap();
        assert_eq!(
            chat::revision(&db.get("demo").unwrap()).unwrap(),
            chat::revision(&r).unwrap()
        );
    }

    #[test]
    fn untimed_corrections_reject_empty_stale_and_busy_writes() {
        let temp = tempfile::tempdir().unwrap();
        let db = Store::open(temp.path().into()).unwrap();
        let mut r = recording();
        r.side_notes.clear();
        r.transcript.segments.clear();
        r.transcript.text = "map".into();
        db.insert(&r).unwrap();
        let original = target(&db, &r);
        assert!(db.correct("demo", change(&original, "  \n")).is_err());
        let mut wrong = original.clone();
        wrong.audio = "other.wav".into();
        assert!(db.correct("demo", change(&wrong, "no")).is_err());
        db.correct("demo", change(&original, "MAAP")).unwrap();
        let saved = db.get("demo").unwrap();
        assert_eq!(saved.transcript.plain(), "MAAP");
        db.change("demo",|r|{
            r.job=Some(serde_json::from_value(serde_json::json!({"kind":"speech","status":"running","stage":"chunks","progress":0,"model":"demo"})).unwrap());
            Ok(())
        }).unwrap();
        assert!(db
            .correct("demo", change(&target(&db, &saved), "other"))
            .is_err());
        assert_eq!(db.get("demo").unwrap().transcript.plain(), "MAAP");
    }
}
