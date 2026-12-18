//! US yield curve (Treasury) and an economic calendar (Fed, BEA, Census).
//!
//! - Yields: U.S. Treasury "Daily Treasury Par Yield Curve Rates" CSV.
//! - FOMC meetings: federalreserve.gov calendar page.
//! - Releases: BEA schedule (GDP, PCE inflation, income) and the Census
//!   economic indicator calendar (retail sales, trade, housing, orders).
//!   BLS (CPI, jobs) refuses automated requests, so it is not included.

use crate::AppState;
use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use std::time::Duration;

const BROWSER_UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const SIX_HOURS: Duration = Duration::from_secs(6 * 3600);
const DAY: Duration = Duration::from_secs(24 * 3600);

/// Maturities in curve order; older files lack some (e.g. 1.5 Month, 4 Mo).
pub const MATURITIES: [&str; 14] =
    ["1 Mo", "1.5 Month", "2 Mo", "3 Mo", "4 Mo", "6 Mo", "1 Yr", "2 Yr", "3 Yr", "5 Yr", "7 Yr", "10 Yr", "20 Yr", "30 Yr"];

#[derive(Serialize, Deserialize, Clone)]
pub struct YieldRow {
    /// ISO date.
    pub date: String,
    /// One value per MATURITIES entry, in percent.
    pub values: Vec<Option<f64>>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Yields {
    pub maturities: Vec<String>,
    /// Oldest first.
    pub rows: Vec<YieldRow>,
}

async fn get_text(state: &AppState, url: &str) -> Result<String, String> {
    let resp = state
        .http
        .get(url)
        .header("User-Agent", BROWSER_UA)
        .timeout(Duration::from_secs(45))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    resp.text().await.map_err(|e| e.to_string())
}

fn parse_yields_csv(csv: &str, out: &mut Vec<YieldRow>) {
    let mut lines = csv.lines();
    let Some(head) = lines.next() else { return };
    let cols: Vec<String> = head.split(',').map(|c| c.trim().trim_matches('"').to_string()).collect();
    let idx: Vec<Option<usize>> = MATURITIES.iter().map(|m| cols.iter().position(|c| c == m)).collect();
    for line in lines {
        let cells: Vec<&str> = line.split(',').collect();
        let Some(date) = cells.first().and_then(|d| NaiveDate::parse_from_str(d.trim(), "%m/%d/%Y").ok()) else {
            continue;
        };
        let values = idx
            .iter()
            .map(|i| i.and_then(|i| cells.get(i)).and_then(|v| v.trim().parse::<f64>().ok()))
            .collect();
        out.push(YieldRow { date: date.format("%Y-%m-%d").to_string(), values });
    }
}

/// The current and previous calendar years of daily par yields.
#[tauri::command]
pub async fn treasury_yields(state: tauri::State<'_, AppState>) -> Result<Yields, String> {
    if let Some(hit) = state.cache.get::<Yields>("treasury-yields", SIX_HOURS, true).await {
        return Ok(hit);
    }
    let year = chrono::Utc::now().year();
    let mut rows = Vec::new();
    let mut err = None;
    for y in [year - 1, year] {
        let url = format!(
            "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/{y}/all?type=daily_treasury_yield_curve&field_tdr_date_value={y}&page&_format=csv"
        );
        match get_text(&state, &url).await {
            Ok(csv) => parse_yields_csv(&csv, &mut rows),
            Err(e) => err = Some(format!("Treasury {y}: {e}")),
        }
    }
    if rows.is_empty() {
        return Err(err.unwrap_or_else(|| "Treasury returned no data".into()));
    }
    rows.sort_by(|a, b| a.date.cmp(&b.date));
    rows.dedup_by(|a, b| a.date == b.date);
    let out = Yields { maturities: MATURITIES.iter().map(|s| s.to_string()).collect(), rows };
    state.cache.put("treasury-yields", &out, true).await;
    Ok(out)
}

// ---------- Calendar ----------

#[derive(Serialize, Deserialize, Clone)]
pub struct CalEvent {
    /// ISO date.
    pub date: String,
    /// Local US Eastern time as printed by the source, if any.
    pub time: Option<String>,
    pub title: String,
    /// fed | release
    pub kind: String,
    pub source: String,
    pub detail: Option<String>,
}

fn strip_tags(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut inside = false;
    for ch in s.chars() {
        match ch {
            '<' => inside = true,
            '>' => {
                inside = false;
                out.push(' ');
            }
            _ if !inside => out.push(ch),
            _ => {}
        }
    }
    let decoded = out.replace("&amp;", "&").replace("&nbsp;", " ").replace("&#039;", "'").replace("&rsquo;", "'");
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn month_num(name: &str) -> Option<u32> {
    let m = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    let n = name.trim().to_lowercase();
    m.iter().position(|p| n.starts_with(p)).map(|i| i as u32 + 1)
}

/// FOMC decision days (the last day of each meeting).
fn parse_fomc(html: &str) -> Vec<CalEvent> {
    let mut out = Vec::new();
    for panel in html.split("panel-heading").skip(1) {
        let Some(year) = panel
            .find(" FOMC Meetings")
            .and_then(|i| panel[..i].rsplit(|c: char| !c.is_ascii_digit()).next())
            .and_then(|y| y.parse::<i32>().ok())
        else {
            continue;
        };
        for block in panel.split("fomc-meeting__month").skip(1) {
            let month_txt = block.split("<strong>").nth(1).and_then(|s| s.split("</strong>").next()).unwrap_or("");
            let date_txt = block
                .split("fomc-meeting__date")
                .nth(1)
                .and_then(|s| s.split('>').nth(1))
                .and_then(|s| s.split('<').next())
                .unwrap_or("")
                .trim();
            // "27-28", "17-18*", "30-1" (with "April/May"); skip notation votes.
            if date_txt.contains("notation") || date_txt.contains("unscheduled") {
                continue;
            }
            let sep = date_txt.ends_with('*');
            let days = date_txt.trim_end_matches('*');
            let Some(last_day) = days.split('-').last().and_then(|d| d.trim().parse::<u32>().ok()) else { continue };
            let months: Vec<&str> = month_txt.split('/').collect();
            let Some(month) = months.last().and_then(|m| month_num(m)) else { continue };
            let Some(date) = NaiveDate::from_ymd_opt(year, month, last_day) else { continue };
            out.push(CalEvent {
                date: date.format("%Y-%m-%d").to_string(),
                time: Some("2:00 PM".into()),
                title: "FOMC rate decision".into(),
                kind: "fed".into(),
                source: "Federal Reserve".into(),
                detail: Some(if sep {
                    format!("Meeting {month_txt} {days}; with Summary of Economic Projections and dot plot")
                } else {
                    format!("Meeting {month_txt} {days}")
                }),
            });
        }
    }
    out
}

/// BEA schedule table: "Year 2026" rows, then date / time / title rows.
fn parse_bea(html: &str) -> Vec<CalEvent> {
    let mut out = Vec::new();
    let mut year: Option<i32> = None;
    for row in html.split("<tr").skip(1) {
        let text = strip_tags(row);
        if let Some(y) = text.strip_prefix("Year ").and_then(|y| y.split_whitespace().next()).and_then(|y| y.parse().ok()) {
            year = Some(y);
        }
        let Some(date_part) = row.split("release-date\">").nth(1).and_then(|s| s.split('<').next()) else { continue };
        let Some(title_part) = row.split("release-title").nth(1).and_then(|s| s.split_once('>')).map(|(_, r)| r) else {
            continue;
        };
        let title = strip_tags(title_part.split("</td>").next().unwrap_or(""));
        let mut it = date_part.split_whitespace();
        let (Some(m), Some(d)) = (it.next().and_then(month_num), it.next().and_then(|d| d.parse::<u32>().ok())) else {
            continue;
        };
        let Some(date) = year.and_then(|y| NaiveDate::from_ymd_opt(y, m, d)) else { continue };
        let time = text.split_whitespace().collect::<Vec<_>>().windows(2).find_map(|w| {
            (w[1] == "AM" || w[1] == "PM").then(|| format!("{} {}", w[0], w[1]))
        });
        out.push(CalEvent {
            date: date.format("%Y-%m-%d").to_string(),
            time,
            title,
            kind: "release".into(),
            source: "BEA".into(),
            detail: None,
        });
    }
    out
}

/// Census indicator calendar: Indicator | Release date | Time | Period.
fn parse_census(html: &str) -> Vec<CalEvent> {
    let mut out = Vec::new();
    for row in html.split("<tr").skip(1) {
        let cells: Vec<String> = row.split("<td").skip(1).map(|c| strip_tags(&format!("<td{c}"))).collect();
        if cells.len() < 3 {
            continue;
        }
        let Ok(date) = NaiveDate::parse_from_str(cells[1].trim(), "%B %d, %Y") else { continue };
        out.push(CalEvent {
            date: date.format("%Y-%m-%d").to_string(),
            time: Some(cells[2].clone()).filter(|t| !t.is_empty()),
            title: cells[0].clone(),
            kind: "release".into(),
            source: "Census".into(),
            detail: cells.get(3).filter(|p| !p.is_empty()).map(|p| format!("Covers {p}")),
        });
    }
    out
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Calendar {
    pub events: Vec<CalEvent>,
    /// Sources that failed, for the panel's footnote.
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn econ_calendar(state: tauri::State<'_, AppState>) -> Result<Calendar, String> {
    if let Some(hit) = state.cache.get::<Calendar>("econ-calendar", DAY, true).await {
        return Ok(hit);
    }
    let sources: [(&str, &str, fn(&str) -> Vec<CalEvent>); 3] = [
        ("Federal Reserve", "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", parse_fomc),
        ("BEA", "https://www.bea.gov/news/schedule", parse_bea),
        ("Census", "https://www.census.gov/economic-indicators/calendar-listview.html", parse_census),
    ];
    let mut events = Vec::new();
    let mut errors = Vec::new();
    for (name, url, parse) in sources {
        match get_text(&state, url).await {
            Ok(html) => {
                let found = parse(&html);
                if found.is_empty() {
                    errors.push(format!("{name}: page format changed"));
                }
                events.extend(found);
            }
            Err(e) => errors.push(format!("{name}: {e}")),
        }
    }
    if events.is_empty() {
        return Err(errors.join("; "));
    }
    events.sort_by(|a, b| a.date.cmp(&b.date).then(a.time.cmp(&b.time)));
    events.dedup_by(|a, b| a.date == b.date && a.title == b.title);
    let out = Calendar { events, errors };
    if out.errors.is_empty() {
        state.cache.put("econ-calendar", &out, true).await;
    }
    Ok(out)
}
