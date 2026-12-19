// A country's standing: the organisations it belongs to (Wikidata) and how
// many of its people and companies the main sanctions lists name
// (OpenSanctions statistics, free for non-commercial use).
use crate::events::{search, time_of, wd_get};
use crate::AppState;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::time::Duration;

#[derive(Serialize, Deserialize, Clone)]
pub struct Membership {
    pub id: String,
    pub label: String,
    pub since: Option<String>,
    pub url: String,
}

/// Organisations a country is a member of today (Wikidata P463).
#[tauri::command]
pub async fn country_memberships(state: tauri::State<'_, AppState>, iso3: String) -> Result<Vec<Membership>, String> {
    let iso3 = iso3.to_uppercase();
    if iso3.len() != 3 || !iso3.chars().all(|c| c.is_ascii_alphabetic()) {
        return Err("bad country code".into());
    }
    let key = format!("members1:{iso3}");
    if let Some(hit) = state.cache.get::<Vec<Membership>>(&key, Duration::from_secs(30 * 86400), true).await {
        return Ok(hit);
    }
    let qid = search(&state, &format!("haswbstatement:P298={iso3}"))
        .await?
        .into_iter()
        .next()
        .ok_or("country not found on Wikidata")?;
    let v = wd_get(&state, &[("action", "wbgetentities"), ("format", "json"), ("props", "claims"), ("ids", &qid)]).await?;
    let claims = v["entities"][&qid]["claims"]["P463"].as_array().cloned().unwrap_or_default();
    // Current memberships only: no end date, not deprecated.
    let mut since: HashMap<String, Option<String>> = HashMap::new();
    for c in &claims {
        if c["rank"].as_str() == Some("deprecated") {
            continue;
        }
        let Some(id) = c["mainsnak"]["datavalue"]["value"]["id"].as_str() else { continue };
        let q = &c["qualifiers"];
        if q["P582"].as_array().is_some_and(|a| !a.is_empty()) {
            continue;
        }
        let start = qual_time(q, "P580");
        since.entry(id.to_string()).or_insert(start);
    }
    let ids: Vec<String> = since.keys().cloned().collect();
    let mut out = Vec::new();
    for chunk in ids.chunks(50) {
        let joined = chunk.join("|");
        let v = wd_get(
            &state,
            &[("action", "wbgetentities"), ("format", "json"), ("props", "labels|sitelinks|claims"), ("languages", "en"), ("sitefilter", "enwiki"), ("ids", &joined)],
        )
        .await?;
        let Some(ents) = v["entities"].as_object() else { continue };
        for (id, e) in ents {
            let Some(label) = e["labels"]["en"]["value"].as_str() else { continue };
            // Dissolved organisations keep their members' claims.
            if time_of(&e["claims"], "P576").is_some() {
                continue;
            }
            let url = e["sitelinks"]["enwiki"]["title"]
                .as_str()
                .map(|t| format!("https://en.wikipedia.org/wiki/{}", t.replace(' ', "_")))
                .unwrap_or_else(|| format!("https://www.wikidata.org/wiki/{id}"));
            out.push(Membership { id: id.clone(), label: label.to_string(), since: since.get(id).cloned().flatten(), url });
        }
    }
    out.sort_by(|a, b| a.label.cmp(&b.label));
    state.cache.put(&key, &out, true).await;
    Ok(out)
}

fn qual_time(q: &Value, prop: &str) -> Option<String> {
    let t = q[prop].as_array()?.first()?["datavalue"]["value"]["time"].as_str()?;
    let t = t.trim_start_matches('+');
    (!t.starts_with('-')).then(|| t[..4.min(t.len())].to_string())
}

const LISTS: [(&str, &str); 9] = [
    ("us_ofac_sdn", "United States (OFAC)"),
    ("eu_fsf", "European Union"),
    ("gb_fcdo_sanctions", "United Kingdom"),
    ("un_sc_sanctions", "UN Security Council"),
    ("ch_seco_sanctions", "Switzerland"),
    ("ca_dfatd_sema_sanctions", "Canada"),
    ("au_dfat_sanctions", "Australia"),
    ("jp_mof_sanctions", "Japan"),
    ("ua_nsdc_sanctions", "Ukraine"),
];

#[derive(Serialize, Deserialize, Clone)]
pub struct SanctionsList {
    pub id: String,
    pub label: String,
    pub updated: Option<String>,
    pub total: u64,
    /// ISO 3166 alpha-2 (lower case) → people, companies, vessels… listed.
    pub counts: HashMap<String, u64>,
}

/// The main sanctions lists, with how many targets each links to each country.
#[tauri::command]
pub async fn sanctions_counts(state: tauri::State<'_, AppState>) -> Result<Vec<SanctionsList>, String> {
    let key = "sanctions1";
    if let Some(hit) = state.cache.get::<Vec<SanctionsList>>(key, Duration::from_secs(86400), true).await {
        return Ok(hit);
    }
    let mut out = Vec::new();
    let mut errors = Vec::new();
    for (id, label) in LISTS {
        let url = format!("https://data.opensanctions.org/datasets/latest/{id}/statistics.json");
        let r = state.http.get(&url).timeout(Duration::from_secs(30)).send().await;
        let v: Value = match r {
            Ok(r) if r.status().is_success() => match r.json().await {
                Ok(v) => v,
                Err(e) => {
                    errors.push(format!("{label}: {e}"));
                    continue;
                }
            },
            Ok(r) => {
                errors.push(format!("{label}: HTTP {}", r.status().as_u16()));
                continue;
            }
            Err(e) => {
                errors.push(format!("{label}: {e}"));
                continue;
            }
        };
        let counts = v["targets"]["countries"]
            .as_array()
            .map(|a| a.iter().filter_map(|c| Some((c["code"].as_str()?.to_lowercase(), c["count"].as_u64()?))).collect())
            .unwrap_or_default();
        out.push(SanctionsList {
            id: id.into(),
            label: label.into(),
            updated: v["last_change"].as_str().map(|s| s[..10.min(s.len())].to_string()),
            total: v["targets"]["total"].as_u64().unwrap_or(0),
            counts,
        });
    }
    if out.is_empty() {
        return Err(format!("OpenSanctions could not be reached ({})", errors.join("; ")));
    }
    if errors.is_empty() {
        state.cache.put(key, &out, true).await;
    }
    Ok(out)
}
