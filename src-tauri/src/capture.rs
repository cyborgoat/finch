use crate::{media, store::*};
use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    FromSample, Sample, SampleFormat, Stream,
};
use std::{
    fs::File,
    io::BufWriter,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::State;

type Writer = hound::WavWriter<BufWriter<File>>;
struct Track {
    path: PathBuf,
    writer: Option<Writer>,
    peak: f32,
    start: Instant,
    error: Option<String>,
}
#[derive(Clone)]
struct Sink {
    track: Arc<Mutex<Track>>,
    paused: Arc<AtomicBool>,
}
impl Sink {
    fn new(path: PathBuf, paused: Arc<AtomicBool>) -> Self {
        Self {
            track: Arc::new(Mutex::new(Track {
                path,
                writer: None,
                peak: 0.,
                start: Instant::now(),
                error: None,
            })),
            paused,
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
            let writer = match &mut t.writer {
                Some(w) => w,
                None => {
                    let spec = hound::WavSpec {
                        channels: 1,
                        sample_rate: rate,
                        bits_per_sample: 16,
                        sample_format: hound::SampleFormat::Int,
                    };
                    t.writer.insert(hound::WavWriter::create(&t.path, spec)?)
                }
            };
            // WASAPI loopback may deliver no buffers while other apps are silent.
            let expected = (t.start.elapsed().as_secs_f64() * rate as f64) as usize;
            let gap = expected.saturating_sub(writer.duration() as usize + data.len() / channels);
            if gap > rate as usize / 10 {
                for _ in 0..gap {
                    writer.write_sample(0i16)?
                }
            }
            for frame in data.chunks_exact(channels) {
                let sample =
                    frame.iter().map(|v| v.to_sample::<f32>()).sum::<f32>() / channels as f32;
                t.peak = t.peak.max(sample.abs());
                writer.write_sample((sample * 32767.) as i16)?;
            }
            Ok(())
        };
        if let Err(e) = perform(&mut track) {
            track.error = Some(err(e))
        }
    }
    fn device(&self, system: bool) -> Result<Stream> {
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
}
#[derive(Default)]
pub struct Recorder(Mutex<Option<Session>>);
impl Recorder {
    pub fn active(&self) -> bool {
        self.0.lock().unwrap().is_some()
    }
}
#[tauri::command]
pub async fn start_capture(rec: State<'_, Recorder>, system: bool) -> Result<()> {
    let (ready, rx) = tokio::sync::oneshot::channel();
    let (stop, wait) = std::sync::mpsc::channel();
    let thread = std::thread::spawn(move || {
        let start = || -> Result<_> {
            #[cfg(target_os = "macos")]
            if unsafe { mac::finch_mic_permission() } == 0 {
                return Err("Microphone access denied. Enable Finch in Privacy & Security.".into());
            }
            let dir = tempfile::tempdir().map_err(err)?;
            let paused = Arc::new(AtomicBool::new(true));
            let mut sinks = vec![Sink::new(dir.path().join("mic.wav"), paused.clone())];
            let mic = sinks[0].device(false)?;
            let system = if system {
                let sink = Sink::new(dir.path().join("system.wav"), paused.clone());
                #[cfg(target_os = "macos")]
                let stream = mac::Tap::open(sink.clone())?;
                #[cfg(windows)]
                let stream = sink.device(true)?;
                sinks.push(sink);
                Some(stream)
            } else {
                None
            };
            for s in &sinks {
                s.track.lock().unwrap().start = Instant::now()
            }
            paused.store(false, Ordering::Relaxed);
            Ok((mic, system, sinks, dir))
        };
        match start() {
            Ok((_mic, _system, sinks, dir)) => {
                if ready.send(Ok((sinks, dir))).is_ok() {
                    let _ = wait.recv();
                }
            }
            Err(e) => {
                let _ = ready.send(Err(e));
            }
        }
    });
    let (sinks, dir) = rx.await.map_err(err)??;
    let session = Session {
        stop,
        thread,
        sinks,
        dir,
        paused_at: None,
    };
    let mut current = rec.0.lock().unwrap();
    if current.is_some() {
        return Err("Already recording".into());
    }
    *current = Some(session);
    Ok(())
}
#[tauri::command]
pub fn pause_capture(rec: State<Recorder>, paused: bool) -> Result<()> {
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
    Ok(())
}
#[tauri::command]
pub fn meter(rec: State<Recorder>) -> Result<(f32, f64, bool)> {
    let guard = rec.0.lock().unwrap();
    let session = guard.as_ref().ok_or("No recording")?;
    let mut peak = 0f32;
    let mut elapsed = Duration::ZERO;
    for s in &session.sinks {
        let mut t = s.track.lock().unwrap();
        peak = peak.max(t.peak);
        t.peak = 0.;
        if let Some(e) = &t.error {
            return Err(e.clone());
        }
        elapsed = session
            .paused_at
            .unwrap_or_else(Instant::now)
            .saturating_duration_since(t.start);
    }
    Ok((peak, elapsed.as_secs_f64(), session.paused_at.is_some()))
}
#[tauri::command]
pub async fn stop_capture(rec: State<'_, Recorder>, db: State<'_, Store>) -> Result<Audio> {
    let session = rec.0.lock().unwrap().take().ok_or("No recording")?;
    let _ = session.stop.send(());
    let _ = session.thread.join();
    let mut paths = vec![];
    for sink in session.sinks {
        let mut t = sink.track.lock().unwrap();
        if let Some(w) = t.writer.take() {
            w.finalize().map_err(err)?;
            paths.push(t.path.clone())
        }
    }
    if paths.is_empty() {
        return Err("No audio captured. Check microphone permissions.".into());
    }
    let files = paths.iter().map(|p| p.as_path()).collect::<Vec<_>>();
    let res = media::prepare(&db, &files, Some("atrim=end=7200")).await;
    drop(session.dir);
    res
}
