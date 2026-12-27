//! Independent ASR and diarization workers. Only the coordinator commits a transcript.
use super::Api;
use crate::{alignment, asr_audio, speakers, store::*};
use futures_util::{stream::FuturesUnordered, StreamExt};
use serde::Serialize;
use serde_json::json;
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Instant,
};
use tokio_util::sync::CancellationToken;

#[derive(Clone, Serialize)]
pub(super) struct Update {
    id: String,
    pub job: Job,
    segments: Vec<Segment>,
    replace: bool,
}

struct State {
    job: Job,
    timings: serde_json::Value,
    turns: Option<Vec<Segment>>,
    fragments: Vec<Vec<Segment>>,
}
pub(super) struct Tracker {
    start: Instant,
    id: String,
    state: Mutex<State>,
    emit: Box<dyn Fn(Update) + Send + Sync>,
    pub(super) cancel: CancellationToken,
}
impl Tracker {
    pub fn new(
        r: &Recording,
        cancel: CancellationToken,
        emit: impl Fn(Update) + Send + Sync + 'static,
    ) -> Arc<Self> {
        Arc::new(Self {
            start: Instant::now(),
            id: r.id.clone(),
            cancel,
            emit: Box::new(emit),
            state: Mutex::new(State {
                job: r.job.clone().unwrap(),
                timings: json!({}),
                turns: None,
                fragments: vec![],
            }),
        })
    }
    pub fn snapshot(&self) -> Job {
        let state = self.state.lock().unwrap();
        let mut job = state.job.clone();
        let mut timings = state.timings.clone();
        timings["total_ms"] = json!(self.start.elapsed().as_millis());
        job.timings = Some(timings);
        job
    }
    fn update(&self, change: impl FnOnce(&mut State) -> (Vec<Segment>, bool)) {
        if self.cancel.is_cancelled() {
            return;
        }
        let mut state = self.state.lock().unwrap();
        if self.cancel.is_cancelled() {
            return;
        }
        let (segments, replace) = change(&mut state);
        let job = &mut state.job;
        let asr = job
            .parts
            .map_or(0, |(done, total)| (done * 100 / total.max(1)) as u32);
        job.progress = match (&job.speaker_stage, job.kind.as_str()) {
            (Some(_), "speakers") => job.speaker_progress,
            (Some(_), _) => (asr * 2 + job.speaker_progress) / 3,
            _ => match job.stage.as_str() {
                "extract" => asr * 65 / 100,
                "merge" => job.progress.max(65 + asr / 5),
                "compose" if job.progress > 0 || asr > 0 => 85 + asr * 14 / 100,
                "waiting_model" | "retry_note" | "compact_note" | "rate_limit" => job.progress,
                _ => asr,
            },
        }
        .min(99);
        (self.emit)(Update {
            id: self.id.clone(),
            job: job.clone(),
            segments,
            replace,
        });
    }
    pub(super) fn note(&self, stage: &str, done: usize, total: usize) {
        self.update(|s| {
            s.job.stage = stage.into();
            s.job.parts = Some((done, total));
            (vec![], false)
        });
    }
    pub(super) fn activity(&self, stage: &str) {
        self.update(|s| {
            s.job.stage = stage.into();
            (vec![], false)
        });
    }
    fn speakers(&self, stage: &str, value: u32) {
        self.update(|s| {
            if s.job.speaker_stage.as_deref() != Some(stage) {
                s.timings[stage] = json!(self.start.elapsed().as_millis());
            }
            s.job.speaker_stage = Some(stage.into());
            s.job.speaker_progress = value;
            (vec![], false)
        })
    }
    fn labeled(&self, turns: Vec<Segment>) {
        self.update(|s| {
            s.job.speaker_stage = Some("ready".into());
            s.job.speaker_progress = 100;
            s.timings["speakers_ms"] = json!(self.start.elapsed().as_millis());
            s.turns = Some(turns);
            let segments = s
                .fragments
                .iter()
                .flat_map(|f| alignment::align(f, s.turns.as_deref()))
                .collect();
            (segments, true)
        });
    }
}
fn analysis_stamp(r: &Recording, p: &Settings, shift: f32) -> String {
    use sha2::{Digest, Sha256};
    let voices: Vec<_> = p
        .voices
        .iter()
        .filter(|v| p.match_voice && v.enabled)
        .map(|v| (&v.id, &v.model, v.label(p)))
        .collect();
    // Only the effective names matter. A replacement rotates the voice ID.
    let inputs = json!([
        "speakers-v2",
        r.audio.file,
        include_str!("../../models/manifest.json"),
        shift,
        voices
    ]);
    format!("{:02x?}", Sha256::digest(inputs.to_string()).as_slice())
}
async fn analyze(
    db: &Store,
    r: &Recording,
    p: &Settings,
    dir: &Path,
    shift: f32,
    track: &Arc<Tracker>,
) -> Result<Vec<Segment>> {
    let stamp = analysis_stamp(r, p, shift);
    if let Some(turns) = db.analysis(&r.id, &stamp)? {
        track.speakers("cached", 100);
        return Ok(turns);
    }
    let report = track.clone();
    let references = if p.match_voice {
        speakers::registry::references(db, p)?
    } else {
        vec![]
    };
    let turns = speakers::analyze(
        references,
        dir.into(),
        shift,
        db.path(&r.audio),
        track.cancel.clone(),
        move |stage, n| report.speakers(stage, n),
    )
    .await?;
    db.save_analysis(&r.id, &stamp, &turns)?;
    Ok(turns)
}

