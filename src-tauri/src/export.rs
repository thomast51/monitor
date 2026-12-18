//! Saves a panel's data as CSV in Downloads\Monitor.

use chrono::Local;
use tauri::Manager;

#[tauri::command]
pub async fn save_csv(app: tauri::AppHandle, name: String, content: String) -> Result<String, String> {
    let stem: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .take(60)
        .collect();
    let stem = if stem.is_empty() { "monitor".to_string() } else { stem };
    let dir = app.path().download_dir().map_err(|e| e.to_string())?.join("Monitor");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("{stem}-{}.csv", Local::now().format("%Y-%m-%d-%H%M%S")));
    // UTF-8 with a byte-order mark, so Excel reads accents correctly.
    let mut bytes = vec![0xEF, 0xBB, 0xBF];
    bytes.extend_from_slice(content.as_bytes());
    std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
    Ok(file.to_string_lossy().into_owned())
}
