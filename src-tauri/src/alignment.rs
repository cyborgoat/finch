//! Keep the provider text authoritative. Timing only chooses slice boundaries.
use crate::store::*;
use serde_json::Value;
use unicode_segmentation::UnicodeSegmentation;

// Some Ollama Qwen builds return the model's language markers verbatim,
// including one marker per internally split clip.
pub fn clean_qwen(response: &mut Value) {
    fn clean(item: &mut Value) -> Option<String> {
        let raw = item["text"].as_str()?.trim();
        let (prefix, _) = raw.split_once("<asr_text>")?;
        let language = prefix.strip_prefix("language ")?.trim().to_owned();
        let mut text = String::new();
        let mut parts = raw.split("<asr_text>").peekable();
        while let Some(part) = parts.next() {
            if parts.peek().is_none() {
                text.push_str(part);
                break;
            }
            match part.rsplit_once("language ") {
                Some((spoken, lang))
                    if lang.len() <= 48
                        && lang
                            .chars()
                            .all(|c| c.is_alphabetic() || c == '-' || c == ' ') =>
                {
                    text.push_str(spoken)
                }
                _ => text.push_str(part),
            }
        }
        item["text"] = Value::String(text.trim().into());
        Some(language)
    }
    let mut language = clean(response);
    if let Some(items) = response.get_mut("segments").and_then(Value::as_array_mut) {
        for item in items {
            let hint = clean(item);
            language = language.or(hint);
        }
    }
    if let Some(lang) = language {
        if response["language"].as_str().is_none_or(str::is_empty) {
            response["language"] = lang.into();
        }
    }
}

fn timed(
    text: &str,
    items: &[Value],
    span: &Segment,
    part: usize,
    field: &str,
) -> Option<Vec<Segment>> {
    let mut out: Vec<Segment> = Vec::new();
    let mut cursor = 0;
    for item in items {
        let token = item[field].as_str()?.trim();
        if token.is_empty() {
            continue;
        }
        let start = span.start + item["start"].as_f64()?;
        let end = (span.start + item["end"].as_f64()?).min(span.end);
        if start < span.start || end <= start || out.last().is_some_and(|s| s.start > start) {
            return None;
        }
        let index = cursor + text[cursor..].find(token)?;
        if text[cursor..index].chars().any(char::is_alphanumeric) {
            return None;
        }
        // Retain whitespace and punctuation omitted by the timing track.
        if let Some(last) = out.last_mut() {
            last.text.push_str(&text[cursor..index]);
        }
        let speaker = match &item["speaker"] {
            Value::String(name) if !name.trim().is_empty() => Some(name.trim().to_owned()),
            Value::Number(id) => Some(id.to_string()),
            _ => None,
        };
        let speaker_id = speaker
            .as_ref()
            .map(|name| format!("provider:{part}:{name}"));
        cursor = index + token.len();
        out.push(Segment {
            start,
            end,
            speaker,
            speaker_id,
            text: text[if out.is_empty() { 0 } else { index }..cursor].into(),
            ..Default::default()
        });
    }
    if text[cursor..].chars().any(char::is_alphanumeric) {
        return None;
    }
    out.last_mut()?.text.push_str(&text[cursor..]);
    Some(out)
}

// Overlap needs full, monotonic word coverage, never inferred segment times.
pub fn verified_words(v: &Value, text: &str, span: &Segment, part: usize) -> Option<Vec<Segment>> {
    let items = v["words"].as_array()?;
    if items.iter().any(|w| {
        w["end"]
            .as_f64()
            .is_none_or(|end| end > span.end - span.start + 0.02)
    }) {
        return None;
    }
    let words = timed(text, items, span, part, "word")?;
    words
        .windows(2)
        .all(|w| w[0].end <= w[1].start)
        .then_some(words)
}

