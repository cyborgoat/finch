//! Speech upload preparation. No file writes, resampling or timing changes.
use crate::store::Segment;

fn rms(sum: u64, count: usize) -> f64 {
    (sum as f64 / count as f64).sqrt()
}

// A single gain per upload avoids pumping between syllables. Require contrast
// with the estimated noise floor, and keep 1 dB headroom even on transients.
pub fn lift(pcm: &mut [u8], rate: u32) {
    let width = (rate as usize / 50).max(1) * 2;
    let mut levels = Vec::with_capacity(pcm.len() / width);
    let mut peak = 0;
    for frame in pcm.chunks_exact(width) {
        let mut sum = 0;
        for b in frame.chunks_exact(2) {
            let v = i16::from_le_bytes([b[0], b[1]]).unsigned_abs() as u64;
            peak = peak.max(v);
            sum += v * v;
        }
        levels.push(rms(sum, width / 2));
    }
    if levels.len() < 10 {
        return;
    }
    levels.sort_unstable_by(f64::total_cmp);
    let floor = levels[levels.len() / 10];
    let speech = levels[levels.len() * 9 / 10];
    if speech < 100. || speech < floor * 2.5 {
        return;
    }
    let gain = (3300. / speech).min(29200. / peak as f64).min(3.98);
    if gain <= 1.05 {
        return;
    }
    for b in pcm.chunks_exact_mut(2) {
        let v = i16::from_le_bytes([b[0], b[1]]) as f64;
        b.copy_from_slice(&((v * gain).round() as i16).to_le_bytes());
    }
}

// Twenty millisecond frames in the final two seconds. A sustained pause
// beats a single low-energy frame. Prefer the later of equally good pauses.
pub fn cut(samples: &[i16], rate: u32) -> (u32, bool) {
    let width = (rate as usize / 50).max(1);
    let levels: Vec<_> = samples
        .chunks_exact(width)
        .map(|frame| {
            rms(
                frame.iter().map(|&v| (v as i64 * v as i64) as u64).sum(),
                width,
            )
        })
        .collect();
    let mut sorted = levels.clone();
    sorted.sort_unstable_by(f64::total_cmp);
    let floor = sorted[sorted.len() / 10];
    let speech = sorted[sorted.len() * 9 / 10];
    let threshold = (floor * 1.8).min(speech * 0.35).clamp(65., 750.);
    let mut run = 0;
    let mut longest = 0;
    let mut at = 0;
    for (i, &value) in levels.iter().enumerate() {
        if value <= threshold {
            run += 1;
            if run >= longest {
                longest = run;
                at = i + 1 - run / 2;
            }
        } else {
            run = 0
        }
    }
    if longest >= 6 {
        return ((at * width) as u32, false);
    }
    let mut best = f64::INFINITY;
    for (i, block) in levels.windows(5).enumerate() {
        let energy = block.iter().sum::<f64>();
        if energy <= best {
            best = energy;
            at = i + 2
        }
    }
    ((at * width + width / 2) as u32, true)
}

// Compare only words in the half second that both uploads cover. Consume
// matches once, so a second utterance of the same word survives.
pub fn reconcile(previous: &[Segment], words: &mut Vec<Segment>, boundary: f64) {
    let key = |s: &str| {
        s.trim_matches(|c: char| !c.is_alphanumeric())
            .to_lowercase()
    };
    let mut tail = &previous[previous.partition_point(|w| w.end <= boundary - 0.5)..];
    words.retain(|word| {
        if word.start >= boundary || word.approximate {
            return true;
        }
        let name = key(&word.text);
        if name.is_empty() {
            return true;
        }
        if let Some(i) = tail.iter().position(|prev| {
            let overlap = prev.end.min(word.end) - prev.start.max(word.start);
            let shorter = (prev.end - prev.start).min(word.end - word.start);
            !prev.approximate
                && prev.speaker == word.speaker
                && prev.speaker_id == word.speaker_id
                && overlap > 0.
                && overlap >= shorter * 0.6
                && key(&prev.text) == name
        }) {
            tail = &tail[i + 1..];
            return false;
        }
        true
    });
}

