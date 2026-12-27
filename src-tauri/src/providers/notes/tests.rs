use super::*;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::Arc;

fn fixture(parts: usize) -> Recording {
    let mut r:Recording=serde_json::from_value(json!({
        "id":"long","title":"Long meeting","created":0,
        "audio":{"file":"long.wav","duration":18000,"peaks":[]},
        "notes":[],"transcript":{"text":"Meeting","segments":[]},
        "job":{"kind":"meeting_summary","status":"running","stage":"note","progress":0,"model":"mock"}
    })).unwrap();
    r.transcript.segments = (1..=parts)
        .map(|i| Segment {
            start: (i - 1) as f64 * 720.,
            end: i as f64 * 720.,
            text: turn(i),
            ..Default::default()
        })
        .collect();
    r
}

fn turn(i: usize) -> String {
    format!(
        "Marker-{i:02} 林确认 Friday launch.{}",
        " progress".repeat(1450)
    )
}

// The loopback gateway reads actual multipart audio, checks the serialized
// request budgets, and echoes markers from the source evidence only.
struct Gateway {
    config: Config,
    requests: Arc<std::sync::Mutex<Vec<String>>>,
    fail_at: Arc<AtomicUsize>,
    peak: Arc<AtomicUsize>,
    stop: CancellationToken,
    thread: Option<std::thread::JoinHandle<usize>>,
}

impl Gateway {
    fn new() -> Self {
        Self::scripted(|_, _| None)
    }
    fn scripted(reply: impl Fn(&str, usize) -> Option<(u16, Value)> + Send + 'static) -> Self {
        Self::with_window(8192, reply)
    }
    fn with_window(
        window: usize,
        reply: impl Fn(&str, usize) -> Option<(u16, Value)> + Send + 'static,
    ) -> Self {
        Self::delayed(window, reply, |_| Duration::ZERO)
    }
    fn delayed(
        window: usize,
        reply: impl Fn(&str, usize) -> Option<(u16, Value)> + Send + 'static,
        delay: impl Fn(usize) -> Duration + Send + 'static,
    ) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let config = Config {
            url: format!("http://{}", listener.local_addr().unwrap()),
            model: "mock".into(),
            model_context_limit: std::num::NonZeroU32::new(window as u32),
            mode: Mode::Precise,
            protocol: "openai".into(),
            ..Default::default()
        };
        let stop = CancellationToken::new();
        let cancel = stop.clone();
        let requests = Arc::new(std::sync::Mutex::new(vec![]));
        let calls = requests.clone();
        let fail_at = Arc::new(AtomicUsize::new(0));
        let fail = fail_at.clone();
        let peak = Arc::new(AtomicUsize::new(0));
        let maximum = peak.clone();
        let thread = std::thread::spawn(move || {
            let mut workers = vec![];
            let active = Arc::new(AtomicUsize::new(0));
            let mut uploads = 0;
            'accept: while let Ok((mut socket, _)) = listener.accept() {
                if cancel.is_cancelled() {
                    break;
                }
                let mut reader = BufReader::new(&socket);
                let mut header = String::new();
                while !header.ends_with("\r\n\r\n") {
                    if !matches!(reader.read_line(&mut header), Ok(1..)) {
                        continue 'accept;
                    }
                }
                let size: u64 = header
                    .to_lowercase()
                    .lines()
                    .find_map(|s| s.strip_prefix("content-length: ")?.parse().ok())
                    .unwrap();
                let (status, response) = if header.starts_with("POST /audio/transcriptions") {
                    uploads += 1;
                    assert!((23_040_000..23_045_000).contains(&size));
                    assert_eq!(
                        std::io::copy(&mut reader.take(size), &mut std::io::sink()).unwrap(),
                        size
                    );
                    (200, json!({"text":turn(uploads)}))
                } else {
                    let body: Value = serde_json::from_reader(reader.take(size)).unwrap();
                    let text = body["messages"][0]["content"].as_str().unwrap();
                    let output = body["max_completion_tokens"].as_u64().unwrap() as usize;
                    assert!(
                        context::tokens(text) + output + 32 + (window * 15 / 100).max(256)
                            <= window
                    );
                    let mut history = calls.lock().unwrap();
                    history.push(text.to_string());
                    if let Some(result) = reply(text, history.len()) {
                        result
                    } else if history.len() == fail.load(Ordering::Relaxed) {
                        (503, json!({"error":"sensitive raw error"}))
                    } else {
                        let markers = (1..=25)
                            .map(|i| format!("Marker-{i:02}"))
                            .filter(|m| text.contains(m))
                            .collect::<Vec<_>>()
                            .join(" ");
                        let answer = if text.starts_with("Extract findings") {
                            format!("[!] {markers} {}", " analysis".repeat(210))
                        } else if text.starts_with("Consolidate") {
                            format!("Decisions {markers}")
                        } else {
                            format!("TITLE: Friday launch\n## Launch\n{markers}")
                        };
                        (
                            200,
                            json!({"choices":[{"finish_reason":"stop","message":{"content":answer}}]}),
                        )
                    }
                };
                let data = response.to_string();
                let pause = delay(calls.lock().unwrap().len());
                let active = active.clone();
                maximum.fetch_max(
                    active.fetch_add(1, Ordering::Relaxed) + 1,
                    Ordering::Relaxed,
                );
                let mut respond = move || {
                    std::thread::sleep(pause);
                    active.fetch_sub(1, Ordering::Relaxed);
                    let retry = if status == 429 {
                        "Retry-After: 1\r\n"
                    } else {
                        ""
                    };
                    // Cancellation can close the socket before the mock replies.
                    let _ = write!(socket,"HTTP/1.1 {status} Mock\r\n{retry}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{data}",data.len());
                };
                if pause.is_zero() {
                    respond();
                } else {
                    workers.push(std::thread::spawn(respond));
                }
            }
            for worker in workers {
                worker.join().unwrap();
            }
            uploads
        });
        Self {
            config,
            requests,
            fail_at,
            peak,
            stop,
            thread: Some(thread),
        }
    }
    fn api(&self) -> Api {
        Api::new(&Default::default(), "llm", self.config.clone(), None).unwrap()
    }
    fn remote(&self, slots: &'static Semaphore) -> Api {
        let mut api = self.api();
        api.parallelism.store(4, Ordering::Relaxed);
        api.slots = slots;
        api
    }
    fn finish(&mut self) -> usize {
        self.stop.cancel();
        let _ = std::net::TcpStream::connect(self.config.url.trim_start_matches("http://"));
        self.thread.take().unwrap().join().unwrap()
    }
}
impl Drop for Gateway {
    fn drop(&mut self) {
        if self.thread.is_some() && !std::thread::panicking() {
            self.finish();
        }
    }
}

