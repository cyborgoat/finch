#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod alignment;
mod asr_audio;
mod capture;
mod desktop;
mod floating;
mod folders;
mod media;
mod speakers;
mod store;
mod templates;
mod variants;
use store::*;
use tauri::{Manager, State};
mod profiles;
mod providers;
#[tauri::command]
fn settings(db: State<Store>) -> Result<Settings> {
    db.settings()
}
#[tauri::command]
fn preferences(db: State<Store>, mut prefs: Settings) -> Result<Settings> {
    db.update_settings(|current| {
        prefs.voices = std::mem::take(&mut current.voices);
        prefs.vocabulary = std::mem::take(&mut current.vocabulary);
        prefs.templates = std::mem::take(&mut current.templates);
        prefs.speech = std::mem::take(&mut current.speech);
        prefs.llm = std::mem::take(&mut current.llm);
        if prefs.name != current.name {
            if let Some(me) = prefs.voices.iter().find(|v| v.personal) {
                speakers::registry::validate(&prefs, me, Some(&me.id))?;
            }
        }
        *current = prefs;
        Ok(())
    })
}
#[tauri::command]
fn library(db: State<Store>) -> Result<Vec<serde_json::Value>> {
    db.list()
}
#[tauri::command]
fn detail(db: State<Store>, id: String) -> Result<Recording> {
    let mut r = db.get(&id)?;
    r.audio.file = db.path(&r.audio).to_string_lossy().into_owned();
    Ok(r)
}
#[tauri::command]
fn rename(db: State<Store>, id: String, title: String) -> Result<()> {
    db.change(&id, |r| {
        r.title = title;
        Ok(())
    })
}
#[tauri::command]
fn delete_recording(db: State<Store>, id: String) -> Result<()> {
    db.delete(&id)
}
#[tauri::command]
fn save_note(db: State<Store>, id: String, note: Note) -> Result<String> {
    db.save_note(&id, note)
}
#[tauri::command]
fn delete_note(db: State<Store>, id: String, note: String) -> Result<()> {
    db.change(&id, |r| {
        r.notes.retain(|n| n.id != note);
        Ok(())
    })
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(capture::Recorder::default())
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                if let Some(panel) = window.get_webview_window("recorder") {
                    let _ = panel.destroy();
                }
            }
        })
        .setup(|app| {
            folders::setup(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            desktop::open_destination,
            desktop::check_for_updates,
            folders::storage_info,
            folders::data_folder,
            folders::pick_data_folder,
            folders::switch_data_folder,
            settings,
            preferences,
            store::vocabulary::import::preview_vocabulary_import,
            store::vocabulary::update_vocabulary,
            templates::built_in_templates,
            templates::save_template,
            templates::delete_template,
            library,
            store::library::pin_recording,
            store::library::search_library,
            variants::find_transcript_variants,
            variants::search_transcript,
            providers::hint_tokens,
            providers::retranscribe_segment,
            providers::cancel_interactive,
            providers::cancel_retranscription,
            providers::cancel_title,
            providers::suggest_title,
            detail,
            rename,
            store::assignment::speaker,
            store::assignment::undo_speaker,
            delete_recording,
            save_note,
            store::side_notes::edit_side_note,
            store::corrections::edit_transcript,
            store::corrections::edit_transcript_batch,
            delete_note,
            media::media_limits,
            media::waveform_peaks,
            media::import_audio,
            media::save_audio,
            media::discard_audio,
            media::edit_audio,
            media::export_file,
            capture::start_capture,
            capture::check_levels,
            capture::finish_sound_check,
            capture::set_capture_muted,
            capture::pause_capture,
            capture::stop_capture,
            capture::meter,
            floating::float_recorder,
            speakers::registry::voice_status,
            speakers::registry::update_voice,
            speakers::registry::enroll_voice,
            speakers::identify_saved,
            store::assignment::apply_speakers,
            profiles::save_config,
            profiles::select_profile,
            profiles::delete_profile,
            providers::test_config,
            providers::process,
            providers::chat::ask_chat,
            providers::chat::review_spelling_context,
            providers::chat::confirm_chat_review,
            providers::chat::stop_chat,
            store::chat::chat_threads,
            store::chat::chat_messages,
            store::chat::chat_decision,
            store::chat::rename_chat,
            store::chat::delete_chat,
            providers::cancel
        ])
        .run(tauri::generate_context!())
        .expect("Finch could not start");
}
