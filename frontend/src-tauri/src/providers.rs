use crate::{media, profiles, store::*};
use reqwest::{
    multipart::{Form, Part},
    Client,
};
use serde_json::{json, Value};
use std::{path::Path, time::Duration};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio_util::sync::CancellationToken;

struct Api {
    client: Client,
    config: Config,
    key: String,
}
impl Api {
    fn new(kind: &str, config: Config, key: Option<String>) -> Result<Self> {
        let key = profiles::secret(kind, &config, key)?;
        let mut builder = Client::builder();
        // Never forward local recordings or credentials through a system proxy.
        let endpoint = reqwest::Url::parse(&config.url).map_err(err)?;
        if matches!(
            endpoint.host_str(),
            Some("localhost" | "127.0.0.1" | "[::1]")
        ) {
            builder = builder.no_proxy();
        }
        let client = builder
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(600))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(err)?;
        Ok(Self {
            client,
            config,
            key,
        })
    }
    async fn send(&self, request: reqwest::RequestBuilder) -> Result<Value> {
        let request = if self.key.is_empty() {
            request
        } else if self.config.protocol == "anthropic" {
            request
                .header("x-api-key", &self.key)
                .header("anthropic-version", "2023-06-01")
        } else {
            request.bearer_auth(&self.key)
        };
        let res = request.send().await.map_err(|e| err(e.without_url()))?;
        let status = res.status();
        if !status.is_success() {
            return Err(format!(
                "HTTP {} · {}",
                status.as_u16(),
                match status.as_u16() {
                    401 | 403 => "Check the API key and model access",
                    404 => "Check the base URL and model ID",
                    429 => "Check rate limits or billing",
                    413 => "Provider upload limit exceeded",
                    400 | 422 => "Check the model and response format",
                    _ => "Provider request failed",
                }
            ));
        }
        let body = res.text().await.map_err(err)?;
        match serde_json::from_str(&body) {
            Ok(v) => Ok(v),
            Err(_) if self.config.format == "text" && !body.trim_start().starts_with('<') => {
                Ok(json!({"text":body}))
            }
            _ => Err("Invalid provider response".into()),
        }
    }
    async fn transcribe(&self, bytes: Vec<u8>) -> Result<Value> {
        let mut form = Form::new().text("model", self.config.model.clone()).part(
            "file",
            Part::bytes(bytes)
                .file_name("audio.wav")
                .mime_str("audio/wav")
                .map_err(err)?,
        );
        let format = self.config.format.as_str();
        if !format.is_empty() && format != "auto" {
            form = form.text("response_format", format.to_owned())
        }
        if format == "diarized_json" {
            form = form.text("chunking_strategy", "auto")
        }
        self.send(
            self.client
                .post(format!(
                    "{}/audio/transcriptions",
                    self.config.url.trim_end_matches('/')
                ))
                .multipart(form),
        )
        .await
    }
    async fn complete(&self, text: &str) -> Result<String> {
        let anthropic = self.config.protocol == "anthropic";
        let mut payload =
            json!({"model":self.config.model,"messages":[{"role":"user","content":text}]});
        if anthropic {
            payload["max_tokens"] = 4096.into();
        }
        let path = if anthropic {
            "v1/messages"
        } else {
            "chat/completions"
        };
        let v = self
            .send(
                self.client
                    .post(format!("{}/{path}", self.config.url.trim_end_matches('/')))
                    .json(&payload),
            )
            .await?;
        let reply = if anthropic {
            v["content"]
                .as_array()
                .and_then(|items| items.iter().find_map(|i| i["text"].as_str()))
        } else {
            v.pointer("/choices/0/message/content")
                .and_then(Value::as_str)
        };
        reply
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .ok_or("No text returned by the model.".into())
    }
}
#[tauri::command]
pub async fn test_config(
    db: State<'_, Store>,
    kind: String,
    mut config: Config,
    key: Option<String>,
) -> Result<()> {
    profiles::prepare(&mut db.settings()?, &kind, &mut config)?;
    let api = Api::new(&kind, config, key)?;
    if kind == "speech" {
        let v = api
            .transcribe(include_bytes!("../check.wav").to_vec())
            .await?;
        if !v["text"].is_string() && !v["segments"].is_array() {
            return Err("Expected a transcript response".into());
        }
    } else {
        api.complete("Reply with OK.").await?;
    }
    Ok(())
}
fn append(out: &mut Transcript, v: &Value, offset: f64, chunk: usize, total: usize) -> Result<()> {
    if !v["text"].is_string() && !v["segments"].is_array() {
        return Err("Missing transcript in speech API response.".into());
    }
    if out.language.is_none() {
        out.language = v["language"].as_str().map(String::from)
    }
    let mut timed = vec![];
    for item in v["segments"].as_array().into_iter().flatten() {
        if let (Some(start), Some(end), Some(text)) = (
            item["start"].as_f64(),
            item["end"].as_f64(),
            item["text"].as_str(),
        ) {
            if start < 0. || end <= start || text.trim().is_empty() {
                continue;
            }
            let speaker = item["speaker"].as_str().map(|s| {
                if total > 1 {
                    format!("{} · {}", chunk + 1, s)
                } else {
                    s.to_owned()
                }
            });
            timed.push(Segment {
                start: offset + start,
                end: offset + end,
                speaker,
                text: text.trim().into(),
            });
        }
    }
    let text = v["text"]
        .as_str()
        .filter(|t| !t.trim().is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| {
            timed
                .iter()
                .map(|s| s.text.as_str())
                .collect::<Vec<_>>()
                .join(" ")
        });
    if text.trim().is_empty() {
        return Ok(());
    }
    if out.text.is_empty() || !out.segments.is_empty() {
        if timed.is_empty() {
            out.segments.clear()
        } else {
            out.segments.extend(timed)
        }
    }
    if !out.text.is_empty() {
        out.text.push('\n')
    }
    out.text.push_str(text.trim());
    Ok(())
}
fn prompt(kind: &str, p: &Settings, transcript: &str) -> Result<String> {
    let template = match kind {
        "meeting_summary" => include_str!("../prompts/meeting_summary.md"),
        "follow_up_email" => include_str!("../prompts/follow_up_email.md"),
        "action_items" => include_str!("../prompts/action_items.md"),
        "key_decisions" => include_str!("../prompts/key_decisions.md"),
        _ => return Err("Unknown note template".into()),
    };
    let language = if p.output == "zh" {
        "Chinese"
    } else {
        "English"
    };
    let style = if kind == "meeting_summary" {
        format!(
            "Summary style: {}, {}. User: {}.",
            p.style, p.format, p.name
        )
    } else {
        String::new()
    };
    Ok(format!(
        "Write in {language}. {style}\n{}",
        template.replace("{{TRANSCRIPT}}", transcript)
    ))
}
fn parse_note(value: &str, model: &str) -> Result<Note> {
    let mut body = value.trim();
    let title = body
        .lines()
        .next()
        .and_then(|l| l.strip_prefix("TITLE:"))
        .map(|s| s.trim().to_string());
    if title.is_some() {
        body = body.split_once('\n').map(|x| x.1.trim()).unwrap_or("")
    }
    if body.is_empty() {
        return Err("The model returned no note body.".into());
    }
    let title = title.filter(|s| !s.is_empty()).unwrap_or_else(|| {
        body.lines()
            .next()
            .unwrap_or("")
            .trim_start_matches('#')
            .trim()
            .trim_start_matches("Subject: ")
            .into()
    });
    Ok(Note {
        id: uid(),
        title: title.chars().take(120).collect(),
        body: body.into(),
        model: model.into(),
    })
}
enum Output {
    Text(Transcript),
    Generated(Note),
}
// Reserve the last percent for committing the result. Only new speaker analysis
// occupies the first third of a combined job. Cached turns start at zero.
fn transcription_progress(done: usize, total: usize, analyzed: bool) -> u32 {
    let base = if analyzed { 33 } else { 0 };
    (base + done * (100 - base) / total.max(1)).min(99) as u32
}