#[tokio::test]
async fn resume_tenth_batch_after_restart_and_reject_changed_sources() {
    let dir = tempfile::tempdir().unwrap();
    let mut gateway = Gateway::new();
    gateway.fail_at.store(10, Ordering::Relaxed);
    let mut r = fixture(10);
    let prefs = Settings {
        llm: vec![gateway.config.clone()],
        ..Default::default()
    };
    let track = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
    {
        let db = Store::open(dir.path().into()).unwrap();
        db.insert(&r).unwrap();
        let result = generate(
            &db,
            &mut gateway.api(),
            &r,
            &prefs,
            "meeting_summary",
            &track,
            false,
        )
        .await;
        assert!(
            matches!(result,Err(e) if e.contains("9/10") && e.contains("503") && !e.contains("sensitive"))
        );
    }
    let db = Store::open(dir.path().into()).unwrap();
    assert_eq!(db.get(&r.id).unwrap().job.unwrap().status, "failed");
    r.transcript.segments[0].text.push('!');
    assert!(generate(
        &db,
        &mut gateway.api(),
        &r,
        &prefs,
        "meeting_summary",
        &track,
        true
    )
    .await
    .is_err());
    r.transcript.segments[0].text.pop();
    let Output::Generated(note) = generate(
        &db,
        &mut gateway.api(),
        &r,
        &prefs,
        "meeting_summary",
        &track,
        true,
    )
    .await
    .unwrap() else {
        panic!()
    };
    assert!(note.body.contains("Marker-10"));
    gateway.finish();
    let history = gateway.requests.lock().unwrap();
    assert_eq!(
        history
            .iter()
            .filter(|s| s.starts_with("Extract findings"))
            .count(),
        11
    );
    assert_eq!(history[9], history[10]);
    assert!(history
        .iter()
        .all(|s| !s.contains("[!]") && s.contains(language_rule("en"))));
    assert!(history
        .iter()
        .all(|s| !s.contains("720.0s]") && !s.contains("[T1 ")));
    let outcomes = history.last().unwrap();
    assert!(outcomes.contains("each main topic") && !outcomes.contains("at most five"));
    assert_eq!(
        history
            .iter()
            .filter(|s| s.contains("Marker-01 林确认"))
            .count(),
        1
    );
}

#[tokio::test]
#[ignore = "full-size fixture requires bundled FFmpeg and temporary disk space"]
async fn five_hour_import_transcription_and_all_templates() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let source = dir.path().join("input.wav");
    let mut header = hound::WavReader::open("check.wav")
        .unwrap()
        .spec()
        .into_header_for_infinite_file();
    let len = header.len();
    let bytes = 18000u32 * 32000;
    header[4..8].copy_from_slice(&(bytes + len as u32 - 8).to_le_bytes());
    header[len - 4..].copy_from_slice(&bytes.to_le_bytes());
    let mut file = std::fs::File::create(&source).unwrap();
    file.write_all(&header).unwrap();
    file.set_len(bytes as u64 + len as u64).unwrap();
    drop(file);
    let mut r = fixture(0);
    let mut audio = crate::media::import_path(&db, source).await.unwrap();
    assert_eq!(audio.duration, 18000.);
    let path = audio.file.clone();
    audio.file = "long.wav".into();
    std::fs::rename(path, db.path(&audio)).unwrap();
    r.audio = audio;
    db.insert(&r).unwrap();
    let mut gateway = Gateway::new();
    let prefs = Settings {
        diarization: false,
        llm: vec![gateway.config.clone()],
        templates: vec![serde_json::from_value(
            json!({"id":"custom-demo","name":"Demo","body":"List facts {{TRANSCRIPT}}"}),
        )
        .unwrap()],
        ..Default::default()
    };
    let track = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
    r.transcript = pipeline::run(
        &db,
        dir.path().into(),
        &r,
        &prefs,
        Some(&gateway.api()),
        &track,
    )
    .await
    .unwrap();
    assert_eq!(r.transcript.segments.len(), 25);
    assert_eq!(r.transcript.segments.last().unwrap().end, 18000.);
    let mut templates = crate::templates::built_in_templates(
        prefs.output.clone(),
        prefs.style.clone(),
        prefs.format.clone(),
    );
    templates.extend(prefs.templates.clone());
    static SLOTS: Semaphore = Semaphore::const_new(4);
    for template in templates {
        let kind = serde_json::to_value(template).unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let Output::Generated(note) = generate(
            &db,
            &mut gateway.remote(&SLOTS),
            &r,
            &prefs,
            &kind,
            &track,
            false,
        )
        .await
        .unwrap() else {
            panic!("{kind}")
        };
        for i in 1..=25 {
            assert!(
                note.body.contains(&format!("Marker-{i:02}")),
                "{kind} missing {i}"
            );
        }
    }
    assert_eq!(gateway.finish(), 25);
    let history = gateway.requests.lock().unwrap();
    assert!(history.iter().any(|s| s.starts_with("Consolidate")));
    assert_eq!(
        history
            .iter()
            .filter(|s| s.contains("Start with TITLE:"))
            .count(),
        9
    );
    assert_eq!(
        history
            .iter()
            .filter(|s| s.starts_with("Extract findings"))
            .count(),
        225
    );
}

