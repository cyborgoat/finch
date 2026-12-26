use super::{term, Spelling};
use crate::store::{err, Result, Store};
use std::{
    collections::{HashMap, HashSet},
    fs::File,
    io::Read,
    path::Path,
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const MAX_BYTES: usize = 5 * 1024 * 1024;
const MAX_ROWS: usize = 10_000;
const TOO_LARGE: &str = "Choose a vocabulary file up to 5 MiB.";
const TOO_MANY: &str = "Import up to 10,000 rows at a time.";
const READ_ERROR: &str = "Could not read this vocabulary file.";

#[derive(serde::Serialize)]
pub struct Preview {
    filename: String,
    // Only additions go back to the UI. A saved variant should never be replayed
    // from an old snapshot if it was removed while the preview was open.
    items: Vec<Spelling>,
    updated: usize,
    unchanged: usize,
    errors: Vec<RowError>,
}

#[derive(serde::Serialize)]
struct RowError {
    line: usize,
    reason: &'static str,
}

fn header(record: &csv::StringRecord) -> bool {
    matches!(
        record.get(0).unwrap_or_default().to_lowercase().as_str(),
        "term" | "preferred" | "preferred spelling" | "正确拼写" | "词条"
    ) && record.iter().skip(1).all(|s| {
        let label = s.trim_end_matches(|c: char| c.is_ascii_digit()).trim_end();
        matches!(
            label.to_lowercase().as_str(),
            "" | "variant"
                | "variants"
                | "alias"
                | "aliases"
                | "other spellings in transcripts"
                | "变体"
                | "转写中出现的写法"
        )
    })
}

fn parse(input: &str, extension: &str) -> Result<(Vec<Spelling>, Vec<RowError>)> {
    let delimiter = match extension {
        "txt" => None,
        "csv" => Some(','),
        "tsv" => Some('\t'),
        _ => return Err("Choose a TXT, CSV or TSV file.".into()),
    };
    let text = input.strip_prefix('\u{feff}').unwrap_or(input);
    let mut rows = Vec::new();
    let mut errors = Vec::new();
    let mut fields = csv::StringRecord::new();
    let mut first = true;

    // A spelling cannot cross a line boundary. Isolate rows so a missing
    // closing quote cannot swallow the rest of an otherwise usable file.
    for (n, raw) in text.lines().enumerate() {
        if raw.trim().is_empty() {
            continue;
        }
        if rows.len() + errors.len() >= MAX_ROWS {
            return Err(TOO_MANY.into());
        }
        let line = n + 1;
        fields.clear();
        if let Some(delimiter) = delimiter {
            let is_first = std::mem::take(&mut first);
            if raw.contains('"') {
                if raw.matches('"').count() % 2 != 0 || raw.contains('\r') {
                    errors.push(RowError {
                        line,
                        reason: "quotes",
                    });
                    continue;
                }
                csv::ReaderBuilder::new()
                    .delimiter(delimiter as u8)
                    .has_headers(false)
                    .trim(csv::Trim::All)
                    .from_reader(raw.as_bytes())
                    .read_record(&mut fields)
                    .map_err(|_| READ_ERROR)?;
            } else {
                fields.extend(raw.split(delimiter).map(str::trim));
            }
            if is_first && header(&fields) {
                continue;
            }
        } else {
            fields.push_field(raw.trim());
        }

        let preferred = fields.get(0).unwrap_or_default();
        let variants = fields.iter().skip(1).filter(|v| !v.is_empty());
        let reason = if preferred.is_empty() {
            "missing"
        } else if term(preferred).is_err() {
            "term"
        } else if variants.clone().any(|v| term(v).is_err()) {
            "variant"
        } else {
            rows.push(Spelling {
                term: preferred.to_owned(),
                variants: variants.map(str::to_owned).collect(),
            });
            continue;
        };
        errors.push(RowError { line, reason });
    }
    Ok((rows, errors))
}

// Index each preferred spelling once and build a set of variants only for
// terms present in the file. Preserve the first spelling and file order.
fn additions(existing: &[Spelling], rows: Vec<Spelling>) -> (Vec<Spelling>, usize, usize) {
    let saved: HashMap<_, _> = existing
        .iter()
        .map(|e| (e.term.to_lowercase(), e))
        .collect();
    let mut groups = HashMap::new();
    let mut items = Vec::new();
    let mut unchanged = 0;
    let mut updated = 0;
    for row in rows {
        let key = row.term.to_lowercase();
        let previous = saved.get(&key);
        let (index, seen) = groups.entry(key.clone()).or_insert_with(|| {
            let mut seen = HashSet::from([key]);
            if let Some(old) = previous {
                seen.extend(old.variants.iter().map(|v| v.to_lowercase()));
            }
            (None, seen)
        });
        let variants: Vec<_> = row
            .variants
            .into_iter()
            .filter(|s| seen.insert(s.to_lowercase()))
            .collect();
        if variants.is_empty() && (previous.is_some() || index.is_some()) {
            unchanged += 1;
            continue;
        }
        let i = *index.get_or_insert_with(|| {
            if previous.is_some() {
                updated += 1;
            }
            items.push(Spelling {
                term: previous.map_or(row.term, |old| old.term.clone()),
                variants: vec![],
            });
            items.len() - 1
        });
        items[i].variants.extend(variants);
    }
    (items, updated, unchanged)
}

pub(super) fn merge(entries: &mut Vec<Spelling>, mut items: Vec<Spelling>) -> Result<()> {
    if items.len() > MAX_ROWS {
        return Err(TOO_MANY.into());
    }
    for item in &mut items {
        item.term = term(&item.term)?;
        for variant in &mut item.variants {
            *variant = term(variant)?;
        }
    }
    let (changes, _, _) = additions(entries, items);
    let mut by_term: HashMap<_, _> = entries
        .iter_mut()
        .map(|e| (e.term.as_str(), &mut e.variants))
        .collect();
    let mut new = Vec::new();
    for change in changes {
        if let Some(variants) = by_term.get_mut(change.term.as_str()) {
            variants.extend(change.variants);
        } else {
            new.push(change);
        }
    }
    entries.splice(0..0, new);
    Ok(())
}

fn preview(db: &Store, path: &Path) -> Result<Preview> {
    let file = File::open(path).map_err(|_| READ_ERROR)?;
    let info = file.metadata().map_err(|_| READ_ERROR)?;
    if !info.is_file() {
        return Err(READ_ERROR.into());
    }
    if info.len() > MAX_BYTES as u64 {
        return Err(TOO_LARGE.into());
    }
    let mut bytes = Vec::with_capacity(info.len() as usize);
    file.take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| READ_ERROR)?;
    if bytes.len() > MAX_BYTES {
        return Err(TOO_LARGE.into());
    }
    let text = std::str::from_utf8(&bytes)
        .map_err(|_| "Save the vocabulary file as UTF-8 and try again.")?;
    let extension = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    let (rows, errors) = parse(text, &extension)?;
    let (items, updated, unchanged) = additions(&db.settings()?.vocabulary, rows);
    Ok(Preview {
        filename: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        items,
        updated,
        unchanged,
        errors,
    })
}

