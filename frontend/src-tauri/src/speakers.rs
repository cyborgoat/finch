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
    path::{Path, PathBuf},
    sync::Mutex,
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
fn root(app: &AppHandle) -> Result<PathBuf> {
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
pub fn remove_voice() -> Result<()> {
    match credential()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(err(e)),
    }
}
fn read_wave(path: &Path, rate: i32) -> Result<Vec<f32>> {
    let mut reader = hound::WavReader::open(path).map_err(err)?;
    if reader.spec().channels != 1 || reader.spec().sample_rate != rate as u32 {
        return Err("Incompatible speaker model sample rate.".into());
    }
    reader
        .samples::<i16>()
        .map(|s| s.map(|x| x as f32 / 32768.).map_err(err))
        .collect()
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
fn detect(
    dir: &Path,
    m: &Bundle,
    audio: &[f32],
    progress: impl FnMut(i32, i32),
) -> Result<Vec<Turn>> {
    let mut config = OfflineSpeakerDiarizationConfig::default();
    config.segmentation.pyannote.model = Some(model_file(dir, &m.segmentation)?);
    config.segmentation.num_threads = 2;
    config.embedding = embedding_config(dir, m)?;
    config.clustering.threshold = m.clustering_threshold;
    let engine =
        OfflineSpeakerDiarization::create(&config).ok_or("Unable to load speaker models.")?;
    if engine.sample_rate() != m.sample_rate {
        return Err("Unexpected speaker model sample rate".into());
    }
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
    if turns.is_empty() {
        return Err("No voices detected. Check the audio or turn off speaker separation.".into());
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
    dir: &Path,
    m: &Bundle,
    wave: &[f32],
    turns: &[Turn],
    reference: &[f32],
) -> Result<Option<i32>> {
    let extractor = SpeakerEmbeddingExtractor::create(&embedding_config(dir, m)?)
        .ok_or("Voiceprint model unavailable.")?;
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
            embed(&extractor, m.sample_rate, &sample)
                .map(|v| v.iter().zip(reference).map(|(a, b)| a * b).sum::<f32>())
                .unwrap_or(-1.)
        };
        scores.insert(t.id, score);
    }
    let mut ranked: Vec<_> = scores.into_iter().collect();
    ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
    Ok(ranked
        .first()
        .filter(|(_, score)| {
            *score >= m.match_threshold
                && *score - ranked.get(1).map_or(-1., |v| v.1) >= m.match_margin
        })
        .map(|v| v.0))
}
// Bound concurrent native inference memory, especially for multi-hour recordings.
static INFERENCE: Mutex<()> = Mutex::new(());
#[tauri::command]
pub async fn enroll_voice(app: AppHandle, db: State<'_, Store>, file: String) -> Result<()> {
    let path = crate::media::stage(&db, &file)?;
    let dir = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let m = bundle();
        let samples = read_wave(&path, m.sample_rate);
        std::fs::remove_file(path).map_err(err)?;
        let samples = samples?;
        let _guard = INFERENCE.lock().map_err(err)?;
        let turns = detect(&dir, &m, &samples, |_, _| {})?;
        if turns.iter().any(|s| s.id != turns[0].id) {
            return Err("More than one voice detected. Record just your own voice.".into());
        }
        let sample = voice_sample(&turns, turns[0].id, &samples, m.sample_rate as usize);
        if sample.len() < 4 * m.sample_rate as usize {
            return Err("Record at least four seconds of clear speech.".into());
        }
        let extractor = SpeakerEmbeddingExtractor::create(&embedding_config(&dir, &m)?)
            .ok_or("Voiceprint model unavailable.")?;
        let vector =
            embed(&extractor, m.sample_rate, &sample).ok_or("Could not extract a voiceprint.")?;
        let mut data = m.embedding.sha256.into_bytes();
        data.extend(vector.into_iter().flat_map(f32::to_le_bytes));
        credential()?.set_secret(&data).map_err(err)
    })
    .await
    .map_err(err)?
}
pub async fn analyze(
    app: &AppHandle,
    path: PathBuf,
    prefs: &Settings,
    token: tokio_util::sync::CancellationToken,
    update: impl Fn(u32) + Send + 'static,
) -> Result<Vec<Segment>> {
    let dir = root(app)?;
    let prefs = prefs.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = INFERENCE.lock().map_err(err)?;
        if token.is_cancelled() {
            return Err("Cancelled".into());
        }
        let m = bundle();
        let audio = read_wave(&path, m.sample_rate)?;
        let mut previous = 0;
        let turns = detect(&dir, &m, &audio, |done, total| {
            let percent = (100. * done as f32 / total.max(1) as f32) as u32;
            if !token.is_cancelled() && percent >= previous + 5 {
                previous = percent;
                update(percent)
            }
        })?;
        if token.is_cancelled() {
            return Err("Cancelled".into());
        }
        let reference = if prefs.match_voice {
            load_profile()?.and_then(|v| profile(&v, &m.embedding))
        } else {
            None
        };
        let mine = if let Some(reference) = reference {
            identify(&dir, &m, &audio, &turns, &reference)?
        } else {
            None
        };
        let zh = prefs.language == "zh";
        let mut labels = BTreeMap::new();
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
                    text: String::new(),
                });
                start = end;
            }
        }
        Ok(segments)
    })
    .await
    .map_err(err)?
}
pub fn clip(
    reader: &mut hound::WavReader<std::io::BufReader<std::fs::File>>,
    s: &Segment,
) -> Result<Vec<u8>> {
    let spec = reader.spec();
    let start = (s.start * spec.sample_rate as f64) as u32;
    let end = (s.end * spec.sample_rate as f64) as u32;
    reader.seek(start).map_err(err)?;
    let mut wav = std::io::Cursor::new(vec![]);
    let mut writer = hound::WavWriter::new(&mut wav, spec).map_err(err)?;
    for v in reader.samples::<i16>().take((end - start) as usize) {
        writer.write_sample(v.map_err(err)?).map_err(err)?;
    }
    writer.finalize().map_err(err)?;
    Ok(wav.into_inner())
}
#[cfg(test)]
mod tests {
    use super::*;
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
        let mut reader = hound::WavReader::open("check.wav").unwrap();
        let bytes = clip(
            &mut reader,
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
        let turns = detect(dir, &m, &audio, |_, _| {}).unwrap();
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
            identify(dir, &m, &audio, &turns[1..], &reference).unwrap(),
            Some(first.id)
        );
    }
}