// Logical spans always partition the original samples. Record whether each
// starts in speech, reserving room for optional preroll in that case.
fn plan(path: &Path, fast: bool) -> Result<(Vec<Segment>, Vec<bool>)> {
    let mut reader = hound::WavReader::open(path).map_err(err)?;
    let rate = reader.spec().sample_rate;
    let n = reader.duration();
    let limit = rate * if fast { 30 } else { 720 };
    let mut start = 0;
    let mut parts = Vec::new();
    let mut edges = vec![];
    let mut active = false;
    while start < n {
        edges.push(active);
        let mut end = (start + limit - if active { rate / 2 } else { 0 }).min(n);
        if fast && end < n {
            let scan = end - 2 * rate;
            reader.seek(scan).map_err(err)?;
            let samples = reader
                .samples::<i16>()
                .take((2 * rate) as usize)
                .collect::<std::result::Result<Vec<_>, _>>()
                .map_err(err)?;
            let (offset, in_speech) = asr_audio::cut(&samples, rate);
            end = scan + offset;
            active = in_speech;
            // Avoid a sub-second last request.
            if n - end < rate {
                end = n - rate;
                active = true;
            }
        }
        parts.push(Segment {
            start: start as f64 / rate as f64,
            end: end as f64 / rate as f64,
            ..Default::default()
        });
        start = end;
    }
    Ok((parts, edges))
}