#[tokio::test]
async fn failed_composition_retries_only_the_single_final_request() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let mut gateway = Gateway::new();
    let prefs = Settings {
        llm: vec![gateway.config.clone()],
        ..Default::default()
    };
    let mut r = fixture(25);
    db.insert(&r).unwrap();
    let fail = gateway.fail_at.clone();
    let history = gateway.requests.clone();
    let track = pipeline::Tracker::new(&r, CancellationToken::new(), move |update| {
        if update.job.stage == "compose" && update.job.parts == Some((0, 1)) {
            fail.store(history.lock().unwrap().len() + 1, Ordering::Relaxed);
        }
    });
    let Output::Recovered(draft, recovery, reason) = generate(
        &db,
        &mut gateway.api(),
        &r,
        &prefs,
        "meeting_summary",
        &track,
        false,
    )
    .await
    .unwrap() else {
        panic!()
    };
    assert!(reason.contains("503") && draft.body.contains("Marker-25"));
    r.notes.push(draft);
    r.job.as_mut().unwrap().recovery = Some(recovery);
    let before = gateway.requests.lock().unwrap().len();
    let track = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
    let Output::Generated(note) = generate(
        &db,
        &mut gateway.api(),
        &r,
        &prefs,
        "meeting_summary",
        &track,
        true,
    )
    .await
    .unwrap() else {
        panic!()
    };
    assert!(note.body.contains("Marker-25"));
    gateway.finish();
    let requests = gateway.requests.lock().unwrap();
    assert_eq!(requests[before - 1], requests[before]);
    assert_eq!(requests.len(), before + 1);
    assert!(requests[before].contains("each main topic"));
    db.change(&r.id, |r| {
        r.job.as_mut().unwrap().status = "completed".into();
        r.notes.push(note);
        Ok(())
    })
    .unwrap();
    // Successful commit clears the previous steps, so fresh generation
    // cannot silently return the old note.
    let run = note_runs::Run::open(
        &db,
        &r.id,
        "meeting_summary",
        &[1],
        &mut gateway.api().config,
        true,
    );
    assert!(run.is_ok());
}

#[test]
fn verbose_merges_and_unbroken_chinese_stay_bounded() {
    let text = format!("开头{}结尾", "讨论合同条款".repeat(5000));
    let transcript = Transcript {
        text: text.clone(),
        ..Default::default()
    };
    let parts = sources(&transcript, 1024).unwrap();
    assert!(parts.iter().all(|part| context::tokens(part) <= 1024));
    assert_eq!(parts.join("").replace('\n', ""), text);
    let verbose = format!(
        "Introduction\n{}\nMei owns the launch\nEnd",
        " word".repeat(5000)
    );
    let compact = digest(
        NotePlan::new("meeting_summary", &Settings::default()),
        &verbose,
        400,
    );
    assert!(context::tokens(&compact) <= 400);
    assert!(compact.contains("Mei owns") && compact.ends_with("End"));
}

#[test]
fn no_timeline_or_filler_in_summary_evidence() {
    let mut r = fixture(1);
    r.transcript.segments[0].speaker = Some("Mei".into());
    r.transcript.segments[0].text = "I will deliver on Friday.".into();
    let pages = sources(&r.transcript, 1024).unwrap();
    assert_eq!(pages, ["Mei: I will deliver on Friday."]);
    assert_eq!(
        selected_findings(
            vec![
                empty_findings("en").into(),
                "Mei delivers Friday".into(),
                "Mei delivers Friday".into()
            ],
            "en"
        ),
        "Mei delivers Friday"
    );
}

#[test]
fn note_language_overrides_interface_and_speech_in_every_template() {
    use crate::store::TranscriptLanguage;
    for (output, ui, speech) in [
        ("zh", "en", TranscriptLanguage::En),
        ("en", "zh", TranscriptLanguage::Zh),
    ] {
        let prefs = Settings {
            output: output.into(),
            language: ui.into(),
            transcript_language: speech,
            ..Default::default()
        };
        for item in crate::templates::built_in_templates(
            output.into(),
            prefs.style.clone(),
            prefs.format.clone(),
        ) {
            let value = serde_json::to_value(item).unwrap();
            let kind = value["id"].as_str().unwrap();
            let goal = goal(kind, &prefs).unwrap();
            let final_prompt = prompt(kind, &prefs, "Source").unwrap();
            for request in [
                instructions(&goal, output, false, 180),
                instructions(&goal, output, true, 240),
                final_prompt.clone(),
            ] {
                assert!(
                    request.contains(language_rule(output)) && !request.contains(language_rule(ui))
                );
                assert!(request.contains(&goal) && !request.contains("[!]"));
                assert_eq!(
                    request.contains("TITLE:"),
                    output == "en" && request == final_prompt
                );
            }
            if kind == "action_items" {
                assert!(goal.contains(if output == "zh" {
                    "课堂练习"
                } else {
                    "workshop exercises"
                }));
                assert!(final_prompt.contains(if output == "zh" {
                    "暂无待跟进的行动事项。"
                } else {
                    "No outstanding action items."
                }));
                assert!(!final_prompt.contains("##"));
            }
        }
        assert_eq!(
            selected_findings(vec![empty_findings(output).into()], output),
            empty_findings(output)
        );
    }
}

