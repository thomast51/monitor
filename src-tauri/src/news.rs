//! News aggregation: RSS feeds from major outlets plus GDELT for
//! country-filtered coverage. Items are tagged world/finance by feed.

use crate::AppState;
use chrono::{NaiveDateTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::time::{Duration, Instant};

struct Feed {
    source: &'static str,
    category: &'static str,
    url: &'static str,
}

const FEEDS: &[Feed] = &[
    Feed { source: "BBC", category: "world", url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
    Feed { source: "BBC", category: "finance", url: "https://feeds.bbci.co.uk/news/business/rss.xml" },
    Feed { source: "Al Jazeera", category: "world", url: "https://www.aljazeera.com/xml/rss/all.xml" },
    Feed { source: "NPR", category: "world", url: "https://feeds.npr.org/1004/rss.xml" },
    Feed { source: "Guardian", category: "world", url: "https://www.theguardian.com/world/rss" },
    Feed { source: "Guardian", category: "finance", url: "https://www.theguardian.com/business/rss" },
    Feed { source: "DW", category: "world", url: "https://rss.dw.com/rdf/rss-en-all" },
    Feed { source: "France 24", category: "world", url: "https://www.france24.com/en/rss" },
    Feed { source: "UN News", category: "world", url: "https://news.un.org/feed/subscribe/en/news/all/rss.xml" },
    Feed { source: "FT", category: "world", url: "https://www.ft.com/world?format=rss" },
    Feed { source: "WSJ", category: "world", url: "https://feeds.a.dj.com/rss/RSSWorldNews.xml" },
    Feed { source: "Economist", category: "world", url: "https://www.economist.com/international/rss.xml" },
    Feed { source: "Economist", category: "finance", url: "https://www.economist.com/finance-and-economics/rss.xml" },
    Feed { source: "CNBC", category: "finance", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114" },
    Feed { source: "CNBC", category: "finance", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664" },
    Feed { source: "MarketWatch", category: "finance", url: "https://feeds.content.dowjones.io/public/rss/mw_topstories" },
];

const RSS_TTL: Duration = Duration::from_secs(5 * 60);
const GDELT_TTL: Duration = Duration::from_secs(10 * 60);
/// GDELT asks for at most one request every 5 seconds.
const GDELT_SPACING: Duration = Duration::from_millis(5500);

#[derive(Serialize, Deserialize, Clone)]
pub struct NewsItem {
    pub id: String,
    pub title: String,
    pub url: String,
    pub source: String,
    pub category: String,
    /// Unix milliseconds (0 when unknown).
    pub published: i64,
    pub summary: String,
}

#[derive(Serialize)]
pub struct NewsFeed {
    pub items: Vec<NewsItem>,
    pub feeds_ok: usize,
    pub feeds_failed: Vec<String>,
    /// None when GDELT was not queried; otherwise "ok" or an error message.
    pub gdelt: Option<String>,
}

fn strip_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for c in s.chars() {
        match c {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(c),
            _ => {}
        }
    }
    let out = out
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">");
    let collapsed = out.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.chars().count() > 300 {
        collapsed.chars().take(297).collect::<String>() + "…"
    } else {
        collapsed
    }
}

async fn fetch_feed(state: &AppState, feed: &Feed) -> Result<Vec<NewsItem>, String> {
    let bytes = state
        .http
        .get(feed.url)
        .timeout(Duration::from_secs(12))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .bytes()
        .await
        .map_err(|e| e.to_string())?;
    let parsed = feed_rs::parser::parse(&bytes[..]).map_err(|e| e.to_string())?;
    Ok(parsed
        .entries
        .into_iter()
        .filter_map(|e| {
            let title = e.title.map(|t| strip_html(&t.content))?;
            let url = e.links.first().map(|l| l.href.clone())?;
            let published = e.published.or(e.updated).map(|d| d.timestamp_millis()).unwrap_or(0);
            let summary = e.summary.map(|s| strip_html(&s.content)).unwrap_or_default();
            Some(NewsItem {
                id: url.clone(),
                title,
                url,
                source: feed.source.to_string(),
                category: feed.category.to_string(),
                published,
                summary,
            })
        })
        .collect())
}

async fn all_rss(state: &AppState) -> (Vec<NewsItem>, usize, Vec<String>) {
    #[derive(Serialize, Deserialize)]
    struct Cached {
        items: Vec<NewsItem>,
        ok: usize,
        failed: Vec<String>,
    }
    if let Some(c) = state.cache.get::<Cached>("rss-all", RSS_TTL, false).await {
        return (c.items, c.ok, c.failed);
    }
    let results = futures::future::join_all(FEEDS.iter().map(|f| fetch_feed(state, f))).await;
    let mut items = Vec::new();
    let mut ok = 0;
    let mut failed = Vec::new();
    for (feed, r) in FEEDS.iter().zip(results) {
        match r {
            Ok(mut v) => {
                ok += 1;
                items.append(&mut v);
            }
            Err(_) => failed.push(format!("{} ({})", feed.source, feed.category)),
        }
    }
    let c = Cached { items, ok, failed };
    state.cache.put("rss-all", &c, false).await;
    (c.items, c.ok, c.failed)
}

#[derive(Deserialize)]
struct GdeltResp {
    #[serde(default)]
    articles: Vec<GdeltArticle>,
}
#[derive(Deserialize)]
struct GdeltArticle {
    url: String,
    title: String,
    #[serde(default)]
    seendate: String,
    #[serde(default)]
    domain: String,
}

async fn gdelt(state: &AppState, terms: &[String]) -> Result<Vec<NewsItem>, String> {
    let usable: Vec<String> = terms
        .iter()
        .filter(|t| t.chars().count() >= 3)
        .take(12)
        .map(|t| if t.contains(' ') { format!("\"{t}\"") } else { t.clone() })
        .collect();
    if usable.is_empty() {
        return Ok(vec![]);
    }
    let q = if usable.len() == 1 {
        usable[0].clone()
    } else {
        format!("({})", usable.join(" OR "))
    };
    let key = format!("gdelt-{q}");
    if let Some(hit) = state.cache.get::<Vec<NewsItem>>(&key, GDELT_TTL, false).await {
        return Ok(hit);
    }
    // Respect GDELT's rate limit across all callers.
    {
        let mut last = state.gdelt_last.lock().await;
        if let Some(t) = *last {
            let since = t.elapsed();
            if since < GDELT_SPACING {
                tokio::time::sleep(GDELT_SPACING - since).await;
            }
        }
        *last = Some(Instant::now());
    }
    let url = format!(
        "https://api.gdeltproject.org/api/v2/doc/doc?query={}&mode=artlist&format=json&maxrecords=75&sort=datedesc&timespan=3d",
        urlencoding::encode(&format!("{q} sourcelang:english"))
    );
    let text = state
        .http
        .get(&url)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    let resp: GdeltResp = serde_json::from_str(&text).map_err(|_| {
        let first = text.lines().next().unwrap_or("").chars().take(120).collect::<String>();
        format!("GDELT unavailable: {first}")
    })?;
    let items: Vec<NewsItem> = resp
        .articles
        .into_iter()
        .map(|a| {
            let published = NaiveDateTime::parse_from_str(&a.seendate, "%Y%m%dT%H%M%SZ")
                .map(|d| Utc.from_utc_datetime(&d).timestamp_millis())
                .unwrap_or(0);
            NewsItem {
                id: a.url.clone(),
                title: a.title,
                url: a.url,
                source: a.domain,
                category: "world".into(),
                published,
                summary: String::new(),
            }
        })
        .collect();
    state.cache.put(&key, &items, false).await;
    Ok(items)
}

/// True if `term` occurs in `hay` as a whole word (both already lowercase).
fn contains_word(hay: &str, term: &str) -> bool {
    let mut start = 0;
    while let Some(pos) = hay[start..].find(term) {
        let i = start + pos;
        let j = i + term.len();
        let before_ok = hay[..i].chars().next_back().map_or(true, |c| !c.is_alphanumeric());
        let after_ok = hay[j..].chars().next().map_or(true, |c| !c.is_alphanumeric());
        if before_ok && after_ok {
            return true;
        }
        start = i + hay[i..].chars().next().map_or(1, |c| c.len_utf8());
    }
    false
}

/// `terms`: names/demonyms of the selected countries (empty = no filter).
/// `category`: "world", "finance", or None for everything.
#[tauri::command]
pub async fn news_feed(
    state: tauri::State<'_, AppState>,
    terms: Vec<String>,
    category: Option<String>,
) -> Result<NewsFeed, String> {
    let st: &AppState = &state;
    let lower_terms: Vec<String> = terms.iter().map(|t| t.to_lowercase()).collect();

    let (rss, feeds_ok, feeds_failed) = all_rss(st).await;
    let mut items: Vec<NewsItem> = if lower_terms.is_empty() {
        rss
    } else {
        rss.into_iter()
            .filter(|it| {
                let hay = format!("{} {}", it.title, it.summary).to_lowercase();
                lower_terms.iter().any(|t| contains_word(&hay, t))
            })
            .collect()
    };

    let mut gdelt_status = None;
    if !terms.is_empty() && category.as_deref() != Some("finance") {
        match gdelt(st, &terms).await {
            Ok(mut g) => {
                items.append(&mut g);
                gdelt_status = Some("ok".to_string());
            }
            Err(e) => gdelt_status = Some(e),
        }
    }

    if let Some(cat) = &category {
        items.retain(|it| &it.category == cat);
    }

    // De-duplicate by URL and by normalised title (wire stories repeat).
    let mut seen_url = HashSet::new();
    let mut seen_title = HashSet::new();
    items.retain(|it| {
        let t: String = it.title.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect();
        seen_url.insert(it.url.clone()) && seen_title.insert(t)
    });
    items.sort_by(|a, b| b.published.cmp(&a.published));
    items.truncate(300);

    Ok(NewsFeed { items, feeds_ok, feeds_failed, gdelt: gdelt_status })
}
