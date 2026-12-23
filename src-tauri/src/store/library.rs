use super::*;
use serde_json::{json, Value};
use tauri::State;

impl Store {
    pub fn list(&self) -> Result<Vec<Value>> {
        let db = self.db.lock().unwrap();
        let mut stmt = db.prepare(
            "SELECT json_remove(data,'$.transcript','$.notes','$.side_notes','$.audio.peaks'),
             length(json_extract(data,'$.transcript.text')) > 0,
             json_array_length(data,'$.notes') + coalesce(json_array_length(data,'$.side_notes'),0),
             substr(coalesce(nullif(json_extract(data,'$.notes[0].body'),''),json_extract(data,'$.transcript.text'),''),1,160),
             pins.recording IS NOT NULL
             FROM library LEFT JOIN pins ON pins.recording=library.id
             ORDER BY json_extract(data,'$.created') DESC"
        ).map_err(err)?;
        let mut rows = stmt.query([]).map_err(err)?;
        let mut result = vec![];
        while let Some(row) = rows.next().map_err(err)? {
            let raw: String = row.get(0).map_err(err)?;
            let mut item: Value = serde_json::from_str(&raw).map_err(err)?;
            item["ready"] = row.get::<_, bool>(1).map_err(err)?.into();
            item["noteCount"] = row.get::<_, i64>(2).map_err(err)?.into();
            item["preview"] = row.get::<_, String>(3).map_err(err)?.into();
            item["pinned"] = row.get::<_, bool>(4).map_err(err)?.into();
            result.push(item);
        }
        Ok(result)
    }
}

#[tauri::command]
pub fn pin_recording(db: State<'_, Store>, id: String, pinned: bool) -> Result<()> {
    let sql = if pinned {
        "INSERT OR IGNORE INTO pins VALUES(?)"
    } else {
        "DELETE FROM pins WHERE recording=?"
    };
    db.db.lock().unwrap().execute(sql, [id]).map_err(err)?;
    Ok(())
}

fn excerpt(text: &str, query: &str) -> Option<String> {
    let lower = text.to_lowercase();
    let at = lower.find(query)?;
    let offset = lower[..at].chars().count().saturating_sub(25);
    let snippet: String = text.chars().skip(offset).take(100).collect();
    Some(if offset > 0 {
        format!("…{snippet}")
    } else {
        snippet
    })
}

// Return one representative hit per source type. The in-document finder
// navigates the remaining matches without sending full recordings over IPC.
fn hits(r: &Recording, query: &str) -> Vec<Value> {
    let mut result = vec![];
    if let Some(hit) = r.transcript.segments.iter().enumerate().find_map(|(i, s)| {
        excerpt(&s.text, query).map(|text| json!({"text":text,"row":i,"at":s.start}))
    }) {
        result.push(hit);
    } else if r.transcript.segments.is_empty() {
        if let Some(text) = excerpt(&r.transcript.text, query) {
            result.push(json!({"text":text}));
        }
    }
    if let Some(hit) = r.notes.iter().find_map(|n| {
        excerpt(&n.body, query)
            .or_else(|| excerpt(&n.title, query))
            .map(|text| json!({"text":text,"note":n.id}))
    }) {
        result.push(hit);
    }
    if let Some(hit) = r.side_notes.iter().find_map(|n| {
        excerpt(&n.body, query).map(|text| {
            json!({
                "text": text, "side": n.id, "row": n.row,
                "at": (!n.replaced).then_some(n.start)
            })
        })
    }) {
        result.push(hit);
    }
    result
}

#[tauri::command]
pub async fn search_library(
    db: State<'_, Store>,
    query: String,
) -> Result<HashMap<String, Vec<Value>>> {
    let path = db.root.join("library.sqlite");
    tauri::async_runtime::spawn_blocking(move || {
        let query = query.trim().to_lowercase();
        let mut results = HashMap::new();
        if query.is_empty() {
            return Ok(results);
        }
        // A separate read-only snapshot keeps long scans off the UI thread and
        // out of the writer's mutex, including during active transcription.
        let conn = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(err)?;
        let mut stmt = conn.prepare("SELECT data FROM library").map_err(err)?;
        let mut rows = stmt.query([]).map_err(err)?;
        while let Some(row) = rows.next().map_err(err)? {
            let raw: String = row.get(0).map_err(err)?;
            let r: Recording = serde_json::from_str(&raw).map_err(err)?;
            let found = hits(&r, &query);
            if !found.is_empty() {
                results.insert(r.id, found);
            }
        }
        Ok(results)
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn library_hits_include_note_and_timed_context() {
        let r: Recording = serde_json::from_value(json!({
            "id":"a","title":"Weekly","created":0,"audio":{"file":"a.wav","duration":5,"peaks":[]},
            "transcript":{"text":"你好 Finch","segments":[{"text":"你好 Finch","start":1,"end":5}]},
            "side_notes":[{"id":"s","row":0,"start":1,"end":5,"body":"Ask Finch","quote":"你好 Finch","replaced":false}],
            "notes":[{"id":"n","body":"FINCH","title":"Demo","model":""}]
        }))
        .unwrap();
        let results = hits(&r, "finch");
        assert_eq!(results[0]["at"], 1.0);
        assert_eq!(results[1]["note"], "n");
        assert_eq!(results[2]["side"], "s");
        assert_eq!(results[2]["row"], 0);
        assert!(hits(&r, "absent").is_empty());
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        db.insert(&r).unwrap();
        let list = db.list().unwrap();
        assert_eq!(list[0]["noteCount"], 2);
        assert_eq!(list[0]["preview"], "FINCH");
    }
}