#[tokio::test]
async fn generated_tasks_round_trip_through_edit_save_and_export() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let mut recording = fixture(1);
    recording.job = None;
    let original = "* [ ] \\[!] Original text";
    recording
        .notes
        .push(parse_note(original, "mock", "en").unwrap());
    let generated = markdown::normalize(
        "标题：培训反馈\n# 行动事项\n* [ ] \\[!] 整理培训反馈",
        "action_items",
    );
    let mut note = parse_note(&generated, "mock", "zh").unwrap();
    assert_eq!(note.title, "培训反馈");
    assert_eq!(note.body, "# 行动事项\n\n- [ ] 整理培训反馈");
    recording.notes.insert(0, note.clone());
    db.insert(&recording).unwrap();
    let edited = "# 行动事项\n\n- [x] 整理培训反馈\n- [ ] 提交反馈";
    note.body = edited.into();
    let id = db.save_note(&recording.id, note).unwrap();
    let saved = db.get(&recording.id).unwrap();
    assert_eq!(saved.notes[1].body, original);
    let path = dir.path().join("note.md");
    crate::media::export_note(&saved, &id, path.clone())
        .await
        .unwrap();
    assert_eq!(std::fs::read_to_string(path).unwrap(), edited);
}

fn limit() -> (u16, Value) {
    (
        200,
        json!({"choices":[{"finish_reason":"length","message":{"content":"cut-off fragment","reasoning_content":"private reasoning"}}]}),
    )
}

fn answer(text: String) -> (u16, Value) {
    (
        200,
        json!({"choices":[{"finish_reason":"stop","message":{"content":text}}]}),
    )
}

async fn write_summary(db: &Store, gateway: &Gateway, r: &Recording) -> Note {
    let track = pipeline::Tracker::new(r, CancellationToken::new(), |_| {});
    let prefs = Settings {
        llm: vec![gateway.config.clone()],
        ..Default::default()
    };
    let result = generate(
        db,
        &mut gateway.api(),
        r,
        &prefs,
        "meeting_summary",
        &track,
        false,
    )
    .await
    .unwrap();
    let Output::Generated(note) = result else {
        panic!("expected a completed summary")
    };
    note
}

#[tokio::test]
async fn second_merge_reasoning_then_limit_keeps_first_batch_and_finishes() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let gateway = Gateway::scripted(|_, i| match i {
        1..=10 => Some(answer(format!(
            "Marker-{i:02} detail. {}",
            " evidence".repeat(360)
        ))),
        12 => Some((
            200,
            json!({"choices":[{"finish_reason":"stop","message":{"content":null,"reasoning_content":"private reasoning"}}]}),
        )),
        13 => Some(limit()),
        _ => None,
    });
    let note = write_summary(&db, &gateway, &fixture(10)).await;
    let history = gateway.requests.lock().unwrap();
    assert!(history[10].starts_with("Consolidate") && history[11].starts_with("Consolidate"));
    assert!(history[12].starts_with("Compact mode.") && history[12].len() < history[11].len());
    assert_eq!(
        history
            .iter()
            .filter(|s| s.contains("Consolidate") && s.contains("Marker-01"))
            .count(),
        1
    );
    assert!(history
        .iter()
        .all(|s| !s.contains("private reasoning") && !s.contains("cut-off fragment")));
    assert!(note.body.contains("Marker-01") && note.body.contains("Marker-10"));
    assert!(note.coverage.is_none());
}

#[tokio::test]
async fn recursive_context_rejection_then_local_review_is_bounded() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let gateway = Gateway::scripted(|text, i| {
        if i <= 2 {
            return Some((413, json!({"error":"too large"})));
        }
        text.contains("Extract findings").then(limit)
    });
    let note = write_summary(&db, &gateway, &fixture(2)).await;
    let history = gateway.requests.lock().unwrap();
    assert!(history.len() <= 12 && history.len() >= 4);
    assert!(history[2].len() < history[1].len() && history[1].len() < history[0].len());
    assert!(note.coverage.unwrap().reduced);
    assert!(note.body.contains("Marker-01") && note.body.contains("Marker-02"));
}

