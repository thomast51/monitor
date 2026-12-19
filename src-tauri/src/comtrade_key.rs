//! The user's UN Comtrade API key: entered in Help → Settings, kept in the
//! app's config folder on this computer (never in the code or the builds).
//! COMTRADE_API_KEY in the environment works too (development).

use crate::AppState;
use serde::Serialize;
use std::path::PathBuf;

pub fn key_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    use tauri::Manager;
    app.path().app_config_dir().ok().map(|d| d.join("comtrade-key.txt"))
}

pub fn load(path: &Option<PathBuf>) -> Option<String> {
    path.as_ref()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| std::env::var("COMTRADE_API_KEY").ok().filter(|s| !s.trim().is_empty()))
}

#[derive(Serialize)]
pub struct KeyStatus {
    set: bool,
    /// Last four characters, to recognise the key without showing it.
    hint: Option<String>,
}

fn status(key: &Option<String>) -> KeyStatus {
    KeyStatus {
        set: key.is_some(),
        hint: key.as_ref().map(|k| k.chars().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect()),
    }
}

#[tauri::command]
pub fn comtrade_key_status(state: tauri::State<'_, AppState>) -> KeyStatus {
    status(&state.comtrade_key.lock().unwrap())
}

/// Saves the key (an empty one removes it) and lifts any quota block, so the
/// next request tries again with it.
#[tauri::command]
pub fn set_comtrade_key(app: tauri::AppHandle, state: tauri::State<'_, AppState>, key: String) -> Result<KeyStatus, String> {
    let key = key.trim().to_string();
    if !key.is_empty() && (key.len() < 16 || key.len() > 128 || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')) {
        return Err("That does not look like a Comtrade key (letters and digits, usually 32 characters).".into());
    }
    let path = key_path(&app).ok_or("No settings folder available")?;
    if key.is_empty() {
        let _ = std::fs::remove_file(&path);
    } else {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(&path, &key).map_err(|e| e.to_string())?;
    }
    let saved = if key.is_empty() { None } else { Some(key) };
    *state.comtrade_key.lock().unwrap() = saved.clone();
    *state.comtrade_blocked.lock().unwrap() = None;
    Ok(status(&saved))
}