struct Batch<'a> {
    api: &'a Api,
    db: &'a Store,
    recording: &'a Recording,
    track: &'a Tracker,
    language: Option<&'static str>,
    local_labels: bool,
    precise: bool,
}
impl Batch<'_> {
    async fn fetch(
        &self,
        index: usize,
        span: &Segment,
        total: usize,
        pad: bool,
    ) -> Result<(usize, CachedChunk, bool)> {
        let id = &self.recording.id;
        let c = &self.api.config;
        use sha2::{Digest, Sha256};
        let inputs = json!([
            "verified-overlap-v5",
            pad,
            self.recording.audio.file,
            c.id,
            c.model,
            c.url,
            c.format,
            c.mode,
            self.local_labels,
            span.start,
            span.end,
            total,
            c.speech_hints,
            self.language
        ]);
        let stamp = format!("{:02x?}", Sha256::digest(inputs.to_string()).as_slice());
        if let Some(mut saved) = self.db.chunk(id, index, &stamp)? {
            if self.precise {
                for s in &mut saved.fragment.segments {
                    s.speaker = span.speaker.clone();
                    s.speaker_id.clone_from(&span.speaker_id);
                }
            }
            return Ok((index, saved, true));
        }
        let mut clip = span.clone();
        if pad {
            clip.start = (clip.start - 0.5).max(0.)
        }
        let part = if total > 1 { index + 1 } else { 0 };
        let mut chunk = loop {
            let path = self.db.path(&self.recording.audio);
            let upload = clip.clone();
            let bytes = tokio::task::spawn_blocking(move || {
                let reader = hound::WavReader::open(path).map_err(err)?;
                speakers::clip(reader, &upload)
            })
            .await
            .map_err(err)??;
            if self.track.cancel.is_cancelled() {
                return Err("Cancelled".into());
            }
            let mut response = self
                .api
                .transcribe_tracked(bytes, self.language, |stage| {
                    self.track.activity(stage.unwrap_or(if self.precise {
                        "turns"
                    } else {
                        "chunks"
                    }))
                })
                .await
                .map_err(|e| format!("Part {}/{} · {e}", index + 1, total))?;
            if c.model.to_ascii_lowercase().contains("qwen3-asr") {
                alignment::clean_qwen(&mut response);
            }
            let mut fragment = alignment::parse(&response, &clip, part, self.local_labels)?;
            let padded = clip.start < span.start;
            // Do not switch a provider's labeled segment track to unlabeled words.
            let track = if self.local_labels || !response["segments"].is_array() {
                alignment::verified_words(&response, &fragment.text, &clip, part)
            } else {
                None
            };
            let words = track.is_some();
            if padded {
                let Some(segments) = track else {
                    // A provider switched timing format. Retry once without overlap.
                    clip = span.clone();
                    continue;
                };
                fragment.segments = segments;
            }
            break CachedChunk {
                fragment,
                words,
                padded,
            };
        };
        let fragment = &mut chunk.fragment;
        if self.precise && !fragment.text.is_empty() {
            fragment.segments = vec![Segment {
                text: fragment.text.clone(),
                ..span.clone()
            }];
        }
        self.db.save_chunk(id, index, &stamp, &chunk)?;
        Ok((index, chunk, false))
    }
    async fn run(&self, parts: &[Segment], edges: &[bool]) -> Result<Option<String>> {
        let total = parts.len();
        self.track.update(|s| {
            s.job.stage = if self.precise { "turns" } else { "chunks" }.into();
            s.job.parts = Some((0, total));
            (vec![], false)
        });
        let mut queued = parts.iter().enumerate();
        let mut active = FuturesUnordered::new();
        let mut complete = vec![None; total];
        let mut language = None;
        let mut next = 0;
        let mut cached = 0;
        let mut provider_speakers = speakers::ProviderSpeakers::default();
        // Keep the initial wave parallel and contiguous. Enable overlap only
        // after the provider has demonstrated usable word timestamps.
        let mut timed = vec![false; total];
        let mut confirmed = false;
        let mut disabled = false;
        for done in 1..=total {
            while active.len() < self.api.parallelism() && !self.track.cancel.is_cancelled() {
                let Some((index, span)) = queued.next() else {
                    break;
                };
                let pad = confirmed && !disabled && edges.get(index) == Some(&true);
                active.push(self.fetch(index, span, total, pad));
            }
            let (index, fragment, hit) = active.next().await.ok_or("Cancelled")??;
            timed[index] = fragment.words;
            if fragment.words {
                confirmed = true
            } else if !fragment.fragment.text.is_empty() {
                disabled = true
            }
            cached += usize::from(hit);
            complete[index] = Some(fragment);
            // A parallel upload can finish before its left neighbor. If that
            // neighbor has no reliable word track, use a contiguous clip.
            for i in next..total {
                let Some(chunk) = &complete[i] else { break };
                if chunk.padded && !timed[i - 1] {
                    let (_, retry, _) = self.fetch(i, &parts[i], total, false).await?;
                    timed[i] = retry.words;
                    complete[i] = Some(retry);
                }
            }
            self.track.update(|s| {
                s.job.parts = Some((done, total));
                let mut delta = Vec::new();
                let mut replace = false;
                // Publish the contiguous prefix, irrespective of request completion order.
                while let Some(Some(_)) = complete.get(next) {
                    let chunk = complete[next].take().unwrap();
                    let mut fragment = chunk.fragment;
                    if !self.precise {
                        provider_speakers.label(&mut fragment.segments);
                    }
                    if chunk.padded {
                        if let Some(left) = s.fragments.last_mut() {
                            replace |= asr_audio::restore_preroll(
                                left,
                                &mut fragment.segments,
                                parts[next].start,
                            );
                        }
                    }
                    if language.is_none() {
                        language = fragment.language;
                    }
                    if !fragment.segments.is_empty() {
                        if s.fragments.is_empty() {
                            s.timings["first_text_ms"] =
                                json!(self.track.start.elapsed().as_millis());
                        }
                        delta.extend(alignment::align(&fragment.segments, s.turns.as_deref()));
                        s.fragments.push(fragment.segments);
                    }
                    next += 1;
                }
                if done == total {
                    s.timings["asr_ms"] = json!(self.track.start.elapsed().as_millis());
                    s.timings["cached_chunks"] = cached.into();
                }
                if replace {
                    delta = s
                        .fragments
                        .iter()
                        .flat_map(|f| alignment::align(f, s.turns.as_deref()))
                        .collect();
                }
                (delta, replace)
            });
        }
        Ok(language)
    }
}