#[tokio::test]
async fn condensed_note_refines_from_saved_findings_after_restart() {
    let dir = tempfile::tempdir().unwrap();
    let r = fixture(2);
    let source = {
        let db = Store::open(dir.path().into()).unwrap();
        db.insert(&r).unwrap();
        let gateway = Gateway::scripted(|_, i| {
            if i <= 2 {
                Some(answer(format!("Marker-{i:02} Mei owns the launch.")))
            } else {
                Some(limit())
            }
        });
        let note = write_summary(&db, &gateway, &r).await;
        assert!(note.coverage.as_ref().unwrap().condensed);
        assert!(note.body.contains("Mei owns") && !note.body.contains("fragment"));
        let id = note.id.clone();
        db.change(&r.id, |r| {
            r.job.as_mut().unwrap().status = "completed".into();
            r.notes.push(note);
            Ok(())
        })
        .unwrap();
        id
    };
    let db = Store::open(dir.path().into()).unwrap();
    let mut r = db.get(&r.id).unwrap();
    let mut edit = r.notes[0].clone();
    edit.body = "My edits".into();
    edit.coverage = None;
    db.save_note(&r.id, edit).unwrap();
    r = db.get(&r.id).unwrap();
    let recovery = validate_recovery(&r, &Settings::default(), "meeting_summary", &source).unwrap();
    r.job.as_mut().unwrap().recovery = Some(recovery);
    let gateway = Gateway::new();
    let note = write_summary(&db, &gateway, &r).await;
    assert_ne!(note.id, source);
    assert!(note.body.contains("Marker-02") && note.coverage.is_none());
    let history = gateway.requests.lock().unwrap();
    assert_eq!(history.len(), 1);
    assert!(history[0].contains("Mei owns") && !history[0].contains("progress"));
    r.transcript.segments[0].text.push('!');
    assert!(validate_recovery(&r, &Settings::default(), "meeting_summary", &source).is_err());
    db.change(&r.id, |r| {
        assert_eq!(r.notes[0].body, "My edits");
        r.notes.retain(|n| n.id != source);
        Ok(())
    })
    .unwrap();
    let run = note_runs::Run::open(
        &db,
        &r.id,
        "meeting_summary",
        &[42],
        &mut gateway.api().config,
        false,
    )
    .unwrap();
    assert!(run.findings(&source).is_err());
}

#[tokio::test]
async fn dense_hour_repeatedly_reduces_verbose_merges() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let mut r = fixture(0);
    r.audio.duration = 3600.;
    r.transcript.segments = (0..900).map(|i| Segment {
        start: i as f64 * 4., end: (i+1) as f64 * 4.,
        speaker: Some(format!("Speaker {}", i % 5)),
        text: format!("项目 {i} 本周进展和客户反馈。Discuss budget, testing and delivery for order {}. {}", i+3,
            if i == 899 {"Marker-25 更正，林负责周五交付。"} else {""}),
        ..Default::default()
    }).collect();
    let gateway = Gateway::scripted(|text, i| {
        let marker = if text.contains("Marker-25") {
            "Marker-25 更正，林负责周五交付。"
        } else {
            ""
        };
        if text.starts_with("Extract findings") {
            return Some(answer(format!(
                "{marker} Group {i} {}",
                " detail".repeat(1000)
            )));
        }
        if text.starts_with("Consolidate") {
            return Some(answer(format!(
                "{marker} Group {i} {}",
                " verbose".repeat(1800)
            )));
        }
        None
    });
    let note = write_summary(&db, &gateway, &r).await;
    let history = gateway.requests.lock().unwrap();
    assert!(
        history
            .iter()
            .filter(|s| s.starts_with("Consolidate"))
            .count()
            > 4
    );
    assert!(history.len() < 80);
    assert!(note.body.contains("Marker-25"));
}

#[tokio::test]
async fn summary_styles_set_review_depth_and_use_one_final_request() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let r = fixture(12);
    let mut sizes = vec![];
    for (style, extract, merge, evidence, cue) in [
        ("concise", 180, 240, 1536, "high-level view"),
        ("balanced", 400, 600, 4096, "context needed"),
        ("detailed", 800, 1200, 8192, "trade-offs"),
    ] {
        let gateway = Gateway::with_window(32768, move |text, i| {
            if text.starts_with("Extract findings") {
                return Some(answer(format!(
                    "Topic {i} {}",
                    " background".repeat(extract - 10)
                )));
            }
            if text.starts_with("Consolidate") {
                let reason = if text.contains("trade-offs") {
                    "We chose rail because roads were closed."
                } else {
                    ""
                };
                return Some(answer(format!(
                    "Topic {i} {reason} {}",
                    " context".repeat(merge - 20)
                )));
            }
            Some(answer(
                "TITLE: Travel\n# Summary\n\nTravel planning.".into(),
            ))
        });
        let prefs = Settings {
            style: style.into(),
            llm: vec![gateway.config.clone()],
            ..Default::default()
        };
        let plan = NotePlan::new("meeting_summary", &prefs);
        assert_eq!(plan.evidence, evidence);
        let track = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
        let Output::Generated(note) = generate(
            &db,
            &mut gateway.api(),
            &r,
            &prefs,
            "meeting_summary",
            &track,
            false,
        )
        .await
        .unwrap() else {
            panic!("{style}")
        };
        assert_eq!(note.title, "Travel");
        let history = gateway.requests.lock().unwrap();
        assert!(history.iter().all(|p| p.contains(cue)));
        for (prefix, budget) in [("Extract findings", extract), ("Consolidate", merge)] {
            let calls: Vec<_> = history.iter().filter(|p| p.starts_with(prefix)).collect();
            assert!(!calls.is_empty());
            assert!(calls
                .iter()
                .all(|p| p.contains(&format!("under {budget} tokens"))));
        }
        assert_eq!(
            history
                .iter()
                .filter(|p| p.contains("Start with TITLE:"))
                .count(),
            1
        );
        let request = history.last().unwrap();
        assert_eq!(request.contains("at most five"), style == "concise");
        let facts = request.split_once("Transcript:\n\n").unwrap().1;
        assert_eq!(
            facts.contains("because roads were closed"),
            style == "detailed"
        );
        let size = context::tokens(facts);
        assert!(size <= evidence);
        sizes.push(size);
    }
    assert!(sizes[0] < sizes[1] && sizes[1] < sizes[2], "{sizes:?}");
}

