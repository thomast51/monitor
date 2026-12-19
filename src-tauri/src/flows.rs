//! Flows on the globe: submarine cables, shipping lanes and trade flows.
//!
//! - Cables: TeleGeography's public submarine cable map (GeoJSON).
//! - Shipping lanes: Benden (2022), "Global Shipping Lanes", CC BY 4.0,
//!   georeferenced from the CIA's Map of the World's Oceans.
//! - Trade: UN Comtrade public preview API (no key; one period per call,
//!   500 rows per call, about one call per second).
//!
//! All three change slowly, so each is cached on disk for a week.

use crate::AppState;
use chrono::Datelike;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

const WEEK: Duration = Duration::from_secs(7 * 24 * 3600);
const CABLES_URL: &str = "https://www.submarinecablemap.com/api/v3/cable/cable-geo.json";
const LANES_URL: &str =
    "https://raw.githubusercontent.com/newzealandpaul/Shipping-Lanes/main/data/Shipping_Lanes_v1.geojson";
/// Keyless preview (being retired) and the keyed data API.
const COMTRADE_PREVIEW_URL: &str = "https://comtradeapi.un.org/public/v1/preview/C/A/HS";
const COMTRADE_DATA_URL: &str = "https://comtradeapi.un.org/data/v1/get/C/A/HS";
const NEED_KEY: &str = "UN Comtrade now needs a free API key: add yours in Help → Settings (comtradeplus.un.org → your profile → API).";
const COMTRADE_SPACING: Duration = Duration::from_millis(1300);
const COMTRADE_MAX_ROWS: usize = 500;

#[derive(Serialize, Deserialize, Clone)]
pub struct GeoLine {
    pub name: String,
    /// Cable colour from the source map, or the lane class (Major/Middle/Minor).
    pub tag: String,
    /// Each path is a list of [lng, lat].
    pub paths: Vec<Vec<[f32; 2]>>,
}

/// Drops points closer than `min_deg` to the previous kept point and rounds
/// to 0.01°, which is far below what the globe can show.
fn simplify(coords: &[serde_json::Value], min_deg: f64) -> Vec<[f32; 2]> {
    let mut out: Vec<[f32; 2]> = Vec::new();
    let n = coords.len();
    for (i, c) in coords.iter().enumerate() {
        let (Some(lng), Some(lat)) = (c.get(0).and_then(|v| v.as_f64()), c.get(1).and_then(|v| v.as_f64())) else {
            continue;
        };
        let p = [((lng * 100.0).round() / 100.0) as f32, ((lat * 100.0).round() / 100.0) as f32];
        let keep = match out.last() {
            None => true,
            Some(q) => i == n - 1 || ((p[0] - q[0]).abs() as f64 + (p[1] - q[1]).abs() as f64) >= min_deg,
        };
        if keep {
            out.push(p);
        }
    }
    out
}

fn lines_of(geometry: &serde_json::Value, min_deg: f64) -> Vec<Vec<[f32; 2]>> {
    let coords = &geometry["coordinates"];
    let parts: Vec<&serde_json::Value> = match geometry["type"].as_str() {
        Some("LineString") => vec![coords],
        Some("MultiLineString") => coords.as_array().map(|a| a.iter().collect()).unwrap_or_default(),
        _ => vec![],
    };
    parts
        .into_iter()
        .filter_map(|p| p.as_array())
        .map(|p| simplify(p, min_deg))
        .filter(|p| p.len() >= 2)
        .collect()
}

#[tauri::command]
pub async fn flow_geo(state: tauri::State<'_, AppState>, layer: String) -> Result<Vec<GeoLine>, String> {
    let key = format!("geo-{layer}");
    if let Some(hit) = state.cache.get::<Vec<GeoLine>>(&key, WEEK, true).await {
        return Ok(hit);
    }
    let (url, min_deg) = match layer.as_str() {
        "cables" => (CABLES_URL, 0.15),
        "lanes" => (LANES_URL, 0.3),
        _ => return Err(format!("unknown layer {layer}")),
    };
    let v: serde_json::Value = state
        .http
        .get(url)
        .timeout(Duration::from_secs(90))
        .send()
        .await
        .map_err(|e| format!("{layer}: {e}"))?
        .json()
        .await
        .map_err(|e| format!("{layer}: {e}"))?;
    let features = v["features"].as_array().cloned().unwrap_or_default();
    let out: Vec<GeoLine> = features
        .iter()
        .map(|f| {
            let p = &f["properties"];
            let (name, tag) = if layer == "cables" {
                (p["name"].as_str().unwrap_or("").to_string(), p["color"].as_str().unwrap_or("#888").to_string())
            } else {
                let t = p["Type"].as_str().unwrap_or("Minor").to_string();
                (format!("{t} shipping lane"), t)
            };
            GeoLine { name, tag, paths: lines_of(&f["geometry"], min_deg) }
        })
        .filter(|g| !g.paths.is_empty())
        .collect();
    state.cache.put(&key, &out, true).await;
    Ok(out)
}

