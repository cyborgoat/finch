use crate::store::*;
use serde::Deserialize;
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::State;
use tokio::process::Command;

pub const MAX_SECONDS: u32 = 6 * 3600;
const MAX_IMPORT: u64 = 8 * 1024 * 1024 * 1024;
const NORMALIZED_BYTES: u64 = MAX_SECONDS as u64 * 32000;

#[tauri::command]
pub fn media_limits() -> (u32, u64) {
    (MAX_SECONDS, MAX_IMPORT)
}

#[cfg(unix)]
fn available(dir: &Path) -> std::io::Result<u64> {
    use std::os::unix::ffi::OsStrExt;
    let path = std::ffi::CString::new(dir.as_os_str().as_bytes())?;
    let mut stat = std::mem::MaybeUninit::uninit();
    // SAFETY: path is NUL-terminated and statvfs initializes stat on success.
    if unsafe { libc::statvfs(path.as_ptr(), stat.as_mut_ptr()) } != 0 {
        return Err(std::io::Error::last_os_error());
    }
    let stat = unsafe { stat.assume_init() };
    Ok(stat.f_bavail as u64 * stat.f_frsize as u64)
}
#[cfg(windows)]
fn available(dir: &Path) -> std::io::Result<u64> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let path: Vec<_> = dir.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut free = 0;
    // SAFETY: the wide path and output remain valid for this synchronous call.
    if unsafe {
        GetDiskFreeSpaceExW(
            path.as_ptr(),
            &mut free,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    } == 0
    {
        return Err(std::io::Error::last_os_error());
    }
    Ok(free)
}
pub fn check_space(dir: &Path, copies: u64) -> Result<()> {
    let needed = copies * NORMALIZED_BYTES + 64 * 1024 * 1024;
    if available(dir).map_err(err)? < needed {
        return Err(format!(
            "Low disk space. Free at least {} MiB for audio processing.",
            needed.div_ceil(1024 * 1024)
        ));
    }
    Ok(())
}

// The bundled FFmpeg has no concat demuxer. Normalize each part separately
// and stream just its PCM payload into a single seekable WAV per source.
pub async fn join_parts(parts: Vec<PathBuf>) -> Result<PathBuf> {
    use std::io::{Read, Seek, Write};
    if parts.len() == 1 {
        return Ok(parts[0].clone());
    }
    let output = parts[0].with_extension("joined.wav");
    let scratch = parts[0].with_extension("scratch.wav");
    let mut dest = fs::File::create(&output).map_err(err)?;
    let mut header = hound::WavSpec {
        channels: 1,
        sample_rate: 16000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    }
    .into_header_for_infinite_file();
    dest.write_all(&header).map_err(err)?;
    let mut size = 0u32;
    for part in parts {
        ffmpeg(
            &[&part],
            &["-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le"],
            &scratch,
        )
        .await?;
        let reader = hound::WavReader::open(&scratch).map_err(err)?;
        let bytes = reader.duration() * 2;
        let mut input = reader.into_inner().take(bytes as u64);
        if std::io::copy(&mut input, &mut dest).map_err(err)? != bytes as u64 {
            return Err("Incomplete recording part.".into());
        }
        size = size.checked_add(bytes).ok_or("Recording is too long.")?;
    }
    let len = header.len();
    header[4..8].copy_from_slice(&(size + len as u32 - 8).to_le_bytes());
    header[len - 4..].copy_from_slice(&size.to_le_bytes());
    dest.rewind().map_err(err)?;
    dest.write_all(&header).map_err(err)?;
    Ok(output)
}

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
    #[cfg(test)]
    let exe = if exe.exists() {
        exe
    } else {
        exe.parent()
            .unwrap()
            .parent()
            .unwrap()
            .join(exe.file_name().unwrap())
    };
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
fn peak_bins(
    mut pcm: impl std::io::Read,
    samples: usize,
    bins: usize,
    cancelled: impl Fn() -> bool,
) -> Result<Vec<f32>> {
    let mut peaks = vec![0f32; bins];

    let mut buffer = [0u8; 32768];
    let mut start = 0;
    for (index, peak) in peaks.iter_mut().enumerate() {
        if cancelled() {
            return Ok(vec![]);
        }
        let end = ((index + 1) * samples).div_ceil(bins);
        let mut max = 0;
        while start < end {
            let n = (end - start).min(buffer.len() / 2);
            pcm.read_exact(&mut buffer[..2 * n]).map_err(err)?;
            for pair in buffer[..2 * n].chunks_exact(2) {
                max = max.max(i16::from_le_bytes([pair[0], pair[1]]).unsigned_abs());
            }
            start += n;
        }
        *peak = max as f32 / 32768.;
    }
    Ok(peaks)
}

