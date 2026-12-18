//! Statistics by region inside a country, and the region shapes to map them.
//!
//! - OECD Regional Database (SDMX API, no key): large regions (TL2) and
//!   smaller areas (TL3) for about 50 countries, recent years.
//! - DOSE, Global dataset of reported subnational economic output (Wenz et
//!   al., CC BY 4.0, Zenodo): first-level regions of 83 countries up to 2019,
//!   used for countries the OECD does not cover.
//! - Natural Earth admin-1 polygons (public domain) for the map.
//!
//! Each source is downloaded once, split by country and cached on disk for a
//! month, so a request only ever reads one country's data.

use crate::AppState;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::time::Duration;

const MONTH: Duration = Duration::from_secs(30 * 24 * 3600);
const OECD: &str = "https://sdmx.oecd.org/public/rest/data/OECD.CFE.EDS";
const DOSE_URL: &str = "https://zenodo.org/records/24525752/files/DOSE_V2.18.csv?download=1";
const SHAPES_URL: &str =
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson";

#[derive(Serialize, Deserialize, Clone)]
pub struct RegionSeries {
    pub code: String,
    pub name: String,
    /// CTRY (the country itself), TL2, TL3 (OECD) or ADM1 (DOSE).
    pub level: String,
    /// (year, value), oldest first.
    pub points: Vec<(i32, f64)>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct RegionalData {
    pub source: String,
    pub metric: String,
    pub rows: Vec<RegionSeries>,
}

// ---------- OECD ----------

/// (dataflow, key, start year) per metric. Sector shares come from "gva".
fn oecd_query(metric: &str) -> Option<(&'static str, &'static str)> {
    Some(match metric {
        "gdp" => ("DSD_REG_ECO@DF_GDP", "A.CTRY+TL2+TL3.._Z.GDP._T.V.USD_PPP"),
        "gdp_pc" => ("DSD_REG_ECO@DF_GDP", "A.CTRY+TL2+TL3.._Z.GDP._T.V.USD_PPP_PS"),
        "pop" => ("DSD_REG_ECO@DF_GDP", "A.CTRY+TL2+TL3.._Z.POP._T._Z.PS"),
        "unemp" => ("DSD_REG_LAB@DF_RATES", "A.CTRY+TL2+TL3.._Z.UNE_RATE.Y_GT15+Y15T64._T.PT_LF_SUB"),
        "life" => ("DSD_REG_DEMO@DF_LIFE_EXP", "A.CTRY+TL2+TL3.._Z.LFEXP.Y0._T.Y"),
        "gva" => ("DSD_REG_ECO@DF_GVA", "A.CTRY+TL2+TL3.._Z.GVA._T+A+BTE+F.V.USD_PPP"),
        _ => return None,
    })
}

/// One parsed OECD observation.
struct Obs {
    iso3: String,
    level: String,
    code: String,
    name: String,
    year: i32,
    value: f64,
    /// Breakdown column that differs within a metric (ACTIVITY, AGE).
    extra: String,
}

fn parse_oecd(csv_text: &str) -> Result<Vec<Obs>, String> {
    let mut rdr = csv::ReaderBuilder::new().flexible(true).from_reader(csv_text.as_bytes());
    let head: Vec<String> = rdr.headers().map_err(|e| e.to_string())?.iter().map(|s| s.to_string()).collect();
    let col = |name: &str| head.iter().position(|h| h == name);
    let (Some(lvl), Some(area), Some(year), Some(val)) =
        (col("TERRITORIAL_LEVEL"), col("REF_AREA"), col("TIME_PERIOD"), col("OBS_VALUE"))
    else {
        return Err("OECD answer has an unexpected format".into());
    };
    let label = area + 1; // the label column follows each code column
    let country = col("COUNTRY");
    let mult = col("UNIT_MULT");
    let extra = col("ACTIVITY").or(col("AGE"));
    let mut out = Vec::new();
    for rec in rdr.records().flatten() {
        let get = |i: usize| rec.get(i).unwrap_or("");
        let (Ok(y), Ok(mut v)) = (get(year).parse::<i32>(), get(val).parse::<f64>()) else { continue };
        if let Some(m) = mult.and_then(|i| get(i).parse::<i32>().ok()) {
            v *= 10f64.powi(m);
        }
        let level = get(lvl).to_string();
        let code = get(area).to_string();
        let iso3 = match country.map(get) {
            Some(c) if !c.is_empty() => c.to_string(),
            _ if level == "CTRY" => code.clone(),
            _ => continue,
        };
        out.push(Obs {
            iso3,
            level,
            name: get(label).to_string(),
            code,
            year: y,
            value: v,
            extra: extra.map(get).unwrap_or("").to_string(),
        });
    }
    Ok(out)
}

/// Groups observations into series per region, per country.
fn group(obs: impl Iterator<Item = (String, String, String, String, i32, f64)>) -> HashMap<String, Vec<RegionSeries>> {
    let mut by: HashMap<String, BTreeMap<(String, String), (String, BTreeMap<i32, f64>)>> = HashMap::new();
    for (iso3, level, code, name, year, value) in obs {
        by.entry(iso3)
            .or_default()
            .entry((level, code))
            .or_insert_with(|| (name, BTreeMap::new()))
            .1
            .insert(year, value);
    }
    by.into_iter()
        .map(|(iso3, m)| {
            let rows = m
                .into_iter()
                .map(|((level, code), (name, pts))| RegionSeries { code, name, level, points: pts.into_iter().collect() })
                .collect();
            (iso3, rows)
        })
        .collect()
}

/// Downloads one OECD dataset and stores it by country (and by metric for
/// the sector breakdown).
async fn load_oecd(state: &AppState, metric: &str) -> Result<(), String> {
    let fetch_metric = if matches!(metric, "agri" | "industry" | "services") { "gva" } else { metric };
    let (flow, key) = oecd_query(fetch_metric).ok_or_else(|| format!("unknown metric {metric}"))?;
    let url = format!("{OECD},{flow},/{key}?startPeriod=2000&format=csvfilewithlabels");
    let resp = state
        .http
        .get(&url)
        .timeout(Duration::from_secs(180))
        .send()
        .await
        .map_err(|e| format!("OECD: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("OECD: HTTP {}", resp.status()));
    }
    let text = resp.text().await.map_err(|e| format!("OECD: {e}"))?;
    let obs = parse_oecd(&text)?;

    let mut out: Vec<(&str, HashMap<String, Vec<RegionSeries>>)> = Vec::new();
    match fetch_metric {
        "gva" => {
            // Shares of total value added: agriculture (A), industry incl.
            // construction (BTE + F), services (the rest).
            let mut parts: HashMap<(String, String, String, String, i32), HashMap<String, f64>> = HashMap::new();
            for o in obs {
                parts.entry((o.iso3, o.level, o.code, o.name, o.year)).or_default().insert(o.extra, o.value);
            }
            let mut agri = Vec::new();
            let mut ind = Vec::new();
            let mut serv = Vec::new();
            for ((iso3, level, code, name, year), p) in parts {
                let Some(total) = p.get("_T").copied().filter(|t| *t > 0.0) else { continue };
                let a = p.get("A").copied();
                let i = match (p.get("BTE"), p.get("F")) {
                    (Some(b), Some(f)) => Some(b + f),
                    (Some(b), None) => Some(*b),
                    _ => None,
                };
                let row = |v: f64| (iso3.clone(), level.clone(), code.clone(), name.clone(), year, v);
                if let Some(a) = a {
                    agri.push(row(a / total * 100.0));
                }
                if let Some(i) = i {
                    ind.push(row(i / total * 100.0));
                }
                if let (Some(a), Some(i)) = (a, i) {
                    serv.push(row(100.0 - (a + i) / total * 100.0));
                }
            }
            out.push(("agri", group(agri.into_iter())));
            out.push(("industry", group(ind.into_iter())));
            out.push(("services", group(serv.into_iter())));
        }
        m => {
            // Unemployment comes for two age bands: prefer 15+ over 15–64.
            let mut seen: HashMap<(String, String, i32), String> = HashMap::new();
            let mut rows = Vec::new();
            for o in obs {
                let k = (o.iso3.clone(), o.code.clone(), o.year);
                if let Some(prev) = seen.get(&k) {
                    if prev == "Y_GT15" || o.extra != "Y_GT15" {
                        continue;
                    }
                    rows.retain(|r: &(String, String, String, String, i32, f64)| !(r.0 == k.0 && r.2 == k.1 && r.4 == k.2));
                }
                seen.insert(k, o.extra.clone());
                rows.push((o.iso3, o.level, o.code, o.name, o.year, o.value));
            }
            out.push((
                match m {
                    "gdp" => "gdp",
                    "gdp_pc" => "gdp_pc",
                    "pop" => "pop",
                    "unemp" => "unemp",
                    _ => "life",
                },
                group(rows.into_iter()),
            ));
        }
    }
    for (m, by_country) in out {
        let index: Vec<String> = by_country.keys().cloned().collect();
        for (iso3, rows) in by_country {
            state.cache.put(&format!("oecd-{m}-{iso3}"), &rows, true).await;
        }
        state.cache.put(&format!("oecd-{m}-index"), &index, true).await;
    }
    Ok(())
}

// ---------- DOSE ----------

async fn load_dose(state: &AppState) -> Result<(), String> {
    let resp = state
        .http
        .get(DOSE_URL)
        .timeout(Duration::from_secs(300))
        .send()
        .await
        .map_err(|e| format!("DOSE: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("DOSE: HTTP {}", resp.status()));
    }
    let text = resp.text().await.map_err(|e| format!("DOSE: {e}"))?;
    let mut rdr = csv::ReaderBuilder::new().flexible(true).from_reader(text.trim_start_matches('\u{feff}').as_bytes());
    let head: Vec<String> = rdr.headers().map_err(|e| e.to_string())?.iter().map(|s| s.to_string()).collect();
    let col = |n: &str| head.iter().position(|h| h == n);
    let (Some(c_iso), Some(c_gid), Some(c_name), Some(c_year)) = (col("GID_0"), col("GID_1"), col("region"), col("year"))
    else {
        return Err("DOSE file has an unexpected format".into());
    };
    let (c_pop, c_pc, c_ag, c_man, c_serv) =
        (col("pop"), col("grp_pc_usd"), col("ag_grp_pc_usd"), col("man_grp_pc_usd"), col("serv_grp_pc_usd"));
    let mut rows: HashMap<&str, Vec<(String, String, String, String, i32, f64)>> = HashMap::new();
    for rec in rdr.records().flatten() {
        let get = |i: Option<usize>| i.and_then(|i| rec.get(i)).and_then(|s| s.parse::<f64>().ok()).filter(|v| v.is_finite());
        let Ok(year) = rec.get(c_year).unwrap_or("").parse::<i32>() else { continue };
        let iso3 = rec.get(c_iso).unwrap_or("").to_string();
        let gid = rec.get(c_gid).unwrap_or("").to_string();
        let name = rec.get(c_name).unwrap_or("").to_string();
        let row = |v: f64| (iso3.clone(), "ADM1".to_string(), gid.clone(), name.clone(), year, v);
        let pop = get(c_pop);
        let pc = get(c_pc);
        if let Some(p) = pop {
            rows.entry("pop").or_default().push(row(p));
        }
        if let Some(v) = pc {
            rows.entry("gdp_pc").or_default().push(row(v));
            if let Some(p) = pop {
                rows.entry("gdp").or_default().push(row(v * p));
            }
            if v > 0.0 {
                for (m, c) in [("agri", c_ag), ("industry", c_man), ("services", c_serv)] {
                    if let Some(x) = get(c) {
                        rows.entry(m).or_default().push(row(x / v * 100.0));
                    }
                }
            }
        }
    }
    for (m, r) in rows {
        let by_country = group(r.into_iter());
        let index: Vec<String> = by_country.keys().cloned().collect();
        for (iso3, rows) in by_country {
            state.cache.put(&format!("dose-{m}-{iso3}"), &rows, true).await;
        }
        state.cache.put(&format!("dose-{m}-index"), &index, true).await;
    }
    state.cache.put("dose-loaded", &true, true).await;
    Ok(())
}

/// A metric's regions for one country: OECD when it covers the country,
/// otherwise DOSE.
#[tauri::command]
pub async fn regional_data(state: tauri::State<'_, AppState>, metric: String, iso3: String) -> Result<RegionalData, String> {
    let st: &AppState = &state;
    // OECD
    {
        let _gate = st.regions_gate.lock().await;
        if st.cache.get::<Vec<String>>(&format!("oecd-{metric}-index"), MONTH, true).await.is_none() {
            load_oecd(st, &metric).await?;
        }
    }
    if let Some(rows) = st.cache.get::<Vec<RegionSeries>>(&format!("oecd-{metric}-{iso3}"), MONTH, true).await {
        if rows.iter().any(|r| r.level != "CTRY") {
            return Ok(RegionalData { source: "OECD Regional Database".into(), metric, rows });
        }
    }
    // DOSE
    {
        let _gate = st.regions_gate.lock().await;
        if st.cache.get::<bool>("dose-loaded", MONTH, true).await.is_none() {
            load_dose(st).await?;
        }
    }
    if let Some(rows) = st.cache.get::<Vec<RegionSeries>>(&format!("dose-{metric}-{iso3}"), MONTH, true).await {
        return Ok(RegionalData { source: "DOSE (Wenz et al.), to 2019".into(), metric, rows });
    }
    Ok(RegionalData { source: String::new(), metric, rows: vec![] })
}

// ---------- Shapes ----------

#[derive(Serialize, Deserialize, Clone)]
pub struct RegionShape {
    pub name: String,
    /// Other spellings to match statistics against.
    pub names: Vec<String>,
    /// The larger region it belongs to, where Natural Earth records one.
    pub parent: String,
    pub lat: f32,
    pub lng: f32,
    /// GeoJSON MultiPolygon coordinates, simplified.
    pub polygons: Vec<Vec<Vec<[f32; 2]>>>,
}

fn ring(r: &serde_json::Value, min_deg: f64) -> Option<Vec<[f32; 2]>> {
    let pts = r.as_array()?;
    let mut out: Vec<[f32; 2]> = Vec::new();
    for p in pts {
        let (Some(x), Some(y)) = (p[0].as_f64(), p[1].as_f64()) else { continue };
        let keep = out.last().map_or(true, |q| (x - q[0] as f64).abs() + (y - q[1] as f64).abs() >= min_deg);
        if keep {
            out.push([((x * 1000.0).round() / 1000.0) as f32, ((y * 1000.0).round() / 1000.0) as f32]);
        }
    }
    if out.len() < 4 {
        return None;
    }
    if out.first() != out.last() {
        let f = out[0];
        out.push(f);
    }
    Some(out)
}

async fn load_shapes(state: &AppState) -> Result<(), String> {
    let resp = state
        .http
        .get(SHAPES_URL)
        .timeout(Duration::from_secs(300))
        .send()
        .await
        .map_err(|e| format!("region shapes: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("region shapes: HTTP {}", resp.status()));
    }
    let v: serde_json::Value = resp.json().await.map_err(|e| format!("region shapes: {e}"))?;
    let mut by: HashMap<String, Vec<RegionShape>> = HashMap::new();
    for f in v["features"].as_array().into_iter().flatten() {
        let p = &f["properties"];
        let s = |k: &str| p[k].as_str().unwrap_or("").to_string();
        let iso3 = s("adm0_a3");
        let g = &f["geometry"];
        let polys: Vec<&serde_json::Value> = match g["type"].as_str() {
            Some("Polygon") => vec![&g["coordinates"]],
            Some("MultiPolygon") => g["coordinates"].as_array().map(|a| a.iter().collect()).unwrap_or_default(),
            _ => vec![],
        };
        // Coarser for big regions, finer for small ones.
        let area = p["area_sqkm"].as_f64().unwrap_or(10_000.0);
        let min_deg = if area > 200_000.0 { 0.06 } else if area > 20_000.0 { 0.03 } else { 0.012 };
        let polygons: Vec<Vec<Vec<[f32; 2]>>> = polys
            .into_iter()
            .filter_map(|poly| {
                let rings: Vec<Vec<[f32; 2]>> = poly.as_array()?.iter().filter_map(|r| ring(r, min_deg)).collect();
                (!rings.is_empty()).then_some(rings)
            })
            .collect();
        if polygons.is_empty() {
            continue;
        }
        let mut names: Vec<String> = ["name_en", "woe_name", "gn_name", "name_local", "name_fr", "name_de", "name_es", "name_it"]
            .iter()
            .map(|k| s(k))
            .collect();
        names.extend(s("name_alt").split('|').map(|x| x.to_string()));
        names.retain(|n| !n.is_empty());
        by.entry(iso3).or_default().push(RegionShape {
            name: s("name"),
            names,
            parent: s("region"),
            lat: p["latitude"].as_f64().unwrap_or(0.0) as f32,
            lng: p["longitude"].as_f64().unwrap_or(0.0) as f32,
            polygons,
        });
    }
    for (iso3, shapes) in by {
        state.cache.put(&format!("shapes-{iso3}"), &shapes, true).await;
    }
    state.cache.put("shapes-loaded", &true, true).await;
    Ok(())
}

#[tauri::command]
pub async fn region_shapes(state: tauri::State<'_, AppState>, iso3: String) -> Result<Vec<RegionShape>, String> {
    let st: &AppState = &state;
    {
        let _gate = st.shapes_gate.lock().await;
        if st.cache.get::<bool>("shapes-loaded", MONTH, true).await.is_none() {
            load_shapes(st).await?;
        }
    }
    Ok(st.cache.get::<Vec<RegionShape>>(&format!("shapes-{iso3}"), MONTH, true).await.unwrap_or_default())
}
