// Recent organised violence from UCDP's candidate events: monthly CSV
// files (Uppsala Conflict Data Program, CC BY 4.0), free to download.
use crate::AppState;
use chrono::{Datelike, Months};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;

#[derive(Serialize, Deserialize, Clone)]
pub struct ConflictEvent {
    pub id: String,
    pub date: String,
    pub country: String,
    pub lat: f64,
    pub lng: f64,
    /// 1 state-based, 2 non-state, 3 one-sided (against civilians).
    pub kind: u8,
    /// Best estimate of deaths.
    pub deaths: u32,
    pub conflict: String,
    pub place: String,
    pub headline: String,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ConflictData {
    /// Files read, newest first ("26.0.10" covers events up to October 2026).
    pub versions: Vec<String>,
    pub latest: String,
    pub events: Vec<ConflictEvent>,
}

#[derive(Deserialize)]
struct Row {
    id: String,
    type_of_violence: u8,
    conflict_name: String,
    source_headline: String,
    where_coordinates: String,
    latitude: f64,
    longitude: f64,
    country: String,
    date_start: String,
    best: f64,
}

/// The last three months of events in UCDP's newest monthly files.
#[tauri::command]
pub async fn conflict_events(state: tauri::State<'_, AppState>) -> Result<ConflictData, String> {
    let key = "ucdp1";
    if let Some(hit) = state.cache.get::<ConflictData>(key, Duration::from_secs(86400), true).await {
        return Ok(hit);
    }
    let now = chrono::Utc::now().date_naive();
    let mut versions = Vec::new();
    let mut by_id: HashMap<String, ConflictEvent> = HashMap::new();
    // Newest first; a file can revise earlier months, so older files only fill gaps.
    for back in 0..9u32 {
        if versions.len() == 3 {
            break;
        }
        let Some(d) = now.checked_sub_months(Months::new(back)) else { continue };
        let v = format!("{}.0.{}", d.year() % 100, d.month());
        let url = format!("https://ucdp.uu.se/downloads/candidateged/GEDEvent_v{}_0_{}.csv", d.year() % 100, d.month());
        let resp = state.http.get(&url).timeout(Duration::from_secs(60)).send().await.map_err(|e| e.to_string())?;
        if resp.status().as_u16() == 404 {
            continue;
        }
        if !resp.status().is_success() {
            return Err(format!("UCDP answered HTTP {}", resp.status().as_u16()));
        }
        let text = resp.text().await.map_err(|e| e.to_string())?;
        let mut rdr = csv::Reader::from_reader(text.as_bytes());
        for row in rdr.deserialize::<Row>().flatten() {
            if by_id.contains_key(&row.id) {
                continue;
            }
            let headline = row.source_headline.split(';').next().unwrap_or("").trim();
            let headline: String = headline.chars().take(180).collect();
            by_id.insert(
                row.id.clone(),
                ConflictEvent {
                    id: row.id,
                    date: row.date_start.chars().take(10).collect(),
                    country: row.country,
                    lat: row.latitude,
                    lng: row.longitude,
                    kind: row.type_of_violence,
                    deaths: row.best.max(0.0) as u32,
                    conflict: row.conflict_name,
                    place: row.where_coordinates,
                    headline,
                },
            );
        }
        versions.push(v);
    }
    if versions.is_empty() {
        return Err("No recent UCDP event file found".into());
    }
    let mut events: Vec<ConflictEvent> = by_id.into_values().collect();
    let latest = events.iter().map(|e| e.date.clone()).max().unwrap_or_default();
    // The last three months before the newest event.
    let cutoff = chrono::NaiveDate::parse_from_str(&latest, "%Y-%m-%d")
        .ok()
        .and_then(|d| d.checked_sub_months(Months::new(3)))
        .map(|d| d.format("%Y-%m-%d").to_string())
        .unwrap_or_default();
    events.retain(|e| e.date > cutoff);
    events.sort_by(|a, b| b.date.cmp(&a.date));
    let out = ConflictData { versions, latest, events };
    state.cache.put(key, &out, true).await;
    Ok(out)
}
