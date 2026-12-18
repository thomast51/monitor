//! Market data from Yahoo Finance's public web endpoints (unofficial, no key,
//! roughly 15-minute delayed for most US listings).
//!
//! - chart:        /v8/finance/chart      candles + quote metadata
//! - search:       /v1/finance/search     symbol lookup + related news
//! - quoteSummary: /v10/finance/quoteSummary  fundamentals; needs a session
//!                 cookie and a "crumb" token, fetched once and reused.

use crate::AppState;
use futures::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

/// Yahoo rejects obviously non-browser clients on some endpoints.
const BROWSER_UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

#[derive(Serialize, Deserialize, Clone)]
pub struct Candle {
    /// Unix milliseconds.
    pub t: i64,
    pub o: f64,
    pub h: f64,
    pub l: f64,
    pub c: f64,
    pub v: f64,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct QuoteMeta {
    pub symbol: String,
    pub name: String,
    pub currency: String,
    pub exchange: String,
    pub instrument: String,
    pub price: Option<f64>,
    pub previous_close: Option<f64>,
    pub day_high: Option<f64>,
    pub day_low: Option<f64>,
    pub volume: Option<f64>,
    pub high_52w: Option<f64>,
    pub low_52w: Option<f64>,
    /// Unix milliseconds of the last trade.
    pub time: i64,
    pub timezone: String,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ChartData {
    pub meta: QuoteMeta,
    pub candles: Vec<Candle>,
}

fn f(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(|x| x.as_f64())
}
fn s(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or_default().to_string()
}

async fn get_json(state: &AppState, url: &str, timeout_s: u64) -> Result<Value, String> {
    let resp = state
        .http
        .get(url)
        .header("User-Agent", BROWSER_UA)
        .timeout(Duration::from_secs(timeout_s))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|_| format!("Yahoo returned HTTP {status} (not JSON)"))
}

/// `intraday_range`: for a 1-day range, "chartPreviousClose" is yesterday's
/// close; for longer ranges it is the close before the window, which must
/// not be used for the day's change.
fn parse_chart(v: &Value, intraday_range: bool) -> Result<ChartData, String> {
    let chart = v.get("chart").ok_or("bad chart response")?;
    if let Some(err) = chart.get("error").filter(|e| !e.is_null()) {
        return Err(err.get("description").and_then(|d| d.as_str()).unwrap_or("chart error").to_string());
    }
    let r = chart
        .get("result")
        .and_then(|r| r.get(0))
        .ok_or("no chart result (unknown symbol?)")?;
    let m = r.get("meta").cloned().unwrap_or(Value::Null);
    let name = {
        let long = s(&m, "longName");
        if long.is_empty() { s(&m, "shortName") } else { long }
    };
    let meta = QuoteMeta {
        symbol: s(&m, "symbol"),
        name,
        currency: s(&m, "currency"),
        exchange: s(&m, "fullExchangeName"),
        instrument: s(&m, "instrumentType"),
        price: f(&m, "regularMarketPrice"),
        previous_close: f(&m, "previousClose")
            .or_else(|| if intraday_range { f(&m, "chartPreviousClose") } else { None }),
        day_high: f(&m, "regularMarketDayHigh"),
        day_low: f(&m, "regularMarketDayLow"),
        volume: f(&m, "regularMarketVolume"),
        high_52w: f(&m, "fiftyTwoWeekHigh"),
        low_52w: f(&m, "fiftyTwoWeekLow"),
        time: m.get("regularMarketTime").and_then(|t| t.as_i64()).unwrap_or(0) * 1000,
        timezone: s(&m, "exchangeTimezoneName"),
    };

    let ts = r.get("timestamp").and_then(|t| t.as_array()).cloned().unwrap_or_default();
    let q = r.pointer("/indicators/quote/0").cloned().unwrap_or(Value::Null);
    let col = |k: &str| q.get(k).and_then(|x| x.as_array()).cloned().unwrap_or_default();
    let (o, h, l, c, vol) = (col("open"), col("high"), col("low"), col("close"), col("volume"));
    let mut candles = Vec::with_capacity(ts.len());
    for (i, t) in ts.iter().enumerate() {
        let get = |a: &Vec<Value>| a.get(i).and_then(|x| x.as_f64());
        // Yahoo leaves gaps as nulls; skip incomplete bars.
        let (Some(t), Some(o), Some(h), Some(l), Some(c)) = (t.as_i64(), get(&o), get(&h), get(&l), get(&c)) else {
            continue;
        };
        candles.push(Candle { t: t * 1000, o, h, l, c, v: get(&vol).unwrap_or(0.0) });
    }
    Ok(ChartData { meta, candles })
}

async fn chart(state: &AppState, symbol: &str, range: &str, interval: &str) -> Result<ChartData, String> {
    let key = format!("chart-{symbol}-{range}-{interval}");
    // Intraday data refreshes often; daily and slower can be cached longer.
    let ttl = if interval.ends_with('m') { 60 } else if interval == "1h" { 300 } else { 900 };
    if let Some(hit) = state.cache.get::<ChartData>(&key, Duration::from_secs(ttl), false).await {
        return Ok(hit);
    }
    let url = format!(
        "https://query1.finance.yahoo.com/v8/finance/chart/{}?range={}&interval={}&includePrePost=false",
        urlencoding::encode(symbol),
        urlencoding::encode(range),
        urlencoding::encode(interval)
    );
    let data = parse_chart(&get_json(state, &url, 20).await?, range == "1d")?;
    state.cache.put(&key, &data, false).await;
    Ok(data)
}

#[tauri::command]
pub async fn market_chart(
    state: tauri::State<'_, AppState>,
    symbol: String,
    range: String,
    interval: String,
) -> Result<ChartData, String> {
    chart(&state, &symbol, &range, &interval).await
}

#[derive(Serialize)]
pub struct WatchQuote {
    pub symbol: String,
    pub meta: Option<QuoteMeta>,
    /// Intraday closes for a sparkline.
    pub spark: Vec<f64>,
    pub error: Option<String>,
}

/// Quotes for the watchlist: one intraday chart per symbol, four at a time.
#[tauri::command]
pub async fn market_quotes(
    state: tauri::State<'_, AppState>,
    symbols: Vec<String>,
) -> Result<Vec<WatchQuote>, String> {
    let st: &AppState = &state;
    let out = stream::iter(symbols)
        .map(|sym| async move {
            match chart(st, &sym, "1d", "5m").await {
                Ok(d) => WatchQuote {
                    symbol: sym,
                    spark: d.candles.iter().map(|c| c.c).collect(),
                    meta: Some(d.meta),
                    error: None,
                },
                Err(e) => WatchQuote { symbol: sym, meta: None, spark: vec![], error: Some(e) },
            }
        })
        .buffered(4)
        .collect::<Vec<_>>()
        .await;
    Ok(out)
}

#[derive(Serialize, Deserialize, Clone)]
pub struct SearchHit {
    pub symbol: String,
    pub name: String,
    pub kind: String,
    pub exchange: String,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct MarketNews {
    pub title: String,
    pub url: String,
    pub publisher: String,
    /// Unix milliseconds.
    pub published: i64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct SearchResult {
    pub quotes: Vec<SearchHit>,
    pub news: Vec<MarketNews>,
}

#[tauri::command]
pub async fn market_search(
    state: tauri::State<'_, AppState>,
    query: String,
    news_count: Option<u32>,
) -> Result<SearchResult, String> {
    let n = news_count.unwrap_or(0).min(25);
    let key = format!("search-{query}-{n}");
    if let Some(hit) = state.cache.get::<SearchResult>(&key, Duration::from_secs(300), false).await {
        return Ok(hit);
    }
    let url = format!(
        "https://query1.finance.yahoo.com/v1/finance/search?q={}&quotesCount=10&newsCount={n}&enableFuzzyQuery=false",
        urlencoding::encode(&query)
    );
    let v = get_json(&state, &url, 15).await?;
    let quotes = v
        .get("quotes")
        .and_then(|q| q.as_array())
        .map(|arr| {
            arr.iter()
                .filter(|q| q.get("symbol").is_some())
                .map(|q| SearchHit {
                    symbol: s(q, "symbol"),
                    name: {
                        let l = s(q, "longname");
                        if l.is_empty() { s(q, "shortname") } else { l }
                    },
                    kind: s(q, "typeDisp"),
                    exchange: s(q, "exchDisp"),
                })
                .collect()
        })
        .unwrap_or_default();
    let news = v
        .get("news")
        .and_then(|q| q.as_array())
        .map(|arr| {
            arr.iter()
                .map(|n| MarketNews {
                    title: s(n, "title"),
                    url: s(n, "link"),
                    publisher: s(n, "publisher"),
                    published: n.get("providerPublishTime").and_then(|t| t.as_i64()).unwrap_or(0) * 1000,
                })
                .filter(|n| !n.title.is_empty() && !n.url.is_empty())
                .collect()
        })
        .unwrap_or_default();
    let out = SearchResult { quotes, news };
    state.cache.put(&key, &out, false).await;
    Ok(out)
}

/// Gets (and caches) the cookie + crumb pair quoteSummary requires.
async fn crumb(state: &AppState, force: bool) -> Result<String, String> {
    let mut guard = state.yahoo_crumb.lock().await;
    if !force {
        if let Some(c) = guard.as_ref() {
            return Ok(c.clone());
        }
    }
    // Any response from fc.yahoo.com sets the session cookie (it answers 404).
    let _ = state.http.get("https://fc.yahoo.com/").header("User-Agent", BROWSER_UA).send().await;
    let c = state
        .http
        .get("https://query2.finance.yahoo.com/v1/test/getcrumb")
        .header("User-Agent", BROWSER_UA)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    if c.is_empty() || c.len() > 40 || c.contains('<') || c.contains('{') {
        return Err("Yahoo did not issue a session token".into());
    }
    *guard = Some(c.clone());
    Ok(c)
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Profile {
    pub symbol: String,
    pub name: String,
    pub kind: String,
    pub sector: String,
    pub industry: String,
    pub country: String,
    pub city: String,
    pub website: String,
    pub employees: Option<f64>,
    pub summary: String,
    pub market_cap: Option<f64>,
    pub trailing_pe: Option<f64>,
    pub forward_pe: Option<f64>,
    pub eps: Option<f64>,
    pub dividend_yield: Option<f64>,
    pub beta: Option<f64>,
    pub avg_volume: Option<f64>,
    pub profit_margin: Option<f64>,
    pub revenue_growth: Option<f64>,
    pub revenue: Option<f64>,
    pub target_mean: Option<f64>,
    pub recommendation: String,
    pub analysts: Option<f64>,
    /// Next earnings date(s), Unix milliseconds.
    pub earnings: Vec<i64>,
    pub ex_dividend: Option<i64>,
    /// ETFs and funds.
    pub expense_ratio: Option<f64>,
    pub total_assets: Option<f64>,
}

/// Yahoo wraps numbers as {"raw": 1.2, "fmt": "1.2"}.
fn raw(v: &Value, path: &str) -> Option<f64> {
    v.pointer(path).and_then(|x| x.get("raw").and_then(|r| r.as_f64()).or_else(|| x.as_f64()))
}
fn text(v: &Value, path: &str) -> String {
    v.pointer(path).and_then(|x| x.as_str()).unwrap_or_default().to_string()
}

#[tauri::command]
pub async fn market_profile(state: tauri::State<'_, AppState>, symbol: String) -> Result<Profile, String> {
    let key = format!("profile-{symbol}");
    if let Some(hit) = state.cache.get::<Profile>(&key, Duration::from_secs(6 * 3600), false).await {
        return Ok(hit);
    }
    let modules = "assetProfile,summaryProfile,summaryDetail,defaultKeyStatistics,financialData,calendarEvents,price,fundProfile";
    let mut last_err = String::new();
    for attempt in 0..2 {
        let c = crumb(&state, attempt > 0).await?;
        let url = format!(
            "https://query2.finance.yahoo.com/v10/finance/quoteSummary/{}?modules={modules}&crumb={}",
            urlencoding::encode(&symbol),
            urlencoding::encode(&c)
        );
        let v = match get_json(&state, &url, 20).await {
            Ok(v) => v,
            Err(e) => {
                last_err = e;
                continue;
            }
        };
        let Some(r) = v.pointer("/quoteSummary/result/0") else {
            last_err = v
                .pointer("/quoteSummary/error/description")
                .or_else(|| v.pointer("/finance/error/description"))
                .and_then(|d| d.as_str())
                .unwrap_or("no profile")
                .to_string();
            // An expired crumb shows up as an auth error: retry once with a new one.
            continue;
        };
        let ap = if r.get("assetProfile").is_some() { "/assetProfile" } else { "/summaryProfile" };
        let p = Profile {
            symbol: symbol.clone(),
            name: {
                let l = text(r, "/price/longName");
                if l.is_empty() { text(r, "/price/shortName") } else { l }
            },
            kind: text(r, "/price/quoteType"),
            sector: text(r, &format!("{ap}/sector")),
            industry: text(r, &format!("{ap}/industry")),
            country: text(r, &format!("{ap}/country")),
            city: text(r, &format!("{ap}/city")),
            website: text(r, &format!("{ap}/website")),
            employees: raw(r, &format!("{ap}/fullTimeEmployees")),
            summary: {
                let a = text(r, &format!("{ap}/longBusinessSummary"));
                if a.is_empty() { text(r, "/summaryProfile/longBusinessSummary") } else { a }
            },
            market_cap: raw(r, "/price/marketCap").or_else(|| raw(r, "/summaryDetail/marketCap")),
            trailing_pe: raw(r, "/summaryDetail/trailingPE"),
            forward_pe: raw(r, "/summaryDetail/forwardPE").or_else(|| raw(r, "/defaultKeyStatistics/forwardPE")),
            eps: raw(r, "/defaultKeyStatistics/trailingEps"),
            dividend_yield: raw(r, "/summaryDetail/dividendYield").or_else(|| raw(r, "/summaryDetail/yield")),
            beta: raw(r, "/summaryDetail/beta").or_else(|| raw(r, "/defaultKeyStatistics/beta3Year")),
            avg_volume: raw(r, "/summaryDetail/averageVolume"),
            profit_margin: raw(r, "/financialData/profitMargins"),
            revenue_growth: raw(r, "/financialData/revenueGrowth"),
            revenue: raw(r, "/financialData/totalRevenue"),
            target_mean: raw(r, "/financialData/targetMeanPrice"),
            recommendation: text(r, "/financialData/recommendationKey"),
            analysts: raw(r, "/financialData/numberOfAnalystOpinions"),
            earnings: r
                .pointer("/calendarEvents/earnings/earningsDate")
                .and_then(|a| a.as_array())
                .map(|a| a.iter().filter_map(|d| d.get("raw").and_then(|x| x.as_i64())).map(|t| t * 1000).collect())
                .unwrap_or_default(),
            ex_dividend: r
                .pointer("/calendarEvents/exDividendDate/raw")
                .and_then(|x| x.as_i64())
                .map(|t| t * 1000),
            expense_ratio: raw(r, "/fundProfile/feesExpensesInvestment/annualReportExpenseRatio")
                .or_else(|| raw(r, "/defaultKeyStatistics/annualReportExpenseRatio")),
            total_assets: raw(r, "/summaryDetail/totalAssets").or_else(|| raw(r, "/defaultKeyStatistics/totalAssets")),
        };
        state.cache.put(&key, &p, false).await;
        return Ok(p);
    }
    Err(last_err)
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Perf {
    pub symbol: String,
    pub price: Option<f64>,
    /// Percentage change by period key (1D, 5D, 1M, YTD, 1Y).
    pub changes: std::collections::HashMap<String, f64>,
    pub error: Option<String>,
}

/// Close on or before `t_ms`, from daily candles (oldest first).
fn close_at(candles: &[Candle], t_ms: i64) -> Option<f64> {
    candles.iter().rev().find(|c| c.t <= t_ms).map(|c| c.c)
}

fn perf_of(symbol: String, d: &ChartData) -> Perf {
    let mut changes = std::collections::HashMap::new();
    let c = &d.candles;
    let last = d.meta.price.or_else(|| c.last().map(|k| k.c));
    if let (Some(last), true) = (last, c.len() >= 2) {
        let pct = |base: Option<f64>| base.filter(|b| *b != 0.0).map(|b| (last / b - 1.0) * 100.0);
        let n = c.len();
        let now = c[n - 1].t;
        let day = 24 * 3600 * 1000;
        let year_start = {
            use chrono::{Datelike, TimeZone};
            let dt = chrono::Utc.timestamp_millis_opt(now).single().unwrap_or_else(chrono::Utc::now);
            chrono::Utc
                .with_ymd_and_hms(dt.year(), 1, 1, 0, 0, 0)
                .single()
                .map(|t| t.timestamp_millis())
                .unwrap_or(now)
        };
        let entries = [
            ("1D", pct(Some(c[n - 2].c))),
            ("5D", pct(c.get(n.saturating_sub(6)).map(|k| k.c))),
            ("1M", pct(close_at(c, now - 30 * day))),
            ("YTD", pct(close_at(c, year_start - 1))),
            ("1Y", pct(c.first().map(|k| k.c))),
        ];
        for (k, v) in entries {
            if let Some(v) = v.filter(|v| v.is_finite()) {
                changes.insert(k.to_string(), v);
            }
        }
    }
    Perf { symbol, price: last, changes, error: None }
}

/// Performance over several periods for many symbols (country funds,
/// currencies), from one year of daily closes each, six at a time.
#[tauri::command]
pub async fn market_perf(state: tauri::State<'_, AppState>, symbols: Vec<String>) -> Result<Vec<Perf>, String> {
    let st: &AppState = &state;
    let out = stream::iter(symbols)
        .map(|sym| async move {
            match chart(st, &sym, "1y", "1d").await {
                Ok(d) => perf_of(sym, &d),
                Err(e) => Perf { symbol: sym, price: None, changes: Default::default(), error: Some(e) },
            }
        })
        .buffered(6)
        .collect::<Vec<_>>()
        .await;
    Ok(out)
}
