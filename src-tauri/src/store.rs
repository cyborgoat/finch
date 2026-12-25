pub mod assignment;
pub mod chat;
pub mod corrections;
pub mod digest;
pub mod library;
pub mod note_runs;
pub mod side_notes;
pub mod vocabulary;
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
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct Segment {
    pub start: f64,
    pub end: f64,
    pub speaker: Option<String>,
    // Missing on legacy/provider rows until renamed. An empty ID is a manual exception.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speaker_id: Option<String>,
    #[serde(default)]
    pub approximate: bool,
    pub text: String,
}
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Transcript {
    // Absent on unedited transcripts so existing chat revision hashes stay valid.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub correction: Option<String>,
    // Zero is the untimed transcript, timed rows are one-based.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub originals: std::collections::BTreeMap<usize, String>,
    pub text: String,
    pub segments: Vec<Segment>,
    pub language: Option<String>,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct CachedChunk {
    pub fragment: Transcript,
    pub words: bool,
    pub padded: bool,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coverage: Option<NoteCoverage>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct NoteCoverage {
    pub kind: String,
    pub reduced: bool,
    pub condensed: bool,
    pub stamp: [u8; 32],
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
    #[serde(default)]
    pub side_notes: Vec<side_notes::SideNote>,
    pub job: Option<Job>,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct NoteRecovery {
    pub note_id: String,
    pub stamp: [u8; 32],
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Job {
    #[serde(default)]
    pub run_id: String,
    #[serde(default)]
    pub result_note: Option<String>,
    pub kind: String,
    pub status: String,
    pub progress: u32,
    #[serde(default)]
    pub started: u64,
    #[serde(default)]
    pub stage: String,
    #[serde(default)]
    pub parts: Option<(usize, usize)>,
    #[serde(default)]
    pub speaker_stage: Option<String>,
    #[serde(default)]
    pub speaker_progress: u32,
    #[serde(default)]
    pub timings: Option<serde_json::Value>,
    pub error: Option<String>,
    pub model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recovery: Option<NoteRecovery>,
}
#[derive(Serialize, Deserialize, Clone, Copy, Default, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Fast,
    Precise,
}

#[derive(Serialize, Deserialize, Clone, Copy, Default, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ThinkingEffort {
    #[default]
    Auto,
    Low,
    Medium,
    High,
}

#[derive(Serialize, Deserialize, Clone, Copy, Default, Debug, PartialEq, Eq)]
pub enum ContextWindow {
    #[default]
    #[serde(rename = "auto")]
    Auto = 0,
    #[serde(rename = "32K")]
    K32 = 32768,
    #[serde(rename = "64K")]
    K64 = 65536,
    #[serde(rename = "128K")]
    K128 = 131072,
    #[serde(rename = "256K")]
    K256 = 262144,
}

#[derive(Serialize, Deserialize, Clone, Default, PartialEq)]
#[serde(default)]
pub struct Config {
    pub id: String,
    pub name: String,
    #[serde(alias = "provider")]
    pub protocol: String,
    pub mode: Mode,
    pub credential: Option<String>,
    pub url: String,
    pub unverified_tls_url: Option<String>,
    pub model: String,
    pub thinking_effort: ThinkingEffort,
    pub context_window: ContextWindow,
    pub model_context_limit: Option<std::num::NonZeroU32>,
    pub model_output_limit: Option<std::num::NonZeroU32>,
    pub max_output_tokens: Option<std::num::NonZeroU32>,
    pub spelling_timeout_minutes: Option<std::num::NonZeroU16>,
    pub legacy_max_tokens: bool,
    pub keyed: bool,
    pub format: String,
}
#[derive(Serialize, Deserialize, Clone, Copy, Default)]
#[serde(rename_all = "lowercase")]
pub enum TranscriptLanguage {
    #[default]
    Auto,
    En,
    Zh,
}
impl TranscriptLanguage {
    pub fn code(self) -> Option<&'static str> {
        match self {
            Self::Auto => None,
            Self::En => Some("en"),
            Self::Zh => Some("zh"),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "lowercase")]
pub enum Density {
    #[default]
    Compact,
    Comfortable,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "lowercase")]
pub enum ReadingSize {
    #[default]
    Default,
    Small,
    Large,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Appearance {
    pub theme: Theme,
    pub density: Density,
    pub reading_size: ReadingSize,
}

#[derive(Serialize, Deserialize, Clone, Copy)]
pub struct RecordingVolume {
    pub microphone: u8,
    pub system: u8,
}
impl Default for RecordingVolume {
    fn default() -> Self {
        Self {
            microphone: 100,
            system: 100,
        }
    }
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Settings {
    #[serde(default)]
    pub appearance: Appearance,
    #[serde(default)]
    pub recording_volume: RecordingVolume,
    #[serde(default)]
    pub templates: Vec<crate::templates::Template>,
    #[serde(default)]
    pub vocabulary: Vec<vocabulary::Spelling>,
    #[serde(default = "enabled")]
    pub diarization: bool,
    #[serde(default)]
    pub match_voice: bool,
    pub language: String,
    #[serde(default)]
    pub transcript_language: TranscriptLanguage,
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
            appearance: Appearance::default(),
            recording_volume: RecordingVolume::default(),
            templates: vec![],
            vocabulary: vec![],
            diarization: true,
            match_voice: false,
            language: "en".into(),
            transcript_language: TranscriptLanguage::Auto,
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
#[derive(Default, Clone, Copy, Serialize)]
pub struct ModelLimits {
    pub context_limit: Option<std::num::NonZeroU32>,
    pub output_limit: Option<std::num::NonZeroU32>,
}

pub struct Store {
    pub index: std::sync::Arc<crate::variants::Cache>,
    pub model_limits: tokio::sync::Mutex<HashMap<String, (Config, ModelLimits)>>,
    pub root: PathBuf,
    pub staging: PathBuf,
    db: Mutex<Connection>,
    speaker_undo: Mutex<Option<assignment::Undo>>,
    _library_lock: std::fs::File,
    pub credentials: crate::profiles::Credentials,
    pub review_confirmations: Mutex<HashMap<String, tokio::sync::oneshot::Sender<bool>>>,
    pub chats: Mutex<HashMap<String, chat::Active>>,
    pub tasks: Mutex<HashMap<String, (String, CancellationToken)>>,
    pub interactive: Mutex<HashMap<(String, String), CancellationToken>>,
}
impl Store {
    pub fn open(root: PathBuf) -> Result<Self> {
        let lock = Self::lock_library(&root)?;
        Self::open_locked(root, lock)
    }
    pub fn lock_library(root: &std::path::Path) -> Result<std::fs::File> {
        // Startup recovers interrupted jobs. Never run recovery against a live library.
        let library_lock = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(false)
            .open(root.join(".finch-library.lock"))
            .map_err(err)?;
        library_lock.try_lock().map_err(|e| match e {
            std::fs::TryLockError::WouldBlock => {
                "This library is open in another Finch window.".to_string()
            }
            std::fs::TryLockError::Error(e) => err(e),
        })?;
        Ok(library_lock)
    }
    pub fn open_locked(root: PathBuf, library_lock: std::fs::File) -> Result<Self> {
        for sub in ["audio", "staging"] {
            std::fs::create_dir_all(root.join(sub)).map_err(err)?;
        }
        let staging = root.join("staging");
        crate::media::clean_previews(&staging).map_err(err)?;
        let conn = Connection::open(root.join("library.sqlite")).map_err(err)?;
        conn.execute_batch("PRAGMA journal_mode=WAL;
 PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS note_runs(recording TEXT,kind TEXT,stamp BLOB,context_limit INTEGER,output_limit INTEGER,PRIMARY KEY(recording,kind));
 CREATE TABLE IF NOT EXISTS note_steps(recording TEXT,kind TEXT,step TEXT,answer TEXT,PRIMARY KEY(recording,kind,step),
   FOREIGN KEY(recording,kind) REFERENCES note_runs(recording,kind) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS prefs(id INTEGER PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS recording_memory(
    recording TEXT PRIMARY KEY REFERENCES library(id) ON DELETE CASCADE,
    revision BLOB NOT NULL,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS pins(recording TEXT PRIMARY KEY REFERENCES library(id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS note_findings(recording TEXT REFERENCES library(id) ON DELETE CASCADE,
   note TEXT, findings TEXT NOT NULL, PRIMARY KEY(recording,note));
 CREATE TABLE IF NOT EXISTS analysis(recording TEXT PRIMARY KEY,stamp TEXT NOT NULL,turns TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS chunks(recording TEXT,part INTEGER,stamp TEXT NOT NULL,fragment TEXT NOT NULL,PRIMARY KEY(recording,part));
 CREATE TABLE IF NOT EXISTS history(recording TEXT,completed INTEGER,job TEXT);
 UPDATE library SET data=json_set(data,'$.job.status','failed','$.job.error','Interrupted') WHERE json_extract(data,'$.job.status')='running';").map_err(err)?;
        chat::migrate(&conn)?;
        Ok(Self {
            staging,
            credentials: Default::default(),
            model_limits: Default::default(),
            index: Default::default(),
            review_confirmations: Mutex::default(),
            chats: Mutex::default(),
            root,
            db: Mutex::new(conn),
            speaker_undo: Mutex::default(),
            _library_lock: library_lock,
            tasks: Mutex::default(),
            interactive: Mutex::default(),
        })
    }
    // Copy only committed library data. SQLite backup includes uncheckpointed
    // WAL pages, and the store mutex keeps audio edits/deletions out of the snapshot.
    pub fn snapshot(&self, target: &std::path::Path) -> Result<()> {
        let db = self.db.lock().unwrap();
        db.backup(
            rusqlite::MAIN_DB,
            target.join("library.sqlite"),
            rusqlite::backup::NO_PROGRESS,
        )
        .map_err(err)?;
        let audio = target.join("audio");
        std::fs::create_dir(&audio).map_err(err)?;
        let mut stmt = db.prepare("SELECT id FROM library").map_err(err)?;
        let ids = stmt.query_map([], |r| r.get::<_, String>(0)).map_err(err)?;
        for id in ids {
            let recording = Self::read(&db, &id.map_err(err)?)?;
            recording.idle()?;
            let source = self.path(&recording.audio);
            let metadata = source.symlink_metadata().map_err(err)?;
            if !metadata.is_file() {
                return Err("Cannot migrate a linked or invalid recording.".into());
            }
            let mut input = std::fs::File::open(source).map_err(err)?;
            let mut output =
                std::fs::File::create_new(audio.join(recording.audio.file)).map_err(err)?;
            if std::io::copy(&mut input, &mut output).map_err(err)? != metadata.len() {
                return Err("Recording changed during migration. Try again.".into());
            }
            output.sync_all().map_err(err)?;
        }
        Ok(())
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
    fn read(db: &Connection, id: &str) -> Result<Recording> {
        let raw: String = db
            .query_row("SELECT data FROM library WHERE id=?", [id], |r| r.get(0))
            .map_err(err)?;
        let recording: Recording = serde_json::from_str(&raw).map_err(err)?;
        let file = std::path::Path::new(&recording.audio.file);
        if file.file_name() != Some(file.as_os_str())
            || file.extension().is_none_or(|ext| ext != "wav")
        {
            return Err("Invalid recording filename.".into());
        }
        Ok(recording)
    }
    pub fn get(&self, id: &str) -> Result<Recording> {
        Self::read(&self.db.lock().unwrap(), id)
    }
    pub fn search_snapshot(&self, id: &str, idle: bool) -> Result<crate::variants::Snapshot> {
        let db = self.db.lock().unwrap();
        if let Some(snapshot) = self.index.lookup(id, idle)? {
            return Ok(snapshot);
        }
        let r = Self::read(&db, id)?;
        if idle {
            r.idle()?
        }
        Ok(self.index.insert(&r))
    }
    pub fn chat_snapshot(
        &self,
        id: &str,
        allow_transcript: bool,
    ) -> Result<(Recording, Option<crate::variants::Snapshot>)> {
        let db = self.db.lock().unwrap();
        let r = Self::read(&db, id)?;
        let snapshot = if allow_transcript && !r.transcript.text.trim().is_empty() {
            Some(
                self.index
                    .lookup(id, false)?
                    .unwrap_or_else(|| self.index.insert(&r)),
            )
        } else {
            None
        };
        Ok((r, snapshot))
    }
    pub fn insert(&self, r: &Recording) -> Result<()> {
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction().map_err(err)?;
        tx.execute(
            "INSERT INTO library VALUES(?,?)",
            params![r.id, serde_json::to_string(r).map_err(err)?],
        )
        .map_err(err)?;
        digest::refresh(&tx, r, &chat::revision(r)?)?;
        tx.commit().map_err(err)
    }
    pub fn analysis(&self, id: &str, stamp: &str) -> Result<Option<Vec<Segment>>> {
        let raw: Option<String> = self
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT turns FROM analysis WHERE recording=? AND stamp=?",
                params![id, stamp],
                |row| row.get(0),
            )
            .optional()
            .map_err(err)?;
        raw.map(|v| serde_json::from_str(&v).map_err(err))
            .transpose()
    }
    pub fn save_analysis(&self, id: &str, stamp: &str, turns: &[Segment]) -> Result<()> {
        self.db
            .lock()
            .unwrap()
            .execute(
                "INSERT OR REPLACE INTO analysis VALUES(?,?,?)",
                params![id, stamp, serde_json::to_string(turns).map_err(err)?],
            )
            .map_err(err)?;
        Ok(())
    }
    pub fn invalidate_voice(&self) -> Result<()> {
        self.db
            .lock()
            .unwrap()
            .execute("DELETE FROM analysis", [])
            .map_err(err)?;
        Ok(())
    }
    pub fn chunk(&self, id: &str, index: usize, stamp: &str) -> Result<Option<CachedChunk>> {
        let raw: Option<String> = self
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT fragment FROM chunks WHERE recording=? AND part=? AND stamp=?",
                params![id, index as i64, stamp],
                |row| row.get(0),
            )
            .optional()
            .map_err(err)?;
        raw.map(|v| serde_json::from_str(&v).map_err(err))
            .transpose()
    }
    pub fn save_chunk(
        &self,
        id: &str,
        index: usize,
        stamp: &str,
        fragment: &CachedChunk,
    ) -> Result<()> {
        self.db
            .lock()
            .unwrap()
            .execute(
                "INSERT OR REPLACE INTO chunks VALUES(?,?,?,?)",
                params![
                    id,
                    index as i64,
                    stamp,
                    serde_json::to_string(fragment).map_err(err)?
                ],
            )
            .map_err(err)?;
        Ok(())
    }
    pub fn save_note(&self, id: &str, mut note: Note) -> Result<String> {
        let new = note.id.is_empty();
        if new {
            note.coverage = None;
            note.id = uid()
        }
        let key = note.id.clone();
        self.change(id, |r| {
            if new {
                r.notes.insert(0, note)
            } else {
                let existing = r
                    .notes
                    .iter_mut()
                    .find(|n| n.id == key)
                    .ok_or("Note missing")?;
                note.coverage = existing.coverage.take();
                *existing = note;
            }
            Ok(())
        })?;
        Ok(key)
    }
    pub fn change(&self, id: &str, edit: impl FnOnce(&mut Recording) -> Result<()>) -> Result<()> {
        self.change_with_tx(id, |r, _| edit(r))
    }
    fn change_with_tx(
        &self,
        id: &str,
        edit: impl FnOnce(&mut Recording, &rusqlite::Transaction<'_>) -> Result<()>,
    ) -> Result<()> {
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction().map_err(err)?;
        let mut r = Self::read(&tx, id)?;
        let running = r.busy();
        // Older releases kept checkpoints after cancellation. Discard them before
        // another job can replace the marker and silently reuse the old work.
        let prior_cancel = r.job.take_if(|j| j.status == "cancelled");
        let old_audio = r.audio.file.clone();
        let correction = r.transcript.correction.clone();
        let previous = r
            .notes
            .iter()
            .filter(|n| n.coverage.is_some())
            .map(|n| n.id.clone())
            .collect::<Vec<_>>();
        edit(&mut r, &tx)?;
        if let Some(job) = prior_cancel
            .as_ref()
            .or_else(|| r.job.as_ref().filter(|j| j.status == "cancelled"))
        {
            match job.kind.as_str() {
                "speech" => tx.execute("DELETE FROM chunks WHERE recording=?", [id]),
                "speakers" => Ok(0),
                _ => tx.execute(
                    "DELETE FROM note_runs WHERE recording=? AND kind=?",
                    params![id, job.kind],
                ),
            }
            .map_err(err)?;
        }
        for removed in previous
            .iter()
            .filter(|key| !r.notes.iter().any(|n| n.id == **key))
        {
            tx.execute(
                "DELETE FROM note_findings WHERE recording=? AND note=?",
                params![id, removed],
            )
            .map_err(err)?;
        }
        if correction != r.transcript.correction
            || old_audio != r.audio.file
            || (running
                && r.job
                    .as_ref()
                    .is_some_and(|j| j.kind == "speech" && j.status == "completed"))
        {
            tx.execute("DELETE FROM note_runs WHERE recording=?", [id])
                .map_err(err)?;
        }
        if old_audio != r.audio.file {
            tx.execute("DELETE FROM analysis WHERE recording=?", [id])
                .map_err(err)?;
            tx.execute("DELETE FROM chunks WHERE recording=?", [id])
                .map_err(err)?;
        }
        if running && !r.busy() {
            if let Some(job) = r.job.as_ref().filter(|j| j.status == "completed") {
                // Promote the full evidence atomically with its condensed note.
                if let Some(note) = r.notes.first().filter(|n| {
                    n.coverage
                        .as_ref()
                        .is_some_and(|c| c.condensed && c.kind == job.kind)
                }) {
                    tx.execute("INSERT INTO note_findings SELECT recording, ?, answer FROM note_steps WHERE recording=? AND kind=? AND step=?",
                        params![note.id, id, job.kind, format!("refine/{}", note.id)]).map_err(err)?;
                }
                tx.execute(
                    "DELETE FROM note_runs WHERE recording=? AND kind=?",
                    params![id, job.kind],
                )
                .map_err(err)?;
            }
            if r.job
                .as_ref()
                .is_some_and(|j| j.kind == "speech" && j.status == "completed")
            {
                tx.execute("DELETE FROM chunks WHERE recording=?", [id])
                    .map_err(err)?;
            }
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
        // Keep memory in the same transaction as its sources. Skip speech
        // progress writes, which can occur many times per recording.
        if !r.busy() || !running {
            digest::refresh(&tx, &r, &chat::revision(&r)?)?;
        }
        tx.commit().map_err(err)?;
        let invalidate = correction != r.transcript.correction
            || old_audio != r.audio.file
            || (running
                && r.job.as_ref().is_some_and(|j| {
                    matches!(j.kind.as_str(), "speech" | "speakers") && j.status == "completed"
                }));
        self.index.changed(id, r.busy(), invalidate);
        Ok(())
    }
    pub fn delete(&self, id: &str) -> Result<()> {
        let chats = self.chats.lock().unwrap();
        if chats.contains_key(id) {
            return Err("Stop the active chat before deleting this recording.".into());
        }
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction().map_err(err)?;
        let r = Self::read(&tx, id)?;
        r.idle()?;
        tx.execute("DELETE FROM analysis WHERE recording=?", [id])
            .map_err(err)?;
        tx.execute("DELETE FROM chunks WHERE recording=?", [id])
            .map_err(err)?;
        tx.execute("DELETE FROM note_runs WHERE recording=?", [id])
            .map_err(err)?;
        tx.execute("DELETE FROM history WHERE recording=?", [id])
            .map_err(err)?;
        tx.execute("DELETE FROM library WHERE id=?", [id])
            .map_err(err)?;
        let path = self.path(&r.audio);
        if path.exists() {
            std::fs::remove_file(path).map_err(err)?;
        }
        tx.commit().map_err(err)?;
        self.index.changed(id, false, true);
        Ok(())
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
    fn appearance_defaults_and_persists() {
        let mut legacy = serde_json::to_value(Settings::default()).unwrap();
        legacy.as_object_mut().unwrap().remove("appearance");
        let prefs: Settings = serde_json::from_value(legacy).unwrap();
        assert!(matches!(prefs.appearance.theme, Theme::System));
        assert!(matches!(prefs.appearance.density, Density::Compact));
        assert!(matches!(
            prefs.appearance.reading_size,
            ReadingSize::Default
        ));

        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        db.update_settings(|p| {
            p.appearance.theme = Theme::Dark;
            p.appearance.density = Density::Comfortable;
            p.appearance.reading_size = ReadingSize::Large;
            Ok(())
        })
        .unwrap();
        let saved = db.settings().unwrap().appearance;
        assert!(matches!(saved.theme, Theme::Dark));
        assert!(matches!(saved.density, Density::Comfortable));
        assert!(matches!(saved.reading_size, ReadingSize::Large));
    }

    #[test]
    fn transcript_language_defaults_and_persists() {
        let mut old = serde_json::to_value(Settings::default()).unwrap();
        old.as_object_mut().unwrap().remove("transcript_language");
        let prefs: Settings = serde_json::from_value(old).unwrap();
        assert_eq!(prefs.transcript_language.code(), None);

        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        db.update_settings(|p| {
            p.transcript_language = TranscriptLanguage::Zh;
            Ok(())
        })
        .unwrap();
        let saved = db.settings().unwrap();
        assert_eq!(saved.transcript_language.code(), Some("zh"));
        assert_eq!(saved.language, "en");
        assert_eq!(saved.output, "en");
    }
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
            side_notes: vec![],
            notes: vec![],
            job: Some(Job {
                run_id: uid(),
                result_note: None,
                recovery: None,
                kind: "speech".into(),
                status: "running".into(),
                progress: 2,
                speaker_stage: None,
                speaker_progress: 0,
                timings: None,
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