#[tokio::test]
async fn detailed_short_meeting_and_constrained_fallback_preserve_format() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let mut r = fixture(1);
    r.transcript.segments[0].text =
        "Mei chose rail because roads were closed. Kai will book tickets.".into();
    let gateway = Gateway::with_window(2048, |_, _| Some(limit()));
    let prefs = Settings {
        llm: vec![gateway.config.clone()],
        style: "detailed".into(),
        format: "paragraphs".into(),
        ..Default::default()
    };
    let track = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
    let Output::Generated(note) = generate(
        &db,
        &mut gateway.api(),
        &r,
        &prefs,
        "meeting_summary",
        &track,
        false,
    )
    .await
    .unwrap() else {
        panic!()
    };
    let history = gateway.requests.lock().unwrap();
    assert_eq!(history.len(), 2);
    assert!(history[1].starts_with("Compact mode."));
    assert!(history.iter().all(|p| p.contains("trade-offs")
        && p.contains("prose paragraphs")
        && !p.contains("at most five")));
    assert!(note.coverage.unwrap().condensed);
    assert!(note.body.contains("because roads were closed") && !note.body.contains("\n- "));
}

#[tokio::test]
async fn parallel_passes_preserve_order_and_one_final_request() {
    static SLOTS: Semaphore = Semaphore::const_new(4);
    let r = fixture(10);
    let mut sequential = None;
    for concurrency in [1, 4] {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let gateway = Gateway::delayed(
            8192,
            |_, _| None,
            |i| Duration::from_millis(if i == 1 || i == 11 { 150 } else { 50 }),
        );
        let mut api = if concurrency == 1 {
            gateway.api()
        } else {
            gateway.remote(&SLOTS)
        };
        let prefs = Settings {
            style: "concise".into(),
            llm: vec![gateway.config.clone()],
            ..Default::default()
        };
        let track = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
        let start = std::time::Instant::now();
        let Output::Generated(note) =
            generate(&db, &mut api, &r, &prefs, "meeting_summary", &track, false)
                .await
                .unwrap()
        else {
            panic!()
        };
        let history = gateway.requests.lock().unwrap();
        println!(
            "{concurrency} slot(s), {} calls in {:?}",
            history.len(),
            start.elapsed()
        );
        assert_eq!(gateway.peak.load(Ordering::Relaxed), concurrency);
        assert!(
            history
                .iter()
                .filter(|p| p.starts_with("Consolidate"))
                .count()
                >= 2
        );
        assert_eq!(
            history
                .iter()
                .filter(|p| p.contains("Start with TITLE:"))
                .count(),
            1
        );
        let prompt = history.last().unwrap();
        let mut rest = prompt.as_str();
        for i in 1..=10 {
            rest = rest.split_once(&format!("Marker-{i:02}")).unwrap().1;
        }
        let result = (prompt.clone(), note.body);
        if let Some(expected) = &sequential {
            assert_eq!(&result, expected);
        }
        sequential = Some(result);
    }
}

#[tokio::test]
async fn cancelled_parallel_review_discards_out_of_order_checkpoint() {
    static SLOTS: Semaphore = Semaphore::const_new(4);
    let dir = tempfile::tempdir().unwrap();
    let r = fixture(8);
    let gateway = Gateway::delayed(
        8192,
        |_, _| None,
        |i| {
            Duration::from_millis(match i {
                1 | 3 | 4 => 200,
                _ => 30,
            })
        },
    );
    let prefs = Settings {
        llm: vec![gateway.config.clone()],
        ..Default::default()
    };
    let cancel = CancellationToken::new();
    let track = pipeline::Tracker::new(&r, cancel.clone(), move |update| {
        if update.job.stage == "extract" && update.job.parts == Some((1, 8)) {
            cancel.cancel();
        }
    });
    let db = Store::open(dir.path().into()).unwrap();
    db.insert(&r).unwrap();
    let result = generate(
        &db,
        &mut gateway.remote(&SLOTS),
        &r,
        &prefs,
        "meeting_summary",
        &track,
        false,
    )
    .await;
    assert!(matches!(result,Err(e) if e == "Cancelled"));
    assert_eq!(SLOTS.available_permits(), 4);
    db.change(&r.id, |record| {
        record.job.as_mut().unwrap().status = "cancelled".into();
        Ok(())
    })
    .unwrap();
    drop(db);
    let db = Store::open(dir.path().into()).unwrap();
    let completed = {
        let history = gateway.requests.lock().unwrap();
        assert_eq!(history.len(), 4);
        history[1].clone()
    };
    let track = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
    let Output::Generated(note) = generate(
        &db,
        &mut gateway.remote(&SLOTS),
        &r,
        &prefs,
        "meeting_summary",
        &track,
        false,
    )
    .await
    .unwrap() else {
        panic!()
    };
    assert!(note.body.contains("Marker-08"));
    let history = gateway.requests.lock().unwrap();
    assert_eq!(history.iter().filter(|p| **p == completed).count(), 2);
    assert_eq!(
        history
            .iter()
            .filter(|p| p.starts_with("Extract findings"))
            .count(),
        12
    );
}

