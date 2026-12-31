//! An immutable index of saved speech. Never index speaker labels, notes or the original edits.
use crate::store::*;
use pinyin::ToPinyin;
use rphonetic::DoubleMetaphone;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex},
};
use unicode_normalization::UnicodeNormalization;
use unicode_segmentation::UnicodeSegmentation;

#[derive(Clone, Debug, Serialize)]
pub struct Match {
    pub id: usize,
    pub start: usize,
    pub before: String,
    pub after: String,
    pub certain: bool,
    pub source: &'static str,
    #[serde(skip)]
    pub byte: usize,
}

#[derive(Default, Deserialize, Clone)]
#[serde(default, deny_unknown_fields)]
pub struct Query {
    pub preferred: String,
    pub before: String,
    pub spelling: bool,
    pub sound: bool,
    pub expanded: bool,
    #[serde(skip)]
    pub explicit: bool,
}
impl Query {
    pub fn target(term: &str) -> Self {
        Self {
            preferred: term.into(),
            spelling: true,
            sound: true,
            ..Self::default()
        }
    }
}

pub fn valid(term: &str) -> bool {
    !term.is_empty()
        && term.trim() == term
        && term.chars().count() <= 100
        && !term.chars().any(char::is_control)
        && !term.contains("[[")
        && !term.contains("\x60\x60\x60")
        && term.chars().any(char::is_alphanumeric)
}

struct Token {
    row: usize,
    byte: usize,
    end: usize,
    utf16: usize,
    key: String,
    sound: String,
}

#[derive(Default)]
pub struct Index {
    rows: Vec<String>,
    tokens: Vec<Token>,
    words: HashMap<String, Vec<usize>>,
    grams: HashMap<String, Vec<usize>>,
    sounds: HashMap<String, Vec<usize>>,
    quick: Candidates,
    bytes: usize,
}

// The store takes a generation under the database lock. An in-flight build
// owns its old slot and cannot publish into a replacement after a write.
#[derive(Default)]
pub struct Cache(Mutex<CacheState>);
#[derive(Default)]
struct CacheState {
    generation: u64,
    entries: Vec<Entry>,
}
struct Entry {
    id: String,
    busy: bool,
    bytes: usize,
    slot: Arc<Slot>,
}
struct Slot {
    generation: u64,
    rows: Mutex<Option<Vec<String>>>,
    index: std::sync::OnceLock<Arc<Index>>,
}
#[derive(Clone)]
pub struct Snapshot {
    cache: Arc<Cache>,
    slot: Arc<Slot>,
}
impl Snapshot {
    pub fn resolve(&self) -> Arc<Index> {
        let slot = &self.slot;
        slot.index
            .get_or_init(|| {
                let rows = slot.rows.lock().unwrap().take().unwrap();
                let ix = Arc::new(Index::build(rows));
                let mut state = self.cache.0.lock().unwrap();
                if let Some(entry) = state
                    .entries
                    .iter_mut()
                    .find(|e| e.slot.generation == slot.generation)
                {
                    entry.bytes = ix.bytes;
                    state.trim();
                }
                ix
            })
            .clone()
    }
}
impl CacheState {
    fn trim(&mut self) {
        while self.entries.len() > 1
            && (self.entries.len() > 3
                || self.entries.iter().map(|e| e.bytes).sum::<usize>() > 128 * 1024 * 1024)
        {
            self.entries.remove(0);
        }
    }
}
impl Cache {
    pub fn lookup(self: &Arc<Self>, id: &str, idle: bool) -> Result<Option<Snapshot>> {
        let mut state = self.0.lock().unwrap();
        let Some(i) = state.entries.iter().position(|e| e.id == id) else {
            return Ok(None);
        };
        if idle && state.entries[i].busy {
            return Err("Wait for processing to finish.".into());
        }
        let e = state.entries.remove(i);
        let slot = e.slot.clone();
        state.entries.push(e);
        Ok(Some(Snapshot {
            cache: self.clone(),
            slot,
        }))
    }
    pub fn insert(self: &Arc<Self>, r: &Recording) -> Snapshot {
        let t = &r.transcript;
        let mut rows = vec![if t.segments.is_empty() {
            t.text.clone()
        } else {
            String::new()
        }];
        rows.extend(t.segments.iter().map(|s| s.text.clone()));
        let bytes = rows
            .iter()
            .map(|s| s.capacity() + size_of::<String>())
            .sum();
        let mut state = self.0.lock().unwrap();
        state.generation += 1;
        let slot = Arc::new(Slot {
            generation: state.generation,
            rows: Mutex::new(Some(rows)),
            index: Default::default(),
        });
        state.entries.push(Entry {
            id: r.id.clone(),
            busy: r.busy(),
            bytes,
            slot: slot.clone(),
        });
        state.trim();
        Snapshot {
            cache: self.clone(),
            slot,
        }
    }
    pub fn changed(&self, id: &str, busy: bool, invalid: bool) {
        let mut state = self.0.lock().unwrap();
        if invalid {
            state.entries.retain(|e| e.id != id)
        } else if let Some(e) = state.entries.iter_mut().find(|e| e.id == id) {
            e.busy = busy
        }
    }
}

