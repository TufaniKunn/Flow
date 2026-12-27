use crate::catalog;

/// Advice for the requested languages and accelerator tier, as JSON so the
/// webview avoids downloading and evaluating the full catalog every render.
#[tauri::command]
#[specta::specta]
pub fn get_catalog_advice(languages: Vec<String>, tier: String) -> String {
    catalog::advice_json(&languages, &tier)
}
