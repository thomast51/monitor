//! World Bank Open Data API v2 (no key). https://datahelpdesk.worldbank.org/
//!
//! The API sits behind a firewall that blocks bursts of requests (it answers
//! with an HTML error page). So requests are serialised with a gap between
//! them, retried with backoff, and each indicator is downloaded whole (every
//! country, every year) and cached on disk for a day. Profiles, rankings and
//! comparisons are all derived from those datasets.

use crate::AppState;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::time::{Duration, Instant};

const BASE: &str = "https://api.worldbank.org/v2";
const DAY: Duration = Duration::from_secs(24 * 3600);
const SPACING: Duration = Duration::from_millis(1500);
const RETRY_DELAYS: [u64; 3] = [4, 12, 30];

#[derive(Deserialize)]
struct Row {
    indicator: Named,
    countryiso3code: String,
    date: String,
    value: Option<f64>,
}

#[derive(Deserialize)]
struct Named {
    value: String,
}

/// Full history of one indicator for every economy, compacted for the UI.
#[derive(Serialize, Deserialize, Clone)]
pub struct IndicatorData {
    pub code: String,
    pub name: String,
    /// Source "last updated" date, as given by the World Bank.
    pub updated: String,
    /// ISO3 -> [(year, value)], ascending by year, nulls removed.
    pub series: BTreeMap<String, Vec<(i32, f64)>>,
}

/// One GET, serialised behind the shared World Bank gate and retried when
/// the firewall answers instead of the API.
async fn get_json(state: &AppState, url: &str) -> Result<serde_json::Value, String> {
    let mut last_err = String::new();
    for attempt in 0..=RETRY_DELAYS.len() {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_secs(RETRY_DELAYS[attempt - 1])).await;
        }
        let result = {
            // Holding the gate for the whole request keeps calls strictly one at a time.
            let mut last = state.wb_gate.lock().await;
            if let Some(t) = *last {
                let since = t.elapsed();
                if since < SPACING {
                    tokio::time::sleep(SPACING - since).await;
                }
            }
            let r = async {
                // Full datasets are ~4 MB and the API can be very slow.
                let resp = state
                    .http
                    .get(url)
                    .timeout(Duration::from_secs(240))
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                resp.text().await.map_err(|e| e.to_string())
            }
            .await;
            *last = Some(Instant::now());
            r
        };
        match result {
            Ok(text) => match serde_json::from_str::<serde_json::Value>(&text) {
                Ok(v) => return Ok(v),
                Err(_) => last_err = "World Bank firewall refused the request".into(),
            },
            Err(e) => last_err = e,
        }
    }
    Err(format!("{last_err} (after {} retries)", RETRY_DELAYS.len()))
}

/// Fetches all pages of a World Bank query. Returns (meta.lastupdated, rows).
async fn fetch_rows(state: &AppState, url: &str) -> Result<(String, Vec<Row>), String> {
    let mut page = 1;
    let mut rows = Vec::new();
    let mut updated = String::new();
    loop {
        let v = get_json(state, &format!("{url}&page={page}")).await?;
        let arr = v.as_array().ok_or("unexpected World Bank response")?;
        let meta = arr.first().ok_or("empty World Bank response")?;
        if let Some(msg) = meta.get("message") {
            return Err(format!("World Bank error: {msg}"));
        }
        let pages = meta.get("pages").and_then(|p| p.as_u64()).unwrap_or(1);
        if let Some(u) = meta.get("lastupdated").and_then(|u| u.as_str()) {
            updated = u.to_string();
        }
        if let Some(data) = arr.get(1).filter(|d| !d.is_null()) {
            let mut chunk: Vec<Row> =
                serde_json::from_value(data.clone()).map_err(|e| e.to_string())?;
            rows.append(&mut chunk);
        }
        if page as u64 >= pages {
            break;
        }
        page += 1;
    }
    Ok((updated, rows))
}

#[tauri::command]
pub async fn wb_indicator(
    state: tauri::State<'_, AppState>,
    code: String,
) -> Result<IndicatorData, String> {
    let key = format!("wb-ind-{code}");
    if let Some(hit) = state.cache.get::<IndicatorData>(&key, DAY, true).await {
        return Ok(hit);
    }
    let url = format!(
        "{BASE}/country/all/indicator/{}?format=json&per_page=20000&date=1960:2030",
        urlencoding::encode(&code)
    );
    let (updated, rows) = fetch_rows(&state, &url).await?;
    let name = rows.first().map(|r| r.indicator.value.clone()).unwrap_or_else(|| code.clone());
    let mut series: BTreeMap<String, Vec<(i32, f64)>> = BTreeMap::new();
    for r in rows {
        let (Some(v), Ok(year)) = (r.value, r.date.parse::<i32>()) else { continue };
        if r.countryiso3code.len() != 3 {
            continue;
        }
        series.entry(r.countryiso3code).or_default().push((year, v));
    }
    for s in series.values_mut() {
        s.sort_by_key(|p| p.0);
    }
    let data = IndicatorData { code, name, updated, series };
    state.cache.put(&key, &data, true).await;
    Ok(data)
}