fn protected(term: &str) -> bool {
    term.starts_with('.') || term.contains(['+', '#', '/', '&'])
}
fn safe_format(before: &str, after: &str) -> bool {
    let folded = |s: &str| s.nfkc().flat_map(char::to_lowercase).collect::<String>();
    if folded(before) == folded(after) {
        return before.nfkc().eq(after.nfkc())
            || (after.chars().count() >= 4 && after.chars().any(char::is_uppercase));
    }
    // Only individually spelled initials may safely lose their separators.
    after.len() >= 3
        && after.bytes().all(|c| c.is_ascii_uppercase())
        && before
            .split([' ', '.', '-'])
            .filter(|s| !s.is_empty())
            .all(|s| s.len() == 1 && s.is_ascii())
}
fn norm(text: &str) -> String {
    text.nfkc()
        .flat_map(char::to_lowercase)
        .filter(|c| c.is_alphanumeric())
        .collect()
}
fn separated(gap: &str) -> bool {
    gap.chars().any(|c| {
        !matches!(
            c,
            ' ' | '\t' | '-' | '‐' | '‑' | '–' | '.' | '·' | '　' | '_' | '’' | '\''
        )
    }) || gap.contains(". ")
}
fn han(s: &str) -> bool {
    s.chars().next().is_some_and(|c| c.to_pinyin().is_some())
}
fn sound(key: &str) -> String {
    key.chars()
        .map(|c| {
            c.to_pinyin()
                .map(|p| p.plain().to_owned())
                .unwrap_or_else(|| c.to_string())
        })
        .collect()
}
fn codes(key: &str) -> Vec<String> {
    if !(4..=48).contains(&key.len()) || !key.bytes().all(|b| b.is_ascii_alphabetic()) {
        return vec![];
    }
    let code = DoubleMetaphone::new(Some(10)).double_metaphone(key);
    let mut codes = vec![code.primary(), code.alternate()];
    codes.dedup();
    codes.retain(|s| s.len() >= 2);
    codes
}
fn grams(s: &str) -> HashSet<String> {
    let c: Vec<_> = s.chars().collect();
    [2, 3]
        .into_iter()
        .flat_map(|n| c.windows(n).map(|v| v.iter().collect()))
        .collect()
}

#[derive(Clone, Default)]
struct Candidates(Vec<(u8, Match)>);
impl Candidates {
    fn finish(mut self) -> Vec<Match> {
        // Resolve conflicting spans by strength first, then by longest term.
        self.0.sort_by(|(ra, a), (rb, b)| {
            rb.cmp(ra)
                .then_with(|| b.before.len().cmp(&a.before.len()))
                .then_with(|| {
                    (a.id, a.start, &a.after, a.source).cmp(&(b.id, b.start, &b.after, b.source))
                })
        });
        let mut occupied = HashSet::new();
        let mut out = vec![];
        for (_, m) in self.0 {
            let range = m.start..m.start + m.before.encode_utf16().count();
            if range.clone().any(|i| occupied.contains(&(m.id, i))) {
                continue;
            }
            occupied.extend(range.map(|i| (m.id, i)));
            out.push(m);
        }
        out.sort_by_key(|m| (m.id, m.start));
        out
    }
}

