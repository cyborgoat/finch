//! CPU-only speaker segmentation, clustering and private speaker recognition.
//! Model-specific values live in models/manifest.json. No network client here.
pub mod registry;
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
use tokio_util::sync::CancellationToken;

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
#[cfg(test)]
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
// Require both sides to agree on a unique best match.
fn recognize(
    m: &Bundle,
    centers: &BTreeMap<i32, Vec<f32>>,
    refs: &[(String, Vec<f32>)],
) -> BTreeMap<i32, String> {
    let mut by_voice = vec![vec![]; refs.len()];
    let mut candidates = vec![];
    for (&id, center) in centers {
        let mut scores = vec![];
        for (i, (_, v)) in refs.iter().enumerate() {
            if v.len() != center.len() {
                continue;
            }
            let score = center.iter().zip(v).map(|(x, y)| x * y).sum::<f32>();
            if score.is_finite() {
                scores.push((i as i32, score));
                by_voice[i].push((id, score));
            }
        }
        if let Some((i, _)) = confident_match(m, scores) {
            candidates.push((id, i as usize));
        }
    }
    let best: Vec<_> = by_voice
        .into_iter()
        .map(|s| confident_match(m, s).map(|p| p.0))
        .collect();
    candidates
        .into_iter()
        .filter(|(id, i)| best[*i] == Some(*id))
        .map(|(id, i)| (id, refs[i].0.clone()))
        .collect()
}

