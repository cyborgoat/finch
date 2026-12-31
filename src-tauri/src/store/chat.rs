use super::*;
use sha2::{Digest, Sha256};
use tauri::State;
use unicode_segmentation::UnicodeSegmentation;

// One row per question/answer pair. Citations are stored inline and resolve only
// against the exact source revision used to answer the question.
pub fn initialize(db: &Connection) -> Result<()> {
    db.execute_batch(
        "PRAGMA foreign_keys=ON;
         CREATE TABLE IF NOT EXISTS chat_threads(
           id TEXT PRIMARY KEY, recording TEXT NOT NULL REFERENCES library(id) ON DELETE CASCADE,
           title TEXT NOT NULL, updated INTEGER NOT NULL);
         CREATE INDEX IF NOT EXISTS chat_by_record ON chat_threads(recording,updated);
         CREATE TABLE IF NOT EXISTS chat_messages(
           id TEXT PRIMARY KEY, thread TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
           created INTEGER NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '',
           model TEXT NOT NULL, revision BLOB NOT NULL, status TEXT NOT NULL, error TEXT,
           mentions TEXT NOT NULL DEFAULT '[]', thinking TEXT NOT NULL DEFAULT '',
           context TEXT, decisions TEXT);
         CREATE INDEX IF NOT EXISTS chat_by_thread ON chat_messages(thread);
         UPDATE chat_messages SET status='interrupted' WHERE status='running';",
    )
    .map_err(err)
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Spelling {
    pub kind: String,
    pub verdicts: Vec<serde_json::Value>,
}

#[derive(Default, Serialize, Deserialize)]
pub struct TurnContext {
    pub scope: String,
    pub partial: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spelling: Option<Spelling>,
    #[serde(skip_serializing_if = "HashMap::is_empty", default)]
    pub anchors: HashMap<String, String>,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Mention {
    pub id: String,
    pub title: String,
}

pub struct Active {
    pub mentions: Vec<Mention>,
    pub thread: String,
    pub request: String,
    pub retry: Option<String>,
    pub token: CancellationToken,
}

#[derive(Serialize)]
pub struct Thread {
    pub id: String,
    title: String,
}

#[derive(Serialize)]
pub struct Turn {
    pub mentions: Vec<Mention>,
    pub id: String,
    pub question: String,
    pub answer: String,
    pub thinking: String,
    model: String,
    pub status: String,
    error: Option<String>,
    created: i64,
    pub stale: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spelling: Option<Spelling>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub discarded: Vec<String>,
    #[serde(skip)]
    pub context: Option<TurnContext>,
    #[serde(skip)]
    pub decisions: HashMap<String, String>,
}

pub fn revision(record: &Recording) -> Result<Vec<u8>> {
    let sources = (
        &record.audio.file,
        &record.transcript,
        &record.notes,
        &record.side_notes,
    );
    Ok(Sha256::digest(serde_json::to_vec(&sources).map_err(err)?).to_vec())
}

impl Store {
    pub fn turns(&self, id: &str, thread: &str, stamp: &[u8]) -> Result<Vec<Turn>> {
        self.load_turns(id, thread, stamp, None)
    }

    // Model requests read only recent, completed exchanges in the same scope.
    pub fn load_turns(
        &self,
        id: &str,
        thread: &str,
        stamp: &[u8],
        scope: Option<&str>,
    ) -> Result<Vec<Turn>> {
        let db = self.db.lock().unwrap();
        let mut stmt = db
            .prepare(
                "SELECT m.id,m.question,m.answer,m.model,m.status,m.error,m.created,m.revision<>?1,
                CASE WHEN ?4 IS NULL THEN m.thinking ELSE '' END,m.mentions,m.context,m.decisions
             FROM chat_messages m JOIN chat_threads t ON m.thread=t.id
             WHERE t.recording=?2 AND t.id=?3
             AND (?4 IS NULL OR (m.status='complete' AND json_extract(m.context,'$.scope')=?4))
             ORDER BY m.rowid DESC LIMIT CASE WHEN ?4 IS NULL THEN -1 ELSE 16 END",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![stamp, id, thread, scope], |r| {
                let context: Option<TurnContext> = r
                    .get::<_, Option<String>>(10)?
                    .and_then(|v| serde_json::from_str(&v).ok());
                let decisions: HashMap<String, String> = r
                    .get::<_, Option<String>>(11)?
                    .and_then(|v| serde_json::from_str(&v).ok())
                    .unwrap_or_default();
                let spelling = if scope.is_none() {
                    context.as_ref().and_then(|c| c.spelling.clone())
                } else {
                    None
                };
                let discarded = if spelling.is_some() {
                    decisions
                        .iter()
                        .filter(|(_, v)| v.as_str() == "discarded")
                        .map(|(k, _)| k.clone())
                        .collect()
                } else {
                    vec![]
                };
                Ok(Turn {
                    id: r.get(0)?,
                    question: r.get(1)?,
                    answer: r.get(2)?,
                    model: r.get(3)?,
                    status: r.get(4)?,
                    error: r.get(5)?,
                    created: r.get(6)?,
                    stale: r.get(7)?,
                    context,
                    decisions,
                    spelling,
                    discarded,
                    thinking: r.get(8)?,
                    mentions: serde_json::from_str(&r.get::<_, String>(9)?).unwrap_or_default(),
                })
            })
            .map_err(err)?;
        let mut turns = rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
        turns.reverse();
        Ok(turns)
    }

    // Only a locally generated, complete review on the same revision may supply model inputs.
    pub fn spelling_review(
        &self,
        id: &str,
        request: &str,
        stamp: &[u8],
    ) -> Result<(String, String, Spelling, HashMap<String, String>)> {
        let db = self.db.lock().unwrap();
        let (question,answer,meta,decisions):(String,String,String,Option<String>)=db.query_row(
            "SELECT question,answer,json_extract(context,'$.spelling'),decisions FROM chat_messages
             WHERE id=? AND revision=? AND status='complete' AND json_type(context,'$.spelling')='object'
             AND thread IN (SELECT id FROM chat_threads WHERE recording=?)",
            params![request,stamp,id],|r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))
        ).map_err(|_|corrections::STALE)?;
        Ok((
            question,
            answer,
            serde_json::from_str(&meta).map_err(err)?,
            decisions
                .and_then(|v| serde_json::from_str(&v).ok())
                .unwrap_or_default(),
        ))
    }

    pub fn save_spelling_review(&self, request: &str, stamp: &[u8], meta: &Spelling) -> Result<()> {
        let db = self.db.lock().unwrap();
        if db.execute("UPDATE chat_messages SET context=json_set(context,'$.spelling',json(?)) WHERE id=? AND revision=? AND status='complete'",
            params![serde_json::to_string(meta).map_err(err)?,request,stamp]).map_err(err)?!=1 {
            return Err(corrections::STALE.into());
        }
        Ok(())
    }

    pub fn start_turn(
        &self,
        id: &str,
        active: Active,
        question: &str,
        model: &str,
        stamp: &[u8],
    ) -> Result<()> {
        self.insert_turn(id, active, question, model, Some(stamp))
    }

    pub fn start_greeting(
        &self,
        id: &str,
        active: Active,
        question: &str,
        model: &str,
    ) -> Result<()> {
        self.insert_turn(id, active, question, model, None)
    }

    fn insert_turn(
        &self,
        id: &str,
        mut active: Active,
        question: &str,
        model: &str,
        expected: Option<&[u8]>,
    ) -> Result<()> {
        // Always take the active map before SQLite, also when deleting or stopping.
        let mut chats = self.chats.lock().unwrap();
        if chats.contains_key(id) {
            return Err("A reply is already in progress.".into());
        }
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction().map_err(err)?;
        let stamp = if let Some(expected) = expected {
            let current = revision(&Self::read(&tx, id)?)?;
            if current != expected {
                return Err("Sources changed. Review them and try again.".into());
            }
            current
        } else {
            // A greeting needs no evidence. Read only the stored revision.
            tx.query_row(
                "SELECT revision FROM recording_memory WHERE recording=?",
                [id],
                |r| r.get(0),
            )
            .map_err(err)?
        };
        let title: String = question
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .graphemes(true)
            .take(48)
            .collect();
        // A blank tab becomes a thread only when its first message commits.
        if active.thread.is_empty() {
            active.thread.clone_from(&active.request);
            tx.execute(
                "INSERT INTO chat_threads(id, recording, title, updated) VALUES(?,?,?,?)",
                params![active.thread, id, title, now() as i64],
            )
            .map_err(err)?;
        } else if tx
            .execute(
                "UPDATE chat_threads SET title=CASE WHEN title='' THEN ? ELSE title END, updated=?
             WHERE id=? AND recording=?",
                params![title, now() as i64, active.thread, id],
            )
            .map_err(err)?
            != 1
        {
            return Err("Chat not found.".into());
        }
        if let Some(previous) = &active.retry {
            let valid: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM chat_messages WHERE thread=? AND id=? AND question=? AND status IN ('failed','interrupted','stopped'))",
                params![active.thread,previous,question], |r| r.get(0)).map_err(err)?;
            if !valid {
                return Err("This reply cannot be retried.".into());
            }
        }
        tx.execute(
            "INSERT INTO chat_messages(id,thread,created,question,model,revision,status,mentions)
            VALUES(?,?,?,?,?,?,'running',?)",
            params![
                active.request,
                active.thread,
                now() as i64,
                question,
                model,
                stamp,
                serde_json::to_string(&active.mentions).map_err(err)?
            ],
        )
        .map_err(err)?;
        tx.commit().map_err(err)?;
        chats.insert(id.into(), active);
        Ok(())
    }

    #[cfg(test)]
    pub fn finish_turn(
        &self,
        id: &str,
        request: &str,
        answer: &str,
        thinking: &str,
        result: Result<()>,
    ) -> Result<()> {
        self.finish_reply(id, request, answer, thinking, result, None)
    }

    pub fn finish_reply(
        &self,
        id: &str,
        request: &str,
        answer: &str,
        thinking: &str,
        result: Result<()>,
        context: Option<TurnContext>,
    ) -> Result<()> {
        let mut chats = self.chats.lock().unwrap();
        let active = chats
            .get(id)
            .filter(|a| a.request == request)
            .ok_or("Unknown chat request")?;
        let status = if active.token.is_cancelled() {
            "stopped"
        } else if result.is_ok() {
            "complete"
        } else {
            "failed"
        };
        let saved = (|| -> rusqlite::Result<()> {
            let mut db = self.db.lock().unwrap();
            let tx = db.transaction()?;
            tx.execute(
                "UPDATE chat_messages SET answer=?,thinking=?,status=?,error=?,context=? WHERE id=? AND status='running'",
                params![answer, thinking, status, result.err(), context.as_ref().and_then(|meta|serde_json::to_string(meta).ok()), request],
            )?;
            // Retire the old partial only once the replacement is safely stored.
            if let Some(previous) = &active.retry {
                tx.execute(
                    "DELETE FROM chat_messages WHERE thread=? AND id=? AND (?='complete' OR (answer='' AND thinking=''))",
                    params![active.thread,previous,status],
                )?;
            }
            tx.commit()
        })();
        chats.remove(id);
        saved.map_err(err)
    }
}