pub fn parse(v: &Value, span: &Segment, part: usize, local: bool) -> Result<Transcript> {
    let segments = v["segments"].as_array();
    let words = v["words"].as_array();
    if !v["text"].is_string() && segments.is_none() && words.is_none() {
        return Err("Missing transcript in speech API response.".into());
    }
    let mut text = v["text"].as_str().unwrap_or_default().trim().to_string();
    if text.is_empty() {
        if let Some(items) = segments {
            text = items
                .iter()
                .filter_map(|it| it["text"].as_str())
                .collect::<Vec<_>>()
                .join(" ");
        }
        if text.trim().is_empty() {
            if let Some(items) = words {
                text = items
                    .iter()
                    .filter_map(|it| it["word"].as_str())
                    .collect::<Vec<_>>()
                    .join(" ");
            }
        }
    }
    if text.trim().is_empty() {
        return Ok(Transcript::default());
    }
    let timed_words = if local || segments.is_none() {
        words.and_then(|w| timed(&text, w, span, part, "word"))
    } else {
        None
    };
    let pieces = timed_words
        .or_else(|| segments.and_then(|s| timed(&text, s, span, part, "text")))
        .unwrap_or_else(|| {
            vec![Segment {
                start: span.start,
                end: span.end,
                text: text.clone(),
                approximate: true,
                ..Default::default()
            }]
        });
    Ok(Transcript {
        text,
        segments: pieces,
        correction: None,
        originals: Default::default(),
        language: v["language"].as_str().map(str::to_owned),
    })
}

// A boundary inside an English word or a grapheme cluster is never admissible.
fn boundaries(text: &str) -> Vec<(usize, usize, f64)> {
    let mut cuts = vec![];
    let mut glyphs = text.grapheme_indices(true).peekable();
    let mut count = 0;
    while let Some((_, glyph)) = glyphs.next() {
        count += 1;
        let Some(&(index, next)) = glyphs.peek() else {
            break;
        };
        let c = glyph.chars().next().unwrap();
        let penalty = if ".!?。！？；;".contains(c) {
            0.
        } else if ",，、:：".contains(c) {
            0.04
        } else if c.is_whitespace() {
            0.1
        } else if is_cjk(c) || is_cjk(next.chars().next().unwrap()) {
            0.13
        } else {
            continue;
        };
        cuts.push((index, count, penalty));
    }
    cuts
}
fn is_cjk(c: char) -> bool {
    matches!(c,'\u{3040}'..='\u{30ff}'|'\u{3400}'..='\u{9fff}'|'\u{ac00}'..='\u{d7af}')
}

fn push(out: &mut Vec<Segment>, mut s: Segment) {
    if let Some(last) = out.last_mut() {
        if last.speaker == s.speaker
            && last.speaker_id == s.speaker_id
            && s.start - last.end < 1.2
            && s.end - last.start <= 30.
        {
            last.end = last.end.max(s.end);
            last.approximate |= s.approximate;
            last.text.push_str(&s.text);
            return;
        }
    }
    if s.text.is_empty() {
        return;
    }
    s.end = s.end.max(s.start);
    out.push(s);
}

