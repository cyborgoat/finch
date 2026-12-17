use crate::store::{uid, Result, Settings, Store};
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Clone, Serialize, Deserialize)]
pub struct Template {
    id: String,
    name: String,
    body: String,
}

const BUILTINS: &[(&str, &str, &str)] = &[
    (
        "meeting_summary",
        "Meeting summary",
        include_str!("../prompts/meeting_summary.md"),
    ),
    (
        "action_items",
        "Action items",
        include_str!("../prompts/action_items.md"),
    ),
    (
        "key_decisions",
        "Key decisions",
        include_str!("../prompts/key_decisions.md"),
    ),
    (
        "follow_up_email",
        "Follow-up email",
        include_str!("../prompts/follow_up_email.md"),
    ),
    (
        "project_update",
        "Project update",
        include_str!("../prompts/project_update.md"),
    ),
    (
        "interview",
        "Interview insights",
        include_str!("../prompts/interview.md"),
    ),
    (
        "study_notes",
        "Study notes",
        include_str!("../prompts/study_notes.md"),
    ),
    (
        "open_questions",
        "Open questions",
        include_str!("../prompts/open_questions.md"),
    ),
];

#[tauri::command]
pub fn built_in_templates() -> Vec<Template> {
    BUILTINS
        .iter()
        .map(|&(id, name, body)| Template {
            id: id.into(),
            name: name.into(),
            body: body.trim().into(),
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
            || BUILTINS.iter().any(|(_, n, _)| n.to_lowercase() == name)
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

pub fn render(id: &str, prefs: &Settings, transcript: &str) -> Result<String> {
    if let Some((_, _, body)) = BUILTINS.iter().find(|(key, _, _)| *key == id) {
        return Ok(body.replace("{{TRANSCRIPT}}", transcript));
    }
    let template = prefs
        .templates
        .iter()
        .find(|t| t.id == id)
        .ok_or("Template unavailable. Choose a template in Notes.")?;
    let body = &template.body;
    let prompt = if body.contains("{{TRANSCRIPT}}") {
        body.replace("{{TRANSCRIPT}}", transcript)
    } else {
        format!("{body}\n\nTranscript:\n\n{transcript}")
    };
    Ok(format!("Return Markdown with a topic-specific first line in the form TITLE: <title>. Use 3–6 English words (max 48 characters) or up to 14 Chinese characters for the title. Use only facts supported by the transcript.\n\n{prompt}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_and_generation_use_the_same_instructions() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().into()).unwrap();
        for item in built_in_templates() {
            assert_eq!(item.body.matches("{{TRANSCRIPT}}").count(), 1);
            assert_eq!(
                render(&item.id, &db.settings().unwrap(), "test")
                    .unwrap()
                    .trim(),
                item.body.replace("{{TRANSCRIPT}}", "test")
            );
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