#[tokio::test]
async fn rate_limit_pauses_queue_then_retries_only_the_affected_batch() {
    static SLOTS: Semaphore = Semaphore::const_new(4);
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let r = fixture(10);
    let arrivals = Arc::new(std::sync::Mutex::new(vec![]));
    let times = arrivals.clone();
    let (paused, wait_for_pause) = std::sync::mpsc::sync_channel(1);
    let gateway = Gateway::delayed(
        8192,
        move |_, i| {
            times.lock().unwrap().push(std::time::Instant::now());
            (i == 1).then(|| (429, json!({})))
        },
        move |i| {
            if i == 1 {
                return Duration::ZERO;
            }
            // Don't let a successful response free a slot before the client sees the 429.
            if i == 2 {
                wait_for_pause
                    .recv_timeout(Duration::from_secs(5))
                    .expect("client did not report the rate limit");
            }
            Duration::from_millis(50)
        },
    );
    let prefs = Settings {
        llm: vec![gateway.config.clone()],
        ..Default::default()
    };
    let track = pipeline::Tracker::new(&r, CancellationToken::new(), move |update| {
        if update.job.stage == "rate_limit" {
            let _ = paused.try_send(());
        }
    });
    let Output::Generated(_) = generate(
        &db,
        &mut gateway.remote(&SLOTS),
        &r,
        &prefs,
        "meeting_summary",
        &track,
        false,
    )
    .await
    .unwrap() else {
        panic!()
    };
    let history = gateway.requests.lock().unwrap();
    assert_eq!(
        history
            .iter()
            .filter(|p| p.starts_with("Extract findings"))
            .count(),
        11
    );
    assert_eq!(history.iter().filter(|p| **p == history[0]).count(), 2);
    let times = arrivals.lock().unwrap();
    assert!(times[4].duration_since(times[0]) >= Duration::from_secs(1));
    assert!(times[6].duration_since(times[4]) >= Duration::from_millis(50));
}

#[tokio::test]
async fn repeated_rate_limit_stops_after_one_retry() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let r = fixture(2);
    let gateway = Gateway::scripted(|_, _| Some((429, json!({}))));
    let prefs = Settings {
        llm: vec![gateway.config.clone()],
        ..Default::default()
    };
    let track = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
    let result = generate(
        &db,
        &mut gateway.api(),
        &r,
        &prefs,
        "meeting_summary",
        &track,
        false,
    )
    .await;
    assert!(matches!(result,Err(e) if e.contains("429") && e.contains("Resume")));
    assert_eq!(gateway.requests.lock().unwrap().len(), 2);
}

#[tokio::test]
async fn parallel_limit_recovery_stays_bounded_and_resumes_completed_splits() {
    static SLOTS: Semaphore = Semaphore::const_new(4);
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let r = fixture(4);
    let gateway = Gateway::delayed(
        8192,
        |text, i| {
            if text.starts_with("Extract findings") {
                return Some(limit());
            }
            if text.starts_with("Compact mode.") {
                let (status, mut result) =
                    answer(format!("Decision {i}: Friday launch confirmed."));
                result["usage"] = json!({"prompt_tokens":context::tokens(text) * 2});
                return Some((status, result));
            }
            None
        },
        |_| Duration::from_millis(25),
    );
    let prefs = Settings {
        llm: vec![gateway.config.clone()],
        ..Default::default()
    };
    let cancel = CancellationToken::new();
    let track = pipeline::Tracker::new(&r, cancel.clone(), move |update| {
        if update.job.stage == "extract" && update.job.parts == Some((4, 4)) {
            cancel.cancel();
        }
    });
    let result = generate(
        &db,
        &mut gateway.remote(&SLOTS),
        &r,
        &prefs,
        "meeting_summary",
        &track,
        false,
    )
    .await;
    assert!(matches!(result,Err(e) if e.contains("Cancelled")));
    let completed = gateway.requests.lock().unwrap().len();
    assert!((8..=20).contains(&completed));
    assert_eq!(gateway.peak.load(Ordering::Relaxed), 4);
    let track = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
    let Output::Generated(_) = generate(
        &db,
        &mut gateway.remote(&SLOTS),
        &r,
        &prefs,
        "meeting_summary",
        &track,
        true,
    )
    .await
    .unwrap() else {
        panic!()
    };
    let history = gateway.requests.lock().unwrap();
    assert_eq!(history.len(), completed + 1);
    assert!(history.last().unwrap().contains("Start with TITLE:"));
}

#[tokio::test]
async fn unknown_context_defaults_to_32k_and_preserves_resumed_8k_runs() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let r = fixture(1);
    let mut config = Config {
        url: "http://127.0.0.1:1".into(),
        model: "mock".into(),
        ..Default::default()
    };
    let _run = note_runs::Run::open(&db, &r.id, "meeting_summary", &[1, 2, 3], &mut config, false)
        .unwrap();
    assert_eq!(config.model_context_limit.unwrap().get(), 32_768);
    // An existing run saved with 8,192 keeps that boundary on resume.
    let mut limited_config = Config {
        url: "http://127.0.0.1:1".into(),
        model: "mock".into(),
        model_context_limit: std::num::NonZeroU32::new(8_192),
        ..Default::default()
    };
    let _run = note_runs::Run::open(&db, &r.id, "meeting_summary", &[4, 5, 6], &mut limited_config, false)
        .unwrap();
    let mut resumed = Config {
        url: "http://127.0.0.1:1".into(),
        model: "mock".into(),
        ..Default::default()
    };
    let _run = note_runs::Run::open(&db, &r.id, "meeting_summary", &[4, 5, 6], &mut resumed, true)
        .unwrap();
    assert_eq!(resumed.model_context_limit.unwrap().get(), 8_192);
}

