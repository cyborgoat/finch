//! CPU-only speaker segmentation, clustering and private self-recognition.
//! Model-specific values live in models/manifest.json. No network client here.
use crate::store::*;
use serde::{Deserialize, Serialize};
use sherpa_onnx::{
    OfflineSpeakerDiarization, OfflineSpeakerDiarizationConfig, SpeakerEmbeddingExtractor,
    SpeakerEmbeddingExtractorConfig,
};
use std::{
    collections::BTreeMap,
    io::Read,
    path::{Path, PathBuf},
    sync::{Mutex, Once},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, State};

#[derive(Deserialize)]
struct Model {
    file: String,
    sha256: String,
    name: String,
}
#[derive(Deserialize)]
struct Bundle {
    version: String,
    sample_rate: i32,
    segmentation: Model,
    embedding: Model,
    clustering_threshold: f32,
    match_threshold: f32,
    match_margin: f32,
}
fn bundle() -> Bundle {
    serde_json::from_str(include_str!("../models/manifest.json")).expect("valid model manifest")
}
pub fn root(app: &AppHandle) -> Result<PathBuf> {
    Ok(app.path().resource_dir().map_err(err)?.join("models"))
}
fn model_file(dir: &Path, model: &Model) -> Result<String> {
    let path = dir.join(&model.file);
    if !path.is_file() {
        return Err(format!("Missing bundled model: {}", model.name));
    }
    Ok(path.to_string_lossy().into_owned())
}
fn credential() -> Result<keyring::Entry> {
    keyring::Entry::new("com.cyborgoat.finch", "personal-voiceprint").map_err(err)
}
fn load_profile() -> Result<Option<Vec<u8>>> {
    match credential()?.get_secret() {
        Ok(data) => Ok(Some(data)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(err(e)),
    }
}
fn profile(data: &[u8], model: &Model) -> Option<Vec<f32>> {
    let values = data.strip_prefix(model.sha256.as_bytes())?;
    if values.is_empty() || values.len() % 4 != 0 {
        return None;
    }
    Some(
        values
            .chunks_exact(4)
            .map(|c| f32::from_le_bytes(c.try_into().unwrap()))
            .collect(),
    )
}
#[derive(Serialize)]
pub struct Status {
    version: String,
    segmentation: String,
    embedding: String,
    enrolled: bool,
    stale: bool,
}
#[tauri::command]
pub async fn voice_status() -> Result<Status> {
    let m = bundle();
    let saved = load_profile()?;
    let stale = saved
        .as_deref()
        .is_some_and(|data| profile(data, &m.embedding).is_none());
    Ok(Status {
        version: m.version,
        segmentation: m.segmentation.name,
        embedding: m.embedding.name,
        enrolled: saved.is_some(),
        stale,
    })
}
#[tauri::command]
pub fn remove_voice(db: State<Store>) -> Result<()> {
    match credential()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => db.invalidate_voice(),
        Err(e) => Err(err(e)),
    }
}
fn read_wave(path: &Path, rate: i32) -> Result<Vec<f32>> {
    read_window(path, rate, 0, u32::MAX)
}
fn read_window(path: &Path, rate: i32, start: u32, end: u32) -> Result<Vec<f32>> {
    let mut reader = hound::WavReader::open(path).map_err(err)?;
    let spec = reader.spec();
    if spec.channels != 1 || spec.sample_rate != rate as u32 || spec.bits_per_sample != 16 {
        return Err("Incompatible speaker model sample rate.".into());
    }
    let frames = end.min(reader.duration()).saturating_sub(start) as usize;
    reader.seek(start).map_err(err)?;
    let mut samples = Vec::with_capacity(frames);
    let mut bytes = [0u8; 32768];
    let mut remaining = frames * 2;
    let mut input = reader.into_inner();
    while remaining > 0 {
        let len = remaining.min(bytes.len());
        input.read_exact(&mut bytes[..len]).map_err(err)?;
        samples.extend(
            bytes[..len]
                .chunks_exact(2)
                .map(|v| i16::from_le_bytes([v[0], v[1]]) as f32 / 32768.),
        );
        remaining -= len;
    }
    Ok(samples)
}
fn embedding_config(dir: &Path, m: &Bundle) -> Result<SpeakerEmbeddingExtractorConfig> {
    Ok(SpeakerEmbeddingExtractorConfig {
        model: Some(model_file(dir, &m.embedding)?),
        num_threads: 2,
        ..Default::default()
    })
}
fn unit(mut v: Vec<f32>) -> Option<Vec<f32>> {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if !norm.is_finite() || norm < 1e-8 {
        return None;
    }
    for x in &mut v {
        *x /= norm
    }
    Some(v)
}
fn embed(extractor: &SpeakerEmbeddingExtractor, rate: i32, samples: &[f32]) -> Option<Vec<f32>> {
    if samples.len() < rate as usize {
        return None;
    }
    let stream = extractor.create_stream()?;
    stream.accept_waveform(rate, samples);
    stream.input_finished();
    if !extractor.is_ready(&stream) {
        return None;
    }
    unit(extractor.compute(&stream)?)
}
#[derive(Clone, Debug)]
struct Turn {
    start: f64,
    end: f64,
    id: i32,
}
fn engine(dir: &Path, m: &Bundle, shift: f32, threads: i32) -> Result<OfflineSpeakerDiarization> {
    let mut config = OfflineSpeakerDiarizationConfig::default();
    config.segmentation.pyannote.model = Some(model_file(dir, &m.segmentation)?);
    config.segmentation.num_threads = threads;
    config.segmentation.pyannote.window_shift_ratio = shift;
    config.embedding = embedding_config(dir, m)?;
    config.embedding.num_threads = threads;
    config.clustering.threshold = m.clustering_threshold;
    let engine =
        OfflineSpeakerDiarization::create(&config).ok_or("Unable to load speaker models.")?;
    if engine.sample_rate() != m.sample_rate {
        return Err("Unexpected speaker model sample rate".into());
    }
    Ok(engine)
}

