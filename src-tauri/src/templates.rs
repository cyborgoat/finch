use crate::store::{uid, Result, Settings, Store};
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Clone, Serialize, Deserialize)]
pub struct Template {
    id: String,
    name: String,
    body: String,
}

struct Builtin {
    id: &'static str,
    name: &'static str,
    en: &'static str,
    zh: &'static str,
}

macro_rules! builtin {
    ($id:literal, $name:literal) => {
        Builtin {
            id: $id,
            name: $name,
            en: include_str!(concat!("../prompts/", $id, ".md")),
            zh: include_str!(concat!("../prompts/zh/", $id, ".md")),
        }
    };
}

const BUILTINS: &[Builtin] = &[
    builtin!("meeting_summary", "Meeting summary"),
    builtin!("action_items", "Action items"),
    builtin!("key_decisions", "Key decisions"),
    builtin!("follow_up_email", "Follow-up email"),
    builtin!("project_update", "Project update"),
    builtin!("interview", "Interview insights"),
    builtin!("study_notes", "Study notes"),
    builtin!("open_questions", "Open questions"),
];

impl Builtin {
    fn instructions(&self, output: &str) -> &'static str {
        if output == "zh" { self.zh } else { self.en }.trim()
    }
}

pub fn language_rule(output: &str) -> &'static str {
    if output == "zh" {
        "无论输入或模板使用什么语言，标题、标签和全部正文均使用简体中文。保留专有名词。"
    } else {
        "Write in English throughout, including titles, headings and labels, regardless of input or template language. Preserve proper names."
    }
}

fn with_source(body: &str, output: &str) -> String {
    if body.contains("{{TRANSCRIPT}}") {
        return body.into();
    }
    let label = if output == "zh" {
        "材料："
    } else {
        "Transcript:"
    };
    format!("{body}\n\n{label}\n\n{}", "{{TRANSCRIPT}}")
}

#[tauri::command]
pub fn built_in_templates(output: String) -> Vec<Template> {
    BUILTINS
        .iter()
        .map(|item| Template {
            id: item.id.into(),
            name: item.name.into(),
            body: with_source(item.instructions(&output), &output),
        })
        .collect()
}

fn save(db: &Store, mut item: Template) -> Result<Settings> {
    item.name = item.name.trim().into();
    item.body = item.body.trim().into();
    if item.name.is_empty() || item.body.is_empty() {
        return Err("Enter a template name and instructions.".into());
    }
    if item.body.matches("{{TRANSCRIPT}}").count() > 1 {
        return Err("Use {{TRANSCRIPT}} only once.".into());
    }
    db.update_settings(|prefs| {
        let name = item.name.to_lowercase();
        if prefs
            .templates
            .iter()
            .any(|t| t.id != item.id && t.name.to_lowercase() == name)
            || BUILTINS.iter().any(|t| t.name.to_lowercase() == name)
        {
            return Err("Choose a different template name.".into());
        }
        if item.id.is_empty() {
            item.id = format!("custom-{}", uid());
            prefs.templates.insert(0, item);
        } else {
            let index = prefs
                .templates
                .iter()
                .position(|t| t.id == item.id)
                .ok_or("This template no longer exists.")?;
            prefs.templates[index] = item;
        }
        Ok(())
    })
}

#[tauri::command]
pub fn save_template(db: State<'_, Store>, item: Template) -> Result<Settings> {
    save(&db, item)
}

#[tauri::command]
pub fn delete_template(db: State<'_, Store>, id: String) -> Result<Settings> {
    db.update_settings(|prefs| {
        prefs.templates.retain(|t| t.id != id);
        Ok(())
    })
}

fn instructions<'a>(id: &str, prefs: &'a Settings) -> Result<&'a str> {
    if let Some(item) = BUILTINS.iter().find(|item| item.id == id) {
        return Ok(item.instructions(&prefs.output));
    }
    prefs
        .templates
        .iter()
        .find(|t| t.id == id)
        .map(|t| t.body.as_str())
        .ok_or_else(|| "Template unavailable. Choose a template in Notes.".into())
}

// The first paragraph of each built-in describes what to retain. Layout
// belongs to the final writer, never to individual transcript batches.
pub fn goal(id: &str, prefs: &Settings) -> Result<String> {
    let body = instructions(id, prefs)?;
    if BUILTINS.iter().any(|item| item.id == id) {
        return Ok(body
            .lines()
            .take_while(|line| !line.is_empty())
            .collect::<Vec<_>>()
            .join(" "));
    }
    Ok(body.replace("{{TRANSCRIPT}}", ""))
}

pub fn render(id: &str, prefs: &Settings, transcript: &str) -> Result<String> {
    let body = instructions(id, prefs)?;
    Ok(with_source(body, &prefs.output).replace("{{TRANSCRIPT}}", transcript))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_and_generation_use_the_same_instructions() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        for output in ["en", "zh"] {
            let prefs = Settings {
                output: output.into(),
                ..Default::default()
            };
            let items = built_in_templates(output.into());
            assert_eq!(items.len(), 8);
            for item in items {
                assert_eq!(item.body.matches("{{TRANSCRIPT}}").count(), 1);
                assert_eq!(
                    render(&item.id, &prefs, "test").unwrap(),
                    item.body.replace("{{TRANSCRIPT}}", "test")
                );
                let goal = goal(&item.id, &prefs).unwrap();
                assert!(item.body.starts_with(&goal) && !goal.contains('#'));
                assert!(item.body.contains("# "));
                assert_eq!(item.body.contains("Transcript:"), output == "en");
                assert_eq!(item.body.contains("材料："), output == "zh");
                assert!(!item.body.contains("[!]"));
            }
        }
        let prefs = save(
            &db,
            Template {
                id: String::new(),
                name: "Recap".into(),
                body: "Summarize".into(),
            },
        )
        .unwrap();
        let mut custom = prefs.templates[0].clone();
        let id = custom.id.clone();
        assert!(render(&id, &db.settings().unwrap(), "Sample")
            .unwrap()
            .ends_with("Transcript:\n\nSample"));
        custom.body = "Review {{TRANSCRIPT}} carefully".into();
        let prefs = save(&db, custom.clone()).unwrap();
        assert_eq!(prefs.templates.len(), 1);
        assert!(render(&id, &prefs, "Sample")
            .unwrap()
            .ends_with("Review Sample carefully"));
        custom.id = "speech".into();
        assert!(save(&db, custom).is_err());
    }
}
