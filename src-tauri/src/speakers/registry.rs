use super::*;

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub struct Voice {
    pub id: String,
    pub name: String,
    pub personal: bool,
    pub enabled: bool,
    pub model: String,
}

impl Voice {
    pub fn label(&self, p: &Settings) -> String {
        if !self.personal {
            return self.name.clone();
        }
        if !p.name.trim().is_empty() {
            p.name.trim().into()
        } else if p.language == "zh" {
            "我".into()
        } else {
            "Me".into()
        }
    }

    fn entry(&self, db: &Store) -> Result<keyring::Entry> {
        use sha2::{Digest, Sha256};
        let scope = Sha256::digest(
            db.root
                .canonicalize()
                .map_err(err)?
                .as_os_str()
                .as_encoded_bytes(),
        );
        let scope = scope
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        keyring::Entry::new("com.cyborgoat.finch", &format!("voice-{scope}-{}", self.id))
            .map_err(err)
    }
}

fn read_secret(entry: &keyring::Entry) -> Result<Option<Vec<u8>>> {
    match entry.get_secret() {
        Ok(data) => Ok(Some(data)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(err(e)),
    }
}
fn erase(entry: &keyring::Entry) -> Result<()> {
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(err(e)),
    }
}

pub(crate) fn references(db: &Store, p: &Settings) -> Result<Vec<(String, Vec<f32>)>> {
    let m = bundle();
    let mut out = vec![];
    for v in p
        .voices
        .iter()
        .filter(|v| v.enabled && v.model == m.embedding.sha256)
    {
        if let Some(vector) = read_secret(&v.entry(db)?)?.and_then(|b| profile(&b, &m.embedding)) {
            out.push((v.label(p), vector));
        }
    }
    Ok(out)
}

#[derive(Serialize)]
pub struct Status {
    version: String,
    segmentation: String,
    embedding: String,
    stale: Vec<String>,
}

#[tauri::command]
pub async fn voice_status(db: State<'_, Store>) -> Result<Status> {
    let m = bundle();
    let mut stale = vec![];
    for v in db.settings()?.voices {
        if v.model != m.embedding.sha256
            || read_secret(&v.entry(&db)?)?
                .and_then(|b| profile(&b, &m.embedding))
                .is_none()
        {
            stale.push(v.id)
        }
    }
    Ok(Status {
        version: m.version,
        segmentation: m.segmentation.name,
        embedding: m.embedding.name,
        stale,
    })
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Source {
    Microphone {
        file: String,
    },
    Recording {
        id: String,
        audio: String,
        start: f64,
        end: f64,
    },
}
#[derive(Deserialize)]
pub struct Enrollment {
    replace: Option<String>,
    personal: bool,
    name: String,
    consent: bool,
    source: Source,
}
pub(crate) fn validate(p: &Settings, v: &Voice, replace: Option<&str>) -> Result<()> {
    let label = v.label(p);
    if is_speaker_label(&label) {
        return Err(NAME_REQUIRED.into());
    }
    if label.is_empty() || label.chars().count() > 100 || label.chars().any(char::is_control) {
        return Err("Enter a speaker name of up to 100 characters.".into());
    }
    if p.voices
        .iter()
        .filter(|item| Some(item.id.as_str()) != replace)
        .any(|item| {
            (item.personal && v.personal) || item.label(p).to_lowercase() == label.to_lowercase()
        })
    {
        return Err("This person already has a voiceprint. Select Replace instead.".into());
    }
    Ok(())
}

fn extract(dir: &Path, m: &Bundle, samples: Vec<f32>) -> Result<Vec<u8>> {
    with_engines(|engines| {
        // Check raw detections before normal playback merges pauses and trims overlaps.
        let result = engines
            .diarizer(dir, m, 0.1)?
            .process_with_callback(&samples, |_, _| {})
            .ok_or("Speaker analysis failed.")?;
        let turns: Vec<_> = result
            .sort_by_start_time()
            .into_iter()
            .map(|s| Turn {
                start: s.start.max(0.) as f64,
                end: s.end as f64,
                id: s.speaker,
            })
            .collect();
        let sample = single_voice_sample(&turns, &samples, m.sample_rate)?;
        let vector = embed(engines.extractor(dir, m)?, m.sample_rate, &sample)
            .ok_or("Could not extract a voiceprint.")?;
        let mut data = m.embedding.sha256.as_bytes().to_vec();
        data.extend(vector.into_iter().flat_map(f32::to_le_bytes));
        Ok(data)
    })
}
fn single_voice_sample(turns: &[Turn], samples: &[f32], rate: i32) -> Result<Vec<f32>> {
    let short = "Select at least four seconds of clear speech.";
    let speaker = turns.first().ok_or(short)?.id;
    if turns.iter().any(|s| s.id != speaker) {
        return Err("More than one voice detected. Select a single speaker.".into());
    }
    let mut sample = vec![];
    let mut cursor = 0;
    for t in turns {
        let start = ((t.start * rate as f64) as usize).max(cursor);
        let end = ((t.end * rate as f64) as usize).min(samples.len());
        if start < end {
            sample.extend_from_slice(&samples[start..end]);
            cursor = end;
        }
    }
    if sample.len() < 4 * rate as usize {
        return Err(short.into());
    }
    Ok(sample)
}

fn range(start: f64, end: f64, duration: f64, rate: i32) -> Result<(u32, u32)> {
    if !(start >= 0. && end <= duration && (4.0..=30.0).contains(&(end - start))) {
        return Err("Select 4–30 seconds of audio.".into());
    }
    Ok((
        (start * rate as f64).round() as u32,
        (end * rate as f64).round() as u32,
    ))
}

#[tauri::command]
pub async fn enroll_voice(app: AppHandle, enrollment: Enrollment) -> Result<Settings> {
    tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<Store>();
        let Enrollment {
            replace,
            personal,
            name,
            consent,
            source,
        } = enrollment;
        let m = bundle();
        if !personal && !consent {
            if let Source::Microphone { file } = source {
                std::fs::remove_file(crate::media::stage(&db, &file)?).map_err(err)?;
            }
            return Err("Speaker consent required.".into());
        }
        let data = match source {
            Source::Microphone { file } => {
                let path = crate::media::stage(&db, &file)?;
                let samples = read_window(&path, m.sample_rate, 0, 30 * m.sample_rate as u32);
                std::fs::remove_file(path).map_err(err)?;
                extract(&root(&app)?, &m, samples?)?
            }
            Source::Recording {
                id,
                audio,
                start,
                end,
            } => {
                let r = db.get(&id)?;
                r.idle()?;
                let path = db.path(&r.audio);
                if path.to_string_lossy() != audio
                    || !path.symlink_metadata().map_err(err)?.is_file()
                {
                    return Err(corrections::STALE.into());
                }
                let (a, b) = range(start, end, r.audio.duration, m.sample_rate)?;
                let data = extract(&root(&app)?, &m, read_window(&path, m.sample_rate, a, b)?)?;
                if db.get(&id)?.audio.file != r.audio.file {
                    return Err(corrections::STALE.into());
                }
                data
            }
        };
        let voice = Voice {
            id: uid(),
            personal,
            name: if personal {
                String::new()
            } else {
                name.trim().into()
            },
            enabled: true,
            model: m.embedding.sha256,
        };
        let entry = voice.entry(&db)?;
        let mut retired = None;
        let mut stored = false;
        let saved = db.update_settings(|p| {
            validate(p, &voice, replace.as_deref())?;
            if let Some(id) = replace {
                let old = p
                    .voices
                    .iter_mut()
                    .find(|v| v.id == id && v.personal == personal)
                    .ok_or("Voiceprint unavailable.")?;
                retired = Some(old.entry(&db)?);
                *old = voice;
            } else {
                if p.voices.is_empty() {
                    p.match_voice = true;
                    p.diarization = true;
                }
                p.voices.push(voice);
            }
            entry.set_secret(&data).map_err(err)?;
            stored = true;
            Ok(())
        });
        if stored && saved.is_err() {
            erase(&entry)?;
        }
        let saved = saved?;
        if let Some(old) = retired {
            erase(&old)?;
        }
        Ok(saved)
    })
    .await
    .map_err(err)?
}

