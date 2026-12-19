//! A country's timeline from Wikidata: national elections, coups, wars and
//! civil wars, revolutions and economic or financial crises since 1960.
//! Uses Wikidata's search API (haswbstatement filters) and wbgetentities,
//! which stay fast when the SPARQL service is overloaded.

use crate::AppState;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::time::Duration;

const API: &str = "https://www.wikidata.org/w/api.php";
const ELECTIONS: [&str; 4] = ["Q858439", "Q1076105", "Q1128324", "Q15283424"];
const KINDS: [(&str, &str); 6] = [
    ("Q45382", "coup"),
    ("Q8465", "conflict"),
    ("Q198", "conflict"),
    ("Q10931", "revolution"),
    ("Q290178", "crisis"),
    ("Q114380", "crisis"),
];

#[derive(Serialize, Deserialize, Clone)]
pub struct Event {
    /// "1976-03-24", "1976-03" or "1976", as precise as Wikidata knows.
    pub date: String,
    pub end: Option<String>,
    /// election | coup | conflict | revolution | crisis
    pub kind: String,
    pub label: String,
    pub url: String,
}

/// One Wikidata API call, politely: spaced from the previous one, and
/// retried when Wikidata asks to slow down (HTTP 429).
pub(crate) async fn wd_get(state: &AppState, params: &[(&str, &str)]) -> Result<Value, String> {
    static GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    for attempt in 0..4 {
        let resp = {
            let _g = GATE.lock().await;
            let r = state.http.get(API).query(params).timeout(Duration::from_secs(30)).send().await.map_err(|e| e.to_string())?;
            tokio::time::sleep(Duration::from_millis(300)).await;
            r
        };
        if resp.status().as_u16() == 429 {
            let wait = resp
                .headers()
                .get("retry-after")
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(2 + attempt * 3)
                .min(15);
            tokio::time::sleep(Duration::from_secs(wait)).await;
            continue;
        }
        if !resp.status().is_success() {
            return Err(format!("Wikidata answered HTTP {}", resp.status().as_u16()));
        }
        return resp.json().await.map_err(|e| e.to_string());
    }
    Err("Wikidata is busy (too many requests): try again in a minute".into())
}

pub(crate) async fn search(state: &AppState, q: &str) -> Result<Vec<String>, String> {
    let v = wd_get(state, &[("action", "query"), ("list", "search"), ("format", "json"), ("srlimit", "500"), ("srprop", ""), ("srsearch", q)]).await?;
    Ok(v["query"]["search"]
        .as_array()
        .map(|a| a.iter().filter_map(|x| x["title"].as_str().map(String::from)).collect())
        .unwrap_or_default())
}

pub(crate) fn time_of(claims: &Value, prop: &str) -> Option<String> {
    let c = claims[prop].as_array()?.first()?;
    let dv = &c["mainsnak"]["datavalue"]["value"];
    let t = dv["time"].as_str()?; // "+1976-03-24T00:00:00Z"
    let prec = dv["precision"].as_u64().unwrap_or(11);
    let t = t.trim_start_matches('+');
    if t.starts_with('-') {
        return None;
    }
    let date = &t[..10.min(t.len())];
    Some(match prec {
        0..=9 => date[..4].to_string(),
        10 => date[..7].to_string(),
        _ => date.to_string(),
    })
}

pub(crate) fn ids_of(claims: &Value, prop: &str) -> Vec<String> {
    claims[prop]
        .as_array()
        .map(|a| a.iter().filter_map(|c| c["mainsnak"]["datavalue"]["value"]["id"].as_str().map(String::from)).collect())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn country_events(state: tauri::State<'_, AppState>, iso3: String) -> Result<Vec<Event>, String> {
    let iso3 = iso3.to_uppercase();
    if iso3.len() != 3 || !iso3.chars().all(|c| c.is_ascii_alphabetic()) {
        return Err("bad country code".into());
    }
    let key = format!("events2:{iso3}");
    if let Some(hit) = state.cache.get::<Vec<Event>>(&key, Duration::from_secs(30 * 86400), true).await {
        return Ok(hit);
    }

    let qid = search(&state, &format!("haswbstatement:P298={iso3}"))
        .await?
        .into_iter()
        .next()
        .ok_or("country not found on Wikidata")?;

    // The country's own election types ("Argentine presidential election"…).
    let classes = search(
        &state,
        &format!("{} haswbstatement:P17={qid}", ELECTIONS.map(|c| format!("P279={c}")).join("|").replacen("P279", "haswbstatement:P279", 1)),
    )
    .await?;
    let mut ids: Vec<String> = Vec::new();
    if !classes.is_empty() {
        let q = format!("haswbstatement:{}", classes.iter().map(|c| format!("P31={c}")).collect::<Vec<_>>().join("|"));
        ids.extend(search(&state, &q).await?);
    }
    let direct: Vec<String> = ELECTIONS.iter().copied().chain(KINDS.iter().map(|k| k.0)).map(|c| format!("P31={c}")).collect();
    ids.extend(search(&state, &format!("haswbstatement:{} haswbstatement:P17={qid}", direct.join("|"))).await?);
    // Wars it took part in, fought elsewhere too.
    ids.extend(search(&state, &format!("haswbstatement:P31=Q198|P31=Q8465 haswbstatement:P710={qid}")).await?);
    ids.sort();
    ids.dedup();

    let kind_of: HashMap<&str, &str> = KINDS.iter().copied().collect();
    let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let mut out: Vec<Event> = Vec::new();
    for chunk in ids.chunks(50) {
        let joined = chunk.join("|");
        let v = wd_get(
            &state,
            &[("action", "wbgetentities"), ("format", "json"), ("props", "labels|claims|sitelinks"), ("languages", "en"), ("sitefilter", "enwiki"), ("ids", &joined)],
        )
        .await?;
        let Some(ents) = v["entities"].as_object() else { continue };
        for (id, e) in ents {
            let Some(label) = e["labels"]["en"]["value"].as_str() else { continue };
            let claims = &e["claims"];
            let types = ids_of(claims, "P31");
            let kind = if types.iter().any(|t| classes.contains(t) || ELECTIONS.contains(&t.as_str())) {
                "election"
            } else if let Some(k) = types.iter().find_map(|t| kind_of.get(t.as_str())) {
                k
            } else {
                continue;
            };
            let Some(date) = time_of(claims, "P585").or_else(|| time_of(claims, "P580")) else { continue };
            // Since 1960, and nothing still to come (scheduled elections).
            if date[..4].parse::<i32>().unwrap_or(0) < 1960 || date.as_str() > today.as_str() {
                continue;
            }
            let url = e["sitelinks"]["enwiki"]["title"]
                .as_str()
                .map(|t| format!("https://en.wikipedia.org/wiki/{}", t.replace(' ', "_")))
                .unwrap_or_else(|| format!("https://www.wikidata.org/wiki/{id}"));
            out.push(Event { date, end: time_of(claims, "P582"), kind: kind.into(), label: label.to_string(), url });
        }
    }
    out.sort_by(|a, b| a.date.cmp(&b.date));
    state.cache.put(&key, &out, true).await;
    Ok(out)
}