#[tokio::test]
async fn notes_honor_higher_output_limit_and_lower_helper_effort() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(std::sync::Mutex::new(Vec::<Value>::new()));
    let captured = seen.clone();
    let r = fixture(2);
    let server = std::thread::spawn(move || {
        for _ in 0..3 {
            let (mut socket, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(&socket);
            let mut head = String::new();
            while !head.ends_with("\r\n\r\n") {
                assert!(reader.read_line(&mut head).unwrap() > 0);
            }
            let size: u64 = head
                .to_lowercase()
                .lines()
                .find_map(|s| s.strip_prefix("content-length: ")?.parse().ok())
                .unwrap();
            let body: Value = serde_json::from_reader(reader.take(size)).unwrap();
            let prompt = body["messages"][0]["content"].as_str().unwrap();
            let answer = if prompt.starts_with("Extract findings") {
                "Marker-01 decided."
            } else {
                "TITLE: Launch\n# Summary\n\nMarker-01 decided."
            };
            captured.lock().unwrap().push(body);
            let data = json!({
                "choices":[{"finish_reason":"stop","message":{"content":answer}}],
                "usage":{"prompt_tokens":200}
            })
            .to_string();
            write!(socket, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", data.len(), data).unwrap();
        }
    });
    let config = Config {
        url,
        model: "mock".into(),
        protocol: "openai".into(),
        model_context_limit: std::num::NonZeroU32::new(32_768),
        max_output_tokens: std::num::NonZeroU32::new(16_384),
        ..Default::default()
    };
    let mut api = Api::new(&Default::default(), "llm", config.clone(), None).unwrap();
    let prefs = Settings {
        llm: vec![config],
        ..Default::default()
    };
    let track = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
    let Output::Generated(_) =
        generate(&db, &mut api, &r, &prefs, "meeting_summary", &track, false)
            .await
            .unwrap()
    else {
        panic!()
    };
    server.join().unwrap();
    let calls = seen.lock().unwrap();
    assert_eq!(calls.len(), 3);
    for call in calls.iter().take(2) {
        assert_eq!(call["max_completion_tokens"], 16_384);
        assert_eq!(call["reasoning_effort"], "low");
    }
    assert_eq!(calls[2]["max_completion_tokens"], 16_384);
    assert!(calls[2].get("reasoning_effort").is_none());
}

#[tokio::test]
async fn short_prompt_overhead_does_not_inflate_token_scale() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let mut r = fixture(1);
    r.transcript.segments[0].text = "Quick sync confirmed Friday launch.".into();
    let gateway = Gateway::with_window(8192, |text, _| {
        let mut res = answer("TITLE: Sync\n# Summary\n\nFriday launch confirmed.".into());
        assert!(context::tokens(text) < 512);
        res.1["usage"] = json!({"prompt_tokens": context::tokens(text) * 4});
        Some(res)
    });
    let track = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
    let run = note_runs::Run::open(
        &db,
        &r.id,
        "meeting_summary",
        &[9],
        &mut gateway.api().config,
        false,
    )
    .unwrap();
    let plan = NotePlan::new("meeting_summary", &Settings::default());
    let api = gateway.api();
    let writer = Writer {
        vocabulary: &[],
        plan,
        api: &api,
        run,
        track: &track,
        dispatch: parallel::Dispatch::new(1),
        retried: AtomicBool::new(false),
        direct: true,
        reduced: AtomicBool::new(false),
        condensed: AtomicBool::new(false),
        scale: AtomicUsize::new(100),
        window: AtomicUsize::new(8192),
        output: 8192,
        language: "en",
        kind: "meeting_summary",
    };
    let _ = writer
        .step("compose", 0, SOURCE, "Quick sync confirmed Friday launch.")
        .await
        .unwrap();
    assert_eq!(writer.scale.load(Ordering::Relaxed), 100);
}

#[tokio::test]
async fn notes_only_send_matching_terms_when_enabled() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(dir.path().into()).unwrap();
    let mut gateway = Gateway::new();
    let mut r = fixture(1);
    r.transcript.segments[0].text = "Use map today and 林确认".into();
    db.insert(&r).unwrap();
    let mut p = Settings {
        llm: vec![gateway.config.clone()],
        vocabulary: vec![
            vocabulary::Spelling {
                term: "MAAP".into(),
                variants: vec!["map".into(), "sensitive".into()],
            },
            vocabulary::Spelling {
                term: "林".into(),
                variants: vec![],
            },
            vocabulary::Spelling {
                term: "Secret".into(),
                variants: vec![],
            },
        ],
        ..Default::default()
    };
    let before = stamp(&r, &p, "meeting_summary", "").unwrap();
    for enabled in [false, true] {
        p.llm[0].note_vocabulary = enabled;
        let tracker = pipeline::Tracker::new(&r, CancellationToken::new(), |_| {});
        generate(
            &db,
            &mut gateway.api(),
            &r,
            &p,
            "meeting_summary",
            &tracker,
            false,
        )
        .await
        .unwrap();
    }
    assert_ne!(before, stamp(&r, &p, "meeting_summary", "").unwrap());
    gateway.finish();
    let calls = gateway.requests.lock().unwrap();
    assert_eq!(calls.len(), 2);
    assert!(!calls[0].contains("MAAP"));
    assert!(
        calls[1].contains("MAAP")
            && !calls[1].contains("sensitive")
            && !calls[1].contains("Secret")
    );
    assert!(context::tokens(&calls[1]) <= context::tokens(&calls[0]) + 256);
}