// Store only explicit outcomes, never drafts or the text of proposed edits.
// A running Quick check may receive decisions before its final answer arrives.
#[tauri::command]
pub fn chat_decision(
    db: State<Store>,
    id: String,
    request: String,
    keys: Vec<String>,
    decision: String,
) -> Result<()> {
    if !matches!(
        decision.as_str(),
        "accepted" | "rejected" | "discarded" | "undone"
    ) || keys.iter().any(|k| k.len() > 48)
    {
        return Err("Invalid decision.".into());
    }
    let conn = db.db.lock().unwrap();
    let raw:Option<String> = conn.query_row(
        "SELECT decisions FROM chat_messages WHERE id=? AND thread IN (SELECT id FROM chat_threads WHERE recording=?)",
        params![request,id], |r|r.get(0)).map_err(err)?;
    let mut saved: HashMap<String, String> = raw
        .and_then(|v| serde_json::from_str(&v).ok())
        .unwrap_or_default();
    for key in keys {
        saved.insert(key, decision.clone());
    }
    conn.execute(
        "UPDATE chat_messages SET decisions=? WHERE id=?",
        params![serde_json::to_string(&saved).map_err(err)?, request],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn chat_threads(db: State<Store>, id: String) -> Result<Vec<Thread>> {
    let conn = db.db.lock().unwrap();
    let mut stmt = conn
        .prepare(
            "SELECT id,title FROM chat_threads WHERE recording=? ORDER BY updated DESC,rowid DESC",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([id], |r| {
            Ok(Thread {
                id: r.get(0)?,
                title: r.get(1)?,
            })
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

#[tauri::command]
pub fn chat_messages(db: State<Store>, id: String, thread: String) -> Result<Vec<Turn>> {
    db.turns(&id, &thread, &revision(&db.get(&id)?)?)
}

#[tauri::command]
pub fn rename_chat(db: State<Store>, id: String, thread: String, title: String) -> Result<()> {
    if title.trim().is_empty() {
        return Err("Enter a chat title.".into());
    }
    db.db
        .lock()
        .unwrap()
        .execute(
            "UPDATE chat_threads SET title=? WHERE recording=? AND id=?",
            params![title.trim(), id, thread],
        )
        .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn delete_chat(db: State<Store>, id: String, thread: String) -> Result<()> {
    let chats = db.chats.lock().unwrap();
    if chats.get(&id).is_some_and(|a| a.thread == thread) {
        return Err("Stop the reply before deleting this chat.".into());
    }
    db.db
        .lock()
        .unwrap()
        .execute(
            "DELETE FROM chat_threads WHERE recording=? AND id=?",
            params![id, thread],
        )
        .map_err(err)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn spelling_context_survives_reload_and_rejects_stale_sources() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        db.insert(&Recording {
            id: "a".into(),
            title: "Check".into(),
            created: now(),
            audio: Audio {
                file: "a.wav".into(),
                duration: 1.,
                peaks: vec![],
            },
            transcript: Transcript {
                text: "Akme".into(),
                ..Default::default()
            },
            side_notes: vec![],
            notes: vec![],
            job: None,
        })
        .unwrap();
        let stamp = revision(&db.get("a").unwrap()).unwrap();
        db.start_turn(
            "a",
            Active {
                thread: String::new(),
                request: "review".into(),
                retry: None,
                token: CancellationToken::new(),
                mentions: vec![],
            },
            "Check spelling",
            "model",
            &stamp,
        )
        .unwrap();
        let answer = r#"{"corrections":[{"id":0,"start":0,"before":"Akme","after":"Acme","certain":false,"source":"vocabulary"}]}"#;
        db.finish_reply(
            "a",
            "review",
            answer,
            "",
            Ok(()),
            Some(TurnContext {
                spelling: Some(Spelling {
                    kind: "general".into(),
                    verdicts: vec![],
                }),
                scope: "transcript".into(),
                ..Default::default()
            }),
        )
        .unwrap();
        let (_, original, mut meta, _) = db.spelling_review("a", "review", &stamp).unwrap();
        assert_eq!(original, answer);
        meta.verdicts
            .push(serde_json::json!({"id":1,"decision":"keep"}));
        db.save_spelling_review("review", &stamp, &meta).unwrap();
        drop(db);
        let db = Store::open(dir.path().into()).unwrap();
        let turns = db.turns("a", "review", &stamp).unwrap();
        assert_eq!(turns[0].answer, answer);
        assert_eq!(turns[0].spelling.as_ref().unwrap().verdicts, meta.verdicts);
        assert!(db.spelling_review("b", "review", &stamp).is_err());
        assert!(db.spelling_review("a", "review", &[]).is_err());
    }

    #[test]
    fn chat_isolation_cancel_retry_restart_and_delete() {
        let dir = tempfile::tempdir().unwrap();
        let open = || Store::open(dir.path().into()).unwrap();
        let db = open();
        for id in ["a", "b"] {
            db.insert(&Recording {
                id: id.into(),
                title: id.into(),
                created: now(),
                audio: Audio {
                    file: format!("{id}.wav"),
                    duration: 1.,
                    peaks: vec![],
                },
                transcript: Transcript {
                    text: "evidence".into(),
                    ..Default::default()
                },
                side_notes: vec![],
                notes: vec![],
                job: None,
            })
            .unwrap();
        }
        let thread = "1".to_string();
        let active = |request: &str| Active {
            mentions: vec![Mention {
                id: "saved".into(),
                title: "Roadmap".into(),
            }],
            thread: thread.clone(),
            request: request.into(),
            retry: None,
            token: CancellationToken::new(),
        };
        let stamp = revision(&db.get("a").unwrap()).unwrap();
        let wrong = revision(&db.get("b").unwrap()).unwrap();
        assert!(db
            .start_turn("b", active("x"), "test", "model", &wrong)
            .is_err());
        let first = || Active {
            thread: String::new(),
            ..active("1")
        };
        // Failure after the thread insert must roll back the entire transaction.
        assert!(db
            .start_turn(
                "a",
                Active {
                    retry: Some("missing".into()),
                    ..first()
                },
                "Plans?",
                "model",
                &stamp
            )
            .is_err());
        assert_eq!(
            db.db
                .lock()
                .unwrap()
                .query_row("SELECT count(*) FROM chat_threads", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );
        db.start_turn("a", first(), "Plans?", "model", &stamp)
            .unwrap();
        assert!(db
            .start_turn("a", active("2"), "Plans?", "model", &stamp)
            .is_err());
        assert!(db.delete("a").is_err());
        db.chats.lock().unwrap()["a"].token.cancel();
        db.finish_turn("a", "1", "partial", "Check sources", Ok(()))
            .unwrap();
        assert_eq!(db.turns("a", &thread, &stamp).unwrap()[0].status, "stopped");
        db.start_turn(
            "a",
            Active {
                retry: Some("1".into()),
                ..active("2")
            },
            "Plans?",
            "model",
            &stamp,
        )
        .unwrap();
        db.finish_reply(
            "a",
            "2",
            "evidence [[T0]]",
            "Check sources",
            Ok(()),
            Some(TurnContext {
                scope: "transcript".into(),
                partial: true,
                ..Default::default()
            }),
        )
        .unwrap();
        assert!(db.turns("a", "other", &stamp).unwrap().is_empty());
        assert!(db.turns("b", &thread, &stamp).unwrap().is_empty());
        db.start_turn("a", active("3"), "why?", "model", &stamp)
            .unwrap();
        drop(db);
        let db = open();
        let turns = db.turns("a", &thread, &stamp).unwrap();
        assert_eq!(turns.len(), 2);
        assert_eq!(turns[0].answer, "evidence [[T0]]");
        assert_eq!(turns[0].thinking, "Check sources");
        assert!(turns[0].context.as_ref().unwrap().partial);
        assert!(db
            .load_turns("a", &thread, &stamp, Some("notes"))
            .unwrap()
            .is_empty());
        let recent = db
            .load_turns("a", &thread, &stamp, Some("transcript"))
            .unwrap();
        assert_eq!(recent.len(), 1);
        assert!(recent[0].thinking.is_empty());
        assert_eq!(turns[0].mentions[0].id, "saved");
        assert_eq!(turns[1].status, "interrupted");
        db.change("a", |r| {
            r.transcript.text = "revised".into();
            Ok(())
        })
        .unwrap();
        let revised = revision(&db.get("a").unwrap()).unwrap();
        assert!(db.turns("a", &thread, &revised).unwrap()[0].stale);
        db.start_turn(
            "a",
            Active {
                retry: Some("3".into()),
                ..active("4")
            },
            "why?",
            "model",
            &revised,
        )
        .unwrap();
        db.finish_turn(
            "a",
            "4",
            "original partial",
            "Check sources",
            Err("closed".into()),
        )
        .unwrap();
        db.start_turn(
            "a",
            Active {
                retry: Some("4".into()),
                ..active("5")
            },
            "why?",
            "model",
            &revised,
        )
        .unwrap();
        db.finish_turn(
            "a",
            "5",
            "retry partial",
            "Check sources",
            Err("closed again".into()),
        )
        .unwrap();
        let turns = db.turns("a", &thread, &revised).unwrap();
        assert_eq!(turns[1].answer, "original partial");
        assert_eq!(turns[2].answer, "retry partial");
        assert!(turns[1..].iter().all(|turn| turn.status == "failed"));
        db.delete("a").unwrap();
        assert!(db.get("b").is_ok());
        let conn = db.db.lock().unwrap();
        for table in ["chat_threads", "chat_messages"] {
            assert_eq!(
                conn.query_row(&format!("SELECT count(*) FROM {table}"), [], |row| row
                    .get::<_, i64>(0))
                    .unwrap(),
                0
            );
        }
    }
}