#[tauri::command]
pub async fn update_voice(
    db: State<'_, Store>,
    id: String,
    name: Option<String>,
    enabled: Option<bool>,
    remove: bool,
) -> Result<Settings> {
    db.update_settings(|p| {
        let i = p
            .voices
            .iter()
            .position(|v| v.id == id)
            .ok_or("Voiceprint unavailable.")?;
        if remove {
            erase(&p.voices[i].entry(&db)?)?;
            p.voices.remove(i);
            if p.voices.is_empty() {
                p.match_voice = false;
            }
        } else {
            if let Some(name) = name {
                if p.voices[i].personal {
                    p.name = name.trim().into()
                } else {
                    p.voices[i].name = name.trim().into()
                }
                validate(p, &p.voices[i], Some(&id))?;
            }
            if let Some(on) = enabled {
                p.voices[i].enabled = on
            }
        }
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_silence_overlapping_speakers_and_short_speech() {
        let samples = vec![1.; 100];
        let turn = |start, end, id| Turn { start, end, id };
        assert!(single_voice_sample(&[], &samples, 10).is_err());
        assert!(single_voice_sample(&[turn(0., 6., 1), turn(1., 2., 2)], &samples, 10).is_err());
        assert!(single_voice_sample(&[turn(0., 2., 1), turn(8., 9., 1)], &samples, 10).is_err());
        assert_eq!(
            single_voice_sample(&[turn(0., 2., 1), turn(8., 10., 1)], &samples, 10)
                .unwrap()
                .len(),
            40
        );
    }
    #[test]
    fn enrollment_is_bounded_and_names_are_unique() {
        assert_eq!(range(2., 6., 10., 16000).unwrap(), (32000, 96000));
        for (a, b) in [(-1., 5.), (0., 3.9), (1., 32.), (22., 31.), (f64::NAN, 9.)] {
            assert!(range(a, b, 30., 16000).is_err())
        }
        let mut p = Settings::default();
        let v = Voice {
            id: uid(),
            personal: false,
            name: "Ada".into(),
            enabled: true,
            model: String::new(),
        };
        p.voices.push(v.clone());
        assert!(validate(&p, &v, None).is_err());
        assert!(validate(&p, &v, Some(&v.id)).is_ok());
    }
}
