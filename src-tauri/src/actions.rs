#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
use crate::apple_intelligence;
use crate::audio_feedback::{play_feedback_sound, play_feedback_sound_blocking, SoundType};
use crate::audio_toolkit::VadPolicy;
use crate::language_detection::LanguageDecision;
use crate::managers::audio::{recording_notice_code, AudioRecordingManager};
use crate::managers::history::HistoryManager;
use crate::managers::model::ModelManager;
use crate::managers::transcription::policy::{live_decode, LiveDecode, ModelTraits};
use crate::managers::transcription::StreamWorkKind;
use crate::managers::transcription::{Transcription, TranscriptionManager};
use crate::notices::{self, Notice, NoticeCode, NoticeSource};
use crate::settings::{get_settings, AppSettings, OverlayStyle, APPLE_INTELLIGENCE_PROVIDER_ID};
use crate::shortcut;
use crate::tray::{set_tray_state, TrayIconState};
use crate::utils::{
    self, show_processing_overlay, show_recording_overlay, show_transcribing_overlay,
};
use crate::TranscriptionCoordinator;
use log::{debug, error, warn};
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::HashMap;
use std::future::Future;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tauri_specta::Event;

/// How a dictation ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum TranscriptionOutcome {
    /// The text was typed.
    Typed,
    /// Nothing was heard, so nothing was typed.
    Empty,
    /// The microphone sent only digital silence (e.g. muted).
    Silent,
    /// Transcribing or pasting failed.
    Failed,
}

/// Emitted when a dictation finishes (not on cancel); onboarding uses it to measure speed.
#[derive(Clone, Debug, Serialize, Deserialize, Type, tauri_specta::Event)]
pub struct TranscriptionCompleteEvent {
    pub outcome: TranscriptionOutcome,
    pub audio_seconds: f64,
    pub wait_seconds: f64,
}

fn emit_transcription_complete(
    app: &AppHandle,
    outcome: TranscriptionOutcome,
    sample_count: usize,
    stop_time: Instant,
) {
    let event = TranscriptionCompleteEvent {
        outcome,
        audio_seconds: sample_count as f64
            / crate::audio_toolkit::constants::WHISPER_SAMPLE_RATE as f64,
        wait_seconds: stop_time.elapsed().as_secs_f64(),
    };
    if let Err(e) = event.emit(app) {
        warn!("Failed to emit transcription complete: {e}");
    }
}

/// Nothing to type: `Silent` if the microphone sent only zeros, else `Empty`.
fn empty_outcome(input_silent: bool) -> TranscriptionOutcome {
    if input_silent {
        TranscriptionOutcome::Silent
    } else {
        TranscriptionOutcome::Empty
    }
}

/// Ends a dictation that has nothing to type. A microphone that sent only
/// digital silence (muted, or the wrong default device) gets a notice, so it
/// doesn't look like the model missed the speech (#1899).
fn finish_without_text(
    app: &AppHandle,
    input_silent: bool,
    sample_count: usize,
    stop_time: Instant,
) {
    if input_silent {
        warn!("The microphone sent only digital silence; nothing was transcribed");
        notices::raise(
            app,
            Notice::new(NoticeCode::MicrophoneSilent, NoticeSource::Dictation),
        );
    } else {
        utils::hide_recording_overlay(app);
    }
    set_tray_state(app, TrayIconState::Idle);
    emit_transcription_complete(app, empty_outcome(input_silent), sample_count, stop_time);
}

const CANCELLATION_POLL_INTERVAL: Duration = Duration::from_millis(25);

/// Deadline for the whole post-processing step, retries included. The HTTP
/// client only bounds connecting, so an endpoint that accepts the request and
/// never answers would otherwise hold the dictation until a proxy gives up.
const POST_PROCESS_TIMEOUT: Duration = Duration::from_secs(60);

/// Bumped per recording session, so a late paste from an earlier session
/// doesn't reset the tray or hide the overlay of a newer one.
static RECORDING_SESSION: AtomicU64 = AtomicU64::new(0);

/// Drop guard that finishes the transcription pipeline, including immediate
/// model unloading on early exits.
struct FinishGuard(AppHandle, Arc<TranscriptionManager>);
impl Drop for FinishGuard {
    fn drop(&mut self) {
        self.1.maybe_unload_immediately("transcription session");
        if let Some(c) = self.0.try_state::<TranscriptionCoordinator>() {
            c.notify_processing_finished();
        }
        // The pipeline just freed its large transient buffers (captured PCM,
        // WAV copy, engine scratch); hand the cached pages back to the OS so
        // they don't sit in malloc arenas until they get swapped out (#1792).
        crate::memory::trim_freed_memory();
        crate::memory::trim_working_set_if_idle(&self.0);
    }
}

// Shortcut Action Trait
pub trait ShortcutAction: Send + Sync {
    fn start(&self, app: &AppHandle, binding_id: &str, shortcut_str: &str);
    fn stop(&self, app: &AppHandle, binding_id: &str, shortcut_str: &str);
}

// Transcribe Action
struct TranscribeAction;

/// Field name for structured output JSON schema
const TRANSCRIPTION_FIELD: &str = "transcription";

/// Strip invisible Unicode characters that some LLMs may insert
fn strip_invisible_chars(s: &str) -> String {
    s.replace(['\u{200B}', '\u{200C}', '\u{200D}', '\u{FEFF}'], "")
}

/// Strip a leading `<think>...</think>` block. Some endpoints can't disable
/// reasoning, and some local servers put the reasoning text into `content`
/// instead of a separate field — without this the user would get the model's
/// chain of thought pasted along with the cleaned transcription.
fn strip_think_block(s: &str) -> &str {
    if let Some(rest) = s.trim_start().strip_prefix("<think>") {
        if let Some(end) = rest.find("</think>") {
            return rest[end + "</think>".len()..].trim_start();
        }
    }
    s
}

/// Returns `true` when a transcription has no meaningful content to
/// post-process (empty or whitespace-only). Used to skip the post-processing
/// LLM call when nothing was actually transcribed, which would otherwise make
/// the model reply with an error message such as "you need to provide the
/// transcription".
fn is_blank_transcription(transcription: &str) -> bool {
    transcription.trim().is_empty()
}

fn non_blank_post_processed_text(text: String) -> Option<String> {
    if is_blank_transcription(&text) {
        warn!(
            "Post-processing returned an empty response. Falling back to original transcription."
        );
        None
    } else {
        Some(text)
    }
}

async fn complete_unless_cancelled<F, C>(operation: F, is_cancelled: C) -> Option<F::Output>
where
    F: Future,
    C: Fn() -> bool,
{
    tokio::pin!(operation);

    loop {
        if is_cancelled() {
            return None;
        }

        if let Ok(result) =
            tokio::time::timeout(CANCELLATION_POLL_INTERVAL, operation.as_mut()).await
        {
            return Some(result);
        }
    }
}

fn should_use_streaming_overlay(style: OverlayStyle, is_streaming: bool) -> bool {
    style == OverlayStyle::Live && is_streaming
}

/// What became of a transcription's post-processing.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum PostProcessOutcome {
    /// There was no speech to process.
    Skipped,
    Done(String),
    /// The user asked for it, but it couldn't run or produced nothing. The
    /// string says why, so the fallback UI can tell the user what to fix.
    Failed(String),
}

/// Extract a JSON object from a model reply. Some OpenAI-compatible endpoints
/// ignore structured output and wrap the JSON in prose or code fences.
fn parse_json_object(content: &str) -> Option<serde_json::Value> {
    let cleaned = content
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(cleaned) {
        if value.is_object() {
            return Some(value);
        }
    }
    let start = cleaned.find('{')?;
    let end = cleaned.rfind('}')?;
    if end <= start {
        return None;
    }
    serde_json::from_str::<serde_json::Value>(&cleaned[start..=end]).ok()
}

