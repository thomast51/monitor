//! Small TTL cache: memory first, optionally mirrored to disk.
//!
//! The disk copy is only a download cache (so the globe colours instantly on
//! the next launch); no user state is ever persisted.

use serde::{de::DeserializeOwned, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::Mutex;

pub struct Cache {
    mem: Mutex<HashMap<String, (Instant, serde_json::Value)>>,
    dir: Option<PathBuf>,
}

impl Cache {
    pub fn new(dir: Option<PathBuf>) -> Self {
        if let Some(d) = &dir {
            let _ = std::fs::create_dir_all(d);
        }
        Self { mem: Mutex::new(HashMap::new()), dir }
    }

    fn disk_path(&self, key: &str) -> Option<PathBuf> {
        let safe: String = key
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' })
            .collect();
        self.dir.as_ref().map(|d| d.join(format!("{safe}.json")))
    }

    pub async fn get<T: DeserializeOwned>(&self, key: &str, ttl: Duration, disk: bool) -> Option<T> {
        if let Some((at, v)) = self.mem.lock().await.get(key) {
            if at.elapsed() < ttl {
                return serde_json::from_value(v.clone()).ok();
            }
        }
        if !disk {
            return None;
        }
        let path = self.disk_path(key)?;
        let meta = std::fs::metadata(&path).ok()?;
        let age = SystemTime::now().duration_since(meta.modified().ok()?).ok()?;
        if age > ttl {
            return None;
        }
        let bytes = std::fs::read(&path).ok()?;
        let value: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
        let out = serde_json::from_value(value.clone()).ok();
        // Promote to memory, keeping the original age so the TTL still holds.
        let at = Instant::now().checked_sub(age).unwrap_or_else(Instant::now);
        self.mem.lock().await.insert(key.to_string(), (at, value));
        out
    }

    pub async fn put<T: Serialize>(&self, key: &str, value: &T, disk: bool) {
        let Ok(v) = serde_json::to_value(value) else { return };
        if disk {
            if let Some(path) = self.disk_path(key) {
                if let Ok(bytes) = serde_json::to_vec(&v) {
                    let _ = std::fs::write(path, bytes);
                }
            }
        }
        self.mem.lock().await.insert(key.to_string(), (Instant::now(), v));
    }
}