pub fn align(parts: &[Segment], turns: Option<&[Segment]>) -> Vec<Segment> {
    let mut out = Vec::new();
    for s in parts {
        let Some(turns) = turns else {
            push(&mut out, s.clone());
            continue;
        };
        let from = turns.partition_point(|t| t.end <= s.start);
        let active: Vec<_> = turns[from..]
            .iter()
            .take_while(|t| t.start < s.end)
            .map(|t| (t, t.end.min(s.end) - t.start.max(s.start)))
            .collect();
        let dominant = active
            .iter()
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(t, _)| *t);
        let mixed = active.iter().any(|(t, _)| {
            Some((&t.speaker, &t.speaker_id)) != dominant.map(|d| (&d.speaker, &d.speaker_id))
        });
        let cuts = if mixed { boundaries(&s.text) } else { vec![] };
        if cuts.is_empty() {
            push(
                &mut out,
                Segment {
                    speaker: dominant.and_then(|t| t.speaker.clone()),
                    speaker_id: dominant.and_then(|t| t.speaker_id.clone()),
                    approximate: s.approximate || mixed,
                    ..s.clone()
                },
            );
            continue;
        }
        let duration: f64 = active.iter().map(|(_, d)| d).sum();
        let n = s.text.graphemes(true).count() as f64;
        let mut elapsed = 0.;
        let mut cursor = 0;
        for (i, (t, d)) in active.iter().enumerate() {
            let left = elapsed / duration;
            elapsed += d;
            let right = elapsed / duration;
            let end = if i + 1 == active.len() {
                s.text.len()
            } else {
                // Nearest plausible pause to the cumulative fraction of voiced time.
                cuts.iter()
                    .filter(|(idx, _, _)| *idx >= cursor)
                    .map(|&(idx, k, p)| (idx, (k as f64 / n - right).abs() + p))
                    .chain([
                        (cursor, (right - left) + 0.14),
                        (s.text.len(), 1. - right + 0.14),
                    ])
                    .min_by(|a, b| a.1.total_cmp(&b.1))
                    .unwrap()
                    .0
            };
            if end > cursor {
                push(
                    &mut out,
                    Segment {
                        start: t.start.max(s.start),
                        end: t.end.min(s.end),
                        speaker: t.speaker.clone(),
                        speaker_id: t.speaker_id.clone(),
                        text: s.text[cursor..end].into(),
                        approximate: true,
                    },
                );
                cursor = end;
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn turns() -> Vec<Segment> {
        ["A", "B"]
            .iter()
            .enumerate()
            .map(|(i, s)| Segment {
                start: i as f64 * 5.,
                end: (i + 1) as f64 * 5.,
                speaker: Some(s.to_string()),
                ..Default::default()
            })
            .collect()
    }
    #[test]
    fn clean_model_output() {
        let mut invalid = json!("unexpected response");
        clean_qwen(&mut invalid);
        assert!(parse(&invalid, &Segment::default(), 0, false).is_err());
        let mut raw = json!({"text":"language Chinese<asr_text>早上好。 language English<asr_text>Our language English"});
        clean_qwen(&mut raw);
        assert_eq!(raw["text"], "早上好。 Our language English");
        assert_eq!(raw["language"], "Chinese");
    }
    #[test]
    fn estimated_splits_keep_original_text() {
        for text in [
            "Good morning. Thanks again!",
            "早上好，今天见！",
            "JustOneWord",
            "今天见👩‍💻。 See you!",
        ] {
            let s = Segment {
                start: 0.,
                end: 10.,
                text: text.into(),
                ..Default::default()
            };
            let parts = align(&[s], Some(&turns()));
            assert_eq!(
                parts.iter().map(|s| s.text.as_str()).collect::<String>(),
                text
            );
            assert!(parts.iter().all(|s| s.approximate));
            assert_eq!(parts.len(), if text == "JustOneWord" { 1 } else { 2 });
        }
    }
    #[test]
    fn words_win_and_incomplete_timing_never_drops_text() {
        let span = Segment {
            start: 0.,
            end: 10.,
            ..Default::default()
        };
        let mut v = json!({"text":"Yes! No.","words":[{"start":1,"end":2,"word":"Yes"},{"start":7,"end":8,"word":"No"}],"segments":[{"text":"Yes! No.","start":0,"end":10}]});
        let f = parse(&v, &span, 0, true).unwrap();
        let output = align(&f.segments, Some(&turns()));
        assert_eq!(output.len(), 2);
        assert_eq!(output[1].speaker.as_deref(), Some("B"));
        assert!(!output[0].approximate);
        assert_eq!(output[0].text, "Yes! ");
        v["text"] = "Yes! More words. No.".into();
        let fallback = parse(&v, &span, 0, true).unwrap();
        assert_eq!(fallback.segments[0].text, "Yes! More words. No.");
    }
}
