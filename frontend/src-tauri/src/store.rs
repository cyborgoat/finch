use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tokio_util::sync::CancellationToken;

pub type Result<T> = std::result::Result<T, String>;
pub fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
pub fn uid() -> String {
    uuid::Uuid::new_v4().to_string()
}
pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Segment {
    pub start: f64,
    pub end: f64,
    pub speaker: Option<String>,
    pub text: String,
}
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Transcript {
    pub text: String,
    pub segments: Vec<Segment>,
    pub language: Option<String>,
}
impl Transcript {
    pub fn plain(&self) -> String {
        if self.segments.is_empty() {
            return self.text.clone();
        }
        self.segments
            .iter()
            .map(|s| match &s.speaker {
                Some(name) => format!("{}: {}", name, s.text),
                None => s.text.clone(),
            })
            .collect::<Vec<_>>()
            .join("\n")
    }
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub body: String,
    pub model: String,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Audio {
    pub file: String,
    pub duration: f64,
    pub peaks: Vec<f32>,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Recording {
    pub id: String,
    pub title: String,
    pub created: u64,
    pub audio: Audio,
    pub transcript: Transcript,
    pub notes: Vec<Note>,
    pub job: Option<Job>,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Job {
    pub kind: String,
    pub status: String,
    pub progress: u32,
    #[serde(default)]
    pub started: u64,
    #[serde(default)]
    pub stage: String,
    #[serde(default)]
    pub parts: Option<(usize, usize)>,
    pub error: Option<String>,
    pub model: String,
}
#[derive(Serialize, Deserialize, Clone, Default, PartialEq)]
#[serde(default)]
pub struct Config {
    pub id: String,
    pub name: String,
    #[serde(alias = "provider")]
    pub protocol: String,
    pub credential: Option<String>,
    pub url: String,
    pub model: String,
    pub keyed: bool,
    pub format: String,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Settings {
    #[serde(default = "enabled")]
    pub diarization: bool,
    #[serde(default)]
    pub match_voice: bool,
    pub language: String,
    pub output: String,
    pub style: String,
    pub format: String,
    pub name: String,
    pub autosave: bool,
    #[serde(deserialize_with = "crate::profiles::deserialize")]
    pub speech: Vec<Config>,
    #[serde(deserialize_with = "crate::profiles::deserialize")]
    pub llm: Vec<Config>,
}
fn enabled() -> bool {
    true
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            diarization: true,
            match_voice: false,
            language: "en".into(),
            output: "en".into(),
            style: "balanced".into(),
            format: "bullets".into(),
            name: String::new(),
            autosave: true,
            speech: Vec::new(),
            llm: Vec::new(),
        }
    }
}
pub struct Store {
    pub root: PathBuf,
    db: Mutex<Connection>,
    pub tasks: Mutex<HashMap<String, CancellationToken>>,
}
impl Store {
    pub fn open(root: PathBuf) -> Result<Self> {
        for sub in ["audio", "staging"] {
            std::fs::create_dir_all(root.join(sub)).map_err(err)?;
        }
        let conn = Connection::open(root.join("library.sqlite")).map_err(err)?;
        conn.execute_batch("PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS prefs(id INTEGER PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS history(recording TEXT,completed INTEGER,job TEXT);
 UPDATE library SET data=json_set(data,'$.job.status','failed','$.job.error','Interrupted') WHERE json_extract(data,'$.job.status')='running';").map_err(err)?;
        Ok(Self {
            root,
            db: Mutex::new(conn),
            tasks: Mutex::default(),
        })
    }
    pub fn path(&self, a: &Audio) -> PathBuf {
        self.root.join("audio").join(&a.file)
    }
    pub fn settings(&self) -> Result<Settings> {
        Self::read_settings(&self.db.lock().unwrap())
    }
    fn read_settings(db: &Connection) -> Result<Settings> {
        let raw: Option<String> = db
            .query_row("SELECT data FROM prefs WHERE id=1", [], |r| r.get(0))
            .optional()
            .map_err(err)?;
        raw.map(|s| serde_json::from_str(&s).map_err(err))
            .unwrap_or_else(|| Ok(Settings::default()))
    }
    pub fn update_settings(
        &self,
        change: impl FnOnce(&mut Settings) -> Result<()>,
    ) -> Result<Settings> {
        let db = self.db.lock().unwrap();
        let mut p = Self::read_settings(&db)?;
        change(&mut p)?;
        db.execute(
            "INSERT OR REPLACE INTO prefs VALUES(1,?)",
            [serde_json::to_string(&p).map_err(err)?],
        )
        .map_err(err)?;
        Ok(p)
    }
    pub fn list(&self) -> Result<Vec<serde_json::Value>> {
        let db = self.db.lock().unwrap();
        let mut stmt=db.prepare("SELECT json_remove(data,'$.transcript','$.notes','$.audio.peaks'),length(json_extract(data,'$.transcript.text')) FROM library ORDER BY json_extract(data,'$.created') DESC").map_err(err)?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .map_err(err)?;
        rows.map(|row| {
            let (raw, size) = row.map_err(err)?;
            let mut v: serde_json::Value = serde_json::from_str(&raw).map_err(err)?;
            v["ready"] = (size > 0).into();
            Ok(v)
        })
        .collect()
    }
    fn read(db: &Connection, id: &str) -> Result<Recording> {
        let raw: String = db
            .query_row("SELECT data FROM library WHERE id=?", [id], |r| r.get(0))
            .map_err(err)?;
        serde_json::from_str(&raw).map_err(err)
    }
    pub fn get(&self, id: &str) -> Result<Recording> {
        Self::read(&self.db.lock().unwrap(), id)
    }
    pub fn insert(&self, r: &Recording) -> Result<()> {
        self.db
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO library VALUES(?,?)",
                params![r.id, serde_json::to_string(r).map_err(err)?],
            )
            .map_err(err)?;
        Ok(())
    }
    pub fn change(&self, id: &str, edit: impl FnOnce(&mut Recording) -> Result<()>) -> Result<()> {
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction().map_err(err)?;
        let mut r = Self::read(&tx, id)?;
        let running = r.busy();
        edit(&mut r)?;
        if running && !r.busy() {
            tx.execute(
                "INSERT INTO history VALUES(?,?,?)",
                params![
                    id,
                    now() as i64,
                    serde_json::to_string(&r.job).map_err(err)?
                ],
            )
            .map_err(err)?;
        }
        tx.execute(
            "UPDATE library SET data=? WHERE id=?",
            params![serde_json::to_string(&r).map_err(err)?, id],
        )
        .map_err(err)?;
        tx.commit().map_err(err)
    }
    pub fn delete(&self, id: &str) -> Result<()> {
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction().map_err(err)?;
        let r = Self::read(&tx, id)?;
        r.idle()?;
        tx.execute("DELETE FROM history WHERE recording=?", [id])
            .map_err(err)?;
        tx.execute("DELETE FROM library WHERE id=?", [id])
            .map_err(err)?;
        let path = self.path(&r.audio);
        if path.exists() {
            std::fs::remove_file(path).map_err(err)?;
        }
        tx.commit().map_err(err)
    }
}
impl Recording {
    pub fn busy(&self) -> bool {
        self.job.as_ref().is_some_and(|j| j.status == "running")
    }
    pub fn idle(&self) -> Result<()> {
        if self.busy() {
            Err("Wait for processing to finish.".into())
        } else {
            Ok(())
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recover_interrupted_job() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        db.insert(&Recording {
            id: "test".into(),
            title: "Test".into(),
            created: now(),
            audio: Audio {
                file: "a.wav".into(),
                duration: 1.,
                peaks: vec![],
            },
            transcript: Transcript {
                text: "keep".into(),
                ..Default::default()
            },
            notes: vec![],
            job: Some(Job {
                kind: "speech".into(),
                status: "running".into(),
                progress: 2,
                started: now(),
                stage: "speakers".into(),
                parts: None,
                error: None,
                model: "test".into(),
            }),
        })
        .unwrap();
        assert!(db.delete("test").is_err());
        drop(db);
        let db = Store::open(dir.path().into()).unwrap();
        assert_eq!(db.get("test").unwrap().transcript.plain(), "keep");
        assert_eq!(db.list().unwrap()[0]["job"]["status"], "failed");
        db.delete("test").unwrap();
        assert!(db.list().unwrap().is_empty());
    }
}
