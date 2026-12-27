use crate::{capture::Recorder, store::*};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

#[derive(Serialize, Clone)]
pub struct DataFolder {
    path: PathBuf,
    default_path: PathBuf,
    error: Option<String>,
}

const SELECTION: &str = "data-folder.json";

fn selected(default: &Path) -> Result<PathBuf> {
    match fs::read(default.join(SELECTION)) {
        Ok(bytes) => serde_json::from_slice::<PathBuf>(&bytes).map_err(err),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(default.into()),
        Err(e) => Err(err(e)),
    }
}

const RECENT: &str = "recent-libraries.json";

fn recent(default: &Path) -> Vec<PathBuf> {
    fs::read(default.join(RECENT))
        .ok()
        .and_then(|data| serde_json::from_slice(&data).ok())
        .unwrap_or_default()
}

fn persist(default: &Path, name: &str, data: &impl Serialize) -> Result<()> {
    let mut file = tempfile::NamedTempFile::new_in(default).map_err(err)?;
    file.write_all(&serde_json::to_vec(data).map_err(err)?)
        .map_err(err)?;
    file.as_file().sync_all().map_err(err)?;
    file.persist(default.join(name)).map_err(err)?;
    Ok(())
}

fn remember(default: &Path, path: &Path) -> Result<()> {
    let previous = selected(default).unwrap_or_default();
    persist(default, SELECTION, &path)?;
    let mut history = recent(default);
    history.retain(|item| item != path && item != default && *item != previous);
    if previous != path && previous != default && previous.is_absolute() {
        history.insert(0, previous);
    }
    history.truncate(5);
    // A history write failure must not strand a successful library switch.
    let _ = persist(default, RECENT, &history);
    Ok(())
}

#[derive(Serialize)]
pub struct StorageInfo {
    bytes: Option<u64>,
    recent: Vec<(PathBuf, bool)>,
}

fn library_bytes(root: &Path) -> std::io::Result<u64> {
    let mut bytes = 0;
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        if matches!(
            entry.file_name().to_str(),
            Some("library.sqlite" | "library.sqlite-wal" | "library.sqlite-shm")
        ) {
            bytes += entry.metadata()?.len();
        }
    }
    for sub in ["audio", "staging"] {
        for entry in fs::read_dir(root.join(sub))? {
            let entry = entry?;
            if entry.file_type()?.is_file() {
                bytes += entry.metadata()?.len();
            }
        }
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn storage_info(folder: State<'_, DataFolder>) -> Result<StorageInfo> {
    let current = folder.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = if current.error.is_none() {
            library_bytes(&current.path).ok()
        } else {
            None
        };
        let recent = recent(&current.default_path)
            .into_iter()
            .filter(|path| {
                *path != current.path && *path != current.default_path && path.is_absolute()
            })
            .take(5)
            .map(|path| {
                let available = path.join("library.sqlite").is_file();
                (path, available)
            })
            .collect();
        StorageInfo { bytes, recent }
    })
    .await
    .map_err(err)
}

fn check_path(path: &Path) -> Result<()> {
    if !path.is_absolute() || !path.is_dir() {
        return Err("The data folder is unavailable. Reconnect the drive and retry.".into());
    }
    for name in [
        "library.sqlite",
        "library.sqlite-wal",
        "library.sqlite-shm",
        "audio",
        "staging",
        ".finch-library.lock",
    ] {
        if path.join(name).is_symlink() {
            return Err("Choose a library without linked database or media folders.".into());
        }
    }
    Ok(())
}

fn require_empty(path: &Path) -> Result<()> {
    for entry in fs::read_dir(path).map_err(err)? {
        let name = entry.map_err(err)?.file_name();
        if !matches!(
            name.to_str(),
            Some(".DS_Store" | "desktop.ini" | ".finch-library.lock")
        ) {
            return Err("Choose an empty folder or an existing Finch library.".into());
        }
    }
    Ok(())
}

