use super::*;
use tauri::{AppHandle, Manager};

pub mod import;

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub struct Spelling {
    pub term: String,
    pub variants: Vec<String>,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase")]
pub enum Change {
    Import {
        items: Vec<Spelling>,
    },
    Remember {
        before: String,
        after: String,
    },
    Save {
        previous: Option<Spelling>,
        item: Spelling,
    },
    Delete {
        previous: Spelling,
    },
}

fn term(value: &str) -> Result<String> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 100 || value.chars().any(char::is_control) {
        return Err("Use a single line of up to 100 characters for each spelling.".into());
    }
    Ok(value.to_string())
}

fn update(db: &Store, change: Change) -> Result<Settings> {
    db.update_settings(|prefs| {
        let entries = &mut prefs.vocabulary;
        let (previous, item) = match change {
            Change::Import { items } => return import::merge(entries, items),
            Change::Remember { before, after } => {
                let after = term(&after)?;
                let key = after.to_lowercase();
                let previous = entries
                    .iter()
                    .find(|e| e.term.to_lowercase() == key)
                    .cloned();
                let mut variants = previous
                    .as_ref()
                    .map(|e| e.variants.clone())
                    .unwrap_or_default();
                variants.push(before);
                let item = Spelling {
                    term: after,
                    variants,
                };
                (previous, Some(item))
            }
            Change::Save { previous, item } => (previous, Some(item)),
            Change::Delete { previous } => (Some(previous), None),
        };
        // A concurrent Remember must not be lost when an older form is saved.
        if let Some(previous) = previous {
            let i = entries
                .iter()
                .position(|e| *e == previous)
                .ok_or("Vocabulary changed. Reopen the entry and try again.")?;
            if item
                .as_ref()
                .is_none_or(|new| new.term.trim() != previous.term)
            {
                for p in &mut prefs.speech {
                    p.speech_hints.retain(|s| s != &previous.term);
                }
            }
            entries.remove(i);
        }
        if let Some(item) = item {
            let spelling = term(&item.term)?;
            let key = spelling.to_lowercase();
            if entries.iter().any(|e| e.term.to_lowercase() == key) {
                return Err("This spelling is already in your vocabulary.".into());
            }
            let mut seen = std::collections::HashSet::from([key]);
            let mut variants = Vec::new();
            for value in item.variants {
                let value = term(&value)?;
                if seen.insert(value.to_lowercase()) {
                    variants.push(value);
                }
            }
            entries.insert(
                0,
                Spelling {
                    term: spelling,
                    variants,
                },
            );
        }
        Ok(())
    })
}

#[tauri::command]
pub async fn update_vocabulary(app: AppHandle, change: Change) -> Result<Settings> {
    tauri::async_runtime::spawn_blocking(move || {
        let db = app
            .try_state::<Store>()
            .ok_or("The current library is unavailable.")?;
        update(&db, change)
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vocabulary_merges_per_library_and_edits_are_checked() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("work");
        std::fs::create_dir(&path).unwrap();
        std::fs::create_dir(dir.path().join("home")).unwrap();
        let db = Store::open(path.clone()).unwrap();
        let remember = |before: &str| Change::Remember {
            before: before.into(),
            after: "MAAP".into(),
        };
        let old = update(&db, remember("map")).unwrap().vocabulary.remove(0);
        update(&db, remember("Map")).unwrap();
        update(&db, remember("em ay")).unwrap();
        drop(db);
        let db = Store::open(path).unwrap();
        let entries = db.settings().unwrap().vocabulary;
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].variants, ["map", "em ay"]);
        assert!(Store::open(dir.path().join("home"))
            .unwrap()
            .settings()
            .unwrap()
            .vocabulary
            .is_empty());
        assert!(update(
            &db,
            Change::Delete {
                previous: old.clone()
            }
        )
        .is_err());
        assert!(update(
            &db,
            Change::Save {
                previous: None,
                item: old
            }
        )
        .is_err());
        let item = Spelling {
            term: " 飞书 ".into(),
            variants: vec!["飞叔".into()],
        };
        let saved = update(
            &db,
            Change::Save {
                previous: Some(entries[0].clone()),
                item,
            },
        )
        .unwrap();
        assert_eq!(saved.vocabulary[0].term, "飞书");
        assert!(update(
            &db,
            Change::Delete {
                previous: saved.vocabulary[0].clone()
            }
        )
        .unwrap()
        .vocabulary
        .is_empty());
    }
}