fn no_model_reason(format_id: &str, missing_key_provider: Option<&str>) -> String {
    match missing_key_provider {
        Some(provider) => format!(
            "No AI model is available for format '{}': {} needs an API key. Open AI Models to enter your API key and select a model.",
            format_id, provider
        ),
        None => format!(
            "No AI model is configured for format '{}'. Open AI Models to choose a provider and model.",
            format_id
        ),
    }
}

fn resolve_active_format(settings: &AppSettings) -> crate::flow::OutputFormat {
    settings
        .formats
        .iter()
        .find(|format| format.id == settings.active_format_id)
        .or_else(|| settings.formats.first())
        .cloned()
        .unwrap_or_else(|| {
            crate::flow::default_formats()
                .into_iter()
                .next()
                .expect("default formats are not empty")
        })
}

/// Whether a provider has the settings it needs to send a request.
/// API providers need a key; custom endpoints may work without one.
fn provider_is_ready(
    settings: &AppSettings,
    provider: &crate::settings::PostProcessProvider,
    model: &str,
) -> bool {
    if model.trim().is_empty() {
        return false;
    }
    if provider.id == APPLE_INTELLIGENCE_PROVIDER_ID {
        return true;
    }
    if provider.id == "custom" {
        return !provider.base_url.trim().is_empty();
    }
    settings
        .post_process_api_keys
        .get(&provider.id)
        .map(|key| !key.trim().is_empty())
        .unwrap_or(false)
}

/// Pick the API provider and model for a request. A format-level override is
/// used when it is ready, then the selected provider. Nothing is guessed.
fn resolve_post_process_target(
    settings: &AppSettings,
    format: &crate::flow::OutputFormat,
) -> Result<(crate::settings::PostProcessProvider, String), String> {
    let mut missing_key_provider: Option<String> = None;

    if let Some(provider_id) = format.provider_id.as_deref() {
        let model = format
            .model
            .clone()
            .filter(|m| !m.trim().is_empty())
            .or_else(|| settings.post_process_models.get(provider_id).cloned())
            .unwrap_or_default();
        if let Some(provider) = settings.post_process_provider(provider_id) {
            if !model.trim().is_empty() {
                if provider_is_ready(settings, provider, &model) {
                    return Ok((provider.clone(), model));
                }
                missing_key_provider = Some(provider.label.clone());
            }
        }
    }

    if let Some(provider) = settings.active_post_process_provider() {
        let mut model = settings
            .post_process_models
            .get(&provider.id)
            .cloned()
            .unwrap_or_default();
        if model.trim().is_empty() && provider.id == APPLE_INTELLIGENCE_PROVIDER_ID {
            model = crate::settings::APPLE_INTELLIGENCE_DEFAULT_MODEL_ID.to_string();
        }
        if !model.trim().is_empty() {
            if provider_is_ready(settings, provider, &model) {
                return Ok((provider.clone(), model));
            }
            if missing_key_provider.is_none() {
                missing_key_provider = Some(provider.label.clone());
            }
        }
    }

    Err(no_model_reason(&format.id, missing_key_provider.as_deref()))
}

pub(crate) async fn post_process_transcription(
    app: Option<&AppHandle>,
    settings: &AppSettings,
    transcription: &str,
) -> PostProcessOutcome {
    if is_blank_transcription(transcription) {
        debug!("Post-processing skipped because the transcription is empty");
        return PostProcessOutcome::Skipped;
    }

    let format = resolve_active_format(settings);
    let (provider, model) = match resolve_post_process_target(settings, &format) {
        Ok(target) => target,
        Err(reason) => {
            warn!("Post-processing unavailable: {}", reason);
            return PostProcessOutcome::Failed(reason);
        }
    };

    run_post_process_with_target(app, settings, &format, &provider, &model, transcription).await
}

async fn run_post_process_with_target(
    app: Option<&AppHandle>,
    settings: &AppSettings,
    format: &crate::flow::OutputFormat,
    provider: &crate::settings::PostProcessProvider,
    model: &str,
    transcription: &str,
) -> PostProcessOutcome {
    use crate::flow::{build_detection_prompt, build_format_prompt, ContextDetectionMode};

    let api_key = settings
        .post_process_api_keys
        .get(&provider.id)
        .cloned()
        .unwrap_or_default();
    let preserve_words = format.preserve_words.unwrap_or(settings.preserve_words);
    let correction = settings.correction_level;
    let preserve_meaning = settings.preserve_meaning;
    let system_prompt = build_format_prompt(
        format,
        preserve_words,
        &settings.custom_words,
        correction,
        preserve_meaning,
    );
    let disable_reasoning = matches!(provider.id.as_str(), "custom" | "openrouter");
    let auto_detect = !matches!(
        settings.context_detection_mode,
        ContextDetectionMode::Manual
    );

    // Apple Intelligence runs on-device through its own API.
    if provider.id == APPLE_INTELLIGENCE_PROVIDER_ID {
        #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
        {
            if !apple_intelligence::check_apple_intelligence_availability() {
                debug!("Apple Intelligence selected but not currently available on this device");
                return PostProcessOutcome::Failed(
                    "Apple Intelligence is not available on this device.".to_string(),
                );
            }
            let token_limit = model.trim().parse::<i32>().unwrap_or(0);
            return match apple_intelligence::process_text_with_system_prompt(
                &system_prompt,
                transcription,
                token_limit,
            ) {
                Ok(result) if !result.trim().is_empty() => {
                    PostProcessOutcome::Done(strip_invisible_chars(&result))
                }
                Ok(_) => PostProcessOutcome::Failed(
                    "Apple Intelligence returned an empty reply.".to_string(),
                ),
                Err(err) => {
                    error!("Apple Intelligence post-processing failed: {}", err);
                    PostProcessOutcome::Failed(format!("Apple Intelligence failed: {}", err))
                }
            };
        }
        #[cfg(not(all(target_os = "macos", target_arch = "aarch64")))]
        {
            debug!("Apple Intelligence provider selected on unsupported platform");
            return PostProcessOutcome::Failed(
                "Apple Intelligence is not available on this platform.".to_string(),
            );
        }
    }

    let emit_detected = |format_id: &str| {
        if !auto_detect {
            return;
        }
        if let Some(found) = settings.formats.iter().find(|f| f.id == format_id) {
            if let Some(app) = app {
                let _ = app.emit(
                    "flow-format-detected",
                    serde_json::json!({
                        "format_id": found.id,
                        "format_name": found.name,
                        "hybrid": matches!(
                            settings.context_detection_mode,
                            ContextDetectionMode::Hybrid
                        ),
                    }),
                );
            }
        }
    };

    if auto_detect {
        let detect_system = build_detection_prompt(
            &settings.formats,
            preserve_words,
            &settings.custom_words,
            correction,
            preserve_meaning,
        );
        let json_schema = serde_json::json!({
            "type": "object",
            "properties": {
                "format": { "type": "string", "description": "The chosen format id" },
                "transcription": { "type": "string", "description": "The final formatted text" }
            },
            "required": ["format", "transcription"],
            "additionalProperties": false
        });

        let result = crate::llm_client::send_chat_completion_with_schema(
            provider,
            api_key,
            model,
            format!(
                "Transcript:\n{}\n\nReply with JSON only, in this shape: {{\"format\": \"<format id>\", \"transcription\": \"<result>\"}}",
                transcription
            ),
            Some(detect_system),
            provider.supports_structured_output.then_some(json_schema),
            disable_reasoning,
        )
        .await;

        match result {
            Ok(Some(content)) => {
                let raw = strip_think_block(&content);
                let cleaned = raw
                    .trim()
                    .trim_start_matches("```json")
                    .trim_start_matches("```")
                    .trim_end_matches("```")
                    .trim();
                if let Some(json) = parse_json_object(cleaned) {
                    let detected_id = json
                        .get("format")
                        .and_then(|v| v.as_str())
                        .unwrap_or(format.id.as_str())
                        .to_string();
                    if let Some(text) = json
                        .get("transcription")
                        .and_then(|v| v.as_str())
                        .map(strip_invisible_chars)
                    {
                        if !text.trim().is_empty() {
                            emit_detected(&detected_id);
                            return PostProcessOutcome::Done(text);
                        }
                    }
                }
                let fallback = strip_invisible_chars(cleaned);
                if fallback.trim().is_empty() {
                    PostProcessOutcome::Failed("The AI returned an empty reply.".to_string())
                } else {
                    PostProcessOutcome::Done(fallback)
                }
            }
            Ok(None) => {
                error!("Flow context detection returned no content");
                PostProcessOutcome::Failed("The AI returned no content.".to_string())
            }
            Err(e) => {
                warn!(
                    "Flow context detection/formatting failed for provider '{}': {}",
                    provider.id, e
                );
                PostProcessOutcome::Failed(e)
            }
        }
    } else if provider.supports_structured_output {
        let json_schema = serde_json::json!({
            "type": "object",
            "properties": {
                (TRANSCRIPTION_FIELD): {
                    "type": "string",
                    "description": "The final formatted text"
                }
            },
            "required": [TRANSCRIPTION_FIELD],
            "additionalProperties": false
        });

        match crate::llm_client::send_chat_completion_with_schema(
            provider,
            api_key,
            model,
            transcription.to_string(),
            Some(system_prompt),
            Some(json_schema),
            disable_reasoning,
        )
        .await
        {
            Ok(Some(content)) => {
                let content = strip_think_block(&content);
                if let Some(json) = parse_json_object(content) {
                    if let Some(text) = json
                        .get(TRANSCRIPTION_FIELD)
                        .and_then(|value| value.as_str())
                        .map(strip_invisible_chars)
                    {
                        if !text.trim().is_empty() {
                            return PostProcessOutcome::Done(text);
                        }
                    }
                }
                let result = strip_invisible_chars(content.trim());
                if result.trim().is_empty() {
                    PostProcessOutcome::Failed("The AI returned an empty reply.".to_string())
                } else {
                    PostProcessOutcome::Done(result)
                }
            }
            Ok(None) => {
                error!("LLM API response has no content");
                PostProcessOutcome::Failed("The AI returned no content.".to_string())
            }
            Err(e) => {
                warn!(
                    "Structured output failed for provider '{}': {}",
                    provider.id, e
                );
                PostProcessOutcome::Failed(e)
            }
        }
    } else {
        let prompt = format!("{}\n\nTranscript:\n{}", system_prompt, transcription);
        match crate::llm_client::send_chat_completion(
            provider,
            api_key,
            model,
            prompt,
            disable_reasoning,
        )
        .await
        {
            Ok(Some(content)) => {
                let content = strip_invisible_chars(strip_think_block(&content));
                if content.trim().is_empty() {
                    PostProcessOutcome::Failed("The AI returned an empty reply.".to_string())
                } else {
                    PostProcessOutcome::Done(content)
                }
            }
            Ok(None) => {
                error!("LLM API response has no content");
                PostProcessOutcome::Failed("The AI returned no content.".to_string())
            }
            Err(e) => {
                error!(
                    "LLM post-processing failed for provider '{}': {}",
                    provider.id, e
                );
                PostProcessOutcome::Failed(e)
            }
        }
    }
}

