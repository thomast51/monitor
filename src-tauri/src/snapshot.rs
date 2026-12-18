//! Saves a window's page, exactly as drawn (globe, charts and pen strokes
//! included), as a PNG in Pictures\Monitor.
//!
//! Uses WebView2's own CapturePreview: a plain window capture cannot see
//! WebView2's GPU-composited content and comes back blank.

use chrono::Local;
use std::path::PathBuf;
use tauri::Manager;

#[tauri::command]
pub async fn snapshot(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<String, String> {
    let png = capture_png(&window).await?;
    let dir: PathBuf = app.path().picture_dir().map_err(|e| e.to_string())?.join("Monitor");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("monitor-{}.png", Local::now().format("%Y-%m-%d-%H%M%S")));
    std::fs::write(&file, png).map_err(|e| e.to_string())?;
    Ok(file.to_string_lossy().into_owned())
}

#[cfg(windows)]
async fn capture_png(window: &tauri::WebviewWindow) -> Result<Vec<u8>, String> {
    use std::sync::{Arc, Mutex};
    use webview2_com::CapturePreviewCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG;
    use windows::Win32::Foundation::E_FAIL;
    use windows::Win32::System::Com::{IStream, STATFLAG_NONAME, STATSTG, STREAM_SEEK_SET};
    use windows::Win32::UI::Shell::SHCreateMemStream;

    type Reply = tokio::sync::oneshot::Sender<Result<Vec<u8>, String>>;
    let (tx, rx) = tokio::sync::oneshot::channel();
    let tx: Arc<Mutex<Option<Reply>>> = Arc::new(Mutex::new(Some(tx)));
    let send = |tx: &Arc<Mutex<Option<Reply>>>, r: Result<Vec<u8>, String>| {
        if let Some(t) = tx.lock().ok().and_then(|mut g| g.take()) {
            let _ = t.send(r);
        }
    };

    let tx_outer = tx.clone();
    window
        .with_webview(move |wv| {
            let tx_cb = tx_outer.clone();
            let started = (|| -> windows::core::Result<()> {
                unsafe {
                    let core = wv.controller().CoreWebView2()?;
                    let stream: IStream = SHCreateMemStream(None).ok_or_else(|| windows::core::Error::from(E_FAIL))?;
                    let reader = stream.clone();
                    let handler = CapturePreviewCompletedHandler::create(Box::new(move |result| {
                        let bytes = (|| -> windows::core::Result<Vec<u8>> {
                            result?;
                            let mut stat = STATSTG::default();
                            reader.Stat(&mut stat, STATFLAG_NONAME)?;
                            reader.Seek(0, STREAM_SEEK_SET, None)?;
                            let mut buf = vec![0u8; stat.cbSize as usize];
                            let mut read = 0u32;
                            reader.Read(buf.as_mut_ptr() as _, buf.len() as u32, Some(&mut read)).ok()?;
                            buf.truncate(read as usize);
                            Ok(buf)
                        })();
                        send(&tx_cb, bytes.map_err(|e| e.to_string()));
                        Ok(())
                    }));
                    core.CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, &stream, &handler)
                }
            })();
            if let Err(e) = started {
                send(&tx_outer, Err(e.to_string()));
            }
        })
        .map_err(|e| e.to_string())?;

    let png = tokio::time::timeout(std::time::Duration::from_secs(15), rx)
        .await
        .map_err(|_| "The capture timed out".to_string())?
        .map_err(|_| "The capture was cancelled".to_string())??;
    if png.is_empty() {
        return Err("The capture came back empty".into());
    }
    Ok(png)
}

#[cfg(not(windows))]
async fn capture_png(_window: &tauri::WebviewWindow) -> Result<Vec<u8>, String> {
    Err("Snapshots are only implemented on Windows".into())
}