// Only the foreground player requests detail. Drop work superseded by another viewport.
#[tauri::command]
pub async fn waveform_peaks(
    db: State<'_, Store>,
    file: String,
    start: f64,
    end: f64,
) -> Result<Vec<f32>> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static LATEST: AtomicU64 = AtomicU64::new(0);
    let path = PathBuf::from(&file);
    let managed = path.parent() == Some(db.root.join("audio").as_path())
        && path.extension().is_some_and(|ext| ext == "wav")
        && path
            .file_stem()
            .and_then(|x| x.to_str())
            .is_some_and(|name| uuid::Uuid::parse_str(name).is_ok());
    if !managed {
        stage(&db, &file)?;
    }
    if !start.is_finite()
        || !end.is_finite()
        || start < 0.
        || end <= start
        || end - start > 2700.01
        || end > MAX_SECONDS as f64
    {
        return Err("Invalid waveform window.".into());
    }
    let request = LATEST.fetch_add(1, Ordering::Relaxed) + 1;
    tauri::async_runtime::spawn_blocking(move || {
        let mut reader = hound::WavReader::open(path).map_err(err)?;
        let first = (start * 16000.).floor() as u32;
        let last = ((end * 16000.).ceil() as u32).min(reader.duration());
        if first >= last
            || reader.spec().channels != 1
            || reader.spec().sample_rate != 16000
            || reader.spec().bits_per_sample != 16
        {
            return Err("Invalid waveform window.".into());
        }
        reader.seek(first).map_err(err)?;
        peak_bins(reader.into_inner(), (last - first) as usize, 512, || {
            LATEST.load(Ordering::Relaxed) != request
        })
    })
    .await
    .map_err(err)?
}

pub(crate) fn inspect(file: PathBuf) -> Result<Audio> {
    let reader = hound::WavReader::open(&file).map_err(err)?;
    if reader.spec().channels != 1
        || reader.spec().bits_per_sample != 16
        || reader.spec().sample_rate != 16000
    {
        return Err("Invalid normalized audio.".into());
    }
    let samples = reader.duration() as usize;
    let duration = samples as f64 / 16000.;
    if !(0.1..=MAX_SECONDS as f64).contains(&duration) {
        return Err("Audio must be between 0.1 seconds and 6 hours.".into());
    }
    let peaks = peak_bins(reader.into_inner(), samples, 1024, || false)?;
    Ok(Audio {
        file: file.to_string_lossy().into_owned(),
        duration,
        peaks,
    })
}
pub async fn prepare(db: &Store, inputs: &[&Path], filter: Option<&str>) -> Result<Audio> {
    let file = db.staging.join(format!("finch-preview-{}.wav", uid()));
    // Decode one extra second for imports so an over-limit file is rejected.
    let cutoff = (MAX_SECONDS + 1).to_string();
    let mix =
        format!("amix=inputs=2:duration=longest:dropout_transition=0,atrim=end={MAX_SECONDS}");
    let mut args = vec![
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-t",
        &cutoff,
        "-c:a",
        "pcm_s16le",
    ];
    if inputs.len() > 1 {
        args.extend(["-filter_complex", &mix])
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
    import_path(&db, path).await
}
pub(crate) async fn import_path(db: &Store, path: PathBuf) -> Result<Audio> {
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    if !["wav", "webm", "mp3", "m4a", "ogg", "flac"].contains(&ext.as_str()) {
        return Err("Unsupported audio format.".into());
    }
    if !path.is_file() || path.metadata().map_err(err)?.len() > MAX_IMPORT {
        return Err("Select an audio file up to 8 GiB.".into());
    }
    check_space(&db.staging, 1)?;
    prepare(db, &[&path], None).await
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
        _ => export_note(&r, &kind, path).await?,
    }
    Ok(())
}

pub(crate) async fn export_note(r: &Recording, id: &str, path: PathBuf) -> Result<()> {
    let note = r.notes.iter().find(|n| n.id == id).ok_or("Note missing")?;
    tokio::fs::write(path, &note.body).await.map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waveform_bins_respect_window_and_cancellation() {
        let bytes = [0, 0, 0, 64, 0, 128, 0, 0, 0, 64];
        assert_eq!(
            peak_bins(&bytes[..], 4, 2, || false).unwrap(),
            vec![0.5, 1.]
        );
        assert!(peak_bins(&bytes[..], 4, 2, || true).unwrap().is_empty());
    }
    #[tokio::test]
    #[ignore = "requires bundled FFmpeg"]
    async fn join_preserves_pcm_order_and_duration() {
        let dir = tempfile::tempdir().unwrap();
        let mut parts = vec![];
        for (i, rate) in [48000, 16000].into_iter().enumerate() {
            let path = dir.path().join(format!("{i}.wav"));
            let mut out = hound::WavWriter::create(
                &path,
                hound::WavSpec {
                    channels: 1,
                    sample_rate: rate,
                    bits_per_sample: 16,
                    sample_format: hound::SampleFormat::Int,
                },
            )
            .unwrap();
            for _ in 0..rate {
                out.write_sample(if i == 0 { 1000i16 } else { -1000i16 })
                    .unwrap();
            }
            out.finalize().unwrap();
            parts.push(path);
        }
        let path = join_parts(parts).await.unwrap();
        assert_eq!(inspect(path.clone()).unwrap().duration, 2.);
        let samples = hound::WavReader::open(path)
            .unwrap()
            .into_samples::<i16>()
            .map(|v| v.unwrap())
            .collect::<Vec<_>>();
        assert!(samples[123] > 0 && samples[16123] < 0);
    }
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
