use crate::flow::{ContextDetectionMode, CorrectionLevel, DictionaryReplacement, OutputFormat};
use crate::settings::{get_settings, write_settings};
use tauri::{AppHandle, Emitter};

/// Persist the whole format list (built-in and custom).
#[tauri::command]
#[specta::specta]
pub fn update_formats(app: AppHandle, formats: Vec<OutputFormat>) -> Result<(), String> {
    let mut settings = get_settings(&app);
    settings.formats = formats;
    if !settings
        .formats
        .iter()
        .any(|format| format.id == settings.active_format_id)
    {
        settings.active_format_id = settings
            .formats
            .first()
            .map(|format| format.id.clone())
            .unwrap_or_else(|| "classic".to_string());
    }
    write_settings(&app, settings);
    let _ = app.emit(
        "settings-changed",
        serde_json::json!({ "setting": "formats" }),
    );
    Ok(())
}

/// Select the format used for dictation.
#[tauri::command]
#[specta::specta]
pub fn change_active_format(app: AppHandle, format_id: String) -> Result<(), String> {
    let mut settings = get_settings(&app);
    if !settings.formats.iter().any(|format| format.id == format_id) {
        return Err(format!("Unknown format: {}", format_id));
    }
    settings.active_format_id = format_id;
    write_settings(&app, settings);
    Ok(())
}

/// Choose how Flow picks the format: manual, automatic or hybrid.
#[tauri::command]
#[specta::specta]
pub fn change_context_detection_mode(
    app: AppHandle,
    mode: ContextDetectionMode,
) -> Result<(), String> {
    let mut settings = get_settings(&app);
    settings.context_detection_mode = mode;
    write_settings(&app, settings);
    Ok(())
}

/// Keep the speaker's own words when AI cleanup runs.
#[tauri::command]
#[specta::specta]
pub fn change_preserve_words(app: AppHandle, enabled: bool) -> Result<(), String> {
    let mut settings = get_settings(&app);
    settings.preserve_words = enabled;
    write_settings(&app, settings);
    Ok(())
}

/// Save the custom dictionary find/replace rules.
#[tauri::command]
#[specta::specta]
pub fn update_dictionary_replacements(
    app: AppHandle,
    replacements: Vec<DictionaryReplacement>,
) -> Result<(), String> {
    let mut settings = get_settings(&app);
    settings.dictionary_replacements = replacements;
    write_settings(&app, settings);
    Ok(())
}

/// Choose how much AI correction Flow applies.
#[tauri::command]
#[specta::specta]
pub fn change_correction_level(app: AppHandle, level: CorrectionLevel) -> Result<(), String> {
    let mut settings = get_settings(&app);
    settings.correction_level = level;
    write_settings(&app, settings);
    Ok(())
}

/// Keep the speaker's meaning when AI correction runs.
#[tauri::command]
#[specta::specta]
pub fn change_preserve_meaning(app: AppHandle, enabled: bool) -> Result<(), String> {
    let mut settings = get_settings(&app);
    settings.preserve_meaning = enabled;
    write_settings(&app, settings);
    Ok(())
}

/// Retry AI post-processing for the transcript that failed.
#[tauri::command]
#[specta::specta]
pub async fn retry_post_process(app: AppHandle) -> Result<String, String> {
    crate::actions::retry_post_process(&app).await
}

/// Paste the raw transcript from a failed AI post-processing attempt.
#[tauri::command]
#[specta::specta]
pub async fn paste_original_transcript(app: AppHandle) -> Result<String, String> {
    crate::actions::paste_original_transcript(&app).await
}

/// Dismiss the failed transcript without pasting it.
#[tauri::command]
#[specta::specta]
pub fn cancel_post_process_fallback(app: AppHandle) {
    crate::actions::cancel_post_process_fallback(&app);
}

/// Save the selected accent color.
#[tauri::command]
#[specta::specta]
pub fn change_accent_color(app: AppHandle, color: String) -> Result<(), String> {
    let mut settings = get_settings(&app);
    settings.accent_color = color;
    write_settings(&app, settings);
    Ok(())
}

/// Save the selected model profile.
#[tauri::command]
#[specta::specta]
pub fn change_model_profile(app: AppHandle, profile: String) -> Result<(), String> {
    let mut settings = get_settings(&app);
    settings.model_profile = profile;
    write_settings(&app, settings);
    Ok(())
}

/// Send a tiny request to the selected provider to check that the key, URL
/// and model work. Returns the model's reply.
#[tauri::command]
#[specta::specta]
pub async fn test_post_process_provider(
    app: AppHandle,
    provider_id: String,
) -> Result<String, String> {
    let settings = get_settings(&app);
    let provider = settings
        .post_process_provider(&provider_id)
        .cloned()
        .ok_or_else(|| format!("Unknown provider: {}", provider_id))?;
    if provider_id == crate::settings::APPLE_INTELLIGENCE_PROVIDER_ID {
        return Err("Apple Intelligence runs on-device and cannot be tested this way.".to_string());
    }

    let model = settings
        .post_process_models
        .get(&provider_id)
        .cloned()
        .unwrap_or_default();
    if model.trim().is_empty() {
        return Err("Select a model first.".to_string());
    }

    let api_key = settings
        .post_process_api_keys
        .get(&provider_id)
        .cloned()
        .unwrap_or_default();
    if provider_id != "custom" && api_key.trim().is_empty() {
        return Err(format!("Enter an API key for {} first.", provider.label));
    }

    let disable_reasoning = matches!(provider.id.as_str(), "custom" | "openrouter");
    let reply = crate::llm_client::send_chat_completion(
        &provider,
        api_key,
        &model,
        "Reply with the single word OK.".to_string(),
        disable_reasoning,
    )
    .await?;

    match reply {
        Some(text) if !text.trim().is_empty() => Ok(text.trim().to_string()),
        _ => Err("The provider returned an empty reply.".to_string()),
    }
}