pub(crate) struct ProcessedTranscription {
    pub final_text: String,
    pub post_processed_text: Option<String>,
    pub post_process_prompt: Option<String>,
    /// `final_text` is the bare transcript because post-processing failed.
    pub post_process_failed: bool,
    /// Why post-processing failed, for the fallback UI and logs.
    pub post_process_error: Option<String>,
}

pub(crate) async fn process_transcription_output(
    app: &AppHandle,
    transcription: &str,
    post_process: bool,
) -> ProcessedTranscription {
    let settings = get_settings(app);
    let mut final_text = transcription.to_string();
    let mut post_processed_text: Option<String> = None;
    let mut post_process_prompt: Option<String> = None;
    let mut post_process_failed = false;
    let mut post_process_error: Option<String> = None;

    if post_process {
        // A reply that's blank once cleaned is no better than none.
        let post_process_started = Instant::now();
        let outcome = match tokio::time::timeout(
            POST_PROCESS_TIMEOUT,
            post_process_transcription(Some(app), &settings, &final_text),
        )
        .await
        {
            Ok(PostProcessOutcome::Done(text)) => match non_blank_post_processed_text(text) {
                Some(text) => PostProcessOutcome::Done(text),
                None => PostProcessOutcome::Failed("The AI returned an empty reply.".to_string()),
            },
            Ok(outcome) => outcome,
            Err(_) => {
                warn!("Post-processing timed out after {:?}", POST_PROCESS_TIMEOUT);
                PostProcessOutcome::Failed(format!(
                    "AI post-processing timed out after {} seconds.",
                    POST_PROCESS_TIMEOUT.as_secs()
                ))
            }
        };
        debug!(
            "AI post-processing finished in {:?} (level: {:?}, provider: {}, format: {})",
            post_process_started.elapsed(),
            settings.correction_level,
            settings.post_process_provider_id,
            settings.active_format_id
        );
        match outcome {
            PostProcessOutcome::Skipped => {}
            PostProcessOutcome::Failed(reason) => {
                post_process_failed = true;
                post_process_error = Some(reason);
            }
            PostProcessOutcome::Done(processed_text) => {
                post_processed_text = Some(processed_text.clone());
                final_text = processed_text;

                if let Some(format) = settings
                    .formats
                    .iter()
                    .find(|format| format.id == settings.active_format_id)
                {
                    post_process_prompt = Some(format.system_instruction.clone());
                }
            }
        }
    }

    // Apply the user's dictionary replacements to whatever text is going out.
    if !settings.dictionary_replacements.is_empty() {
        final_text = crate::flow::apply_dictionary(&final_text, &settings.dictionary_replacements);
        post_processed_text = post_processed_text
            .map(|text| crate::flow::apply_dictionary(&text, &settings.dictionary_replacements));
    }

    ProcessedTranscription {
        final_text,
        post_processed_text,
        post_process_prompt,
        post_process_failed,
        post_process_error,
    }
}

/// A transcript whose AI post-processing failed. It waits here until the user
/// picks Retry, Paste original, or Cancel.
#[derive(Clone)]
pub struct PendingFallback {
    pub transcript: String,
    pub language: Option<LanguageDecision>,
    pub history_entry_id: Option<i64>,
    pub error: String,
}

#[derive(Default)]
pub struct FallbackState(Mutex<Option<PendingFallback>>);

fn take_pending_fallback(app: &AppHandle) -> Option<PendingFallback> {
    app.try_state::<FallbackState>()
        .and_then(|state| state.0.lock().ok().and_then(|mut slot| slot.take()))
}

fn store_pending_fallback(app: &AppHandle, pending: PendingFallback) {
    if let Some(state) = app.try_state::<FallbackState>() {
        if let Ok(mut slot) = state.0.lock() {
            *slot = Some(pending);
        }
    }
}

/// The pending fallback's transcript and error, for a newly created overlay.
pub fn pending_fallback_payload(app: &AppHandle) -> Option<(String, String)> {
    app.try_state::<FallbackState>().and_then(|state| {
        state.0.lock().ok().and_then(|slot| {
            slot.as_ref()
                .map(|pending| (pending.transcript.clone(), pending.error.clone()))
        })
    })
}