fn speaker_samples(
    extractor: &SpeakerEmbeddingExtractor,
    m: &Bundle,
    audio: &[f32],
    local: &[Turn],
) -> BTreeMap<i32, Option<Vec<f32>>> {
    let mut samples = BTreeMap::new();
    for t in local {
        samples.entry(t.id).or_insert_with(|| {
            let sample = voice_sample(local, t.id, audio, m.sample_rate as usize);
            if sample.len() < 2 * m.sample_rate as usize {
                None
            } else {
                embed(extractor, m.sample_rate, &sample)
            }
        });
    }
    samples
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
fn speaker_id_token(token: &str) -> bool {
    !token.is_empty()
        && (token.bytes().all(|b| b.is_ascii_digit())
            || (token.len() == 1 && token.as_bytes()[0].is_ascii_alphabetic()))
}

pub const NAME_REQUIRED: &str = "Enter a person’s name instead of a speaker label.";

// Reserve generated labels for unnamed voices. A person's initial is a valid name.
pub fn is_speaker_label(name: &str) -> bool {
    let name = name.trim().to_ascii_lowercase();
    let label = name
        .split_once('·')
        .filter(|(part, _)| part.trim().parse::<usize>().is_ok())
        .map_or(name.as_str(), |(_, label)| label.trim_start());
    ["speaker", "spk", "说话人"].iter().any(|prefix| {
        label
            .strip_prefix(prefix)
            .is_some_and(|s| speaker_id_token(s.trim_start_matches([' ', '_', '-'])))
    })
}

// Provider IDs are scoped to each request. Number them in playback order.
#[derive(Default)]
pub struct ProviderSpeakers(std::collections::HashMap<String, String>);

impl ProviderSpeakers {
    pub fn label(&mut self, segments: &mut [Segment]) {
        for s in segments {
            let (Some(label), Some(id)) = (&s.speaker, &s.speaker_id) else {
                continue;
            };
            if speaker_id_token(label) || is_speaker_label(label) {
                let n = self.0.len() + 1;
                s.speaker = Some(
                    self.0
                        .entry(id.clone())
                        .or_insert_with(|| format!("Speaker {n}"))
                        .clone(),
                );
            }
        }
    }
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
pub async fn analyze(
    references: Vec<(String, Vec<f32>)>,
    dir: PathBuf,
    shift: f32,
    path: PathBuf,
    token: tokio_util::sync::CancellationToken,
    update: impl Fn(&'static str, u32) + Send + 'static,
) -> Result<Vec<Segment>> {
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
            let mut previous = 0;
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
                if duration <= window && references.is_empty() {
                    turns = local;
                    break;
                }
                let extractor = engines.extractor(&dir, &m)?;
                let samples = speaker_samples(extractor, &m, &audio, &local);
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
            if !references.is_empty() {
                update("matching", 97);
            }
            let recognized = recognize(&m, &voices.centers, &references);
            let mut labels = BTreeMap::new();
            let analysis_id = crate::store::uid();
            let mut segments = vec![];
            for t in turns {
                let n = labels.len() + 1;
                let label = labels.entry(t.id).or_insert_with(|| {
                    recognized
                        .get(&t.id)
                        .cloned()
                        .unwrap_or_else(|| format!("Speaker {n}"))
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
    fn speaker_numbers_are_english_and_unique_across_provider_chunks() {
        let mut speakers = ProviderSpeakers::default();
        let mut rows =
            [(1, "A"), (1, "说话人 2"), (1, "A"), (2, "A"), (2, "Lin")].map(|(part, label)| {
                Segment {
                    speaker: Some(label.into()),
                    speaker_id: Some(format!("provider:{part}:{label}")),
                    ..Default::default()
                }
            });
        speakers.label(&mut rows[..2]);
        speakers.label(&mut rows[2..]);
        assert_eq!(rows[0].speaker_id, rows[2].speaker_id);
        assert_ne!(rows[0].speaker_id, rows[3].speaker_id);
        assert_eq!(
            rows.map(|s| s.speaker.unwrap()),
            ["Speaker 1", "Speaker 2", "Speaker 1", "Speaker 3", "Lin"]
        );
        assert!(!is_speaker_label("林") && !is_speaker_label("J"));
    }

    #[test]
    fn mutual_voice_matches_reject_ties() {
        let m = bundle();
        let a = vec![1., 0.];
        let b = vec![0., 1.];
        let refs = vec![("Ada".into(), a.clone()), ("林".into(), b.clone())];
        let mut centers = BTreeMap::from([(3, a.clone()), (5, b), (7, vec![0.7, 0.7])]);
        assert_eq!(
            recognize(&m, &centers, &refs),
            BTreeMap::from([(3, "Ada".into()), (5, "林".into())])
        );
        centers.insert(8, a);
        assert_eq!(recognize(&m, &centers, &refs).len(), 1);
    }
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
        let centers = speaker_samples(&extractor, &m, &audio, &turns[1..])
            .into_iter()
            .filter_map(|(id, v)| Some((id, v?)))
            .collect();
        assert_eq!(
            recognize(&m, &centers, &[("Me".into(), reference)])
                .get(&first.id)
                .map(String::as_str),
            Some("Me")
        );
    }
}

#[derive(Serialize)]
pub struct Suggestion {
    source: String,
    old: String,
    name: String,
    count: usize,
    start: f64,
    end: f64,
    preview: [f64; 2],
}

// Sample bounded portions of the saved speaker groups. No transcription or
// full-file decoding is necessary, even if the analysis cache has expired.
#[tauri::command]
pub async fn identify_saved(
    app: AppHandle,
    db: State<'_, Store>,
    id: String,
    audio: String,
    correction: Option<String>,
    request: String,
) -> Result<Vec<Suggestion>> {
    let key = (id.clone(), request);
    let token = CancellationToken::new();
    db.interactive
        .lock()
        .unwrap()
        .insert(key.clone(), token.clone());
    let result = tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<Store>();
        let r = db.get(&id)?;
        r.idle()?;
        let path = db.path(&r.audio);
        if r.transcript.correction != correction || path.to_string_lossy() != audio {
            return Err(corrections::STALE.into());
        }
        let p = db.settings()?;
        let m = bundle();
        let refs = registry::references(&db, &p)?;
        if refs.is_empty() {
            return Err("No available voiceprints.".into());
        }
        let dir = root(&app)?;
        let mut groups: BTreeMap<_, Vec<_>> = BTreeMap::new();
        for s in &r.transcript.segments {
            let Some(label) = s.speaker.as_deref() else {
                continue;
            };
            let Some(source) = s.speaker_id.as_deref() else {
                continue;
            };
            if !source.is_empty() {
                groups.entry((source, label)).or_default().push(s);
            }
        }
        let mut previews = vec![];
        let centers = with_engines(|engines| {
            let extractor = engines.extractor(&dir, &m)?;
            let mut centers = BTreeMap::new();
            for ((source, label), mut rows) in groups {
                if token.is_cancelled() {
                    return Err("Cancelled".into());
                }
                let count = rows.len();
                let start = rows[0].start;
                let end = rows[count - 1].end;
                rows.sort_by(|a, b| (b.end - b.start).total_cmp(&(a.end - a.start)));
                let preview = [rows[0].start, rows[0].end.min(rows[0].start + 12.)];
                let mut samples = vec![];
                let rate = m.sample_rate as f64;
                for s in rows.iter().take(5) {
                    samples.extend(read_window(
                        &path,
                        m.sample_rate,
                        (s.start * rate) as u32,
                        (s.end.min(s.start + 6.) * rate) as u32,
                    )?);
                    if samples.len() >= 12 * m.sample_rate as usize {
                        break;
                    }
                }
                if samples.len() < 2 * m.sample_rate as usize {
                    continue;
                }
                if let Some(v) = embed(extractor, m.sample_rate, &samples) {
                    centers.insert(previews.len() as i32, v);
                    previews.push(Suggestion {
                        source: source.into(),
                        old: label.into(),
                        name: String::new(),
                        count,
                        start,
                        end,
                        preview,
                    });
                }
            }
            Ok(centers)
        })?;
        let mut out = vec![];
        for (i, name) in recognize(&m, &centers, &refs) {
            let item = &mut previews[i as usize];
            if item.old != name {
                item.name = name;
            }
        }
        out.extend(previews.into_iter().filter(|s| !s.name.is_empty()));
        out.sort_by(|a, b| a.start.total_cmp(&b.start));
        Ok(out)
    })
    .await;
    db.interactive.lock().unwrap().remove(&key);
    result.map_err(err)?
}
