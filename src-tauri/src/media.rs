use crate::store::*;
use serde::Deserialize;
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::State;
use tokio::process::Command;

// Called with the library lock held. Leave legacy previews untouched because
// older Finch versions can still be using them without holding that lock.
pub(crate) fn clean_previews(dir: &Path) -> std::io::Result<()> {
    for file in fs::read_dir(dir)?.flatten() {
        if file.file_type().is_ok_and(|ty| ty.is_file()) && preview_name(&file.path()) {
            let _ = fs::remove_file(file.path());
        }
    }
    Ok(())
}

fn preview_name(path: &Path) -> bool {
    path.extension().is_some_and(|x| x == "wav")
        && path
            .file_stem()
            .and_then(|s| s.to_str())
            .and_then(|name| name.strip_prefix("finch-preview-"))
            .is_some_and(|id| uuid::Uuid::parse_str(id).is_ok())
}

async fn ffmpeg(inputs: &[&Path], args: &[&str], output: &Path) -> Result<()> {
    let exe = std::env::current_exe()
        .map_err(err)?
        .with_file_name(if cfg!(windows) {
            "ffmpeg.exe"
        } else {
            "ffmpeg"
        });
    let mut cmd = Command::new(exe);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd.kill_on_drop(true)
        .args(["-nostdin", "-hide_banner", "-loglevel", "error", "-y"]);
    for input in inputs {
        cmd.args(["-protocol_whitelist", "file,pipe", "-i"])
            .arg(input);
    }
    let result = cmd.args(args).arg(output).output().await.map_err(err)?;
    if !result.status.success() {
        return Err(String::from_utf8_lossy(&result.stderr)
            .chars()
            .take(360)
            .collect());
    }
    Ok(())
}
pub(crate) fn inspect(file: PathBuf) -> Result<Audio> {
    let mut reader = hound::WavReader::open(&file).map_err(err)?;
    let samples = reader.duration() as usize;
    let duration = samples as f64 / 16000.;
    if !(0.1..=7200.).contains(&duration) {
        return Err("Audio must be between 0.1 seconds and 2 hours.".into());
    }
    let mut peaks = vec![0f32; 1024];
    for (i, sample) in reader.samples::<i16>().enumerate() {
        let p = &mut peaks[i * 1024 / samples];
        *p = p.max(sample.map_err(err)?.unsigned_abs() as f32 / 32768.);
    }
    Ok(Audio {
        file: file.to_string_lossy().into_owned(),
        duration,
        peaks,
    })
}
pub async fn prepare(db: &Store, inputs: &[&Path], filter: Option<&str>) -> Result<Audio> {
    let file = db.staging.join(format!("finch-preview-{}.wav", uid()));
    let mut args = vec![
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-t",
        "7201",
        "-c:a",
        "pcm_s16le",
    ];
    if inputs.len() > 1 {
        args.extend([
            "-filter_complex",
            "amix=inputs=2:duration=longest:dropout_transition=0,atrim=end=7200",
        ])
    } else if let Some(f) = filter {
        args.extend(["-af", f])
    }
    let src = file.clone();
    let result = async {
        ffmpeg(inputs, &args, &file).await?;
        tauri::async_runtime::spawn_blocking(move || inspect(src))
            .await
            .map_err(err)?
    }
    .await;
    if result.is_err() {
        let _ = fs::remove_file(file);
    }
    result
}
#[tauri::command]
pub async fn import_audio(db: State<'_, Store>, path: PathBuf) -> Result<Audio> {
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    if !["wav", "webm", "mp3", "m4a", "ogg", "flac"].contains(&ext.as_str()) {
        return Err("Unsupported audio format.".into());
    }
    if !path.is_file() || path.metadata().map_err(err)?.len() > 500 * 1024 * 1024 {
        return Err("Select an audio file up to 500 MB.".into());
    }
    prepare(&db, &[&path], None).await
}
pub(crate) fn stage(db: &Store, file: &str) -> Result<PathBuf> {
    let path = PathBuf::from(file);
    if path.parent() != Some(db.staging.as_path()) || !preview_name(&path) {
        return Err("Invalid audio preview.".into());
    }
    Ok(path)
}
#[tauri::command]
pub fn discard_audio(db: State<Store>, file: String) -> Result<()> {
    fs::remove_file(stage(&db, &file)?).map_err(err)
}
fn commit(
    db: &Store,
    mut audio: Audio,
    title: String,
    replace: Option<Recording>,
) -> Result<String> {
    let src = stage(db, &audio.file)?;
    audio.file = format!("{}.wav", uid());
    let dest = db.path(&audio);
    fs::rename(&src, &dest).map_err(err)?;
    let id = replace.as_ref().map(|r| r.id.clone()).unwrap_or_else(uid);
    let res = if let Some(old) = replace {
        let result = db.change(&id, |r| {
            r.idle()?;
            if old.audio.file != r.audio.file {
                return Err("Audio changed.".into());
            }
            r.audio = audio;
            r.transcript = Transcript::default();
            for note in &mut r.side_notes {
                note.row = None;
                note.replaced = true;
            }
            r.job = None;
            Ok(())
        });
        if result.is_ok() {
            let _ = fs::remove_file(db.path(&old.audio));
        }
        result
    } else {
        db.insert(&Recording {
            id: id.clone(),
            created: now(),
            audio,
            title,
            side_notes: vec![],
            notes: vec![],
            transcript: Transcript::default(),
            job: None,
        })
    };
    if let Err(e) = res {
        let _ = fs::rename(dest, src);
        return Err(e);
    }
    Ok(id)
}
#[tauri::command]
pub async fn save_audio(db: State<'_, Store>, file: String, title: String) -> Result<String> {
    let src = stage(&db, &file)?;
    let audio = tauri::async_runtime::spawn_blocking(move || inspect(src))
        .await
        .map_err(err)??;
    commit(&db, audio, title, None)
}
#[derive(Deserialize)]
pub struct Edit {
    start: f64,
    end: f64,
    silence: bool,
    replace: bool,
}
#[tauri::command]
pub async fn edit_audio(db: State<'_, Store>, id: String, edit: Edit) -> Result<String> {
    let r = db.get(&id)?;
    r.idle()?;
    if edit.start < 0. || edit.end > r.audio.duration + 0.001 || edit.end - edit.start < 0.5 {
        return Err("Select at least half a second.".into());
    }
    let mut filter = format!(
        "atrim=start={}:end={},asetpts=PTS-STARTPTS",
        edit.start, edit.end
    );
    if edit.silence {
        filter.push_str(",silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.15:stop_periods=-1:stop_duration=0.8:stop_threshold=-45dB:stop_silence=0.2")
    }
    let audio = prepare(&db, &[&db.path(&r.audio)], Some(&filter)).await?;
    let preview = audio.file.clone();
    let result = commit(
        &db,
        audio,
        format!("{} (edited)", r.title),
        edit.replace.then_some(r),
    );
    if result.is_err() {
        // Edits can be regenerated. Keep failed save_audio previews for retry.
        let _ = fs::remove_file(preview);
    }
    result
}
#[tauri::command]
pub async fn export_file(
    db: State<'_, Store>,
    id: String,
    kind: String,
    path: PathBuf,
) -> Result<()> {
    let r = db.get(&id)?;
    match kind.as_str() {
        "wav" => {
            tokio::fs::copy(db.path(&r.audio), path)
                .await
                .map_err(err)?;
        }
        "side-notes" => tokio::fs::write(path, r.side_markdown())
            .await
            .map_err(err)?,
        "txt" => tokio::fs::write(path, r.transcript.plain())
            .await
            .map_err(err)?,
        _ => {
            let note = r
                .notes
                .iter()
                .find(|n| n.id == kind)
                .ok_or("Note missing")?;
            tokio::fs::write(path, &note.body).await.map_err(err)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reclaim_only_abandoned_previews() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(root.path().into()).unwrap();
        let wav = store.staging.join(format!("finch-preview-{}.wav", uid()));
        let legacy = store.staging.join(format!("{}.wav", uid()));
        let unrelated = store.staging.join("other.wav");
        for path in [&wav, &legacy, &unrelated] {
            fs::write(path, b"fixture").unwrap();
        }
        assert!(stage(&store, wav.to_str().unwrap()).is_ok());
        assert!(Store::open(root.path().into()).is_err());
        assert!(wav.exists());
        drop(store);
        let _next = Store::open(root.path().into()).unwrap();
        assert!(!wav.exists());
        assert!(legacy.exists() && unrelated.exists());
    }
}