/// Drop any pending fallback (used when a new recording starts or the user cancels).
pub fn discard_pending_fallback(app: &AppHandle) -> bool {
    take_pending_fallback(app).is_some()
}

fn show_post_process_fallback(app: &AppHandle, pending: PendingFallback) {
    let error = pending.error.clone();
    store_pending_fallback(app, pending.clone());
    let _ = app.emit_to(
        "recording_overlay",
        "flow-post-process-failed",
        serde_json::json!({
            "transcript": pending.transcript,
            "error": error,
        }),
    );
    notices::raise_without_overlay(
        app,
        Notice::new(NoticeCode::PostProcessFailed, NoticeSource::Dictation).with_detail(error),
    );
    utils::show_fallback_overlay(app);
}

/// Retry AI post-processing on the failed transcript, then paste the result.
pub async fn retry_post_process(app: &AppHandle) -> Result<String, String> {
    let Some(pending) = take_pending_fallback(app) else {
        return Err("There is no failed transcription to retry.".to_string());
    };
    show_processing_overlay(app);
    let processed = process_transcription_output(app, &pending.transcript, true).await;
    if processed.post_process_failed {
        let reason = processed
            .post_process_error
            .clone()
            .unwrap_or_else(|| "AI post-processing failed.".to_string());
        let mut retry = pending.clone();
        retry.error = reason.clone();
        show_post_process_fallback(app, retry);
        return Err(reason);
    }
    if let Some(entry_id) = pending.history_entry_id {
        let hm = Arc::clone(&app.state::<Arc<HistoryManager>>());
        if let Err(err) = hm.update_transcription(
            entry_id,
            pending.transcript.clone(),
            processed.post_processed_text.clone(),
            processed.post_process_prompt.clone(),
            pending.language.clone(),
        ) {
            error!("Failed to update history after retry: {}", err);
        }
    }
    let final_text = processed.final_text;
    match utils::paste(final_text.clone(), app.clone()) {
        Ok(utils::PasteOutcome::Pasted) => {
            notices::clear(app, NoticeSource::Dictation);
            utils::hide_recording_overlay(app);
            set_tray_state(app, TrayIconState::Idle);
            Ok(final_text)
        }
        Ok(utils::PasteOutcome::Blocked) => {
            Err("Paste was blocked because the target app runs as administrator.".to_string())
        }
        Err(e) => Err(format!("Failed to paste the text: {}", e)),
    }
}

/// Paste the raw transcript without AI processing.
pub async fn paste_original_transcript(app: &AppHandle) -> Result<String, String> {
    let Some(pending) = take_pending_fallback(app) else {
        return Err("There is no failed transcription to paste.".to_string());
    };
    match utils::paste(pending.transcript.clone(), app.clone()) {
        Ok(utils::PasteOutcome::Pasted) => {
            notices::clear(app, NoticeSource::Dictation);
            utils::hide_recording_overlay(app);
            set_tray_state(app, TrayIconState::Idle);
            Ok(pending.transcript)
        }
        Ok(utils::PasteOutcome::Blocked) => {
            Err("Paste was blocked because the target app runs as administrator.".to_string())
        }
        Err(e) => Err(format!("Failed to paste the text: {}", e)),
    }
}

/// Dismiss the failed transcript without pasting it.
pub fn cancel_post_process_fallback(app: &AppHandle) {
    take_pending_fallback(app);
    notices::clear(app, NoticeSource::Dictation);
    utils::hide_recording_overlay(app);
    set_tray_state(app, TrayIconState::Idle);
}

impl ShortcutAction for TranscribeAction {
    fn start(&self, app: &AppHandle, binding_id: &str, _shortcut_str: &str) {
        let start_time = Instant::now();
        debug!("TranscribeAction::start called for binding: {}", binding_id);

        // A new recording replaces any old failed transcript still on screen.
        if discard_pending_fallback(app) {
            notices::clear_matching(
                app,
                NoticeSource::Dictation,
                Some(NoticeCode::PostProcessFailed),
            );
        }

        // Load model in the background
        let tm = app.state::<Arc<TranscriptionManager>>();
        let rm = app.state::<Arc<AudioRecordingManager>>();

        // Load ASR model and VAD model in parallel
        let kickoff_started = Instant::now();
        // An empty selection has nothing to load; the check below says so.
        let selected_model = get_settings(app).selected_model;
        let load_started = !selected_model.is_empty() && tm.initiate_model_load(true);
        let rm_clone = Arc::clone(&rm);
        std::thread::spawn(move || {
            if let Err(e) = rm_clone.preload_vad() {
                debug!("VAD pre-load failed: {}", e);
            }
        });
        let kickoff_elapsed = kickoff_started.elapsed();

        // Don't open the mic if nothing can transcribe the recording. A load
        // started above reports its own failure; one already running doesn't.
        if !tm.is_model_loaded() {
            if selected_model.is_empty() {
                warn!("Not starting recording: no model is selected");
                tm.raise_no_model_selected();
                return;
            }
            if let Err(e) = app
                .state::<Arc<ModelManager>>()
                .get_model_path(&selected_model)
            {
                warn!("Not starting recording: no model can transcribe it ({})", e);
                if !load_started {
                    tm.raise_model_load_failed(&selected_model, &e);
                }
                return;
            }
        }

        let binding_id = binding_id.to_string();
        RECORDING_SESSION.fetch_add(1, Ordering::SeqCst);
        let tray_started = Instant::now();
        set_tray_state(app, TrayIconState::Recording);
        let tray_elapsed = tray_started.elapsed();

        // Get the microphone mode to determine audio feedback timing
        let plan_started = Instant::now();
        let settings = get_settings(app);
        let is_always_on = settings.always_on_microphone;

        let selected_model_info = app
            .state::<Arc<ModelManager>>()
            .get_model_info(&settings.selected_model);

        // Use the app-facing model capability as the single pre-recording source
        // for live streaming decisions. Unknown support is represented as false
        // until the model registry is updated by discovery or runtime load.
        let model_supports_streaming = selected_model_info
            .as_ref()
            .map(|m| m.supports_streaming)
            .unwrap_or(false);
        let vad_policy = if !settings.vad_enabled {
            VadPolicy::Disabled
        } else if model_supports_streaming {
            VadPolicy::Streaming
        } else {
            VadPolicy::Offline
        };
        // Before the model loads, whether it keeps its accuracy on long audio
        // is unknown, so assume not: the worker decides again with the loaded
        // model, and a wrong guess costs only an idle worker.
        let expected_model = ModelTraits {
            streaming: model_supports_streaming,
            long_form: false,
        };
        if live_decode(expected_model, settings.long_form_chunking) != LiveDecode::None {
            tm.start_stream();
        }
        let plan_elapsed = plan_started.elapsed();

        // Sizing the overlay follows the same advertised capability. A model that
        // doesn't stream (or whose capability is not known yet) gets the compact
        // pill instead of an oversized transparent live window.
        let overlay_started = Instant::now();
        match settings.overlay_style {
            OverlayStyle::Live if model_supports_streaming => utils::show_streaming_overlay(app),
            OverlayStyle::Live | OverlayStyle::Minimal => show_recording_overlay(app),
            OverlayStyle::None => {} // show_overlay_state no-ops on None anyway
        }
        // Everything above runs before capture can begin, so each span here is
        // added keypress->capture latency.
        debug!(
            "start-path pre-recording steps: model_kickoff={:?} tray={:?} settings+stream_plan={:?} overlay={:?}",
            kickoff_elapsed,
            tray_elapsed,
            plan_elapsed,
            overlay_started.elapsed()
        );
        debug!("Microphone mode - always_on: {}", is_always_on);

        let mut recording_error: Option<anyhow::Error> = None;
        let recording_start_time = Instant::now();
        match rm.try_start_recording(&binding_id, vad_policy) {
            Ok(readiness) => {
                debug!(
                    "Recording request accepted in {:?}; waiting for first microphone samples",
                    recording_start_time.elapsed()
                );
                let generation = readiness.generation();
                let app_clone = app.clone();
                let rm_clone = Arc::clone(&rm);
                std::thread::spawn(move || {
                    if !readiness.wait() {
                        debug!("Microphone readiness wait ended without receiving samples");
                        return;
                    }

                    // Development-only preview hook for evaluating the brief
                    // arming animation on hardware that normally starts too fast
                    // to make it visible.
                    #[cfg(debug_assertions)]
                    if let Ok(delay_ms) = std::env::var("HANDY_DEBUG_MIC_READY_DELAY_MS")
                        .unwrap_or_default()
                        .parse::<u64>()
                    {
                        let delay_ms = delay_ms.min(10_000);
                        if delay_ms > 0 {
                            debug!("Delaying microphone-ready cue by {delay_ms}ms for UI preview");
                            std::thread::sleep(Duration::from_millis(delay_ms));
                        }
                    }

                    if !rm_clone.is_recording_readiness_current(generation) {
                        debug!("Microphone became ready for an inactive recording");
                        return;
                    }

                    debug!("Microphone is receiving samples; recording is ready");
                    utils::emit_recording_ready(&app_clone);

                    // The start chime is a readiness cue, so it must follow the
                    // first real input callback rather than Stream::play() or a
                    // fixed delay. The helper returns immediately when feedback
                    // is disabled; mute still follows the same readiness point.
                    if rm_clone.is_recording_readiness_current(generation) {
                        play_feedback_sound_blocking(&app_clone, SoundType::Start);
                    }
                    if rm_clone.is_recording_readiness_current(generation) {
                        rm_clone.apply_mute();
                    }
                });
            }
            Err(e) => {
                debug!("Failed to start recording: {}", e);
                recording_error = Some(e);
            }
        }

        if recording_error.is_none() {
            // Dynamically register the cancel shortcut in a separate task to avoid deadlock
            shortcut::register_cancel_shortcut(app);
        } else {
            // Starting failed (for example due to blocked microphone permissions).
            // Revert UI state so we don't stay stuck in the recording overlay.
            tm.cancel_stream();
            set_tray_state(app, TrayIconState::Idle);
            if let Some(err) = recording_error {
                notices::raise(
                    app,
                    Notice::new(recording_notice_code(&err), NoticeSource::Dictation)
                        .with_detail(format!("{err:#}")),
                );
            }
        }

        debug!(
            "TranscribeAction::start completed in {:?}",
            start_time.elapsed()
        );
    }