// Preserve the original word times, including words missing from the left
// upload. The provider may trim spaces at the start and end of each upload.
pub fn restore_preroll(left: &mut Vec<Segment>, right: &mut Vec<Segment>, boundary: f64) -> bool {
    reconcile(left, right, boundary);
    let n = right.partition_point(|w| w.start < boundary);
    if n == 0 {
        return false;
    }
    // Partition on start, not end. A previous insertion may overlap a word.
    for word in right.drain(..n) {
        let at = left.partition_point(|w| w.start <= word.start);
        left.insert(at, word);
        for i in [at, at + 1] {
            if i == 0 || i == left.len() {
                continue;
            }
            if left[i - 1].text.ends_with(|c: char| {
                c.is_ascii_alphanumeric() || matches!(c, ',' | '.' | '!' | '?')
            }) && left[i]
                .text
                .starts_with(|c: char| c.is_ascii_alphanumeric())
            {
                left[i - 1].text.push(' ');
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lift_is_bounded_and_skips_flat_noise() {
        let mut pcm: Vec<_> = (0..16000)
            .flat_map(|i| if i < 8000 { 0i16 } else { 500i16 }.to_le_bytes())
            .collect();
        lift(&mut pcm, 16000);
        assert_eq!(pcm.len(), 32000);
        assert_eq!(&pcm[..16000], &vec![0u8; 16000]);
        assert_eq!(
            i16::from_le_bytes(pcm[16000..16002].try_into().unwrap()),
            1990
        );
        let mut noise = 400i16.to_le_bytes().repeat(16000);
        lift(&mut noise, 16000);
        assert_eq!(noise, 400i16.to_le_bytes().repeat(16000));
        pcm[20000..20002].copy_from_slice(&i16::MIN.to_le_bytes());
        let original = pcm.clone();
        lift(&mut pcm, 16000);
        assert_eq!(pcm, original);
    }
    #[test]
    fn prefers_pause_and_marks_unavoidable_speech() {
        let mut pcm = vec![1500; 32000];
        assert!(cut(&pcm, 16000).1);
        pcm[3200..7200].fill(110);
        pcm[26000..27600].fill(0);
        let (at, active) = cut(&pcm, 16000);
        assert!(!active && (3200..7200).contains(&at));
    }
    #[test]
    fn overlap_requires_complete_monotonic_word_timing() {
        let span = Segment {
            start: 29.5,
            end: 59.5,
            ..Default::default()
        };
        let mut v = serde_json::json!({"words":[{"word":"Hello","start":0.1,"end":0.4},{"word":"world","start":0.45,"end":0.65}]});
        let track =
            |v: &serde_json::Value| crate::alignment::verified_words(v, "Hello world!", &span, 2);
        assert_eq!(track(&v).unwrap()[0].start, 29.6);
        v["words"][1]["start"] = serde_json::json!(0.3);
        assert!(track(&v).is_none());
        v["words"].as_array_mut().unwrap().pop();
        assert!(track(&v).is_none());
    }
    #[test]
    fn crossed_words_are_kept_once() {
        let word = |text: &str, start, end| Segment {
            text: text.into(),
            start,
            end,
            ..Default::default()
        };
        let prev = [word("Hi!", 29.7, 30.)];
        let mut words = vec![
            word("earlier", 29.5, 29.7),
            word("Hi ", 29.74, 30.1),
            word("Hi", 30.1, 30.5),
        ];
        reconcile(&prev, &mut words, 30.);
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].text, "earlier");
        assert_eq!(words[1].start, 30.1);
        let mut words = vec![word("新词", 29.95, 30.2)];
        reconcile(&prev, &mut words, 30.);
        assert_eq!(words[0].start, 29.95);
        let mut repeated = vec![word("Hi", 29.71, 29.85), word("Hi", 29.86, 29.98)];
        reconcile(&prev, &mut repeated, 30.);
        assert_eq!(repeated.len(), 1);
        assert_eq!(repeated[0].start, 29.86);
        let mut left = vec![word("We", 29.51, 29.61), word("ships", 29.77, 29.92)];
        let mut right = vec![
            word("build", 29.63, 29.76),
            word("ships", 29.77, 29.92),
            word("today", 30.1, 30.4),
        ];
        assert!(restore_preroll(&mut left, &mut right, 30.));
        assert_eq!(
            left.iter().map(|s| s.text.as_str()).collect::<String>(),
            "We build ships"
        );
        assert_eq!(left[1].start, 29.63);
        assert_eq!(right[0].text, "today");
    }
}