impl Index {
    pub fn build(rows: Vec<String>) -> Self {
        let mut ix = Self {
            rows,
            ..Self::default()
        };
        for (row, text) in ix.rows.iter().enumerate() {
            let (mut cursor, mut utf16) = (0, 0);
            for (byte, word) in text.unicode_word_indices() {
                let key = norm(word);
                if key.is_empty() {
                    continue;
                }
                utf16 += text[cursor..byte].encode_utf16().count();
                cursor = byte;
                let i = ix.tokens.len();
                let positions = ix.words.entry(key.clone()).or_default();
                let pronunciation = sound(&key);
                if positions.is_empty() {
                    // Post one representative per distinct word, not every occurrence.
                    if key.len() <= 128 && key.len() >= 3 && key.is_ascii() {
                        for gram in grams(&key) {
                            ix.grams.entry(gram).or_default().push(i)
                        }
                        for code in codes(&key) {
                            ix.sounds.entry(code).or_default().push(i)
                        }
                    }
                    if han(&key) {
                        ix.sounds.entry(pronunciation.clone()).or_default().push(i)
                    }
                }
                positions.push(i);
                ix.tokens.push(Token {
                    row,
                    byte,
                    end: byte + word.len(),
                    utf16,
                    key,
                    sound: pronunciation,
                });
            }
        }
        ix.quick = ix.precompute();
        ix.bytes = ix.heap_size();
        ix
    }

    fn heap_size(&self) -> usize {
        let postings = |map: &HashMap<String, Vec<usize>>| {
            map.capacity() * (size_of::<(String, Vec<usize>)>() + 8)
                + map
                    .iter()
                    .map(|(k, v)| k.capacity() + v.capacity() * size_of::<usize>())
                    .sum::<usize>()
        };
        self.rows.capacity() * size_of::<String>()
            + self.rows.iter().map(String::capacity).sum::<usize>()
            + self.tokens.capacity() * size_of::<Token>()
            + self
                .tokens
                .iter()
                .map(|t| t.key.capacity() + t.sound.capacity())
                .sum::<usize>()
            + postings(&self.words)
            + postings(&self.grams)
            + postings(&self.sounds)
            + self.quick.0.capacity() * size_of::<(u8, Match)>()
            + self
                .quick
                .0
                .iter()
                .map(|(_, m)| m.before.capacity() + m.after.capacity())
                .sum::<usize>()
    }

    fn span(&self, i: usize, j: usize) -> &str {
        let first = &self.tokens[i];
        &self.rows[first.row][first.byte..self.tokens[j].end]
    }
    fn add(
        &self,
        out: &mut Candidates,
        i: usize,
        j: usize,
        after: &str,
        source: &'static str,
        rank: u8,
        certain: bool,
    ) {
        let t = &self.tokens[i];
        let before = self.span(i, j);
        let row = &self.rows[t.row];
        if row[..t.byte].ends_with('.')
            || row[self.tokens[j].end..].starts_with(['+', '#'])
            || (before == after && source != "literal")
            || !valid(before)
            || !valid(after)
        {
            return;
        }
        out.0.push((
            rank,
            Match {
                id: t.row,
                start: t.utf16,
                byte: t.byte,
                before: before.into(),
                after: after.into(),
                certain,
                source,
            },
        ));
    }

    // Start from an indexed first token. Extend only over adjacent words within this segment.
    fn phrase(
        &self,
        out: &mut Candidates,
        from: &str,
        to: &str,
        source: &'static str,
        phonetic: bool,
    ) {
        let key = norm(from);
        if key.is_empty() || protected(from) {
            return;
        }
        let expected = if phonetic { sound(&key) } else { key.clone() };
        let mut starts = HashSet::new();
        for (end, _) in key.char_indices().skip(1).chain([(key.len(), ' ')]) {
            if let Some(pos) = self.words.get(&key[..end]) {
                starts.extend(pos.iter().copied())
            }
        }
        if phonetic {
            for (end, _) in expected
                .char_indices()
                .skip(1)
                .chain([(expected.len(), ' ')])
            {
                for &p in self.sounds.get(&expected[..end]).into_iter().flatten() {
                    starts.extend(&self.words[&self.tokens[p].key]);
                }
            }
        }
        for i in starts {
            let mut combined = String::new();
            for (j, t) in self.tokens.iter().enumerate().skip(i).take(100) {
                if j > i
                    && (t.row != self.tokens[i].row
                        || separated(&self.rows[t.row][self.tokens[j - 1].end..t.byte]))
                {
                    break;
                }
                combined.push_str(if phonetic { &t.sound } else { &t.key });
                if !expected.starts_with(&combined) {
                    break;
                }
                if combined != expected {
                    continue;
                }
                let before = self.span(i, j);
                if phonetic {
                    if norm(before) != key {
                        self.add(out, i, j, to, "sound", 45, false)
                    }
                } else {
                    let exact = from.nfkc().eq(before.nfkc());
                    let (rank, certain) = match source {
                        "literal" => (110, false),
                        "explicit" if !exact => break,
                        "explicit" => (100, true),
                        "exact" => (
                            98,
                            exact
                                && key.chars().count() >= 4
                                && !before.contains(char::is_whitespace),
                        ),
                        "vocabulary" => (90, false),
                        _ => (80, safe_format(before, to)),
                    };
                    self.add(
                        out,
                        i,
                        j,
                        to,
                        if source == "explicit" {
                            "exact"
                        } else {
                            source
                        },
                        rank,
                        certain,
                    );
                }
                break;
            }
        }
    }

