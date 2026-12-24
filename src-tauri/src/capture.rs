use crate::{media, store::*};
use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    FromSample, Sample, SampleFormat, Stream,
};
use std::{
    fs::File,
    io::BufWriter,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::State;

type Writer = hound::WavWriter<BufWriter<File>>;
const CHECK_DURATION: Duration = Duration::from_secs(10);

#[derive(Clone, Copy, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Microphone,
    System,
}

#[derive(Default, Clone, serde::Serialize)]
struct Muted {
    microphone: Option<bool>,
    system: Option<bool>,
}

#[derive(Default, Clone, serde::Serialize)]
struct Level {
    peak: f32,
    silent: bool,
}

#[derive(Default, Clone, serde::Serialize)]
pub struct CaptureStatus {
    pub elapsed: f64,
    paused: bool,
    microphone: Option<Level>,
    system: Option<Level>,
    muted: Muted,
}

struct Track {
    path: PathBuf,
    writer: Option<Writer>,
    parts: Vec<PathBuf>,
    written: u64,
    rate: u32,
    gain: f32,
    peak: f32,
    last_signal: f64,
    muted: bool,
    start: Instant,
    error: Option<String>,
}
impl Track {
    fn open(&mut self, rate: u32) -> hound::Result<()> {
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: rate,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let path = if self.parts.is_empty() {
            self.path.clone()
        } else {
            self.path
                .with_extension(format!("{:04}.wav", self.parts.len()))
        };
        self.writer = Some(hound::WavWriter::create(&path, spec)?);
        self.parts.push(path);
        self.rate = rate;
        Ok(())
    }