fn detect(
    engine: &OfflineSpeakerDiarization,
    m: &Bundle,
    audio: &[f32],
    progress: impl FnMut(i32, i32),
) -> Result<Vec<Turn>> {
    let duration = audio.len() as f64 / m.sample_rate as f64;
    let result = engine
        .process_with_callback(audio, progress)
        .ok_or("Speaker analysis failed.")?;
    let mut turns: Vec<Turn> = vec![];
    for s in result.sort_by_start_time() {
        let mut start = (s.start as f64).max(0.);
        let end = (s.end as f64).min(duration);
        if let Some(last) = turns.last_mut() {
            if last.id == s.speaker && start - last.end <= 1.2 && end - last.start <= 720. {
                last.end = last.end.max(end);
                continue;
            }
            // A single mixed recording cannot isolate overlapping voices. Split the overlap once.
            if start < last.end {
                if end <= last.end {
                    continue;
                }
                start = (start + last.end) / 2.;
                last.end = start;
            }
        }
        if end - start >= 0.15 {
            turns.push(Turn {
                start,
                end,
                id: s.speaker,
            })
        }
    }
    Ok(turns)
}
fn voice_sample(turns: &[Turn], id: i32, wave: &[f32], rate: usize) -> Vec<f32> {
    let mut candidates: Vec<_> = turns.iter().filter(|s| s.id == id).collect();
    candidates.sort_by(|a, b| (b.end - b.start).total_cmp(&(a.end - a.start)));
    let mut sample = vec![];
    for t in candidates.iter().take(5) {
        let start = (t.start * rate as f64) as usize;
        let end = ((t.end * rate as f64) as usize)
            .min(wave.len())
            .min(start + 6 * rate);
        if start < end {
            sample.extend_from_slice(&wave[start..end])
        }
        if sample.len() >= 12 * rate {
            break;
        }
    }
    sample
}
fn identify(
    extractor: &SpeakerEmbeddingExtractor,
    m: &Bundle,
    wave: &[f32],
    turns: &[Turn],
    reference: &[f32],
) -> Result<Option<i32>> {
    if reference.len() != extractor.dim() as usize {
        return Ok(None);
    }
    let mut scores = BTreeMap::new();
    for t in turns {
        if scores.contains_key(&t.id) {
            continue;
        }
        let sample = voice_sample(turns, t.id, wave, m.sample_rate as usize);
        let score = if sample.len() < 2 * m.sample_rate as usize {
            -1.
        } else {
            embed(extractor, m.sample_rate, &sample)
                .map(|v| v.iter().zip(reference).map(|(a, b)| a * b).sum::<f32>())
                .unwrap_or(-1.)
        };
        scores.insert(t.id, score);
    }
    Ok(confident_match(m, scores.into_iter().collect()).map(|(id, _)| id))
}