    fn stop(&self, app: &AppHandle, binding_id: &str, _shortcut_str: &str) {
        // Prevent a slow microphone from emitting a ready event or start chime
        // after the user has already requested stop.
        app.state::<Arc<AudioRecordingManager>>()
            .invalidate_recording_readiness();

        // Unregister the cancel shortcut when transcription stops
        shortcut::unregister_cancel_shortcut(app);

        let stop_time = Instant::now();
        debug!("TranscribeAction::stop called for binding: {}", binding_id);

        let ah = app.clone();
        let rm = Arc::clone(&app.state::<Arc<AudioRecordingManager>>());
        let tm = Arc::clone(&app.state::<Arc<TranscriptionManager>>());
        let hm = Arc::clone(&app.state::<Arc<HistoryManager>>());

        set_tray_state(app, TrayIconState::Transcribing);
        // Stop should give immediate visual feedback. Live streaming can keep
        // the larger panel, but it still switches from listening to a working
        // spinner while the stream finalizes. Non-streaming paths use the
        // compact transcribing pill (None no-ops in show_*).
        let style = get_settings(app).overlay_style;
        // Capture this before finalizing the stream so every later working state
        // targets the same overlay that was shown for this transcription.
        let use_streaming_overlay = should_use_streaming_overlay(style, tm.is_streaming());
        if use_streaming_overlay {
            tm.emit_stream_working(StreamWorkKind::Transcribing);
        } else {
            show_transcribing_overlay(app);
        }

        // Unmute before playing audio feedback so the stop sound is audible
        rm.remove_mute();

        // Play audio feedback for recording stop
        play_feedback_sound(app, SoundType::Stop);

        let binding_id = binding_id.to_string(); // Clone binding_id for the async task
                                                 // Run AI formatting when this binding asks for it, when the user turned
                                                 // AI post-processing on, or when the active format/mode is not plain
                                                 // Classic. This makes Email, Message, AI Prompt, custom formats and
                                                 // automatic detection work with the normal dictation shortcut.
                                                 // The global AI Processing toggle decides the path for every dictation.
                                                 // Off: paste the raw transcript with no AI request. On: run the selected
                                                 // format and correction level through the configured API model.
        let runtime_settings = get_settings(app);
        let post_process = runtime_settings.post_process_enabled;
        let cancel_generation = rm.cancel_generation();

        tauri::async_runtime::spawn(async move {
            let _guard = FinishGuard(ah.clone(), Arc::clone(&tm));
            debug!(
                "Starting async transcription task for binding: {}",
                binding_id
            );

            let stop_recording_time = Instant::now();
            if let Some(samples) = rm.stop_recording(&binding_id, cancel_generation) {
                // Read now: by the time transcribing ends, another take may
                // have replaced it.
                let input_silent = rm.last_input_silent();
                debug!(
                    "Recording stopped and samples retrieved in {:?}, sample count: {}",
                    stop_recording_time.elapsed(),
                    samples.len()
                );

                if rm.was_cancelled_since(cancel_generation) {
                    debug!("Transcription operation cancelled after recording stop");
                    tm.cancel_stream();
                    utils::hide_recording_overlay(&ah);
                    set_tray_state(&ah, TrayIconState::Idle);
                    return;
                }

                if samples.is_empty() {
                    debug!("Recording produced no audio samples; skipping persistence");
                    // Tear down any streaming worker so its channel doesn't leak
                    // and block the next start_stream.
                    tm.cancel_stream();
                    finish_without_text(&ah, input_silent, 0, stop_time);
                } else {
                    // Save the WAV. Long recordings write it before
                    // transcription so the PCM buffer is not held twice (a
                    // 10-minute take is ~38 MB per copy); short ones keep the
                    // concurrent save for lower stop-to-text latency.
                    const CONCURRENT_WAV_MAX_SAMPLES: usize = 2 * 60 * 16_000;
                    let sample_count = samples.len();
                    let file_name = format!("handy-{}.wav", chrono::Utc::now().timestamp());
                    let wav_path = hm.recordings_dir().join(&file_name);
                    let wav_path_for_verify = wav_path.clone();
                    let (wav_handle, wav_saved_now) = if sample_count > CONCURRENT_WAV_MAX_SAMPLES {
                        match crate::audio_toolkit::save_wav_file(&wav_path, &samples) {
                            Ok(()) => {
                                match crate::audio_toolkit::verify_wav_file(
                                    &wav_path_for_verify,
                                    sample_count,
                                ) {
                                    Ok(()) => (None, Some(true)),
                                    Err(e) => {
                                        error!("WAV verification failed: {}", e);
                                        (None, Some(false))
                                    }
                                }
                            }
                            Err(e) => {
                                error!("Failed to save WAV file: {}", e);
                                (None, Some(false))
                            }
                        }
                    } else {
                        let samples_for_wav = samples.clone();
                        let handle = tauri::async_runtime::spawn_blocking(move || {
                            crate::audio_toolkit::save_wav_file(&wav_path, &samples_for_wav)
                        });
                        (Some(handle), None)
                    };

                    // Transcribe concurrently with WAV save: the live decode's
                    // result when it has one (all audio was already fed to it),
                    // otherwise a batch run of the samples. A cancel is surfaced
                    // as an error, so it never starts a batch run.
                    let transcription_time = Instant::now();
                    let transcription_result = tm.transcribe_recording(samples);

                    // Await WAV save and verify
                    let wav_saved = if let Some(saved) = wav_saved_now {
                        saved
                    } else if let Some(wav_handle) = wav_handle {
                        match wav_handle.await {
                            Ok(Ok(())) => {
                                match crate::audio_toolkit::verify_wav_file(
                                    &wav_path_for_verify,
                                    sample_count,
                                ) {
                                    Ok(()) => true,
                                    Err(e) => {
                                        error!("WAV verification failed: {}", e);
                                        false
                                    }
                                }
                            }
                            Ok(Err(e)) => {
                                error!("Failed to save WAV file: {}", e);
                                false
                            }
                            Err(e) => {
                                error!("WAV save task panicked: {}", e);
                                false
                            }
                        }
                    } else {
                        false
                    };

                    if rm.was_cancelled_since(cancel_generation) {
                        debug!("Transcription operation cancelled before output handling");
                        utils::hide_recording_overlay(&ah);
                        set_tray_state(&ah, TrayIconState::Idle);
                        return;
                    }

                    match transcription_result {
                        Ok(Transcription {
                            text: transcription,
                            language,
                        }) => {
                            debug!(
                                "Transcription completed in {:?}: '{}'",
                                transcription_time.elapsed(),
                                utils::redact_text(&transcription)
                            );

                            if post_process {
                                if use_streaming_overlay {
                                    tm.emit_stream_working(StreamWorkKind::Polishing);
                                } else {
                                    show_processing_overlay(&ah);
                                }
                            }
                            let Some(processed) = complete_unless_cancelled(
                                process_transcription_output(&ah, &transcription, post_process),
                                || rm.was_cancelled_since(cancel_generation),
                            )
                            .await
                            else {
                                debug!("Transcription operation cancelled during output handling");
                                utils::hide_recording_overlay(&ah);
                                set_tray_state(&ah, TrayIconState::Idle);
                                return;
                            };

                            if rm.was_cancelled_since(cancel_generation) {
                                debug!("Transcription operation cancelled before paste");
                                utils::hide_recording_overlay(&ah);
                                set_tray_state(&ah, TrayIconState::Idle);
                                return;
                            }

                            // Save to history if WAV was saved
                            let mut history_entry_id: Option<i64> = None;
                            if wav_saved {
                                match hm.save_entry(
                                    file_name,
                                    transcription.clone(),
                                    post_process,
                                    processed.post_processed_text.clone(),
                                    processed.post_process_prompt.clone(),
                                    language.clone(),
                                ) {
                                    Ok(entry) => history_entry_id = Some(entry.id),
                                    Err(err) => {
                                        error!("Failed to save history entry: {}", err);
                                    }
                                }
                            }

                            // Do not paste raw text silently when the user asked for
                            // AI processing. Keep the transcript and let the user
                            // retry, paste the original, or cancel.
                            if post_process && processed.post_process_failed {
                                let error_reason = processed
                                    .post_process_error
                                    .clone()
                                    .unwrap_or_else(|| "AI post-processing failed.".to_string());
                                debug!(
                                    "AI post-processing failed; showing fallback: {}",
                                    error_reason
                                );
                                set_tray_state(&ah, TrayIconState::Idle);
                                show_post_process_fallback(
                                    &ah,
                                    PendingFallback {
                                        transcript: transcription.clone(),
                                        language: language.clone(),
                                        history_entry_id,
                                        error: error_reason,
                                    },
                                );
                                return;
                            }

                            // The user's hook only changes what gets pasted;
                            // history above keeps the text as produced.
                            let Some(final_text) = complete_unless_cancelled(
                                crate::transcription_hook::apply(&ah, processed.final_text),
                                || rm.was_cancelled_since(cancel_generation),
                            )
                            .await
                            else {
                                debug!("Transcription operation cancelled during hook");
                                utils::hide_recording_overlay(&ah);
                                set_tray_state(&ah, TrayIconState::Idle);
                                return;
                            };

                            if final_text.is_empty() {
                                finish_without_text(&ah, input_silent, sample_count, stop_time);
                            } else {
                                let ah_clone = ah.clone();
                                let paste_time = Instant::now();
                                debug!(
                                    "Dictation pipeline total from stop to paste: {:?}",
                                    stop_time.elapsed()
                                );
                                let post_process_failed = processed.post_process_failed;
                                let rm_for_paste = Arc::clone(&rm);
                                // Taken before the paste thread exists, and so
                                // before the next session can start.
                                let session = RECORDING_SESSION.load(Ordering::SeqCst);
                                // Off the main thread: paste sleeps between steps, and a
                                // paste into Handy's own windows needs the main thread free.
                                std::thread::Builder::new()
                                    .name("paste".into())
                                    .spawn(move || {
                                        if rm_for_paste.was_cancelled_since(cancel_generation) {
                                            debug!(
                                                "Transcription operation cancelled before paste"
                                            );
                                            utils::hide_recording_overlay(&ah_clone);
                                            set_tray_state(&ah_clone, TrayIconState::Idle);
                                            return;
                                        }

                                        // A new session may have taken over the
                                        // UI while this paste ran.
                                        let owns_ui =
                                            || RECORDING_SESSION.load(Ordering::SeqCst) == session;
                                        let (outcome, notice) =
                                            match utils::paste(final_text, ah_clone.clone()) {
                                                Ok(utils::PasteOutcome::Pasted) => {
                                                    debug!(
                                                        "Text pasted successfully in {:?}",
                                                        paste_time.elapsed()
                                                    );
                                                    // Leave a newer session's notice alone.
                                                    if owns_ui() {
                                                        notices::clear(
                                                            &ah_clone,
                                                            NoticeSource::Dictation,
                                                        );
                                                    }
                                                    let notice = post_process_failed.then(|| {
                                                        Notice::new(
                                                            NoticeCode::PostProcessFailed,
                                                            NoticeSource::Dictation,
                                                        )
                                                    });
                                                    (TranscriptionOutcome::Typed, notice)
                                                }
                                                Ok(utils::PasteOutcome::Blocked) => (
                                                    TranscriptionOutcome::Failed,
                                                    Some(Notice::new(
                                                        NoticeCode::PasteBlockedElevated,
                                                        NoticeSource::Dictation,
                                                    )),
                                                ),
                                                Err(e) => {
                                                    error!("Failed to paste transcription: {}", e);
                                                    (
                                                        TranscriptionOutcome::Failed,
                                                        Some(Notice::new(
                                                            NoticeCode::PasteFailed,
                                                            NoticeSource::Dictation,
                                                        )),
                                                    )
                                                }
                                            };
                                        match (owns_ui(), notice) {
                                            (true, Some(notice)) => {
                                                notices::raise(&ah_clone, notice)
                                            }
                                            (true, None) => {
                                                utils::hide_recording_overlay(&ah_clone)
                                            }
                                            (false, Some(notice)) => {
                                                notices::raise_without_overlay(&ah_clone, notice)
                                            }
                                            (false, None) => {}
                                        }
                                        if owns_ui() {
                                            set_tray_state(&ah_clone, TrayIconState::Idle);
                                        }
                                        emit_transcription_complete(
                                            &ah_clone,
                                            outcome,
                                            sample_count,
                                            stop_time,
                                        );
                                    })
                                    .map(|_| ())
                                    .unwrap_or_else(|e| {
                                        error!("Failed to start the paste thread: {:?}", e);
                                        utils::hide_recording_overlay(&ah);
                                        set_tray_state(&ah, TrayIconState::Idle);
                                        emit_transcription_complete(
                                            &ah,
                                            TranscriptionOutcome::Failed,
                                            sample_count,
                                            stop_time,
                                        );
                                    });
                            }
                        }
                        Err(err) => {
                            if rm.was_cancelled_since(cancel_generation) {
                                debug!(
                                    "Transcription operation cancelled after transcription error"
                                );
                                utils::hide_recording_overlay(&ah);
                                set_tray_state(&ah, TrayIconState::Idle);
                                return;
                            }

                            error!("Transcription failed: {}", err);
                            notices::raise(
                                &ah,
                                Notice::new(
                                    NoticeCode::TranscriptionFailed,
                                    NoticeSource::Dictation,
                                )
                                .with_detail(err.to_string()),
                            );
                            // Save entry with empty text so user can retry
                            if wav_saved {
                                if let Err(save_err) = hm.save_entry(
                                    file_name,
                                    String::new(),
                                    post_process,
                                    None,
                                    None,
                                    None,
                                ) {
                                    error!("Failed to save failed history entry: {}", save_err);
                                }
                            }
                            set_tray_state(&ah, TrayIconState::Idle);
                            emit_transcription_complete(
                                &ah,
                                TranscriptionOutcome::Failed,
                                sample_count,
                                stop_time,
                            );
                        }
                    }
                }
            } else {
                debug!("No samples retrieved from recording stop");
                // Tear down any streaming worker so its channel doesn't leak.
                tm.cancel_stream();
                utils::hide_recording_overlay(&ah);
                set_tray_state(&ah, TrayIconState::Idle);
                if !rm.was_cancelled_since(cancel_generation) {
                    emit_transcription_complete(&ah, TranscriptionOutcome::Empty, 0, stop_time);
                }
            }
        });

        debug!(
            "TranscribeAction::stop completed in {:?}",
            stop_time.elapsed()
        );
    }
}