// Never recreate a remembered library on a missing drive or inside an unrelated folder.
fn open(path: &Path, default: &Path) -> Result<Store> {
    check_path(path)?;
    let database = path.join("library.sqlite");
    if database.try_exists().map_err(err)? {
        let conn = Connection::open_with_flags(&database, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(err)?;
        for sql in [
            "SELECT id, data FROM library LIMIT 0",
            "SELECT id, data FROM prefs LIMIT 0",
        ] {
            conn.prepare(sql)
                .map_err(|_| "This database is not a Finch library.")?;
        }
    } else if path != default {
        return Err("The selected library is missing. Reconnect the drive and retry.".into());
    }
    let db = Store::open(path.into())?;
    db.settings()?;
    Ok(db)
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum SwitchMode {
    Open,
    Fresh,
    Migrate,
}

fn new_library(path: &Path, source: Option<&Store>) -> Result<Store> {
    check_path(path)?;
    require_empty(path)?;
    let lock = Store::lock_library(path)?;
    // Check again under the exclusive destination lock. Neither choice can
    // silently switch to or overwrite a library created while the dialog was open.
    require_empty(path)?;
    if let Some(source) = source {
        let stage = tempfile::Builder::new()
            .prefix(".finch-migration-")
            .tempdir_in(path)
            .map_err(err)?;
        source.snapshot(stage.path())?;
        let copy = Store::open(stage.path().into())?;
        // Each copy owns its own credentials. Removing a copied profile must
        // never delete the original library's Keychain entry.
        copy.update_settings(|prefs| {
            prefs.voices.clear();
            prefs.match_voice = false;
            for profile in prefs.speech.iter_mut().chain(&mut prefs.llm) {
                profile.keyed = false;
                profile.credential = None;
            }
            Ok(())
        })?;
        copy.invalidate_voice()?;
        drop(copy);
        let database =
            tempfile::TempPath::try_from_path(stage.path().join("library.sqlite")).map_err(err)?;
        let verify = Connection::open_with_flags(&database, OpenFlags::SQLITE_OPEN_READ_WRITE)
            .map_err(err)?;
        // Publish a self-contained database even if the last WAL checkpoint was deferred.
        verify
            .pragma_update(None, "journal_mode", "DELETE")
            .map_err(err)?;
        let result: String = verify
            .query_row("PRAGMA quick_check", [], |row| row.get(0))
            .map_err(err)?;
        if result != "ok" {
            return Err("Could not verify the copied library.".into());
        }
        drop(verify);
        // Publish the database last. Incomplete copies are never selectable.
        let audio = path.join("audio");
        fs::rename(stage.path().join("audio"), &audio).map_err(err)?;
        if let Err(e) = database.persist_noclobber(path.join("library.sqlite")) {
            let _ = fs::rename(audio, stage.path().join("audio"));
            return Err(err(e));
        }
    }
    let db = Store::open_locked(path.into(), lock)?;
    db.settings()?;
    Ok(db)
}

pub fn setup(app: &tauri::App) -> tauri::Result<()> {
    let default = app.path().app_data_dir()?;
    let mut folder = DataFolder {
        path: default.clone(),
        default_path: default.clone(),
        error: None,
    };
    let mut load = || -> Result<()> {
        fs::create_dir_all(&default).map_err(err)?;
        folder.path = selected(&default)?;
        let db = open(&folder.path, &default)?;
        let scope = app.asset_protocol_scope();
        scope
            .allow_directory(db.root.join("audio"), false)
            .map_err(err)?;
        scope.allow_directory(&db.staging, false).map_err(err)?;
        app.manage(db);
        Ok(())
    };
    folder.error = load().err();
    app.manage(folder);
    Ok(())
}

#[tauri::command]
pub fn data_folder(folder: State<DataFolder>) -> DataFolder {
    folder.inner().clone()
}

#[derive(Serialize)]
pub struct Destination {
    path: PathBuf,
    existing: bool,
}

#[tauri::command]
pub async fn pick_data_folder(app: AppHandle) -> Result<Option<Destination>> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = app.dialog().file().blocking_pick_folder() else {
            return Ok(None);
        };
        let path = selected.into_path().map_err(err)?;
        check_path(&path)?;
        let existing = path.join("library.sqlite").try_exists().map_err(err)?;
        if !existing {
            require_empty(&path)?;
        }
        Ok(Some(Destination { path, existing }))
    })
    .await
    .map_err(err)?
}