fn confident_match(m: &Bundle, mut scores: Vec<(i32, f32)>) -> Option<(i32, f32)> {
    scores.sort_by(|a, b| b.1.total_cmp(&a.1));
    scores.first().copied().filter(|(_, score)| {
        *score >= m.match_threshold && *score - scores.get(1).map_or(-1., |v| v.1) >= m.match_margin
    })
}

// Local speaker numbers reset in every window. Match only confident,
// unambiguous embeddings and never merge two local speakers in one pass.
#[derive(Default)]
struct Voices {
    next: i32,
    centers: BTreeMap<i32, Vec<f32>>,
}
impl Voices {
    fn matches(&self, m: &Bundle, sample: &[f32]) -> Option<(i32, f32)> {
        let scores = self
            .centers
            .iter()
            .filter(|(_, center)| center.len() == sample.len())
            .map(|(&id, center)| (id, sample.iter().zip(center).map(|(a, b)| a * b).sum()))
            .collect();
        confident_match(m, scores)
    }

    fn assign(
        &mut self,
        m: &Bundle,
        samples: BTreeMap<i32, Option<Vec<f32>>>,
    ) -> BTreeMap<i32, i32> {
        let mut candidates = vec![];
        for (&local, sample) in &samples {
            let Some(sample) = sample else {
                continue;
            };
            if let Some((id, score)) = self.matches(m, sample) {
                candidates.push((score, local, id));
            }
        }
        candidates.sort_by(|a, b| b.0.total_cmp(&a.0));
        let mut used = std::collections::BTreeSet::new();
        let mut map = BTreeMap::new();
        for (_, local, id) in candidates {
            if used.insert(id) {
                map.insert(local, id);
            }
        }
        for (local, sample) in samples {
            let id = *map.entry(local).or_insert_with(|| {
                self.next += 1;
                self.next
            });
            if let Some(mut v) = sample {
                if let Some(center) = self.centers.get(&id) {
                    for (x, y) in v.iter_mut().zip(center) {
                        *x += y;
                    }
                }
                if let Some(center) = unit(v) {
                    self.centers.insert(id, center);
                }
            }
        }
        map
    }
}

// Keep one inference job active at a time to bound memory.
#[derive(Default)]
struct Engines {
    diarizer: Option<(f32, OfflineSpeakerDiarization)>,
    extractor: Option<SpeakerEmbeddingExtractor>,
    last_used: Option<Instant>,
}
impl Engines {
    fn diarizer(
        &mut self,
        dir: &Path,
        m: &Bundle,
        shift: f32,
    ) -> Result<&OfflineSpeakerDiarization> {
        if self.diarizer.as_ref().is_none_or(|(v, _)| *v != shift) {
            self.diarizer = Some((shift, engine(dir, m, shift, thread_count())?));
        }
        Ok(&self.diarizer.as_ref().unwrap().1)
    }
    fn extractor(&mut self, dir: &Path, m: &Bundle) -> Result<&SpeakerEmbeddingExtractor> {
        if self.extractor.is_none() {
            self.extractor = Some(
                SpeakerEmbeddingExtractor::create(&embedding_config(dir, m)?)
                    .ok_or("Voiceprint model unavailable.")?,
            );
        }
        Ok(self.extractor.as_ref().unwrap())
    }
}
fn thread_count() -> i32 {
    // Four workers were within 4% of six on M5 Pro. Leave capacity for local ASR.
    std::thread::available_parallelism().map_or(2, |n| (n.get() / 2).clamp(1, 4) as i32)
}
pub const FAST_SHIFT: f32 = 0.3;
const IDLE: Duration = Duration::from_secs(900);
static INFERENCE: std::sync::LazyLock<Mutex<Engines>> =
    std::sync::LazyLock::new(|| Mutex::new(Engines::default()));