    fn write(&mut self, sample: i16) -> hound::Result<()> {
        if self.written >= self.rate as u64 * media::MAX_SECONDS as u64 {
            return Ok(());
        }
        let cap = self.rate.saturating_mul(1800).min(1 << 29);
        if self.writer.as_ref().unwrap().duration() >= cap {
            self.writer.take().unwrap().finalize()?;
            self.open(self.rate)?;
        }
        self.writer.as_mut().unwrap().write_sample(sample)?;
        self.written += 1;
        Ok(())
    }
    fn finish(&mut self, system_only: bool, end: Instant) -> hound::Result<Vec<PathBuf>> {
        if system_only && self.writer.is_none() && self.error.is_none() {
            self.open(16000)?;
        }
        if system_only && self.error.is_none() {
            let seconds = end
                .saturating_duration_since(self.start)
                .as_secs_f64()
                .min(media::MAX_SECONDS as f64);
            let frames = (seconds * self.rate as f64).round() as u64;
            for _ in self.written..frames {
                self.write(0)?;
            }
        }
        if let Some(writer) = self.writer.take() {
            writer.finalize()?;
        }
        Ok(std::mem::take(&mut self.parts))
    }
}
#[derive(Clone)]
struct Sink {
    source: Source,
    track: Arc<Mutex<Track>>,
    paused: Arc<AtomicBool>,
}
impl Sink {
    fn new(dir: &Path, source: Source, paused: Arc<AtomicBool>) -> Self {
        let path = dir.join(match source {
            Source::Microphone => "mic.wav",
            Source::System => "system.wav",
        });
        Self {
            source,
            track: Arc::new(Mutex::new(Track {
                path,
                writer: None,
                parts: vec![],
                written: 0,
                rate: 0,
                gain: 1.,
                peak: 0.,
                last_signal: 0.,
                muted: false,
                start: Instant::now(),
                error: None,
            })),
            paused,
        }
    }
    fn set_volume(&self, volume: RecordingVolume) {
        let percent = match self.source {
            Source::Microphone => volume.microphone,
            Source::System => volume.system,
        };
        self.track.lock().unwrap().gain = f32::from(percent.min(200)) / 100.;
    }
    fn set_muted(&self, muted: bool) {
        let mut track = self.track.lock().unwrap();
        track.muted = muted;
        if muted {
            track.peak = 0.;
        }
    }
    fn push<T: Sample>(&self, data: &[T], channels: usize, rate: u32)
    where
        f32: FromSample<T>,
    {
        if self.paused.load(Ordering::Relaxed) {
            return;
        }
        let mut track = self.track.lock().unwrap();
        if track.error.is_some() {
            return;
        }
        let perform = |t: &mut Track| -> std::result::Result<(), hound::Error> {
            if t.writer.is_none() {
                t.open(rate)?;
            }
            if rate != t.rate {
                return Err(hound::Error::FormatError(
                    "Audio device sample rate changed.",
                ));
            }
            // WASAPI loopback may deliver no buffers while other apps are silent.
            let expected = (t
                .start
                .elapsed()
                .as_secs_f64()
                .min(media::MAX_SECONDS as f64)
                * rate as f64) as usize;
            let gap = expected.saturating_sub(t.written as usize + data.len() / channels);
            if gap > rate as usize / 10 {
                for _ in 0..gap {
                    t.write(0)?
                }
            }
            for frame in data.chunks_exact(channels) {
                if t.muted {
                    t.write(0)?;
                    continue;
                }
                let sample =
                    frame.iter().map(|v| v.to_sample::<f32>()).sum::<f32>() / channels as f32;
                let adjusted = (sample * t.gain).clamp(-1., 1.);
                t.peak = t.peak.max(adjusted.abs());
                t.write((adjusted * 32767.) as i16)?;
            }
            Ok(())
        };
        if let Err(e) = perform(&mut track) {
            track.error = Some(err(e))
        }
    }
    fn device(&self) -> Result<Stream> {
        let system = self.source == Source::System;
        let host = cpal::default_host();
        let device = if system {
            host.default_output_device()
        } else {
            host.default_input_device()
        }
        .ok_or("Audio device unavailable")?;
        let config = if system {
            device.default_output_config()
        } else {
            device.default_input_config()
        }
        .map_err(err)?;
        let channels = config.channels() as usize;
        let rate = config.sample_rate().0;
        let sink = self.clone();
        let errors = self.clone();
        let on_error = move |e| errors.track.lock().unwrap().error = Some(err(e));
        macro_rules! stream {
            ($type:ty) => {
                device.build_input_stream(
                    &config.into(),
                    move |data: &[$type], _| sink.push(data, channels, rate),
                    on_error,
                    None,
                )
            };
        }
        let stream = match config.sample_format() {
            SampleFormat::F32 => stream!(f32),
            SampleFormat::I16 => stream!(i16),
            SampleFormat::I32 => stream!(i32),
            SampleFormat::U16 => stream!(u16),
            _ => return Err("Unsupported input format".into()),
        }
        .map_err(err)?;
        stream.play().map_err(err)?;
        Ok(stream)
    }
}
#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use std::ffi::c_void;
    extern "C" {
        pub fn finch_mic_permission() -> i32;
        fn finch_start(sink: *const c_void) -> *mut c_void;
        fn finch_stop(ctx: *mut c_void);
    }
    #[no_mangle]
    unsafe extern "C" fn finch_samples(
        sink: *const Sink,
        ptr: *const f32,
        len: u32,
        channels: u32,
        rate: f64,
    ) {
        (*sink).push(
            std::slice::from_raw_parts(ptr, len as usize),
            channels as usize,
            rate as u32,
        )
    }
    pub struct Tap {
        handle: *mut c_void,
        _sink: Box<Sink>,
    }
    // CoreAudio owns the callback thread. The boxed target stays stable until AudioDeviceStop.

    impl Tap {
        pub fn open(sink: Sink) -> Result<Self> {
            let sink = Box::new(sink);
            let handle = unsafe { finch_start((&*sink as *const Sink).cast()) };
            if handle.is_null() {
                return Err(
                    "Allow system audio capture in Privacy & Security, or turn off system audio."
                        .into(),
                );
            }
            Ok(Self {
                handle,
                _sink: sink,
            })
        }
    }
    impl Drop for Tap {
        fn drop(&mut self) {
            unsafe { finch_stop(self.handle) }
        }
    }
}
struct Session {
    stop: std::sync::mpsc::Sender<()>,
    thread: std::thread::JoinHandle<()>,
    sinks: Vec<Sink>,
    dir: tempfile::TempDir,
    paused_at: Option<Instant>,
    checked: Instant,
    check_until: Option<Instant>,
}
impl Session {
    fn end(&self) -> Instant {
        let now = self.paused_at.unwrap_or_else(Instant::now);
        self.check_until.map_or(now, |limit| limit.min(now))
    }
    fn status(&mut self) -> Result<CaptureStatus> {
        if self.checked.elapsed() >= Duration::from_secs(30) {
            media::check_space(self.dir.path(), self.sinks.len() as u64 + 2)?;
            self.checked = Instant::now();
        }
        let end = self.end();
        let mut status = CaptureStatus {
            paused: self.paused_at.is_some(),
            ..Default::default()
        };
        for sink in &self.sinks {
            let mut t = sink.track.lock().unwrap();
            if let Some(e) = &t.error {
                return Err(e.clone());
            }
            status.elapsed = end.saturating_duration_since(t.start).as_secs_f64();
            let peak = std::mem::take(&mut t.peak);
            if status.paused || t.muted || peak > 0.001 {
                t.last_signal = status.elapsed;
            }
            let level = Some(Level {
                peak: if status.paused || t.muted { 0. } else { peak },
                silent: status.elapsed - t.last_signal >= 15.,
            });
            match sink.source {
                Source::Microphone => {
                    status.muted.microphone = Some(t.muted);
                    status.microphone = level;
                }
                Source::System => {
                    status.muted.system = Some(t.muted);
                    status.system = level;
                }
            }
        }
        Ok(status)
    }
}
#[derive(Default)]
pub struct Recorder(Mutex<Option<Session>>);
impl Recorder {
    pub fn active(&self) -> bool {
        self.0.lock().unwrap().is_some()
    }
    fn stop(&self, sound_check: bool) -> Result<Session> {
        let mut guard = self.0.lock().unwrap();
        let session = guard.as_ref().ok_or("No recording")?;
        if session.check_until.is_some() != sound_check {
            return Err("Recording session changed.".into());
        }
        let session = guard.take().unwrap();
        drop(guard);
        let _ = session.stop.send(());
        Ok(session)
    }
}
#[tauri::command]
pub async fn start_capture(
    db: State<'_, Store>,
    rec: State<'_, Recorder>,
    microphone: bool,
    system: bool,
    volume: Option<RecordingVolume>,
    sound_check: Option<bool>,
) -> Result<CaptureStatus> {
    if !microphone && !system {
        return Err("Select at least one audio source.".into());
    }
    if rec.active() {
        return Err("Already recording".into());
    }
    let sound_check = sound_check.unwrap_or(false);
    let volume = volume.unwrap_or_default();
    // The fixed 64 MiB reserve covers a short check without budgeting six hours.
    let copies = if sound_check {
        0
    } else {
        u64::from(microphone) + u64::from(system) + 2
    };
    media::check_space(&db.staging, copies)?;
    let staging = db.staging.clone();
    let (ready, rx) = tokio::sync::oneshot::channel();
    let (stop, wait) = std::sync::mpsc::channel();
    let thread = std::thread::spawn(move || {
        let start = || -> Result<_> {
            #[cfg(target_os = "macos")]
            if microphone && unsafe { mac::finch_mic_permission() } == 0 {
                return Err("Microphone access denied. Enable Finch in Privacy & Security.".into());
            }
            let dir = tempfile::Builder::new()
                .prefix("capture-")
                .tempdir_in(staging)
                .map_err(err)?;
            let paused = Arc::new(AtomicBool::new(true));
            let mut sinks = Vec::new();
            let mic = if microphone {
                let sink = Sink::new(dir.path(), Source::Microphone, paused.clone());
                let stream = sink.device()?;
                sinks.push(sink);
                Some(stream)
            } else {
                None
            };
            let system = if system {
                let sink = Sink::new(dir.path(), Source::System, paused.clone());
                #[cfg(target_os = "macos")]
                let stream = mac::Tap::open(sink.clone())?;
                #[cfg(windows)]
                let stream = sink.device()?;
                sinks.push(sink);
                Some(stream)
            } else {
                None
            };
            let start = Instant::now();
            for s in &sinks {
                s.set_volume(volume);
                s.track.lock().unwrap().start = start
            }
            paused.store(false, Ordering::Relaxed);
            Ok((mic, system, sinks, dir, start))
        };
        match start() {
            Ok((_mic, _system, sinks, dir, start)) => {
                let check_until = sound_check.then(|| start + CHECK_DURATION);
                if ready.send(Ok((sinks, dir, check_until))).is_ok() {
                    // Release devices on time even if the webview timer is throttled.
                    if let Some(limit) = check_until {
                        let _ = wait.recv_timeout(limit.saturating_duration_since(Instant::now()));
                    } else {
                        let _ = wait.recv();
                    }
                }
            }
            Err(e) => {
                let _ = ready.send(Err(e));
            }
        }
    });
    let (sinks, dir, check_until) = rx.await.map_err(err)??;
    let mut session = Session {
        stop,
        thread,
        sinks,
        dir,
        paused_at: None,
        checked: Instant::now(),
        check_until,
    };
    let mut current = rec.0.lock().unwrap();
    if current.is_some() {
        return Err("Already recording".into());
    }
    let status = session.status()?;
    *current = Some(session);
    Ok(status)
}
#[tauri::command]
pub fn set_capture_muted(
    rec: State<Recorder>,
    source: Source,
    muted: bool,
) -> Result<CaptureStatus> {
    let mut guard = rec.0.lock().unwrap();
    let session = guard.as_mut().ok_or("No recording")?;
    let sink = session
        .sinks
        .iter()
        .find(|s| s.source == source)
        .ok_or("Audio source is not selected")?;
    sink.set_muted(muted);
    session.status()
}
#[tauri::command]
pub fn pause_capture(rec: State<Recorder>, paused: bool) -> Result<CaptureStatus> {
    let mut guard = rec.0.lock().unwrap();
    let session = guard.as_mut().ok_or("No recording")?;
    if paused && session.paused_at.is_none() {
        session.paused_at = Some(Instant::now())
    }
    if !paused {
        if let Some(start) = session.paused_at.take() {
            let gap = start.elapsed();
            for s in &session.sinks {
                s.track.lock().unwrap().start += gap;
            }
        }
    }
    session.sinks[0].paused.store(paused, Ordering::Relaxed);
    session.status()
}
#[tauri::command]
pub fn meter(rec: State<Recorder>) -> Result<CaptureStatus> {
    let mut guard = rec.0.lock().unwrap();
    guard.as_mut().ok_or("No recording")?.status()
}
#[tauri::command]
pub fn check_levels(rec: State<Recorder>, volume: RecordingVolume) -> Result<CaptureStatus> {
    let mut guard = rec.0.lock().unwrap();
    let session = guard
        .as_mut()
        .filter(|s| s.check_until.is_some())
        .ok_or("No sound check")?;
    for sink in &session.sinks {
        sink.set_volume(volume);
    }
    session.status()
}
#[tauri::command]
pub async fn finish_sound_check(
    rec: State<'_, Recorder>,
    db: State<'_, Store>,
    preview: bool,
) -> Result<Option<Audio>> {
    let session = rec.stop(true)?;
    if !preview {
        let _ = session.thread.join();
        return Ok(None);
    }
    prepare_capture(session, &db).await.map(Some)
}
#[tauri::command]
pub async fn stop_capture(rec: State<'_, Recorder>, db: State<'_, Store>) -> Result<Audio> {
    prepare_capture(rec.stop(false)?, &db).await
}
async fn prepare_capture(session: Session, db: &Store) -> Result<Audio> {
    let end = session.end();
    let _ = session.thread.join();
    let system_only = session.sinks.len() == 1 && session.sinks[0].source == Source::System;
    let dir = session.dir;
    let result = async {
        let mut paths = vec![];
        for sink in session.sinks {
            let parts = {
                let mut t = sink.track.lock().unwrap();
                let parts = t.finish(system_only, end).map_err(err)?;
                if let Some(error) = &t.error {
                    return Err(error.clone());
                }
                parts
            };
            if !parts.is_empty() {
                paths.push(media::join_parts(parts).await?);
            }
        }
        if paths.is_empty() {
            return Err("No audio captured. Check audio devices and permissions.".into());
        }
        let files = paths.iter().map(|p| p.as_path()).collect::<Vec<_>>();
        media::prepare(
            db,
            &files,
            Some(&format!("atrim=end={}", media::MAX_SECONDS)),
        )
        .await
    }
    .await;
    if session.check_until.is_some() {
        return result;
    }
    result.map_err(|error| {
        format!(
            "{error} Recording files retained in {}",
            dir.keep().display()
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn samples(path: PathBuf) -> Vec<i16> {
        hound::WavReader::open(path)
            .unwrap()
            .into_samples::<i16>()
            .map(|sample| sample.unwrap())
            .collect()
    }

    #[test]
    fn recording_volume_scales_each_meter_and_track_before_mixing() {
        let dir = tempfile::tempdir().unwrap();
        let paused = Arc::new(AtomicBool::new(false));
        let mic = Sink::new(dir.path(), Source::Microphone, paused.clone());
        let system = Sink::new(dir.path(), Source::System, paused);
        let volume = RecordingVolume {
            microphone: 50,
            system: 200,
        };
        for sink in [&mic, &system] {
            sink.set_volume(volume);
            sink.push(&[0.5f32, 0., -0.75, -0.75], 2, 16000);
        }
        assert_eq!(mic.track.lock().unwrap().peak, 0.375);
        assert_eq!(system.track.lock().unwrap().peak, 1.);
        mic.set_volume(RecordingVolume::default());
        mic.push(&[0.5f32], 1, 16000);
        let finish = |sink: Sink| {
            let files = sink
                .track
                .lock()
                .unwrap()
                .finish(false, Instant::now())
                .unwrap();
            samples(files.into_iter().next().unwrap())
        };
        assert_eq!(finish(mic), [4095, -12287, 16383]);
        assert_eq!(finish(system), [16383, -32767]);
    }

    #[test]
    fn sound_check_cannot_stop_a_recording_and_caps_silent_time() {
        let dir = tempfile::tempdir().unwrap();
        let sink = Sink::new(dir.path(), Source::System, Arc::new(AtomicBool::new(false)));
        let now = Instant::now();
        sink.track.lock().unwrap().start = now - CHECK_DURATION;
        let (stop, wait) = std::sync::mpsc::channel();
        let mut session = Session {
            stop,
            thread: std::thread::spawn(move || wait.recv().unwrap()),
            sinks: vec![sink],
            dir,
            paused_at: None,
            checked: now,
            check_until: Some(now),
        };
        assert_eq!(session.status().unwrap().elapsed, 10.);
        let recorder = Recorder(Mutex::new(Some(session)));
        assert!(recorder.stop(false).is_err());
        assert!(recorder.active());
        recorder.0.lock().unwrap().as_mut().unwrap().check_until = None;
        assert!(recorder.stop(true).is_err());
        recorder.stop(false).unwrap().thread.join().unwrap();
    }

    #[test]
    fn six_hour_rollover_preserves_elapsed_and_limits_samples() {
        let dir = tempfile::tempdir().unwrap();
        let sink = Sink::new(dir.path(), Source::System, Arc::new(AtomicBool::new(false)));
        // A low sample rate exercises every rollover without a six-hour wait.
        sink.push(&[1f32], 1, 10);
        let mut track = sink.track.lock().unwrap();
        let end = track.start + Duration::from_secs(21605);
        let parts = track.finish(true, end).unwrap();
        assert_eq!(parts.len(), 12);
        assert_eq!(
            parts.into_iter().map(|p| samples(p).len()).sum::<usize>(),
            216000
        );
    }
    #[test]
    fn mute_silences_only_the_selected_source_and_preserves_frame_count() {
        let dir = tempfile::tempdir().unwrap();
        let paused = Arc::new(AtomicBool::new(false));
        let mic = Sink::new(dir.path(), Source::Microphone, paused.clone());
        let system = Sink::new(dir.path(), Source::System, paused.clone());
        let push = || {
            mic.push(&[1f32, 1.], 2, 16000);
            system.push(&[-1f32], 1, 16000);
        };
        push();
        mic.set_muted(true);
        push();
        assert_eq!(mic.track.lock().unwrap().peak, 0.);
        assert_eq!(system.track.lock().unwrap().peak, 1.);
        paused.store(true, Ordering::Relaxed);
        push();
        system.set_muted(true);
        paused.store(false, Ordering::Relaxed);
        push();
        mic.set_muted(false);
        push();
        system.set_muted(false);
        push();

        let finish = |sink: Sink| {
            samples(
                sink.track
                    .lock()
                    .unwrap()
                    .finish(false, Instant::now())
                    .unwrap()
                    .remove(0),
            )
        };
        assert_eq!(finish(mic), [32767, 0, 0, 32767, 32767]);
        assert_eq!(finish(system), [-32767, -32767, 0, 0, -32767]);
    }

    #[test]
    fn system_only_preserves_silent_tail_even_without_loopback_buffers() {
        let dir = tempfile::tempdir().unwrap();
        for has_audio in [false, true] {
            let sink = Sink::new(dir.path(), Source::System, Arc::new(AtomicBool::new(false)));
            if has_audio {
                sink.push(&[1f32; 48], 1, 48000);
            }
            sink.set_muted(true);
            let mut track = sink.track.lock().unwrap();
            let end = track.start + Duration::from_millis(250);
            let frames = samples(track.finish(true, end).unwrap().remove(0));
            assert_eq!(frames.len(), if has_audio { 12000 } else { 4000 });
            assert!(frames[if has_audio { 48 } else { 0 }..]
                .iter()
                .all(|&v| v == 0));
        }
    }
}