    fn similar(&self, out: &mut Candidates, q: &Query) {
        if protected(&q.preferred) {
            return;
        }
        let key = norm(&q.preferred);
        if q.sound && key.chars().count() >= 2 && key.chars().any(|c| c.to_pinyin().is_some()) {
            self.phrase(out, &q.preferred, &q.preferred, "sound", true);
        }
        if !key.is_ascii() || !(4..=48).contains(&key.len()) {
            return;
        }
        let mut near = HashSet::new();
        if q.spelling {
            // An internal transposition in a four-letter name can destroy every bigram.
            if key.len() == 4 {
                let mut swapped = key.as_bytes().to_vec();
                swapped.swap(1, 2);
                if let Some(pos) = self.words.get(std::str::from_utf8(&swapped).unwrap()) {
                    near.insert(pos[0]);
                }
            }
            for g in grams(&key) {
                for &p in self.grams.get(&g).into_iter().flatten() {
                    near.insert(p);
                }
            }
        }
        let mut spoken = HashSet::new();
        if q.sound {
            for code in codes(&key) {
                for &p in self.sounds.get(&code).into_iter().flatten() {
                    spoken.insert(p);
                }
            }
        }
        for &p in near.union(&spoken) {
            let word = &self.tokens[p].key;
            if word == &key || word.len() < 3 || word.len().abs_diff(key.len()) > 3 {
                continue;
            }
            let d = strsim::osa_distance(word, &key);
            let limit = if key.len() >= 8 { 2 } else { 1 };
            let (reason, rank) = if near.contains(&p) && d <= limit {
                ("spelling", 60)
            } else if spoken.contains(&p) && (q.expanded || d <= 3) {
                ("sound", 50)
            } else if q.expanded && near.contains(&p) && d <= limit + 1 {
                ("spelling", 30)
            } else {
                continue;
            };
            for &i in &self.words[word] {
                self.add(out, i, i, &q.preferred, reason, rank, false)
            }
        }
    }
    pub fn find_transcript_variants(
        &self,
        q: &Query,
        vocab: &[vocabulary::Spelling],
    ) -> Result<Vec<Match>> {
        if !valid(&q.preferred) || (!q.before.is_empty() && !valid(&q.before)) {
            return Err("Enter a valid term of up to 100 characters.".into());
        }
        let mut out = Candidates::default();
        if q.explicit {
            self.phrase(&mut out, &q.before, &q.preferred, "explicit", false);
            return Ok(out.finish());
        }
        if !q.before.is_empty() && q.before != q.preferred {
            self.phrase(&mut out, &q.before, &q.preferred, "exact", false)
        }
        let key = norm(&q.preferred);
        for entry in vocab.iter().filter(|e| norm(&e.term) == key) {
            for alias in &entry.variants {
                self.phrase(&mut out, alias, &q.preferred, "vocabulary", false)
            }
        }
        self.phrase(&mut out, &q.preferred, &q.preferred, "format", false);
        self.similar(&mut out, q);
        Ok(out.finish())
    }

    // Search returns original ranges only. A literal substring can also be
    // found by the caller (for example inside a longer word in Cmd+F).
    pub fn search(&self, term: &str, vocab: &[vocabulary::Spelling]) -> Vec<Hit> {
        if !valid(term) || protected(term) {
            return Vec::new();
        }
        let key = norm(term);
        let mut out = Candidates::default();
        self.phrase(&mut out, term, term, "literal", false);
        for entry in vocab
            .iter()
            .filter(|e| norm(&e.term) == key || e.variants.iter().any(|s| norm(s) == key))
        {
            for alias in std::iter::once(&entry.term).chain(&entry.variants) {
                self.phrase(&mut out, alias, term, "vocabulary", false);
            }
        }
        self.similar(&mut out, &Query::target(term));
        out.finish()
            .into_iter()
            .map(|m| Hit {
                id: m.id,
                start: m.start,
                length: m.before.encode_utf16().count(),
                byte: m.byte,
                category: if m.before.to_lowercase() == term.to_lowercase() {
                    "exact"
                } else if m.source == "literal" {
                    "format"
                } else {
                    m.source
                },
            })
            .collect()
    }