fn with_engines<T>(run: impl FnOnce(&mut Engines) -> Result<T>) -> Result<T> {
    static START: Once = Once::new();
    START.call_once(|| {
        std::thread::spawn(|| loop {
            std::thread::sleep(Duration::from_secs(30));
            if let Ok(mut cache) = INFERENCE.try_lock() {
                if cache.last_used.is_some_and(|t| t.elapsed() >= IDLE) {
                    *cache = Engines::default();
                }
            }
        });
    });
    let mut cache = INFERENCE.lock().map_err(err)?;
    let result = run(&mut cache);
    cache.last_used = Some(Instant::now());
    result
}
#[tauri::command]
pub async fn enroll_voice(app: AppHandle, db: State<'_, Store>, file: String) -> Result<()> {
    let path = crate::media::stage(&db, &file)?;
    let dir = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let m = bundle();
        let samples = read_wave(&path, m.sample_rate);
        std::fs::remove_file(path).map_err(err)?;
        let samples = samples?;
        with_engines(|engines| {
            let turns = detect(engines.diarizer(&dir, &m, 0.1)?, &m, &samples, |_, _| {})?;
            let speaker = turns
                .first()
                .ok_or("No voice detected. Record at least four seconds of clear speech.")?
                .id;
            if turns.iter().any(|s| s.id != speaker) {
                return Err("More than one voice detected. Record just your own voice.".into());
            }
            let sample = voice_sample(&turns, speaker, &samples, m.sample_rate as usize);
            if sample.len() < 4 * m.sample_rate as usize {
                return Err("Record at least four seconds of clear speech.".into());
            }
            let extractor = engines.extractor(&dir, &m)?;
            let vector = embed(extractor, m.sample_rate, &sample)
                .ok_or("Could not extract a voiceprint.")?;
            let mut data = m.embedding.sha256.into_bytes();
            data.extend(vector.into_iter().flat_map(f32::to_le_bytes));
            credential()?.set_secret(&data).map_err(err)
        })
    })
    .await
    .map_err(err)??;
    db.invalidate_voice()
}
pub async fn analyze(
    dir: PathBuf,
    shift: f32,
    path: PathBuf,
    prefs: &Settings,
    token: tokio_util::sync::CancellationToken,
    update: impl Fn(&'static str, u32) + Send + 'static,
) -> Result<Vec<Segment>> {
    let prefs = prefs.clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_engines(|engines| {
            if token.is_cancelled() {
                return Err("Cancelled".into());
            }
            let m = bundle();
            update("loading", 0);
            let rate = m.sample_rate as u32;
            let duration = hound::WavReader::open(&path).map_err(err)?.duration();
            let window = 900 * rate;
            let overlap = 10 * rate;
            let mut voices = Voices::default();
            let mut turns = vec![];
            let mut mine = None;
            let mut previous = 0;
            let reference = if prefs.match_voice {
                load_profile()?.and_then(|v| profile(&v, &m.embedding))
            } else {
                None
            };
            for start in (0..duration).step_by(window as usize) {
                if token.is_cancelled() {
                    return Err("Cancelled".into());
                }
                let end = (start + window).min(duration);
                let from = start.saturating_sub(overlap);
                update("reading", previous);
                let audio = read_window(&path, m.sample_rate, from, end + overlap)?;
                if audio.iter().all(|&sample| sample == 0.) {
                    previous = (95u64 * end as u64 / duration as u64) as u32;
                    update("segmenting", previous);
                    continue;
                }
                let engine = engines.diarizer(&dir, &m, shift)?;
                update("segmenting", previous);
                let local = detect(engine, &m, &audio, |done, total| {
                    let position =
                        start as f64 + (end - start) as f64 * done as f64 / total.max(1) as f64;
                    let percent = (95. * position / duration as f64) as u32;
                    if !token.is_cancelled()
                        && (done == 1 || percent >= previous + 2 || done == total)
                    {
                        previous = percent.min(95);
                        update(
                            if done == total {
                                "clustering"
                            } else {
                                "embedding"
                            },
                            previous,
                        );
                    }
                })?;
                if token.is_cancelled() {
                    return Err("Cancelled".into());
                }
                if local.is_empty() {
                    continue;
                }
                if duration <= window {
                    if let Some(reference) = &reference {
                        update("matching", 97);
                        mine =
                            identify(engines.extractor(&dir, &m)?, &m, &audio, &local, reference)?;
                    }
                    turns = local;
                    break;
                }
                let extractor = engines.extractor(&dir, &m)?;
                let mut samples = BTreeMap::new();
                for t in &local {
                    samples.entry(t.id).or_insert_with(|| {
                        let sample = voice_sample(&local, t.id, &audio, rate as usize);
                        if sample.len() < 2 * rate as usize {
                            None
                        } else {
                            embed(extractor, m.sample_rate, &sample)
                        }
                    });
                }
                let mapping = voices.assign(&m, samples);
                // Overlap is inference context only. Each time belongs to one window.
                for t in local {
                    let a = (t.start + from as f64 / rate as f64).max(start as f64 / rate as f64);
                    let b = (t.end + from as f64 / rate as f64).min(end as f64 / rate as f64);
                    if b <= a {
                        continue;
                    }
                    let id = mapping[&t.id];
                    if let Some(last) = turns.last_mut() {
                        if last.id == id && a - last.end <= 1.2 && b - last.start <= 720. {
                            last.end = b;
                            continue;
                        }
                    }
                    turns.push(Turn {
                        start: a,
                        end: b,
                        id,
                    });
                }
            }
            if turns.is_empty() {
                return Err(
                    "No voices detected. Check the audio or turn off speaker separation.".into(),
                );
            }
            if duration > window {
                if let Some(reference) = reference {
                    update("matching", 97);
                    mine = voices.matches(&m, &reference).map(|(id, _)| id);
                }
            }
            let zh = prefs.language == "zh";
            let mut labels = BTreeMap::new();
            let analysis_id = crate::store::uid();
            let mut segments = vec![];
            for t in turns {
                let n = labels.len() + 1;
                let label = labels.entry(t.id).or_insert_with(|| {
                    if Some(t.id) == mine {
                        if !prefs.name.trim().is_empty() {
                            prefs.name.trim().to_owned()
                        } else if zh {
                            "我".into()
                        } else {
                            "Me".into()
                        }
                    } else if zh {
                        format!("说话人 {n}")
                    } else {
                        format!("Speaker {n}")
                    }
                });
                let mut start = t.start;
                while start < t.end {
                    let end = (start + 720.).min(t.end);
                    segments.push(Segment {
                        start,
                        end,
                        speaker: Some(label.clone()),
                        speaker_id: Some(format!("{analysis_id}:{}", t.id)),
                        text: String::new(),
                        approximate: false,
                    });
                    start = end;
                }
            }
            Ok(segments)
        })
    })
    .await
    .map_err(err)?
}
// Finch owns normalized 16-bit mono PCM files. Copy the exact sample range
// behind a fresh WAV header instead of decoding and re-encoding every sample.
pub fn clip(
    mut reader: hound::WavReader<std::io::BufReader<std::fs::File>>,
    s: &Segment,
) -> Result<Vec<u8>> {
    let spec = reader.spec();
    let start = (s.start * spec.sample_rate as f64).round() as u32;
    let end = (s.end * spec.sample_rate as f64).round() as u32;
    if spec.channels != 1 || spec.bits_per_sample != 16 || end > reader.duration() || start >= end {
        return Err("Invalid audio range.".into());
    }
    reader.seek(start).map_err(err)?;
    let mut wav = spec.into_header_for_infinite_file();
    let header = wav.len();
    let size = (end - start) * 2;
    wav[4..8].copy_from_slice(&(size + header as u32 - 8).to_le_bytes());
    wav[header - 4..].copy_from_slice(&size.to_le_bytes());
    wav.resize(header + size as usize, 0);
    reader
        .into_inner()
        .read_exact(&mut wav[header..])
        .map_err(err)?;
    crate::asr_audio::lift(&mut wav[header..], spec.sample_rate);
    Ok(wav)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn voices_survive_window_number_changes() {
        let m = bundle();
        let mut v = Voices::default();
        let a = Some(vec![1., 0.]);
        let b = Some(vec![0., 1.]);
        let first = v.assign(&m, BTreeMap::from([(0, a.clone()), (1, b.clone())]));
        let next = v.assign(&m, BTreeMap::from([(0, b), (1, a), (2, None)]));
        assert_eq!(first[&0], next[&1]);
        assert_eq!(first[&1], next[&0]);
        assert!(!first.values().any(|id| *id == next[&2]));
    }
    #[test]
    fn model_smoke() {
        let m = bundle();
        let dir = Path::new("models");
        let extractor =
            SpeakerEmbeddingExtractor::create(&embedding_config(dir, &m).unwrap()).unwrap();
        let samples = read_wave(Path::new("check.wav"), m.sample_rate)
            .unwrap()
            .repeat(12);
        assert_eq!(
            embed(&extractor, m.sample_rate, &samples).unwrap().len(),
            extractor.dim() as usize
        );
        let reader = hound::WavReader::open("check.wav").unwrap();
        let bytes = clip(
            reader,
            &Segment {
                start: 0.1,
                end: 0.3,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            hound::WavReader::new(std::io::Cursor::new(bytes))
                .unwrap()
                .duration(),
            3200
        );
    }
    #[test]
    #[ignore = "requires a multi-speaker fixture supplied in FINCH_TEST_MEETING"]
    fn meeting() {
        let m = bundle();
        let dir = Path::new("models");
        let audio = read_wave(
            Path::new(&std::env::var("FINCH_TEST_MEETING").unwrap()),
            m.sample_rate,
        )
        .unwrap();
        let shift = std::env::var("FINCH_SHIFT")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(FAST_SHIFT);
        let threads = std::env::var("FINCH_THREADS")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or_else(thread_count);
        let start = Instant::now();
        let engine = engine(dir, &m, shift, threads).unwrap();
        let load = start.elapsed();
        let mut first = None;
        let turns = detect(&engine, &m, &audio, |_, _| {
            first.get_or_insert(start.elapsed());
        })
        .unwrap();
        println!("shift {shift}, threads {threads}, load {load:?}, first callback {first:?}, detect total {:?}",start.elapsed());

        let speakers = turns
            .iter()
            .map(|t| t.id)
            .collect::<std::collections::BTreeSet<_>>();
        println!("{} speakers, {} turns", speakers.len(), turns.len());
        assert_eq!(speakers.len(), 4);
        // First utterance is enrollment only. Match it against distinct later speech.
        let first = &turns[0];
        let extractor =
            SpeakerEmbeddingExtractor::create(&embedding_config(dir, &m).unwrap()).unwrap();
        let reference = embed(
            &extractor,
            m.sample_rate,
            &voice_sample(&turns[..1], first.id, &audio, 16000),
        )
        .unwrap();
        assert_eq!(
            identify(&extractor, &m, &audio, &turns[1..], &reference).unwrap(),
            Some(first.id)
        );
    }
}