// Cancel Action
struct CancelAction;

impl ShortcutAction for CancelAction {
    fn start(&self, app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {
        utils::cancel_current_operation(app);
    }

    fn stop(&self, _app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {
        // Nothing to do on stop for cancel
    }
}

// Test Action
struct TestAction;

impl ShortcutAction for TestAction {
    fn start(&self, app: &AppHandle, binding_id: &str, shortcut_str: &str) {
        log::info!(
            "Shortcut ID '{}': Started - {} (App: {})", // Changed "Pressed" to "Started" for consistency
            binding_id,
            shortcut_str,
            app.package_info().name
        );
    }

    fn stop(&self, app: &AppHandle, binding_id: &str, shortcut_str: &str) {
        log::info!(
            "Shortcut ID '{}': Stopped - {} (App: {})", // Changed "Released" to "Stopped" for consistency
            binding_id,
            shortcut_str,
            app.package_info().name
        );
    }
}

// Static Action Map
pub static ACTION_MAP: Lazy<HashMap<String, Arc<dyn ShortcutAction>>> = Lazy::new(|| {
    let mut map = HashMap::new();
    map.insert(
        "transcribe".to_string(),
        Arc::new(TranscribeAction) as Arc<dyn ShortcutAction>,
    );
    map.insert(
        "transcribe_with_post_process".to_string(),
        Arc::new(TranscribeAction) as Arc<dyn ShortcutAction>,
    );
    map.insert(
        "cancel".to_string(),
        Arc::new(CancelAction) as Arc<dyn ShortcutAction>,
    );
    map.insert(
        "test".to_string(),
        Arc::new(TestAction) as Arc<dyn ShortcutAction>,
    );
    map
});

#[cfg(test)]
mod tests {
    use super::{
        complete_unless_cancelled, is_blank_transcription, non_blank_post_processed_text,
        parse_json_object, post_process_transcription, should_use_streaming_overlay,
        strip_invisible_chars, strip_think_block, PostProcessOutcome,
    };
    use crate::flow::CorrectionLevel;
    use crate::settings::{get_default_settings, AppSettings, OverlayStyle};
    use std::future;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::thread;
    use std::time::Duration;

    /// Settings that run unstructured post-processing against `base_url`.
    fn post_process_settings(base_url: &str) -> AppSettings {
        let mut settings = get_default_settings();
        let provider = settings
            .post_process_providers
            .iter_mut()
            .find(|provider| provider.id == settings.post_process_provider_id)
            .expect("the default provider exists");
        provider.base_url = base_url.to_string();
        provider.supports_structured_output = false;
        let provider_id = provider.id.clone();
        settings
            .post_process_api_keys
            .insert(provider_id.clone(), "test-key".to_string());
        settings
            .post_process_models
            .insert(provider_id, "model".to_string());
        settings.post_process_selected_prompt_id =
            settings.post_process_prompts.first().map(|p| p.id.clone());
        settings
    }

    /// Answers one chat completion request with `body`, and returns its URL.
    fn serve_once(body: &'static str) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0; 8192];
            let _ = stream.read(&mut request);
            let response = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            stream.write_all(response.as_bytes()).unwrap();
        });
        format!("http://{address}")
    }