#[derive(Serialize, Deserialize, Clone)]
pub struct TradeRow {
    /// Comtrade country codes (mostly ISO numeric; 0 = World).
    pub reporter: u32,
    pub partner: u32,
    pub year: i32,
    /// US dollars.
    pub value: f64,
    /// Net weight in kg, when reported.
    pub weight: Option<f64>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct TradeData {
    pub cmd: String,
    pub flow: String,
    pub rows: Vec<TradeRow>,
    /// Reporters with no data in the last few years.
    pub missing: Vec<u32>,
}

/// The free API's quota message ("... replenished in 00:25:56.") → seconds.
fn quota_wait(msg: &str) -> Option<u64> {
    let i = msg.find("replenished in ")? + "replenished in ".len();
    let mut parts = msg[i..].trim_end_matches('.').split(':').map(|p| p.trim().parse::<u64>().ok());
    let (h, m, s) = (parts.next()??, parts.next()??, parts.next()??);
    Some(h * 3600 + m * 60 + s)
}

/// Seconds the rate limiter asks to wait ("Try again in 3 seconds.").
fn retry_after(msg: &str) -> Option<u64> {
    let i = msg.find("Try again in ")? + "Try again in ".len();
    msg[i..].split_whitespace().next()?.parse().ok()
}

/// Error text while the quota is used up, with the time left.
fn quota_message(until: Instant) -> String {
    let mins = until.saturating_duration_since(Instant::now()).as_secs().div_ceil(60).max(1);
    format!("UN Comtrade's free hourly quota is used up; it refills in about {mins} min. Trade already downloaded still shows.")
}

async fn comtrade(state: &AppState, query: &str) -> Result<Vec<serde_json::Value>, String> {
    let key = state.comtrade_key.lock().unwrap().clone();
    let url = format!("{}?{query}", if key.is_some() { COMTRADE_DATA_URL } else { COMTRADE_PREVIEW_URL });
    let mut last_err = String::new();
    for attempt in 0..4 {
        // Quota used up: fail at once instead of queueing doomed requests.
        if let Some(until) = *state.comtrade_blocked.lock().unwrap() {
            if Instant::now() < until {
                return Err(quota_message(until));
            }
        }
        let text = {
            let mut last = state.comtrade_gate.lock().await;
            if let Some(t) = *last {
                let since = t.elapsed();
                if since < COMTRADE_SPACING {
                    tokio::time::sleep(COMTRADE_SPACING - since).await;
                }
            }
            let r = async {
                let mut req = state.http.get(&url).timeout(Duration::from_secs(45));
                if let Some(k) = &key {
                    req = req.header("Ocp-Apim-Subscription-Key", k);
                }
                let resp = req.send().await.map_err(|e| e.to_string())?;
                let code = resp.status().as_u16();
                let body = resp.text().await.map_err(|e| e.to_string())?;
                Ok::<_, String>((code, body))
            }
            .await;
            *last = Some(Instant::now());
            r
        };
        let mut wait = Duration::from_secs(2 * (attempt + 1));
        // A refused key, or no key once the preview is gone: no point retrying.
        if let Ok((code, body)) = &text {
            if *code == 401 && key.is_some() {
                return Err("UN Comtrade refused the API key: check it in Help → Settings.".into());
            }
            if key.is_none() && (*code == 401 || *code == 404 || *code == 410 || body.contains("preview") && body.contains("end")) {
                return Err(NEED_KEY.into());
            }
        }
        let text = text.map(|(_, body)| body);
        match text.and_then(|t| serde_json::from_str::<serde_json::Value>(&t).map_err(|e| e.to_string())) {
            Ok(v) => {
                if let Some(rows) = v["data"].as_array() {
                    return Ok(rows.clone());
                }
                last_err = v["message"].as_str().or(v["error"].as_str()).unwrap_or("no data").to_string();
                if last_err.contains("quota") {
                    let until = Instant::now() + Duration::from_secs(quota_wait(&last_err).unwrap_or(30 * 60));
                    *state.comtrade_blocked.lock().unwrap() = Some(until);
                    eprintln!("[comtrade] quota used up: {last_err}");
                    return Err(quota_message(until));
                }
                if let Some(s) = retry_after(&last_err) {
                    wait = Duration::from_millis(s * 1000 + 500);
                }
            }
            Err(e) => last_err = e,
        }
        if attempt < 3 {
            tokio::time::sleep(wait).await;
        }
    }
    Err(format!("UN Comtrade: {last_err}"))
}

/// True while the quota is used up (the prefetch stops).
pub fn comtrade_blocked(state: &AppState) -> bool {
    state.comtrade_blocked.lock().unwrap().is_some_and(|u| Instant::now() < u)
}

fn parse_rows(rows: &[serde_json::Value]) -> Vec<TradeRow> {
    rows.iter()
        .filter_map(|r| {
            Some(TradeRow {
                reporter: r["reporterCode"].as_u64()? as u32,
                partner: r["partnerCode"].as_u64()? as u32,
                year: r["refYear"].as_i64()? as i32,
                value: r["primaryValue"].as_f64()?,
                weight: r["netWgt"].as_f64().filter(|w| *w > 0.0),
            })
        })
        .collect()
}

/// Trade of `cmd` (an HS code, or TOTAL) in direction `flow` (M imports,
/// X exports) for each reporter, by partner, from the most recent of the
/// last three years that the reporter has published.
#[tauri::command]
pub async fn trade_flows(
    state: tauri::State<'_, AppState>,
    reporters: Vec<u32>,
    cmd: String,
    flow: String,
) -> Result<TradeData, String> {
    // The background prefetch steps aside while the user waits for trade.
    state.comtrade_user.fetch_add(1, Ordering::SeqCst);
    let r = trade_flows_in(&state, reporters, cmd, flow).await;
    state.comtrade_user.fetch_sub(1, Ordering::SeqCst);
    r
}

fn trade_key(cmd: &str, flow: &str, sorted: &[u32]) -> String {
    format!("trade-{cmd}-{flow}-{}", sorted.iter().map(|r| r.to_string()).collect::<Vec<_>>().join("-"))
}

/// The largest economies (Comtrade codes), fetched in the background after
/// launch so that their trade shows at once when clicked.
const PREFETCH: [u32; 30] = [
    842, 156, 276, 392, 699, 826, 251, 380, 124, 76, 643, 410, 36, 484, 724,
    360, 528, 682, 792, 757, 616, 56, 752, 32, 579, 784, 764, 702, 704, 710,
];

/// Fills the trade cache for PREFETCH, one Comtrade call at a time, pausing
/// whenever the user is waiting for trade. Already cached entries cost nothing.
pub async fn prefetch_trade(state: &AppState) {
    tokio::time::sleep(Duration::from_secs(15)).await;
    let mut fetched = 0;
    for code in PREFETCH {
        for flow in ["X", "M"] {
            if state.cache.get::<TradeData>(&trade_key("TOTAL", flow, &[code]), WEEK, true).await.is_some() {
                continue;
            }
            if comtrade_blocked(state) {
                eprintln!("[comtrade] prefetch stopped: quota used up ({fetched} downloaded)");
                return;
            }
            while state.comtrade_user.load(Ordering::SeqCst) > 0 {
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
            if trade_flows_in(state, vec![code], "TOTAL".into(), flow.into()).await.is_ok() {
                fetched += 1;
            }
            // Leave room for the user's own requests.
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    }
    eprintln!("[comtrade] prefetch done: {fetched} downloaded");
}

async fn trade_flows_in(state: &AppState, reporters: Vec<u32>, cmd: String, flow: String) -> Result<TradeData, String> {
    let mut sorted = reporters.clone();
    sorted.sort_unstable();
    sorted.dedup();
    let key = trade_key(&cmd, &flow, &sorted);
    if let Some(hit) = state.cache.get::<TradeData>(&key, WEEK, true).await {
        return Ok(hit);
    }

    // Whole-economy trade has ~200 partners per reporter: one per call.
    let chunk = if cmd == "TOTAL" { 1 } else { 5 };
    let this_year = chrono::Utc::now().year();
    let mut rows: Vec<TradeRow> = Vec::new();
    let mut pending: BTreeSet<u32> = sorted.iter().copied().collect();
    let mut first_err: Option<String> = None;

    for year in (this_year - 3..this_year).rev() {
        if pending.is_empty() {
            break;
        }
        let batch: Vec<u32> = pending.iter().copied().collect();
        for group in batch.chunks(chunk) {
            let list = group.iter().map(|r| r.to_string()).collect::<Vec<_>>().join(",");
            let query = format!(
                "reporterCode={list}&period={year}&cmdCode={cmd}&flowCode={flow}&partner2Code=0&customsCode=C00&motCode=0"
            );
            match comtrade(state, &query).await {
                Ok(raw) => {
                    if raw.len() >= COMTRADE_MAX_ROWS {
                        eprintln!("[comtrade] {query}: hit the {COMTRADE_MAX_ROWS}-row cap, smallest partners dropped");
                    }
                    let parsed = parse_rows(&raw);
                    let found: BTreeSet<u32> = parsed.iter().map(|r| r.reporter).collect();
                    for r in &found {
                        pending.remove(r);
                    }
                    rows.extend(parsed);
                }
                Err(e) => {
                    first_err.get_or_insert(e);
                }
            }
        }
    }

    if rows.is_empty() {
        return Err(first_err.unwrap_or_else(|| "UN Comtrade returned no data".into()));
    }
    // Keep one year per reporter (the loop already does, but be explicit).
    let mut year_of: HashMap<u32, i32> = HashMap::new();
    for r in &rows {
        let y = year_of.entry(r.reporter).or_insert(r.year);
        *y = (*y).max(r.year);
    }
    rows.retain(|r| year_of.get(&r.reporter) == Some(&r.year));

    let out = TradeData { cmd, flow, rows, missing: pending.into_iter().collect() };
    // Do not cache a result that partly failed, so it is retried next time.
    if first_err.is_none() {
        state.cache.put(&key, &out, true).await;
    }
    Ok(out)
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ExporterRow {
    pub reporter: u32,
    pub year: i32,
    /// Exports of the commodity, US dollars.
    pub value: f64,
    /// All goods exports of the same reporter and year, when reported.
    pub total: Option<f64>,
}

/// Every country's exports of the given HS code(s) (comma-separated, summed)
/// with their total exports, newest of the last two complete years each.
#[tauri::command]
pub async fn commodity_exporters(state: tauri::State<'_, AppState>, hs: String) -> Result<Vec<ExporterRow>, String> {
    exporters_of(&state, &hs).await
}

async fn exporters_of(state: &AppState, hs: &str) -> Result<Vec<ExporterRow>, String> {
    let key = format!("exporters-{hs}");
    if let Some(hit) = state.cache.get::<Vec<ExporterRow>>(&key, WEEK, true).await {
        return Ok(hit);
    }
    let this_year = chrono::Utc::now().year();
    let mut by: HashMap<(u32, i32), (f64, Option<f64>)> = HashMap::new();
    let mut first_err: Option<String> = None;
    for year in [this_year - 1, this_year - 2] {
        for (cmd, is_total) in [(hs, false), ("TOTAL", true)] {
            let q = format!(
                "period={year}&cmdCode={cmd}&flowCode=X&partnerCode=0&partner2Code=0&customsCode=C00&motCode=0"
            );
            match comtrade(state, &q).await {
                Ok(raw) => {
                    for r in parse_rows(&raw) {
                        let e = by.entry((r.reporter, r.year)).or_insert((0.0, None));
                        if is_total {
                            e.1 = Some(r.value);
                        } else {
                            e.0 += r.value;
                        }
                    }
                }
                Err(e) => {
                    first_err.get_or_insert(e);
                }
            }
        }
    }
    // Newest year per reporter that has commodity exports.
    let mut best: HashMap<u32, ExporterRow> = HashMap::new();
    for ((reporter, year), (value, total)) in by {
        if value <= 0.0 {
            continue;
        }
        let keep = best.get(&reporter).map_or(true, |b| year > b.year);
        if keep {
            best.insert(reporter, ExporterRow { reporter, year, value, total });
        }
    }
    let mut out: Vec<ExporterRow> = best.into_values().collect();
    out.sort_by(|a, b| b.value.total_cmp(&a.value));
    if out.is_empty() {
        return Err(first_err.unwrap_or_else(|| "UN Comtrade returned no data".into()));
    }
    if first_err.is_none() {
        state.cache.put(&key, &out, true).await;
    }
    Ok(out)
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ProductRow {
    /// HS chapter (two digits).
    pub code: String,
    pub desc: String,
    pub value: f64,
}

/// The last three complete years, newest first. The free API takes one
/// period per call, so products are asked for year by year.
fn recent_years() -> [i32; 3] {
    let y = chrono::Utc::now().year();
    [y - 1, y - 2, y - 3]
}

/// Products (HS chapters) for a query with `{year}` in it: the newest of the
/// last three years that has data. Quota errors end the search at once.
async fn products_by_year(state: &AppState, query: &str) -> Result<Option<Products>, String> {
    for year in recent_years() {
        let raw = comtrade(state, &query.replace("{year}", &year.to_string())).await?;
        if let Some(p) = newest_products(&raw) {
            return Ok(Some(p));
        }
    }
    Ok(None)
}

/// HS-chapter rows of the newest year present in a multi-year answer.
fn newest_products(raw: &[serde_json::Value]) -> Option<Products> {
    newest_products_n(raw, 2)
}

/// Rows of `digits`-digit HS codes of the newest year present.
fn newest_products_n(raw: &[serde_json::Value], digits: usize) -> Option<Products> {
    let year = raw.iter().filter_map(|r| r["refYear"].as_i64()).max()? as i32;
    let mut rows: Vec<ProductRow> = raw
        .iter()
        .filter(|r| r["refYear"].as_i64() == Some(year as i64))
        .filter_map(|r| {
            Some(ProductRow {
                code: r["cmdCode"].as_str()?.to_string(),
                desc: r["cmdDesc"].as_str().unwrap_or("").to_string(),
                value: r["primaryValue"].as_f64()?,
            })
        })
        .filter(|r| r.code.len() == digits && r.value > 0.0)
        .collect();
    if rows.is_empty() {
        return None;
    }
    rows.sort_by(|a, b| b.value.total_cmp(&a.value));
    let total = rows.iter().map(|r| r.value).sum();
    Some(Products { year, total, rows })
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Products {
    pub year: i32,
    /// All goods exports.
    pub total: f64,
    /// Largest chapters first.
    pub rows: Vec<ProductRow>,
}

/// A country's exports by HS chapter, from the newest of the last three years.
#[tauri::command]
pub async fn country_products(state: tauri::State<'_, AppState>, reporter: u32) -> Result<Products, String> {
    let key = format!("products-{reporter}");
    if let Some(hit) = state.cache.get::<Products>(&key, WEEK, true).await {
        return Ok(hit);
    }
    let q = format!(
        "reporterCode={reporter}&period={{year}}&cmdCode=AG2&flowCode=X&partnerCode=0&partner2Code=0&customsCode=C00&motCode=0&includeDesc=true"
    );
    let out = products_by_year(&state, &q).await?.ok_or_else(|| "No export data reported for the last three years".to_string())?;
    state.cache.put(&key, &out, true).await;
    Ok(out)
}

/// What one country trades with one partner, by HS chapter, as reported by
/// `reporter` (flow X: its exports to `partner`; M: its imports from it),
/// from the newest of the last three years.
#[tauri::command]
pub async fn route_products(
    state: tauri::State<'_, AppState>,
    reporter: u32,
    partner: u32,
    flow: String,
) -> Result<Products, String> {
    if flow != "X" && flow != "M" {
        return Err("flow must be X or M".into());
    }
    let key = format!("route-{reporter}-{partner}-{flow}");
    if let Some(hit) = state.cache.get::<Products>(&key, WEEK, true).await {
        return Ok(hit);
    }
    state.comtrade_user.fetch_add(1, Ordering::SeqCst);
    let r = async {
        let q = format!(
            "reporterCode={reporter}&partnerCode={partner}&period={{year}}&cmdCode=AG2&flowCode={flow}&partner2Code=0&customsCode=C00&motCode=0&includeDesc=true"
        );
        let out = products_by_year(&state, &q)
            .await?
            .ok_or_else(|| "No product detail reported for this route in the last three years (some countries publish late, or not at all).".to_string())?;
        state.cache.put(&key, &out, true).await;
        Ok(out)
    }
    .await;
    state.comtrade_user.fetch_sub(1, Ordering::SeqCst);
    r
}

// ---------- One product, worldwide ----------

#[derive(Serialize, Deserialize, Clone)]
pub struct ImporterRow {
    pub reporter: u32,
    pub year: i32,
    pub value: f64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct RouteRow {
    pub from: u32,
    pub to: u32,
    pub year: i32,
    pub value: f64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ProductTrade {
    pub hs: String,
    pub exporters: Vec<ExporterRow>,
    pub importers: Vec<ImporterRow>,
    /// The largest buyers of the largest exporters.
    pub routes: Vec<RouteRow>,
}

/// Who exports and imports one product (an HS code of 2, 4 or 6 digits),
/// and where the biggest exporters send it.
#[tauri::command]
pub async fn product_trade(state: tauri::State<'_, AppState>, hs: String) -> Result<ProductTrade, String> {
    if !(matches!(hs.len(), 2 | 4 | 6) && hs.chars().all(|c| c.is_ascii_digit())) {
        return Err("A product code has 2, 4 or 6 digits".into());
    }
    let key = format!("product-{hs}");
    if let Some(hit) = state.cache.get::<ProductTrade>(&key, WEEK, true).await {
        return Ok(hit);
    }
    state.comtrade_user.fetch_add(1, Ordering::SeqCst);
    let out = product_trade_in(&state, &hs).await;
    state.comtrade_user.fetch_sub(1, Ordering::SeqCst);
    let out = out?;
    state.cache.put(&key, &out, true).await;
    Ok(out)
}

async fn product_trade_in(state: &AppState, hs: &str) -> Result<ProductTrade, String> {
    let exporters = exporters_of(state, hs).await?;

    let this_year = chrono::Utc::now().year();
    let mut imp: HashMap<u32, ImporterRow> = HashMap::new();
    for year in [this_year - 1, this_year - 2] {
        let q = format!("period={year}&cmdCode={hs}&flowCode=M&partnerCode=0&partner2Code=0&customsCode=C00&motCode=0");
        for r in parse_rows(&comtrade(state, &q).await?) {
            if r.value <= 0.0 {
                continue;
            }
            let newer = imp.get(&r.reporter).map_or(true, |b| r.year > b.year);
            if newer {
                imp.insert(r.reporter, ImporterRow { reporter: r.reporter, year: r.year, value: r.value });
            }
        }
    }
    let mut importers: Vec<ImporterRow> = imp.into_values().collect();
    importers.sort_by(|a, b| b.value.total_cmp(&a.value));

    // Where the six largest exporters sell it: their four largest buyers each.
    let mut routes = Vec::new();
    for e in exporters.iter().take(6) {
        let q = format!(
            "reporterCode={}&period={}&cmdCode={hs}&flowCode=X&partner2Code=0&customsCode=C00&motCode=0",
            e.reporter, e.year
        );
        let mut rows: Vec<TradeRow> = parse_rows(&comtrade(state, &q).await?)
            .into_iter()
            .filter(|r| r.partner != 0 && r.partner != e.reporter && r.value > 0.0)
            .collect();
        rows.sort_by(|a, b| b.value.total_cmp(&a.value));
        routes.extend(rows.into_iter().take(4).map(|r| RouteRow { from: e.reporter, to: r.partner, year: r.year, value: r.value }));
    }
    Ok(ProductTrade { hs: hs.to_string(), exporters, importers, routes })
}

// ---------- One product over the years (the Product tab's time slider) ----------

#[derive(Serialize, Deserialize, Clone)]
pub struct YearRow {
    pub reporter: u32,
    pub year: i32,
    pub value: f64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ProductHistory {
    pub hs: String,
    pub years: Vec<i32>,
    pub exporters: Vec<YearRow>,
    pub importers: Vec<YearRow>,
    /// Each year, the largest buyers of that year's largest exporters.
    pub routes: Vec<RouteRow>,
}

/// Ten years of one product's trade, in a handful of requests: Comtrade
/// takes several years (and several reporters) in one query.
#[tauri::command]
pub async fn product_history(state: tauri::State<'_, AppState>, hs: String) -> Result<ProductHistory, String> {
    if !(matches!(hs.len(), 2 | 4 | 6) && hs.chars().all(|c| c.is_ascii_digit())) {
        return Err("A product code has 2, 4 or 6 digits".into());
    }
    let key = format!("history-{hs}");
    if let Some(hit) = state.cache.get::<ProductHistory>(&key, WEEK, true).await {
        return Ok(hit);
    }
    state.comtrade_user.fetch_add(1, Ordering::SeqCst);
    let out = product_history_in(&state, &hs).await;
    state.comtrade_user.fetch_sub(1, Ordering::SeqCst);
    let out = out?;
    state.cache.put(&key, &out, true).await;
    Ok(out)
}

async fn product_history_in(state: &AppState, hs: &str) -> Result<ProductHistory, String> {
    let this_year = chrono::Utc::now().year();
    let years: Vec<i32> = (1..=10).rev().map(|k| this_year - k).collect();
    let periods = years.iter().map(|y| y.to_string()).collect::<Vec<_>>().join(",");
    let totals = |flow: &'static str| {
        let periods = periods.clone();
        async move {
            let q = format!("period={periods}&cmdCode={hs}&flowCode={flow}&partnerCode=0&partner2Code=0&customsCode=C00&motCode=0&maxRecords=100000");
            let rows: Vec<YearRow> = parse_rows(&comtrade(state, &q).await?)
                .into_iter()
                .filter(|r| r.value > 0.0)
                .map(|r| YearRow { reporter: r.reporter, year: r.year, value: r.value })
                .collect();
            Ok::<_, String>(rows)
        }
    };
    let exporters = totals("X").await?;
    let importers = totals("M").await?;

    // The six largest exporters of each year; their buyers in one go.
    let mut tops: HashMap<i32, Vec<&YearRow>> = HashMap::new();
    for r in &exporters {
        tops.entry(r.year).or_default().push(r);
    }
    let mut wanted: HashMap<u32, f64> = HashMap::new();
    for rows in tops.values_mut() {
        rows.sort_by(|a, b| b.value.total_cmp(&a.value));
        for r in rows.iter().take(6) {
            *wanted.entry(r.reporter).or_default() += r.value;
        }
    }
    let mut who: Vec<(u32, f64)> = wanted.into_iter().collect();
    who.sort_by(|a, b| b.1.total_cmp(&a.1));
    let who: Vec<u32> = who.into_iter().take(12).map(|w| w.0).collect();
    let top_of_year: HashMap<i32, Vec<u32>> = tops.iter().map(|(y, rows)| (*y, rows.iter().take(6).map(|r| r.reporter).collect())).collect();

    let mut by: HashMap<(u32, i32), Vec<TradeRow>> = HashMap::new();
    for chunk in who.chunks(4) {
        let reporters = chunk.iter().map(|r| r.to_string()).collect::<Vec<_>>().join(",");
        let q = format!("reporterCode={reporters}&period={periods}&cmdCode={hs}&flowCode=X&partner2Code=0&customsCode=C00&motCode=0&maxRecords=100000");
        for r in parse_rows(&comtrade(state, &q).await?) {
            if r.partner != 0 && r.partner != r.reporter && r.value > 0.0 {
                by.entry((r.reporter, r.year)).or_default().push(r);
            }
        }
    }
    let mut routes = Vec::new();
    for ((reporter, year), mut rows) in by {
        if !top_of_year.get(&year).is_some_and(|t| t.contains(&reporter)) {
            continue;
        }
        rows.sort_by(|a, b| b.value.total_cmp(&a.value));
        routes.extend(rows.into_iter().take(4).map(|r| RouteRow { from: reporter, to: r.partner, year, value: r.value }));
    }
    Ok(ProductHistory { hs: hs.to_string(), years, exporters, importers, routes })
}

// ---------- A country's exports by product, and its import dependencies ----------

async fn products4(state: &AppState, reporter: u32, flow: &str) -> Result<Option<Products>, String> {
    for year in recent_years() {
        let q = format!(
            "reporterCode={reporter}&period={year}&cmdCode=AG4&flowCode={flow}&partnerCode=0&partner2Code=0&customsCode=C00&motCode=0&includeDesc=true&maxRecords=100000"
        );
        if let Some(mut p) = newest_products_n(&comtrade(state, &q).await?, 4) {
            // 9999: "commodities not specified" (confidential trade).
            p.rows.retain(|r| r.code != "9999");
            return Ok(Some(p));
        }
    }
    Ok(None)
}

/// A country's exports by product (HS 4 digits), newest of the last years.
#[tauri::command]
pub async fn country_exports4(state: tauri::State<'_, AppState>, reporter: u32) -> Result<Products, String> {
    let key = format!("exports4-{reporter}");
    if let Some(hit) = state.cache.get::<Products>(&key, WEEK, true).await {
        return Ok(hit);
    }
    state.comtrade_user.fetch_add(1, Ordering::SeqCst);
    let out = products4(&state, reporter, "X").await;
    state.comtrade_user.fetch_sub(1, Ordering::SeqCst);
    let out = out?.ok_or_else(|| "No export data reported for the last three years".to_string())?;
    state.cache.put(&key, &out, true).await;
    Ok(out)
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Supplier {
    pub partner: u32,
    pub value: f64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Dependency {
    pub code: String,
    pub desc: String,
    /// Imports of this product from the world.
    pub value: f64,
    /// Largest suppliers first (up to three).
    pub suppliers: Vec<Supplier>,
    /// Countries it is bought from.
    pub count: usize,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Dependencies {
    pub year: i32,
    /// All goods imports.
    pub total: f64,
    /// The country's largest imports, with who supplies them.
    pub rows: Vec<Dependency>,
}

/// For a country's 150 largest imports (HS 4 digits): who supplies them,
/// and how much of each the largest supplier provides.
#[tauri::command]
pub async fn country_dependencies(state: tauri::State<'_, AppState>, reporter: u32) -> Result<Dependencies, String> {
    let key = format!("deps-{reporter}");
    if let Some(hit) = state.cache.get::<Dependencies>(&key, WEEK, true).await {
        return Ok(hit);
    }
    state.comtrade_user.fetch_add(1, Ordering::SeqCst);
    let out = dependencies_in(&state, reporter).await;
    state.comtrade_user.fetch_sub(1, Ordering::SeqCst);
    let out = out?;
    state.cache.put(&key, &out, true).await;
    Ok(out)
}

async fn dependencies_in(state: &AppState, reporter: u32) -> Result<Dependencies, String> {
    let imports = products4(state, reporter, "M").await?.ok_or_else(|| "No import data reported for the last three years".to_string())?;
    let top: Vec<&ProductRow> = imports.rows.iter().take(150).collect();
    let mut by: HashMap<String, Vec<Supplier>> = HashMap::new();
    for chunk in top.chunks(50) {
        let codes = chunk.iter().map(|r| r.code.as_str()).collect::<Vec<_>>().join(",");
        let q = format!(
            "reporterCode={reporter}&period={}&cmdCode={codes}&flowCode=M&partner2Code=0&customsCode=C00&motCode=0&maxRecords=100000",
            imports.year
        );
        for r in comtrade(state, &q).await? {
            let (Some(code), Some(partner), Some(value)) = (r["cmdCode"].as_str(), r["partnerCode"].as_u64(), r["primaryValue"].as_f64()) else { continue };
            // Partner 0 is the world; 896 and 899 are "areas not elsewhere specified".
            if partner == 0 || partner == 896 || partner == 899 || value <= 0.0 {
                continue;
            }
            by.entry(code.to_string()).or_default().push(Supplier { partner: partner as u32, value });
        }
    }
    let rows = top
        .into_iter()
        .filter_map(|p| {
            let mut s = by.remove(&p.code)?;
            s.sort_by(|a, b| b.value.total_cmp(&a.value));
            let count = s.len();
            s.truncate(3);
            Some(Dependency { code: p.code.clone(), desc: p.desc.clone(), value: p.value, suppliers: s, count })
        })
        .collect();
    Ok(Dependencies { year: imports.year, total: imports.total, rows })
}
