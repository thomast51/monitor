//! Map detail for a zoomed-in globe: cities, region (state / province)
//! borders and names, and rivers. Natural Earth (public domain), downloaded
//! once, trimmed and simplified, then cached on disk for a month.

use crate::AppState;
use serde::{Deserialize, Serialize};
use std::time::Duration;

const NE: &str = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson";
const MONTH: Duration = Duration::from_secs(30 * 24 * 3600);

#[derive(Serialize, Deserialize, Clone)]
pub struct City {
    pub name: String,
    pub iso3: String,
    /// First-level region (state, province) it is in.
    pub region: String,
    pub lat: f32,
    pub lng: f32,
    pub pop: u32,
    /// 2 national capital, 1 regional capital, 0 other.
    pub cap: u8,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Region {
    pub name: String,
    pub iso3: String,
    pub lat: f32,
    pub lng: f32,
    /// Natural Earth scalerank: lower shows earlier when zooming in.
    pub rank: u8,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Detail {
    pub cities: Vec<City>,
    pub regions: Vec<Region>,
    /// Region borders, each a flat [lng, lat, lng, lat, …] line.
    pub borders: Vec<Vec<f32>>,
    pub rivers: Vec<Vec<f32>>,
}

async fn fetch(state: &AppState, name: &str) -> Result<serde_json::Value, String> {
    let url = format!("{NE}/{name}.geojson");
    let resp = state
        .http
        .get(&url)
        .timeout(Duration::from_secs(180))
        .send()
        .await
        .map_err(|e| format!("{name}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("{name}: HTTP {}", resp.status()));
    }
    resp.json().await.map_err(|e| format!("{name}: {e}"))
}

fn features(v: &serde_json::Value) -> impl Iterator<Item = &serde_json::Value> {
    v["features"].as_array().into_iter().flatten()
}

/// Drops points closer than `min_deg` (Manhattan) to the last kept one.
fn flat_lines(geometry: &serde_json::Value, min_deg: f64) -> Vec<Vec<f32>> {
    let coords = &geometry["coordinates"];
    let parts: Vec<&serde_json::Value> = match geometry["type"].as_str() {
        Some("LineString") => vec![coords],
        Some("MultiLineString") => coords.as_array().map(|a| a.iter().collect()).unwrap_or_default(),
        _ => vec![],
    };
    let mut out = Vec::new();
    for part in parts {
        let Some(pts) = part.as_array() else { continue };
        let n = pts.len();
        let mut line: Vec<f32> = Vec::new();
        let mut last: Option<(f64, f64)> = None;
        for (i, p) in pts.iter().enumerate() {
            let (Some(lng), Some(lat)) = (p[0].as_f64(), p[1].as_f64()) else { continue };
            let keep = match last {
                None => true,
                Some((a, b)) => i == n - 1 || (lng - a).abs() + (lat - b).abs() >= min_deg,
            };
            if keep {
                line.push(((lng * 1000.0).round() / 1000.0) as f32);
                line.push(((lat * 1000.0).round() / 1000.0) as f32);
                last = Some((lng, lat));
            }
        }
        if line.len() >= 4 {
            out.push(line);
        }
    }
    out
}

fn s(v: &serde_json::Value) -> String {
    v.as_str().unwrap_or("").to_string()
}

#[tauri::command]
pub async fn globe_detail(state: tauri::State<'_, AppState>) -> Result<Detail, String> {
    if let Some(hit) = state.cache.get::<Detail>("globe-detail-v1", MONTH, true).await {
        return Ok(hit);
    }
    let places = fetch(&state, "ne_10m_populated_places_simple").await?;
    let mut cities: Vec<City> = features(&places)
        .filter_map(|f| {
            let p = &f["properties"];
            let pop = p["pop_max"].as_f64().unwrap_or(0.0).max(0.0) as u32;
            let class = p["featurecla"].as_str().unwrap_or("");
            let cap = if p["adm0cap"].as_f64() == Some(1.0) || class.starts_with("Admin-0 capital") {
                2
            } else if class.starts_with("Admin-1 capital") {
                1
            } else {
                0
            };
            if pop < 30_000 && cap < 2 {
                return None;
            }
            Some(City {
                name: s(&p["name"]),
                iso3: s(&p["adm0_a3"]),
                region: s(&p["adm1name"]),
                lat: p["latitude"].as_f64()? as f32,
                lng: p["longitude"].as_f64()? as f32,
                pop,
                cap,
            })
        })
        .collect();
    cities.sort_by(|a, b| b.cap.min(1).cmp(&a.cap.min(1)).then(b.pop.cmp(&a.pop)));

    let labels = fetch(&state, "ne_10m_admin_1_label_points").await?;
    let regions: Vec<Region> = features(&labels)
        .filter_map(|f| {
            let p = &f["properties"];
            let c = &f["geometry"]["coordinates"];
            let name = s(&p["name"]);
            if name.is_empty() {
                return None;
            }
            Some(Region {
                name,
                iso3: s(&p["sr_adm0_a3"]),
                lng: c[0].as_f64()? as f32,
                lat: c[1].as_f64()? as f32,
                rank: p["scalerank"].as_u64().unwrap_or(10).min(255) as u8,
            })
        })
        .collect();

    let lines = fetch(&state, "ne_10m_admin_1_states_provinces_lines").await?;
    let borders: Vec<Vec<f32>> = features(&lines).flat_map(|f| flat_lines(&f["geometry"], 0.03)).collect();

    let water = fetch(&state, "ne_50m_rivers_lake_centerlines").await?;
    let rivers: Vec<Vec<f32>> = features(&water).flat_map(|f| flat_lines(&f["geometry"], 0.03)).collect();

    let out = Detail { cities, regions, borders, rivers };
    state.cache.put("globe-detail-v1", &out, true).await;
    Ok(out)
}