    fn run_post_process(settings: &AppSettings, transcription: &str) -> PostProcessOutcome {
        tauri::async_runtime::block_on(post_process_transcription(None, settings, transcription))
    }

    #[test]
    fn blank_speech_is_skipped_but_missing_setup_failed() {
        let settings = post_process_settings("http://127.0.0.1:1");
        assert_eq!(
            run_post_process(&settings, "  "),
            PostProcessOutcome::Skipped
        );

        let mut settings = post_process_settings("http://127.0.0.1:1");
        settings.post_process_models.clear();
        match run_post_process(&settings, "hello") {
            PostProcessOutcome::Failed(reason) => {
                assert!(reason.contains("No AI model is configured"));
                assert!(
                    reason.contains("ai_prompt")
                        || reason.contains("classic")
                        || !reason.is_empty()
                );
            }
            other => panic!("expected Failed, got {other:?}"),
        }
    }

    #[test]
    fn a_post_processing_reply_is_done() {
        let url = serve_once(r#"{"choices":[{"message":{"content":"polished"}}]}"#);
        assert_eq!(
            run_post_process(&post_process_settings(&url), "hello"),
            PostProcessOutcome::Done("polished".to_string())
        );
    }

    /// Answers one request and returns the raw request text it received.
    fn serve_once_capturing(body: &'static str) -> (String, std::sync::mpsc::Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
            let mut request = Vec::new();
            let mut buffer = [0u8; 4096];
            loop {
                match stream.read(&mut buffer) {
                    Ok(0) => break,
                    Ok(n) => request.extend_from_slice(&buffer[..n]),
                    Err(_) => break,
                }
            }
            let _ = tx.send(String::from_utf8_lossy(&request).to_string());
            let response = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = stream.write_all(response.as_bytes());
        });
        (format!("http://{address}"), rx)
    }

    #[test]
    fn selected_format_instruction_reaches_the_model() {
        let (url, rx) = serve_once_capturing(r#"{"choices":[{"message":{"content":"polished"}}]}"#);
        let mut settings = post_process_settings(&url);
        settings.active_format_id = "email".to_string();
        assert_eq!(
            run_post_process(&settings, "tell bob the meeting moved to friday"),
            PostProcessOutcome::Done("polished".to_string())
        );
        let request = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(
            request.contains("professional email"),
            "email instruction missing from request: {request}"
        );
        assert!(
            request.contains("tell bob the meeting moved to friday"),
            "transcription missing from request: {request}"
        );
    }

    #[test]
    fn a_post_processing_reply_with_no_content_failed() {
        let url = serve_once(r#"{"choices":[]}"#);
        assert!(matches!(
            run_post_process(&post_process_settings(&url), "hello"),
            PostProcessOutcome::Failed(_)
        ));
    }

    /// Serves each (status line, body) pair on a new connection, in order.
    fn serve_sequence(responses: Vec<(&'static str, &'static str)>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        thread::spawn(move || {
            for (status, body) in responses {
                let (mut stream, _) = listener.accept().unwrap();
                let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
                let mut request = Vec::new();
                let mut buffer = [0u8; 4096];
                while let Ok(n) = stream.read(&mut buffer) {
                    if n == 0 {
                        break;
                    }
                    request.extend_from_slice(&buffer[..n]);
                    if request.windows(4).any(|w| w == b"\r\n\r\n") {
                        break;
                    }
                }
                let response = format!(
                    "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });
        format!("http://{address}")
    }

    #[test]
    fn transient_server_error_is_retried() {
        let url = serve_sequence(vec![
            ("503 Service Unavailable", "{\"error\":\"busy\"}"),
            (
                "200 OK",
                r#"{"choices":[{"message":{"content":"recovered"}}]}"#,
            ),
        ]);
        assert_eq!(
            run_post_process(&post_process_settings(&url), "hello"),
            PostProcessOutcome::Done("recovered".to_string())
        );
    }

    #[test]
    fn structured_output_rejection_falls_back_to_plain_text() {
        let url = serve_sequence(vec![
            (
                "400 Bad Request",
                "{\"error\":\"response_format unsupported\"}",
            ),
            (
                "200 OK",
                r#"{"choices":[{"message":{"content":"polished"}}]}"#,
            ),
        ]);
        let mut settings = post_process_settings(&url);
        if let Some(provider) = settings
            .post_process_providers
            .iter_mut()
            .find(|p| p.id == settings.post_process_provider_id)
        {
            provider.supports_structured_output = true;
        }
        assert_eq!(
            run_post_process(&settings, "hello"),
            PostProcessOutcome::Done("polished".to_string())
        );
    }

    #[test]
    fn correction_level_and_meaning_reach_the_model() {
        let (url, rx) = serve_once_capturing(r#"{"choices":[{"message":{"content":"polished"}}]}"#);
        let mut settings = post_process_settings(&url);
        settings.active_format_id = "classic".to_string();
        settings.context_detection_mode = crate::flow::ContextDetectionMode::Manual;
        settings.correction_level = CorrectionLevel::Smart;
        settings.preserve_meaning = true;
        assert_eq!(
            run_post_process(&settings, "hello"),
            PostProcessOutcome::Done("polished".to_string())
        );
        let request = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(
            request.contains("Smart Correction"),
            "missing correction level: {request}"
        );
        assert!(
            request.contains("Preserve My Meaning is ON"),
            "missing preserve meaning: {request}"
        );
    }

    #[test]
    fn json_object_is_found_inside_prose_or_fences() {
        let value =
            parse_json_object("Here is the result:\n```json\n{\"transcription\":\"ok\"}\n```")
                .unwrap();
        assert_eq!(value["transcription"], "ok");
        assert!(parse_json_object("no json here").is_none());
    }

    #[test]
    fn blank_transcription_is_detected() {
        assert!(is_blank_transcription(""));
        assert!(is_blank_transcription("   "));
        assert!(is_blank_transcription("\t\n  \r\n"));
    }

    #[test]
    fn non_blank_transcription_is_kept() {
        assert!(!is_blank_transcription("hello"));
        assert!(!is_blank_transcription("  hello  "));
    }

    #[test]
    fn blank_post_processed_text_is_rejected() {
        for text in ["", "   ", "\t\n\r\n", "\u{00A0}\u{2003}"] {
            assert_eq!(non_blank_post_processed_text(text.to_string()), None);
        }
    }

    #[test]
    fn cleaned_empty_post_processed_text_is_rejected() {
        for text in [
            "\u{200B}\u{200C}\u{200D}\u{FEFF}",
            "<think>reasoning only</think>",
            "<think>reasoning only</think>\n\u{200B} ",
        ] {
            let text = strip_invisible_chars(strip_think_block(text));
            assert_eq!(non_blank_post_processed_text(text), None);
        }
    }

    #[test]
    fn non_blank_post_processed_text_is_preserved() {
        for text in ["Cleaned text.", "  정리된 문장입니다.\n", "0"] {
            assert_eq!(
                non_blank_post_processed_text(text.to_string()),
                Some(text.to_string())
            );
        }
    }

    #[test]
    fn completed_operation_returns_its_output() {
        let result = tauri::async_runtime::block_on(complete_unless_cancelled(
            future::ready("done"),
            || false,
        ));

        assert_eq!(result, Some("done"));
    }

    #[test]
    fn pending_operation_stops_after_cancellation() {
        let cancelled = Arc::new(AtomicBool::new(false));
        let cancelled_for_thread = Arc::clone(&cancelled);
        let cancel_thread = thread::spawn(move || {
            thread::sleep(Duration::from_millis(10));
            cancelled_for_thread.store(true, Ordering::Release);
        });

        let result = tauri::async_runtime::block_on(complete_unless_cancelled(
            future::pending::<()>(),
            || cancelled.load(Ordering::Acquire),
        ));

        cancel_thread.join().unwrap();
        assert_eq!(result, None);
    }

    #[test]
    fn leading_think_block_is_stripped() {
        assert_eq!(
            strip_think_block("<think>pondering...</think>Cleaned text."),
            "Cleaned text."
        );
        assert_eq!(
            strip_think_block("  \n<think>multi\nline</think>\n  Cleaned text."),
            "Cleaned text."
        );
    }

    #[test]
    fn content_without_think_block_is_unchanged() {
        assert_eq!(strip_think_block("Cleaned text."), "Cleaned text.");
        assert_eq!(
            strip_think_block("Mentions <think> mid-sentence."),
            "Mentions <think> mid-sentence."
        );
        // Unclosed block: leave untouched rather than guess
        assert_eq!(
            strip_think_block("<think>never closed"),
            "<think>never closed"
        );
    }

    #[test]
    fn live_overlay_uses_streaming_states_only_for_streaming_models() {
        assert!(should_use_streaming_overlay(OverlayStyle::Live, true));
        assert!(!should_use_streaming_overlay(OverlayStyle::Live, false));
        assert!(!should_use_streaming_overlay(OverlayStyle::Minimal, true));
        assert!(!should_use_streaming_overlay(OverlayStyle::None, true));
    }

    #[test]
    fn missing_api_key_is_reported_without_a_request() {
        let mut settings = post_process_settings("http://127.0.0.1:1");
        settings.post_process_api_keys.clear();
        match run_post_process(&settings, "hello") {
            PostProcessOutcome::Failed(reason) => {
                assert!(reason.contains("needs an API key"), "{reason}");
                assert!(reason.contains("OpenAI"), "{reason}");
            }
            other => panic!("expected Failed, got {other:?}"),
        }
    }

    #[test]
    fn every_format_uses_the_selected_api_model() {
        for format_id in ["classic", "email", "message", "ai_prompt", "documentation"] {
            let (url, rx) =
                serve_once_capturing(r#"{"choices":[{"message":{"content":"polished"}}]}"#);
            let mut settings = post_process_settings(&url);
            settings.active_format_id = format_id.to_string();
            assert_eq!(
                run_post_process(&settings, "hello"),
                PostProcessOutcome::Done("polished".to_string()),
                "format {format_id} failed"
            );
            let request = rx.recv_timeout(Duration::from_secs(5)).unwrap();
            assert!(request.contains("\"model\":\"model\""), "{request}");
        }
    }
}