fn report_parts(
    app: &AppHandle,
    id: &str,
    done: usize,
    total: usize,
    turns: bool,
    analyzed: bool,
) -> Result<()> {
    let percent = transcription_progress(done, total, analyzed);
    // Avoid rewriting a large recording for every short turn in a long meeting.
    if done > 0 && done < total && percent == transcription_progress(done - 1, total, analyzed) {
        return Ok(());
    }
    app.state::<Store>().change(id, |r| {
        let job = r.job.as_mut().ok_or("Missing job")?;
        job.stage = if turns { "turns" } else { "chunks" }.into();
        job.parts = Some((done, total));
        job.progress = percent;
        Ok(())
    })?;
    let _ = app.emit("job-update", id);
    Ok(())
}

async fn run(
    app: &AppHandle,
    r: &Recording,
    p: &Settings,
    api: Option<&Api>,
    kind: &str,
    token: CancellationToken,
) -> Result<Output> {
    let local_only = kind == "speakers";
    let db = app.state::<Store>();
    let path = db.path(&r.audio);
    if local_only || (kind == "speech" && p.diarization) {
        let reuse =
            !local_only && r.transcript.text.is_empty() && !r.transcript.segments.is_empty();
        let mut turns = if reuse {
            r.transcript.segments.clone()
        } else {
            let handle = app.clone();
            let key = r.id.clone();
            let cancel = token.clone();
            crate::speakers::analyze(app, path.clone(), p, token, move |percent| {
                if cancel.is_cancelled() {
                    return;
                }
                let db = handle.state::<Store>();
                let _ = db.change(&key, |rec| {
                    if let Some(j) = &mut rec.job {
                        if !cancel.is_cancelled() && j.status == "running" {
                            j.progress = if local_only {
                                percent.min(99)
                            } else {
                                percent.min(100) / 3
                            };
                        }
                    }
                    Ok(())
                });
                let _ = handle.emit("job-update", &key);
            })
            .await?
        };
        if local_only {
            return Ok(Output::Text(Transcript {
                segments: turns,
                ..Default::default()
            }));
        }
        let api = api.ok_or("Missing speech API")?;
        let count = turns.len();
        report_parts(app, &r.id, 0, count, true, !reuse)?;
        let mut reader = hound::WavReader::open(path).map_err(err)?;
        let mut language = None;
        for (index, turn) in turns.iter_mut().enumerate() {
            let bytes = crate::speakers::clip(&mut reader, turn)?;
            let response = api
                .transcribe(bytes)
                .await
                .map_err(|e| format!("Turn {}/{} · {}", index + 1, count, e))?;
            let mut fragment = Transcript::default();
            append(&mut fragment, &response, 0., 0, 1)?;
            turn.text = fragment.text;
            if language.is_none() {
                language = fragment.language
            }
            report_parts(app, &r.id, index + 1, count, true, !reuse)?;
        }
        turns.retain(|s| !s.text.trim().is_empty());
        if turns.is_empty() {
            return Err("No speech detected.".into());
        }
        let mut result = Transcript {
            text: String::new(),
            segments: turns,
            language,
        };
        result.text = result.plain();
        return Ok(Output::Text(result));
    }
    let api = api.ok_or("Missing API configuration.")?;
    if kind != "speech" {
        let reply = api
            .complete(&prompt(kind, p, &r.transcript.plain())?)
            .await?;
        return Ok(Output::Generated(parse_note(&reply, &api.config.model)?));
    }
    let mut result = Transcript::default();
    let total = (r.audio.duration / 720.).ceil() as usize;
    report_parts(app, &r.id, 0, total, false, false)?;
    let dir = tempfile::tempdir().map_err(err)?;
    for index in 0..total {
        let offset = index as f64 * 720.;
        let bytes = chunk(&path, dir.path(), total, offset).await?;
        let v = api.transcribe(bytes).await?;
        append(&mut result, &v, offset, index, total)?;
        report_parts(app, &r.id, index + 1, total, false, false)?;
    }
    if result.text.is_empty() {
        return Err("No speech detected.".into());
    }
    Ok(Output::Text(result))
}
async fn chunk(path: &Path, dir: &Path, total: usize, offset: f64) -> Result<Vec<u8>> {
    if total == 1 {
        return tokio::fs::read(path).await.map_err(err);
    }
    let part = dir.join("part.wav");
    media::ffmpeg(
        &[path],
        &["-ss", &offset.to_string(), "-t", "720", "-c:a", "pcm_s16le"],
        &part,
    )
    .await?;
    tokio::fs::read(part).await.map_err(err)
}
#[tauri::command]
pub async fn process(
    app: AppHandle,
    db: State<'_, Store>,
    id: String,
    kind: String,
    profile: Option<Config>,
) -> Result<()> {
    let p = db.settings()?;
    let speech = kind == "speech";
    let local_only = kind == "speakers";
    let api = if local_only {
        None
    } else {
        let config = if speech { &p.speech } else { &p.llm };
        let active = config
            .first()
            .ok_or("Set up a connection in Settings first.")?;
        if profile.as_ref() != Some(active) {
            return Err("Active profile changed. Review the destination and try again.".into());
        }
        Some(Api::new(
            if speech { "speech" } else { "llm" },
            active.clone(),
            None,
        )?)
    };
    db.change(&id, |r| {
        r.idle()?;
        if local_only && !r.transcript.text.is_empty() {
            return Err("Transcribe again to replace an existing transcript.".into());
        }
        if !local_only && !speech && r.transcript.text.is_empty() {
            return Err("Transcribe first.".into());
        }
        r.job = Some(Job {
            kind: kind.clone(),
            status: "running".into(),
            progress: 0,
            started: now(),
            stage: if local_only
                || (speech
                    && p.diarization
                    && (!r.transcript.text.is_empty() || r.transcript.segments.is_empty()))
            {
                "speakers"
            } else if speech {
                "prepare"
            } else {
                "note"
            }
            .into(),
            parts: None,
            error: None,
            model: api
                .as_ref()
                .map(|a| a.config.model.clone())
                .unwrap_or_else(|| "local".into()),
        });
        Ok(())
    })?;
    let r = db.get(&id)?;
    let token = CancellationToken::new();
    db.tasks.lock().unwrap().insert(id.clone(), token.clone());
    tauri::async_runtime::spawn(async move {
        let result = tokio::select! {biased; _=token.cancelled()=>Err("Cancelled".to_string()),output=run(&app,&r,&p,api.as_ref(),&kind,token.clone())=>output};
        let db = app.state::<Store>();
        db.tasks.lock().unwrap().remove(&id);
        let saved = db.change(&id, |record| {
            let job = record.job.as_mut().ok_or("Missing job")?;
            job.status = "completed".into();
            if result.is_ok() {
                job.progress = 100;
            }
            match result {
                Ok(Output::Text(text)) => record.transcript = text,
                Ok(Output::Generated(note)) => record.notes.insert(0, note),
                Err(e) => {
                    job.status = if token.is_cancelled() {
                        "cancelled"
                    } else {
                        "failed"
                    }
                    .into();
                    job.error = Some(e)
                }
            }
            Ok(())
        });
        if let Err(e) = saved {
            let _ = app.emit("job-error", e);
        }
        let _ = app.emit("job-update", id);
    });
    Ok(())
}
#[tauri::command]
pub fn cancel(db: State<Store>, id: String) {
    if let Some(token) = db.tasks.lock().unwrap().get(&id) {
        token.cancel()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn progress_reserves_completion_and_skips_cached_work() {
        assert_eq!(transcription_progress(0, 10, true), 33);
        assert_eq!(transcription_progress(0, 10, false), 0);
        assert_eq!(transcription_progress(5, 10, false), 50);
        for analyzed in [true, false] {
            for total in [1, 10, 300] {
                let mut previous = 0;
                for done in 0..=total {
                    let value = transcription_progress(done, total, analyzed);
                    assert!(value >= previous && value < 100);
                    previous = value;
                }
                assert_eq!(previous, 99);
            }
        }
    }
    #[test]
    fn responses() {
        let mut out = Transcript::default();
        let chunk = json!({"segments":[{"speaker":"A","start":0.5,"end":2,"text":"Hello"}]});
        for i in 0..2 {
            append(&mut out, &chunk, 720. * i as f64, i, 2).unwrap();
        }
        assert_eq!(out.segments[1].start, 720.5);
        assert_ne!(out.segments[0].speaker, out.segments[1].speaker);
        append(&mut out, &json!({"text":"World"}), 1440., 2, 3).unwrap();
        assert_eq!(out.plain(), "Hello\nHello\nWorld");
        assert!(out.segments.is_empty());
        assert_eq!(
            parse_note("TITLE: Finch\n# Notes", "example")
                .unwrap()
                .title,
            "Finch"
        );
    }
}

#[cfg(test)]
mod workflow {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Read, Write},
        net::TcpListener,
    };

    // Exercise real multipart and chat requests without using a personal recording or key.
    #[tokio::test]
    async fn audio_to_saved_note() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/v1", server.local_addr().unwrap());
        let provider = std::thread::spawn(move || {
            for speech in [true, false] {
                let (mut socket, _) = server.accept().unwrap();
                let mut reader = BufReader::new(&socket);
                let mut headers = String::new();
                while !headers.ends_with("\r\n\r\n") {
                    assert!(reader.read_line(&mut headers).unwrap() > 0);
                }
                let len = headers
                    .lines()
                    .find_map(|l| {
                        l.to_ascii_lowercase()
                            .strip_prefix("content-length: ")?
                            .parse::<usize>()
                            .ok()
                    })
                    .unwrap();
                let mut bytes = vec![0; len];
                reader.read_exact(&mut bytes).unwrap();
                let payload = String::from_utf8_lossy(&bytes);
                let response = if speech {
                    assert!(headers.starts_with("POST /v1/audio/transcriptions "));
                    assert!(payload.contains("RIFF"));
                    json!({"text":"Project review","segments":[{"speaker":"A","start":0,"end":0.5,"text":"Project review"}]})
                } else {
                    assert!(headers.starts_with("POST /v1/chat/completions "));
                    assert!(payload.contains("A: Project review"));
                    json!({"choices":[{"message":{"content":"TITLE: Planning\n# Project review"}}]})
                }.to_string();
                write!(
                    socket,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    response.len(),
                    response
                )
                .unwrap();
            }
        });
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().to_owned()).unwrap();
        let config = Config {
            protocol: "openai".into(),
            url,
            model: "test".into(),
            ..Default::default()
        };
        let stt = Api::new("speech", config.clone(), None).unwrap();
        let llm = Api::new("llm", config, None).unwrap();
        let file = db.root.join("audio/test.wav");
        std::fs::write(&file, include_bytes!("../check.wav")).unwrap();
        let audio = media::inspect(file.clone()).unwrap();
        let mut transcript = Transcript::default();
        let response = stt
            .transcribe(chunk(&file, dir.path(), 1, 0.).await.unwrap())
            .await
            .unwrap();
        append(&mut transcript, &response, 0., 0, 1).unwrap();
        let request = prompt(
            "meeting_summary",
            &db.settings().unwrap(),
            &transcript.plain(),
        )
        .unwrap();
        let note = parse_note(&llm.complete(&request).await.unwrap(), "test").unwrap();
        db.insert(&Recording {
            id: "r".into(),
            title: "Demo".into(),
            created: now(),
            audio,
            transcript,
            notes: vec![note],
            job: None,
        })
        .unwrap();
        assert_eq!(db.get("r").unwrap().notes[0].title, "Planning");
        provider.join().unwrap();
    }
}
