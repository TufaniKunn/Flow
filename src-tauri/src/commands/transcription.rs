use crate::language_detection::LanguageStatus;
use crate::managers::model::ModelManager;
use crate::managers::transcription::TranscriptionManager;
use crate::settings::{get_settings, write_settings, ModelUnloadTimeout};
use serde::Serialize;
use specta::Type;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};

#[derive(Serialize, Type)]
pub struct ModelLoadStatus {
    is_loaded: bool,
    current_model: Option<String>,
}

#[tauri::command]
#[specta::specta]
pub fn set_model_unload_timeout(app: AppHandle, timeout: ModelUnloadTimeout) {
    let mut settings = get_settings(&app);
    settings.model_unload_timeout = timeout;
    write_settings(&app, settings);
}

/// Keep the speech model loaded in memory. Turning this on loads the selected
/// model now, so the next recording starts without a load delay.
#[tauri::command]
#[specta::specta]
pub fn change_keep_model_loaded_setting(app: AppHandle, enabled: bool) -> Result<(), String> {
    let mut settings = get_settings(&app);
    settings.keep_model_loaded = enabled;
    write_settings(&app, settings);
    if enabled {
        let transcription_manager = app.state::<Arc<TranscriptionManager>>();
        transcription_manager.initiate_model_load(false);
    }
    Ok(())
}

/// Free the speech model from memory when the main window closes to the tray.
#[tauri::command]
#[specta::specta]
pub fn change_unload_model_on_close_setting(app: AppHandle, enabled: bool) -> Result<(), String> {
    let mut settings = get_settings(&app);
    settings.unload_model_on_close = enabled;
    write_settings(&app, settings);
    Ok(())
}

/// The language transcription on `model_id` will use, for the picker.
#[tauri::command]
#[specta::specta]
pub fn get_language_status(
    app: AppHandle,
    model_manager: State<Arc<ModelManager>>,
    model_id: String,
) -> LanguageStatus {
    let settings = get_settings(&app);
    crate::language_detection::status_for(
        &settings,
        model_manager.get_model_info(&model_id).as_ref(),
        model_manager.language_detector_path().is_some(),
    )
}

#[tauri::command]
#[specta::specta]
pub fn get_model_load_status(
    transcription_manager: State<Arc<TranscriptionManager>>,
) -> Result<ModelLoadStatus, String> {
    Ok(ModelLoadStatus {
        is_loaded: transcription_manager.is_model_loaded(),
        current_model: transcription_manager.get_current_model(),
    })
}

#[tauri::command]
#[specta::specta]
pub fn unload_model_manually(
    transcription_manager: State<Arc<TranscriptionManager>>,
) -> Result<(), String> {
    transcription_manager.ensure_model_unlocked()?;
    transcription_manager.request_unload();
    Ok(())
}