    // Collect all explicit substitutions against one snapshot. Never chain edits.
    pub fn replacements(&self, pairs: &[(String, String)]) -> Result<Vec<Match>> {
        let mut candidates = Candidates::default();
        for (before, after) in pairs {
            self.phrase(&mut candidates, before, after, "explicit", false);
        }
        let count = candidates.0.len();
        let edits = candidates.finish();
        if edits.len() != count {
            return Err("Some replacements overlap. Check each replacement separately.".into());
        }
        Ok(edits)
    }

    // Restore internal byte offsets from a saved review in one pass per row.
    pub fn restore_matches(&self, saved: &str) -> Result<Vec<Match>> {
        #[derive(Deserialize)]
        struct Saved {
            id: usize,
            start: usize,
            before: String,
            after: String,
            certain: bool,
            source: String,
        }
        #[derive(Deserialize)]
        struct Batch {
            corrections: Vec<Saved>,
        }
        let batch: Batch = serde_json::from_str(saved).map_err(err)?;
        let (mut row, mut utf16, mut byte) = (0, 0, 0);
        let mut matches = Vec::new();
        for m in batch.corrections {
            if m.id < row {
                return Err(corrections::STALE.into());
            }
            if row != m.id {
                (row, utf16, byte) = (m.id, 0, 0);
            }
            let text = self.rows.get(row).ok_or(corrections::STALE)?;
            for c in text[byte..].chars() {
                if utf16 >= m.start {
                    break;
                }
                utf16 += c.len_utf16();
                byte += c.len_utf8();
            }
            if utf16 != m.start
                || !text[byte..].starts_with(&m.before)
                || !valid(&m.before)
                || !valid(&m.after)
            {
                return Err(corrections::STALE.into());
            }
            matches.push(Match {
                id: row,
                start: utf16,
                byte,
                certain: m.certain,
                source: if m.source == "repeat" {
                    "repeat"
                } else {
                    "saved"
                },
                before: m.before.clone(),
                after: m.after,
            });
            byte += m.before.len();
            utf16 += m.before.encode_utf16().count();
        }
        Ok(matches)
    }