#[tauri::command]
pub async fn switch_data_folder(app: AppHandle, path: PathBuf, mode: SwitchMode) -> Result<()> {
    let restart = app.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<()> {
        let folder = app.state::<DataFolder>();
        let db = app.try_state::<Store>();
        if app.state::<Recorder>().active()
            || db.as_ref().is_some_and(|db| {
                !db.tasks.lock().unwrap().is_empty()
                    || !db.chats.lock().unwrap().is_empty()
                    || !db.interactive.lock().unwrap().is_empty()
            })
        {
            return Err("Finish recording and active requests before switching libraries.".into());
        }
        if folder.error.is_none() {
            let current = folder.path.canonicalize().map_err(err)?;
            let next = path.canonicalize().map_err(err)?;
            if next == current {
                return Err("This library is already open.".into());
            }
            if next.starts_with(current.join("audio")) || next.starts_with(current.join("staging"))
            {
                return Err(
                    "Choose a folder outside the current audio and staging folders.".into(),
                );
            }
        }
        let target = match mode {
            SwitchMode::Open => open(&path, &folder.default_path)?,
            SwitchMode::Fresh => new_library(&path, None)?,
            SwitchMode::Migrate => new_library(
                &path,
                Some(db.as_deref().ok_or("The current library is unavailable.")?),
            )?,
        };
        remember(&folder.default_path, &path)?;
        drop(target);
        Ok(())
    })
    .await
    .map_err(err)??;
    restart.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selection_is_persistent_and_libraries_are_independent() {
        let base = tempfile::tempdir().unwrap();
        let default = base.path();
        let custom = default.join("独立 library");
        fs::create_dir(&custom).unwrap();
        assert_eq!(selected(default).unwrap(), default);
        let original = open(default, default).unwrap();
        original
            .update_settings(|s| {
                s.name = "Home".into();
                Ok(())
            })
            .unwrap();
        let work = new_library(&custom, None).unwrap();
        assert!(work.settings().unwrap().name.is_empty());
        assert!(open(&custom, default).is_err());
        let clip = work.root.join("audio/demo.wav");
        fs::write(&clip, include_bytes!("../check.wav")).unwrap();
        let mut audio = crate::media::inspect(clip).unwrap();
        audio.file = "demo.wav".into();
        work.insert(&Recording {
            id: "sample".into(),
            title: "Demo".into(),
            created: now(),
            audio,
            transcript: Transcript {
                text: "test transcript".into(),
                ..Default::default()
            },
            side_notes: vec![],
            notes: vec![],
            job: None,
        })
        .unwrap();
        remember(default, &custom).unwrap();
        drop(work);
        assert_eq!(selected(default).unwrap(), custom);
        let reopened = open(&selected(default).unwrap(), default).unwrap();
        let item = reopened.get("sample").unwrap();
        assert_eq!(item.transcript.text, "test transcript");
        assert!(reopened.path(&item.audio).is_file());
        assert!(original.list().unwrap().is_empty());
        assert!(!original.path(&item.audio).exists());
        drop(original);
        assert!(library_bytes(&custom).unwrap() >= include_bytes!("../check.wav").len() as u64);
        remember(default, default).unwrap();
        assert_eq!(recent(default), vec![custom.clone()]);
        assert_eq!(
            open(&selected(default).unwrap(), default)
                .unwrap()
                .settings()
                .unwrap()
                .name,
            "Home"
        );
    }

    #[test]
    fn migrate_copies_saved_data_without_sharing_keys_or_overwriting_a_library() {
        let base = tempfile::tempdir().unwrap();
        let original = Store::open(base.path().into()).unwrap();
        let dest = base.path().join("new library");
        fs::create_dir(&dest).unwrap();
        original
            .update_settings(|s| {
                s.name = "Work".into();
                s.match_voice = true;
                s.voices.push(crate::speakers::registry::Voice {
                    id: uid(),
                    name: "Alex".into(),
                    personal: false,
                    enabled: true,
                    model: "test".into(),
                });
                s.llm.push(Config {
                    keyed: true,
                    credential: Some("private".into()),
                    ..Default::default()
                });
                Ok(())
            })
            .unwrap();
        let item = Recording {
            id: "sample".into(),
            title: "Demo".into(),
            created: now(),
            audio: Audio {
                file: "sample.wav".into(),
                duration: 1.,
                peaks: vec![],
            },
            transcript: Transcript {
                text: "Transcript".into(),
                ..Default::default()
            },
            side_notes: vec![],
            notes: vec![Note {
                coverage: None,
                id: uid(),
                title: "Notes".into(),
                body: "Hello".into(),
                model: String::new(),
            }],
            job: None,
        };
        original.insert(&item).unwrap();
        let stamp = chat::revision(&item).unwrap();
        original
            .start_turn(
                &item.id,
                chat::Active {
                    mentions: vec![],
                    thread: String::new(),
                    request: "turn".into(),
                    retry: None,
                    token: tokio_util::sync::CancellationToken::new(),
                },
                "Question",
                "model",
                &stamp,
            )
            .unwrap();
        original
            .finish_turn(&item.id, "turn", "Answer", "", Ok(()))
            .unwrap();

        // A missing audio file must not leave a usable partial library.
        assert!(new_library(&dest, Some(&original)).is_err());
        require_empty(&dest).unwrap();
        assert_eq!(selected(base.path()).unwrap(), base.path());
        fs::write(original.path(&item.audio), include_bytes!("../check.wav")).unwrap();
        let copy = new_library(&dest, Some(&original)).unwrap();
        let prefs = copy.settings().unwrap();
        assert_eq!(prefs.name, "Work");
        assert!(prefs.voices.is_empty() && !prefs.match_voice);
        assert_eq!(original.settings().unwrap().voices.len(), 1);
        assert!(!prefs.llm[0].keyed && prefs.llm[0].credential.is_none());
        assert!(original.settings().unwrap().llm[0].keyed);
        let migrated = copy.get(&item.id).unwrap();
        assert_eq!(migrated.notes[0].body, "Hello");
        assert_eq!(migrated.transcript.text, "Transcript");
        assert_eq!(
            copy.turns(&item.id, "turn", &stamp).unwrap()[0].answer,
            "Answer"
        );
        assert_eq!(
            fs::read(copy.path(&migrated.audio)).unwrap(),
            include_bytes!("../check.wav")
        );
        copy.delete(&item.id).unwrap();
        assert!(original.path(&item.audio).is_file());
        assert!(original.get(&item.id).is_ok());
        drop(copy);
        assert!(new_library(&dest, Some(&original)).is_err());
        assert!(new_library(&dest, None).is_err());
    }

    #[test]
    fn missing_and_unrelated_folders_are_never_populated() {
        let base = tempfile::tempdir().unwrap();
        let other = base.path().join("missing");
        assert!(open(&other, base.path()).is_err());
        assert!(!other.exists());
        fs::create_dir(&other).unwrap();
        assert!(open(&other, base.path()).is_err());
        fs::write(other.join("unrelated.txt"), "keep").unwrap();
        assert!(new_library(&other, None).is_err());
        assert!(!other.join("library.sqlite").exists());
        fs::write(other.join("library.sqlite"), "unrelated").unwrap();
        assert!(new_library(&other, None).is_err());
        assert_eq!(
            fs::read(other.join("library.sqlite")).unwrap(),
            b"unrelated"
        );
    }
}
