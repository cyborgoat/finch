use crate::{capture::Recorder, store::*};
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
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

// Never recreate a remembered library on a missing drive or inside an unrelated folder.
fn open(path: &Path, default: &Path, create: bool) -> Result<Store> {
    if !path.is_absolute() || !path.is_dir() {
        return Err("The data folder is unavailable. Reconnect the drive and retry.".into());
    }
    let database = path.join("library.sqlite");
    for name in ["library.sqlite", "audio", "staging"] {
        if path.join(name).is_symlink() {
            return Err("Choose a library without linked database or media folders.".into());
        }
    }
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
        if !create {
            return Err("The selected library is missing. Reconnect the drive and retry.".into());
        }
        for entry in fs::read_dir(path).map_err(err)? {
            let name = entry.map_err(err)?.file_name();
            if !matches!(
                name.to_str(),
                Some(".DS_Store" | "desktop.ini" | ".finch-library.lock")
            ) {
                return Err("Choose an empty folder or an existing Finch library.".into());
            }
        }
    }
    let db = Store::open(path.into())?;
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
        let db = open(&folder.path, &default, false)?;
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

#[tauri::command]
pub async fn pick_data_folder(app: AppHandle) -> Result<Option<PathBuf>> {
    // A native picker avoids granting webview asset access to the entire chosen tree.
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .blocking_pick_folder()
            .map(|folder| folder.into_path().map_err(err))
            .transpose()
    })
    .await
    .map_err(err)?
}

#[tauri::command]
pub async fn switch_data_folder(
    app: AppHandle,
    folder: State<'_, DataFolder>,
    rec: State<'_, Recorder>,
    path: PathBuf,
    create: bool,
) -> Result<()> {
    if rec.active()
        || app.try_state::<Store>().is_some_and(|db| {
            !db.tasks.lock().unwrap().is_empty() || !db.chats.lock().unwrap().is_empty()
        })
    {
        return Err("Finish recording and active requests before switching libraries.".into());
    }
    if path == folder.path && folder.error.is_none() {
        return Err("This library is already open.".into());
    }
    // Confirm the new database and settings are usable before changing the startup path.
    let target = open(&path, &folder.default_path, create && path != folder.path)?;
    remember(&folder.default_path, &path)?;
    drop(target);
    app.request_restart();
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
        let original = open(default, default, false).unwrap();
        original
            .update_settings(|s| {
                s.name = "Home".into();
                Ok(())
            })
            .unwrap();
        let work = open(&custom, default, true).unwrap();
        assert!(work.settings().unwrap().name.is_empty());
        assert!(open(&custom, default, false).is_err());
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
            notes: vec![],
            job: None,
        })
        .unwrap();
        remember(default, &custom).unwrap();
        drop(work);
        assert_eq!(selected(default).unwrap(), custom);
        let reopened = open(&selected(default).unwrap(), default, false).unwrap();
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
            open(&selected(default).unwrap(), default, false)
                .unwrap()
                .settings()
                .unwrap()
                .name,
            "Home"
        );
    }

    #[test]
    fn missing_and_unrelated_folders_are_never_populated() {
        let base = tempfile::tempdir().unwrap();
        let other = base.path().join("missing");
        assert!(open(&other, base.path(), false).is_err());
        assert!(!other.exists());
        fs::create_dir(&other).unwrap();
        assert!(open(&other, base.path(), false).is_err());
        fs::write(other.join("unrelated.txt"), "keep").unwrap();
        assert!(open(&other, base.path(), true).is_err());
        assert!(!other.join("library.sqlite").exists());
        fs::write(other.join("library.sqlite"), "unrelated").unwrap();
        assert!(open(&other, base.path(), true).is_err());
        assert_eq!(
            fs::read(other.join("library.sqlite")).unwrap(),
            b"unrelated"
        );
    }
}