    pub fn check_transcript_spelling(&self, vocab: &[vocabulary::Spelling]) -> Vec<Match> {
        let mut out = self.quick.clone();
        // A saved spelling wins over the general confusion dictionary.
        if !vocab.is_empty() {
            let known: HashSet<_> = vocab.iter().map(|v| norm(&v.term)).collect();
            out.0
                .retain(|(_, m)| m.source != "dictionary" || !known.contains(&norm(&m.before)));
        }
        for entry in vocab {
            for alias in &entry.variants {
                self.phrase(&mut out, alias, &entry.term, "vocabulary", false)
            }
            self.phrase(&mut out, &entry.term, &entry.term, "format", false);
            self.similar(&mut out, &Query::target(&entry.term));
        }
        // Keep general checks away from identifiers, including query strings
        // and email aliases. Bound both scans on unbroken transcripts.
        out.0.retain_mut(|(_, m)| {
            // A saved brand's casing alone doesn't establish the speaker's
            // intent (e.g. "apple" vs "Apple"). Ask for context first.
            if m.source == "format" {
                m.certain = false;
            }
            let text = &self.rows[m.id];
            let end = m.byte + m.before.len();
            let left = &text[text.ceil_char_boundary(m.byte.saturating_sub(256))..m.byte];
            let right = &text[end..text.floor_char_boundary((end + 256).min(text.len()))];
            let prefix = left.rsplit(char::is_whitespace).next().unwrap_or("");
            let suffix = right.split(char::is_whitespace).next().unwrap_or("");
            !prefix.contains(['@', '/', '#'])
                && !suffix.contains(['@', '/'])
                && !prefix.ends_with('_')
                && !suffix.starts_with('_')
                && !suffix
                    .strip_prefix('.')
                    .is_some_and(|s| s.starts_with(|c: char| c.is_ascii_alphanumeric()))
        });
        out.finish()
    }
    fn precompute(&self) -> Candidates {
        let mut out = Candidates::default();
        // A deliberately small confusion dictionary. Unknown names alone are not errors.
        for pair in include_str!("spelling.txt").lines() {
            let Some((wrong, right)) = pair.split_once(' ') else {
                continue;
            };
            for &i in self.words.get(wrong).into_iter().flatten() {
                let token = self.span(i, i);
                // Skip initials, mixed-case identifiers and normalized lookalikes.
                if token == wrong {
                    let certain = wrong.len() >= 5 && !matches!(wrong, "calender" | "publically");
                    self.add(&mut out, i, i, right, "dictionary", 70, certain);
                    continue;
                }
                if token == wrong[..1].to_uppercase() + &wrong[1..] {
                    let replacement = right[..1].to_uppercase() + &right[1..];
                    self.add(&mut out, i, i, &replacement, "dictionary", 70, false)
                }
            }
        }
        // A rare near-spelling of a recurring name, or an inconsistent brand casing.
        let mut deletes = HashMap::<String, Vec<&str>>::new();
        for (key, positions) in &self.words {
            if positions.len() < 3 || !(4..=32).contains(&key.len()) || !key.is_ascii() {
                continue;
            }
            let mut forms = HashMap::<&str, usize>::new();
            for &i in positions {
                *forms.entry(self.span(i, i)).or_default() += 1
            }
            let Some((&preferred, &n)) = forms.iter().max_by_key(|(_, n)| **n) else {
                continue;
            };
            if n < 3 || n * 2 <= positions.len() {
                continue;
            }
            // Frequency alone confuses common inflections like project/projects.
            // Internal capitals give more evidence of a consistent brand style
            // than an ordinary sentence-initial capital.
            if !preferred.bytes().all(|b| b.is_ascii_alphabetic()) {
                continue;
            }
            let brand = preferred.bytes().skip(1).any(|b| b.is_ascii_uppercase());
            if brand {
                for &i in positions {
                    self.add(&mut out, i, i, preferred, "consistency", 65, false)
                }
            }
            if key.len() < 5 || !(brand || preferred.starts_with(char::is_uppercase)) {
                continue;
            }
            for i in 0..=key.len() {
                let mut form = key.clone();
                if i < key.len() {
                    form.remove(i);
                }
                deletes.entry(form).or_default().push(preferred);
            }
        }
        for (word, pos) in &self.words {
            if pos.len() != 1 || !(4..=33).contains(&word.len()) {
                continue;
            }
            let observed = self.span(pos[0], pos[0]);
            if !observed.starts_with(char::is_uppercase)
                || !observed.bytes().all(|b| b.is_ascii_alphabetic())
            {
                continue;
            }
            let mut seen = HashSet::new();
            for i in 0..=word.len() {
                let mut form = word.clone();
                if i < word.len() {
                    form.remove(i);
                }
                for &preferred in deletes.get(&form).into_iter().flatten() {
                    if !seen.insert(preferred) {
                        continue;
                    }
                    let target = preferred.to_ascii_lowercase();
                    if word.as_bytes()[0] == target.as_bytes()[0]
                        && word.strip_suffix('s') != Some(&target)
                        && target.strip_suffix('s') != Some(word)
                        && strsim::osa_distance(word, &target) == 1
                    {
                        self.add(
                            &mut out,
                            pos[0],
                            pos[0],
                            preferred,
                            "consistency",
                            55,
                            false,
                        )
                    }
                }
            }
        }
        let mut pairs = HashMap::<(&str, &str), HashMap<&str, Vec<usize>>>::new();
        for (i, w) in self.tokens.windows(2).enumerate() {
            let (a, b) = (&w[0], &w[1]);
            if a.row == b.row && a.end == b.byte && han(&a.key) && han(&b.key) {
                pairs
                    .entry((&a.sound, &b.sound))
                    .or_default()
                    .entry(self.span(i, i + 1))
                    .or_default()
                    .push(i);
            }
        }
        for group in pairs.values().filter(|g| g.len() > 1) {
            let (&preferred, positions) = group.iter().max_by_key(|(_, v)| v.len()).unwrap();
            if positions.len() >= 3
                && positions.len() * 2 > group.values().map(Vec::len).sum::<usize>()
            {
                for &i in group.values().filter(|v| v.len() == 1).flatten() {
                    // Unsegmented bigrams often cross a word boundary. Require
                    // a shared character as well as the matching pronunciation.
                    let variant = self.span(i, i + 1);
                    if variant.chars().zip(preferred.chars()).any(|(a, b)| a == b) {
                        self.add(&mut out, i, i + 1, preferred, "sound", 45, false)
                    }
                }
            }
        }
        // Suspected echoes at a turn boundary are always optional, never delete a turn.
        for (i, t) in self.tokens.iter().enumerate().skip(2) {
            if t.row == self.tokens[i - 1].row {
                continue;
            }
            for n in (4..=6.min(i).min(self.tokens.len() - i)).rev() {
                if self.tokens[i - n].row != t.row - 1 || self.tokens[i + n - 1].row != t.row {
                    continue;
                }
                let phrase = self.span(i, i + n - 1);
                if phrase.chars().count() < 6 || phrase != self.span(i - n, i - 1) {
                    continue;
                }
                if let Some(next) = self.tokens.get(i + n).filter(|v| v.row == t.row) {
                    self.add(
                        &mut out,
                        i,
                        i + n,
                        &self.rows[t.row][next.byte..next.end],
                        "repeat",
                        25,
                        false,
                    )
                }
                break;
            }
        }
        out
    }