#[tauri::command]
pub async fn preview_vocabulary_import(app: AppHandle) -> Result<Option<Preview>> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = app
            .dialog()
            .file()
            .add_filter("TXT, CSV, TSV", &["txt", "csv", "tsv"])
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let path = selected.into_path().map_err(|_| READ_ERROR)?;
        let db = app
            .try_state::<Store>()
            .ok_or("The current library is unavailable.")?;
        preview(&db, &path).map(Some)
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::vocabulary::{update, Change};
    use crate::variants::{Index, Query};
    use std::fs;

    #[test]
    fn guide_examples_import_the_same_terms() {
        for (format, example) in [
            (
                "txt",
                include_str!("../../../../src/desktop/examples/vocabulary.txt"),
            ),
            (
                "csv",
                include_str!("../../../../src/desktop/examples/vocabulary.csv"),
            ),
            (
                "tsv",
                include_str!("../../../../src/desktop/examples/vocabulary.tsv"),
            ),
        ] {
            let (rows, errors) = parse(example, format).unwrap();
            assert!(errors.is_empty());
            assert_eq!(
                rows.iter().map(|r| r.term.as_str()).collect::<Vec<_>>(),
                ["Finch", "Acme, Inc.", "飞书"]
            );
            if format == "txt" {
                assert!(rows.iter().all(|row| row.variants.is_empty()));
            } else {
                assert_eq!(rows[0].variants, ["Finhc", "Finchh"]);
                assert_eq!(rows[1].variants, ["Acme Inc"]);
                assert_eq!(rows[2].variants, ["飞叔", "非书"]);
            }
        }
    }

    #[test]
    fn supported_formats_and_row_numbers() {
        let (rows, errors) = parse("\u{feff}  飞书 \r\n\r\nACME, Inc.\nA\tB\n", "txt").unwrap();
        assert_eq!(rows[0].term, "飞书");
        assert_eq!(rows[1].term, "ACME, Inc.");
        assert_eq!(errors[0].line, 4);
        let (rows, errors) = parse(
            "\u{feff}term,variant1,variant2\r\n\r\n\"ACME, Inc.\",\"A \"\"big\"\" name\", \r\n,missing\r\n   \r\nFinch\r\nBad,\u{0}invalid\r\n",
            "csv",
        ).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].term, "ACME, Inc.");
        assert_eq!(rows[0].variants, ["A \"big\" name"]);
        assert_eq!(rows[1].term, "Finch");
        assert_eq!(
            errors
                .iter()
                .map(|e| (e.line, e.reason))
                .collect::<Vec<_>>(),
            [(4, "missing"), (7, "variant")]
        );
        let (rows, errors) = parse("正确拼写\t变体1\t变体2\n飞书\t 飞叔 \t非书\n", "tsv").unwrap();
        assert!(errors.is_empty());
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].variants, ["飞叔", "非书"]);
        let (rows, errors) = parse(
            &format!(
                "{},good\nFinch,good,{}\n\"multi\nline\",bad\nvalid\n",
                "词".repeat(101),
                "x".repeat(101)
            ),
            "csv",
        )
        .unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].term, "valid");
        assert_eq!(errors.len(), 4);
        let (rows, errors) = parse("\"unfinished,variant\nGood,variant\n", "csv").unwrap();
        assert_eq!(errors[0].line, 1);
        assert_eq!(rows[0].term, "Good");
    }

    #[test]
    fn preview_and_commit_merge_against_current_library() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let path = dir.path().join("terms.CSV");
        fs::write(
            &path,
            "finch,finhc,FincH\nFINCH,FINHC\nFinch,项目\n飞书,飞叔\n飞书,非书\n,missing\n",
        )
        .unwrap();
        let remember = |variant: &str| Change::Remember {
            before: variant.into(),
            after: "Finch".into(),
        };
        let before = update(&db, remember("Finhc")).unwrap();
        let review = preview(&db, &path).unwrap();
        assert_eq!(review.items.len(), 2);
        assert_eq!(
            (review.updated, review.unchanged, review.errors.len()),
            (1, 2, 1)
        );
        assert_eq!(review.items[0].term, "Finch");
        assert_eq!(review.items[0].variants, ["项目"]);
        assert_eq!(review.items[1].variants, ["飞叔", "非书"]);
        assert_eq!(db.settings().unwrap().vocabulary, before.vocabulary);
        update(&db, remember("Pinch")).unwrap();
        let before_writes = db.db.lock().unwrap().total_changes();
        let saved = update(
            &db,
            Change::Import {
                items: review.items,
            },
        )
        .unwrap();
        assert_eq!(db.db.lock().unwrap().total_changes() - before_writes, 1);
        assert_eq!(saved.vocabulary[0].term, "飞书");
        assert_eq!(saved.vocabulary[1].term, "Finch");
        assert_eq!(saved.vocabulary[1].variants, ["Finhc", "Pinch", "项目"]);
        drop(db);
        let db = Store::open(dir.path().into()).unwrap();
        let vocab = db.settings().unwrap().vocabulary;
        assert_eq!(vocab, saved.vocabulary);
        assert!(preview(&db, &path).unwrap().items.is_empty());
        let index = Index::build(vec!["项目".into()]);
        assert!(index
            .find_transcript_variants(&Query::target("Finch"), &vocab)
            .unwrap()
            .iter()
            .any(|m| m.source == "vocabulary" && m.after == "Finch"));
        assert!(index
            .check_transcript_spelling(&vocab)
            .iter()
            .any(|m| m.source == "vocabulary" && m.after == "Finch"));
    }

    #[test]
    fn limits_and_failed_batches_leave_settings_intact() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        let path = dir.path().join("terms.txt");
        fs::write(&path, [0xff, 0xfe]).unwrap();
        assert!(preview(&db, &path).is_err());
        File::create(&path)
            .unwrap()
            .set_len(MAX_BYTES as u64 + 1)
            .unwrap();
        assert_eq!(preview(&db, &path).err().unwrap(), TOO_LARGE);
        let input: String = (0..MAX_ROWS).map(|i| format!("term{i}\n")).collect();
        fs::write(&path, &input).unwrap();
        let mut items = preview(&db, &path).unwrap().items;
        assert_eq!(items.len(), MAX_ROWS);
        fs::write(&path, input + "extra").unwrap();
        assert_eq!(preview(&db, &path).err().unwrap(), TOO_MANY);
        items
            .last_mut()
            .unwrap()
            .variants
            .push("bad\nvariant".into());
        assert!(update(&db, Change::Import { items }).is_err());
        assert!(db.settings().unwrap().vocabulary.is_empty());
    }
}