pub(super) async fn run(
    db: &Store,
    dir: PathBuf,
    r: &Recording,
    p: &Settings,
    api: Option<&Api>,
    track: &Arc<Tracker>,
) -> Result<Transcript> {
    let fast = api
        .map(|a| a.config.mode)
        .or_else(|| p.speech.first().map(|c| c.mode))
        .unwrap_or_default()
        == Mode::Fast;
    let shift = if fast { speakers::FAST_SHIFT } else { 0.1 };
    let speakers = analyze(db, r, p, &dir, shift, track);
    let Some(api) = api else {
        let turns = speakers.await?;
        track.speakers("ready", 100);
        return Ok(Transcript {
            segments: turns,
            ..Default::default()
        });
    };
    let batch = Batch {
        api,
        db,
        recording: r,
        track,
        language: p.transcript_language.code(),
        local_labels: p.diarization,
        precise: !fast && p.diarization,
    };
    let language = if batch.precise {
        let turns = speakers.await?;
        track.speakers("ready", 100);
        batch.run(&turns, &[]).await?
    } else {
        let asr = async {
            let path = db.path(&r.audio);
            let (parts, edges) = tokio::task::spawn_blocking(move || plan(&path, fast))
                .await
                .map_err(err)??;
            batch.run(&parts, &edges).await
        };
        if p.diarization {
            let label = async {
                track.labeled(speakers.await?);
                Ok::<(), String>(())
            };
            tokio::try_join!(asr, label)?.0
        } else {
            asr.await?
        }
    };
    track.update(|s| {
        s.job.stage = "align".into();
        (vec![], false)
    });
    let s = track.state.lock().unwrap();
    let segments: Vec<_> = s
        .fragments
        .iter()
        .flat_map(|f| alignment::align(f, s.turns.as_deref()))
        .collect();
    if segments.is_empty() {
        return Err("No speech detected.".into());
    }
    let mut transcript = Transcript {
        correction: None,
        originals: Default::default(),
        segments,
        language,
        text: String::new(),
    };
    transcript.text = transcript.plain();
    Ok(transcript)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn recording(db: &Store, fixture: &Path) -> Recording {
        let file = db.root.join("audio/meeting.wav");
        std::fs::copy(fixture, &file).unwrap();
        let mut audio = crate::media::inspect(file).unwrap();
        audio.file = "meeting.wav".into();
        let r = Recording {
            id: "bench".into(),
            title: "fixture".into(),
            created: 0,
            audio,
            side_notes: vec![],
            notes: vec![],
            transcript: Transcript::default(),
            job: Some(Job {
                run_id: uid(),
                result_note: None,
                recovery: None,
                kind: "speech".into(),
                status: "running".into(),
                started: now(),
                stage: "prepare".into(),
                speaker_stage: Some("waiting".into()),
                speaker_progress: 0,
                parts: None,
                progress: 0,
                model: String::new(),
                error: None,
                timings: None,
            }),
        };
        db.insert(&r).unwrap();
        r
    }
    #[test]
    fn cancelled_transcription_discards_chunks_and_keeps_saved_text() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let r = recording(&db, Path::new("check.wav"));
        db.change(&r.id, |record| {
            record.transcript.text = "Saved transcript".into();
            Ok(())
        })
        .unwrap();
        db.save_chunk(
            &r.id,
            0,
            "part",
            &CachedChunk {
                fragment: Transcript::default(),
                words: false,
                padded: false,
            },
        )
        .unwrap();
        db.change(&r.id, |record| {
            record.job.as_mut().unwrap().status = "cancelled".into();
            Ok(())
        })
        .unwrap();
        drop(db);
        let db = Store::open(dir.path().into()).unwrap();
        assert!(db.chunk(&r.id, 0, "part").unwrap().is_none());
        assert_eq!(db.get(&r.id).unwrap().transcript.text, "Saved transcript");
    }

    #[test]
    fn completed_note_preserves_failed_transcription_chunks() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let r = recording(&db, Path::new("check.wav"));
        db.save_chunk(
            &r.id,
            0,
            "part",
            &CachedChunk {
                fragment: Transcript::default(),
                words: false,
                padded: false,
            },
        )
        .unwrap();
        db.change(&r.id, |record| {
            let job = record.job.as_mut().unwrap();
            job.kind = "meeting_summary".into();
            job.status = "completed".into();
            Ok(())
        })
        .unwrap();
        assert!(db.chunk(&r.id, 0, "part").unwrap().is_some());
    }

    #[test]
    fn spans_are_contiguous_and_end_at_the_original_sample() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("audio.wav");
        let mut writer =
            hound::WavWriter::create(&file, hound::WavReader::open("check.wav").unwrap().spec())
                .unwrap();
        for i in 0..(61 * 16000 + 7) {
            writer
                .write_sample(if (448000..452000).contains(&i) {
                    0i16
                } else {
                    1000i16
                })
                .unwrap();
        }
        writer.finalize().unwrap();
        let (parts, edges) = plan(&file, true).unwrap();
        assert_eq!(edges, [false, false, true]);
        assert_eq!(parts.len(), 3);
        assert!((28.0..28.3).contains(&parts[0].end));
        let mut samples = 0;
        for part in parts {
            assert_eq!((part.start * 16000.).round() as u32, samples);
            let bytes = speakers::clip(hound::WavReader::open(&file).unwrap(), &part).unwrap();
            samples += hound::WavReader::new(std::io::Cursor::new(bytes))
                .unwrap()
                .duration();
        }
        assert_eq!(samples, 61 * 16000 + 7);
    }

    #[tokio::test]
    async fn parallel_chunks_retry_in_order_and_resume() {
        use std::io::{BufRead, BufReader, Read, Write};
        use std::net::{TcpListener, TcpStream};
        use std::time::Duration;
        fn receive(listener: &TcpListener) -> (usize, TcpStream) {
            let (socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(4)))
                .unwrap();
            let mut reader = BufReader::new(&socket);
            let mut header = String::new();
            while !header.ends_with("\r\n\r\n") {
                assert_ne!(reader.read_line(&mut header).unwrap(), 0);
            }
            assert!(header.starts_with("POST /v1/audio/transcriptions "));
            let len = header
                .to_lowercase()
                .lines()
                .find_map(|l| l.strip_prefix("content-length: ")?.parse().ok())
                .unwrap();
            let mut bytes = vec![0u8; len];
            reader.read_exact(&mut bytes).unwrap();
            assert!(String::from_utf8_lossy(&bytes).contains("name=\"language\"\r\n\r\nen\r\n"));
            let pos = bytes.windows(4).position(|v| v == b"RIFF").unwrap() + 4;
            let frames = (u32::from_le_bytes(bytes[pos..pos + 4].try_into().unwrap()) - 36) / 2;
            ((frames / 800) as usize, socket)
        }
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let r = recording(&db, Path::new("check.wav"));
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut api = Api::new(
            &db.credentials,
            "speech",
            Config {
                url: format!("http://{}/v1", listener.local_addr().unwrap()),
                model: "mock".into(),
                ..Default::default()
            },
            None,
        )
        .unwrap();
        api.slots = &super::super::REMOTE;
        api.parallelism
            .store(4, std::sync::atomic::Ordering::Relaxed);
        let server = std::thread::spawn(move || {
            let mut requests: Vec<_> = (0..4).map(|_| receive(&listener)).collect();
            requests.sort_by_key(|(n, _)| *n);
            for (n, mut socket) in requests.into_iter().rev() {
                if n == 1 {
                    write!(
                        socket,
                        "HTTP/1.1 429 Slow down\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                    )
                    .unwrap();
                    let (retry, stream) = receive(&listener);
                    assert_eq!(retry, 1);
                    socket = stream;
                }
                let body = json!({"text":format!("part {n}")}).to_string();
                write!(
                    socket,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                )
                .unwrap();
            }
        });
        let parts = [0.05, 0.1, 0.15, 0.2].map(|end| Segment {
            end,
            ..Default::default()
        });
        for pass in 0..3 {
            let token = CancellationToken::new();
            if pass == 2 {
                token.cancel();
            }
            let tracker = Tracker::new(&r, token, |_| {});
            let batch = Batch {
                api: &api,
                db: &db,
                recording: &r,
                track: &tracker,
                language: Some("en"),
                local_labels: true,
                precise: false,
            };
            if pass == 2 {
                // A different language must miss the cache, then stop before upload.
                let changed = Batch {
                    language: Some("zh"),
                    ..batch
                };
                assert_eq!(
                    changed
                        .fetch(0, &parts[0], parts.len(), false)
                        .await
                        .err()
                        .as_deref(),
                    Some("Cancelled")
                );
            }
            let result = tokio::time::timeout(Duration::from_secs(8), batch.run(&parts, &[]))
                .await
                .unwrap();
            if pass == 2 {
                assert_eq!(result.unwrap_err(), "Cancelled");
                break;
            }
            result.unwrap();
            assert_eq!(api.parallelism(), 1);
            let s = tracker.state.lock().unwrap();
            assert_eq!(s.timings["cached_chunks"], pass * 4);
            assert_eq!(
                s.fragments
                    .iter()
                    .map(|f| f[0].text.as_str())
                    .collect::<Vec<_>>(),
                ["part 1", "part 2", "part 3", "part 4"]
            );
        }
        server.join().unwrap();
        db.save_analysis(&r.id, "revision", &parts).unwrap();
        assert!(db.analysis(&r.id, "changed").unwrap().is_none());
        db.change(&r.id, |rec| {
            rec.audio.file = "edited.wav".into();
            Ok(())
        })
        .unwrap();
        assert!(db.analysis(&r.id, "revision").unwrap().is_none());
    }
    #[tokio::test]
    #[ignore = "Only run explicitly with a public test fixture and local Ollama"]
    async fn ollama_benchmark() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let fixture = std::env::var("FINCH_BENCH_WAV").unwrap();
        let r = recording(&db, Path::new(&fixture));
        let url = std::env::var("FINCH_BENCH_BASE_URL")
            .expect("Set FINCH_BENCH_BASE_URL to your local speech API base URL");
        let endpoint = reqwest::Url::parse(&url).expect("Invalid FINCH_BENCH_BASE_URL");
        assert!(
            matches!(
                endpoint.host_str(),
                Some("localhost" | "127.0.0.1" | "[::1]")
            ),
            "The Ollama benchmark only accepts a loopback URL"
        );
        let mut api = Api::new(
            &db.credentials,
            "speech",
            Config {
                mode: if std::env::var_os("FINCH_PRECISE").is_some() {
                    Mode::Precise
                } else {
                    Mode::Fast
                },
                model: std::env::var("FINCH_BENCH_MODEL")
                    .expect("Set FINCH_BENCH_MODEL to your installed speech model ID"),
                url,
                protocol: "openai".into(),
                ..Default::default()
            },
            None,
        )
        .unwrap();
        let concurrency = std::env::var("FINCH_CONCURRENCY")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .unwrap_or(1)
            .clamp(1, 4);
        if concurrency > 1 {
            api.slots = &super::super::REMOTE;
        }
        api.parallelism
            .store(concurrency, std::sync::atomic::Ordering::Relaxed);
        let prefs = Settings::default();
        let tracker = Tracker::new(&r, CancellationToken::new(), |e| {
            if !e.segments.is_empty() && e.job.parts.is_some_and(|(n, _)| n == 1 || n % 10 == 0) {
                println!("{} ms, {:?}", now() - e.job.started, e.job.parts);
            }
        });
        let result = run(&db, "models".into(), &r, &prefs, Some(&api), &tracker)
            .await
            .unwrap();
        assert!(!result.text.contains("<asr_text>"));
        let job = tracker.snapshot();
        println!("duration {:.2}, concurrency {concurrency}, total {:?}, {:?} requests, {} characters, {} segments, {} speakers, timings {}", r.audio.duration,tracker.start.elapsed(),job.parts,result.text.chars().count(),result.segments.len(), result.segments.iter().filter_map(|s|s.speaker.as_ref()).collect::<std::collections::HashSet<_>>().len(),job.timings.unwrap());
        let start = Instant::now();
        let cached = Tracker::new(&r, CancellationToken::new(), |_| {});
        let replay = run(&db, "models".into(), &r, &prefs, Some(&api), &cached)
            .await
            .unwrap();
        assert_eq!(result.text, replay.text);
        println!(
            "replay including cached ASR and speakers {:?}",
            start.elapsed()
        );
    }
}