    pub fn nearby(&self, first: &Match, last: &Match) -> bool {
        if first.id == last.id {
            return last.byte - first.byte <= 200;
        }
        // Never bridge a long unexamined passage to join two candidates.
        if last.id > first.id + 2 {
            return false;
        }
        let distance = self.rows[first.id].len() - first.byte - first.before.len()
            + last.byte
            + self.rows[first.id + 1..last.id]
                .iter()
                .map(String::len)
                .sum::<usize>();
        distance <= 200
    }

    // Share the context window for nearby candidates. Mark each occurrence
    // separately so a repeated word can receive different decisions.
    pub fn get_match_context(&self, matches: &[(usize, &Match)]) -> String {
        let m = matches[0].1;
        let last = matches.last().unwrap().1;
        let row = &self.rows[m.id];
        let left = &row[..m.byte];
        let right = &self.rows[last.id][last.byte + last.before.len()..];
        let prev =
            m.id.checked_sub(1)
                .and_then(|i| self.rows.get(i))
                .map(String::as_str)
                .unwrap_or("");
        let next = self.rows.get(last.id + 1).map(String::as_str).unwrap_or("");
        let mut passage: String = left
            .chars()
            .rev()
            .chain(std::iter::once('\n'))
            .chain(prev.chars().rev())
            .take(120)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        let mut cursor = m.byte;
        let mut line = m.id;
        for &(id, item) in matches {
            while line < item.id {
                passage.push_str(&self.rows[line][cursor..]);
                passage.push('\n');
                cursor = 0;
                line += 1;
            }
            passage.push_str(&self.rows[line][cursor..item.byte]);
            passage.push_str(&format!("[[{id}]]{}", item.before));
            cursor = item.byte + item.before.len();
        }
        passage.extend(
            right
                .chars()
                .chain(std::iter::once('\n'))
                .chain(next.chars())
                .take(120),
        );
        passage
    }
}

#[derive(Serialize, Debug)]
pub struct Hit {
    pub id: usize,
    pub start: usize,
    pub length: usize,
    pub category: &'static str,
    #[serde(skip)]
    pub byte: usize,
}

#[tauri::command]
pub async fn search_transcript(
    db: tauri::State<'_, Store>,
    id: String,
    query: String,
) -> Result<Vec<Hit>> {
    let snapshot = db.search_snapshot(&id, false)?;
    let vocabulary = db.settings()?.vocabulary;
    tauri::async_runtime::spawn_blocking(move || {
        snapshot.resolve().search(query.trim(), &vocabulary)
    })
    .await
    .map_err(err)
}

#[tauri::command]
pub async fn find_transcript_variants(
    db: tauri::State<'_, Store>,
    id: String,
    query: Query,
) -> Result<Vec<Match>> {
    let snapshot = db.search_snapshot(&id, true)?;
    let vocabulary = db.settings()?.vocabulary;
    tauri::async_runtime::spawn_blocking(move || {
        snapshot
            .resolve()
            .find_transcript_variants(&query, &vocabulary)
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn index(text: &str) -> Index {
        Index::build(vec![text.into()])
    }
    fn lookup(text: &str, term: &str) -> Vec<String> {
        index(text)
            .find_transcript_variants(&Query::target(term), &[])
            .unwrap()
            .into_iter()
            .map(|m| m.before)
            .collect()
    }
    #[test]
    fn conservative_formatting_and_protected_names() {
        let ix = index("A part, in to. .NET NET C++ C# M A A P ＭＡＡＰ");
        for term in ["Apart", "Into"] {
            let hits = ix
                .find_transcript_variants(&Query::target(term), &[])
                .unwrap();
            assert_eq!(hits.len(), 1);
            assert!(!hits[0].certain)
        }
        assert_eq!(ix.search("net", &[]).len(), 1);
        assert!(ix.search("C", &[]).is_empty());
        assert!(ix
            .find_transcript_variants(&Query::target("MAAP"), &[])
            .unwrap()
            .iter()
            .all(|m| m.certain));
        let ix = index("🙂飞叔 项目及 M A A P");
        let m = ix.search("飞书", &[]);
        assert_eq!((m[0].start, m[0].length, m[0].category), (2, 2, "sound"));
        let vocab = [vocabulary::Spelling {
            term: "Finch".into(),
            variants: vec!["项目".into()],
        }];
        assert!(ix.search("Finch", &[]).is_empty());
        assert_eq!(ix.search("Finch", &vocab)[0].category, "vocabulary");
    }

    #[test]
    fn indexed_search_respects_boundaries_and_utf16() {
        let matches = index("🙂 map roadmap MAAP Ｍａａｐ M A A P. map")
            .find_transcript_variants(&Query::target("MAAP"), &[])
            .unwrap();
        assert_eq!(
            matches
                .iter()
                .map(|m| m.before.as_str())
                .collect::<Vec<_>>(),
            ["map", "Ｍａａｐ", "M A A P", "map"]
        );
        assert_eq!(matches[0].start, 3);
        assert!(!matches[0].certain);
        assert!(matches[1].certain);
        assert!(lookup("C++ and C#", "C++").is_empty());
        assert_eq!(lookup("Acbd", "Abcd"), ["Acbd"]);
        assert_eq!(lookup("Finhc. Finch", "Finch"), ["Finhc"]);
        assert_eq!(lookup("Open AI", "OpenAI"), ["Open AI"]);
        assert_eq!(lookup("Steven", "Stephen"), ["Steven"]);
        assert_eq!(lookup("把飞叔里的文件发给我。", "飞书"), ["飞叔"]);
        assert_eq!(lookup("用飞叔 AI。", "飞书AI"), ["飞叔 AI"]);
        assert!(lookup("it at is", "AI").is_empty());
    }
    #[test]
    fn quick_check_uses_dictionary_recurring_names_and_sound() {
        let ix = index("Finch Finch Finch Finhc. 飞书和飞书、飞书与飞叔。 Recieve the memo.");
        let found = ix.check_transcript_spelling(&[]);
        assert!(found
            .iter()
            .any(|m| m.before == "Finhc" && m.after == "Finch"));
        assert!(found
            .iter()
            .any(|m| m.before == "飞叔" && m.after == "飞书"));
        assert!(found
            .iter()
            .any(|m| m.before == "Recieve" && m.after == "Receive"));
        assert!(found.iter().all(|m| !m.certain));
    }

    #[test]
    fn quick_check_is_conservative_around_names_vocabulary_and_identifiers() {
        let ix = index(concat!(
            "recieve Recieve RECIEVE calender teh@host.test @teh ",
            "name+teh@host.test https://example.test/?q=teh"
        ));
        let hits = ix.check_transcript_spelling(&[]);
        assert_eq!(
            hits.iter()
                .filter(|m| m.certain)
                .map(|m| m.before.as_str())
                .collect::<Vec<_>>(),
            ["recieve"]
        );
        assert!(hits.iter().all(|m| m.before != "teh"));
        let saved = vocabulary::Spelling {
            term: "recieve".into(),
            variants: vec![],
        };
        assert!(ix
            .check_transcript_spelling(&[saved])
            .iter()
            .all(|m| m.after != "receive"));
    }

    #[test]
    fn sparse_meeting_benchmark() {
        let rows=std::iter::once(String::new()).chain((0..1200).map(|i|if i%200==10{"June will demo map. 明天在飞叔里发给大家。".into()}else{format!("The team discussed delivery number {i} and scheduled a follow-up. 大家讨论了交付计划。")})).collect();
        let start = std::time::Instant::now();
        let ix = Index::build(rows);
        let build = start.elapsed();
        let start = std::time::Instant::now();
        let matches = ix
            .find_transcript_variants(&Query::target("MAAP"), &[])
            .unwrap();
        eprintln!(
            "1200 segments: build {build:?}, search {:?}",
            start.elapsed()
        );
        assert_eq!(matches.len(), 6);
    }
}
