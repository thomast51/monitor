//! Country notes from Wikipedia: the article lead plus the lead of
//! "History of <country>", in one MediaWiki API call.

use crate::AppState;
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Serialize, Deserialize, Clone)]
pub struct Notes {
    pub title: String,
    pub summary: String,
    pub history_title: Option<String>,
    pub history: Option<String>,
    pub thumbnail: Option<String>,
    pub url: String,
}

#[derive(Deserialize)]
struct Resp {
    query: Option<Query>,
}
#[derive(Deserialize)]
struct Query {
    #[serde(default)]
    pages: Vec<Page>,
    #[serde(default)]
    redirects: Vec<Redirect>,
}
#[derive(Deserialize)]
struct Redirect {
    from: String,
    to: String,
}
#[derive(Deserialize)]
struct Page {
    title: String,
    #[serde(default)]
    missing: bool,
    extract: Option<String>,
    thumbnail: Option<Thumb>,
}
#[derive(Deserialize)]
struct Thumb {
    source: String,
}

#[tauri::command]
pub async fn wiki_notes(state: tauri::State<'_, AppState>, title: String) -> Result<Notes, String> {
    let key = format!("wiki-{title}");
    if let Some(hit) = state.cache.get::<Notes>(&key, Duration::from_secs(7 * 86400), true).await {
        return Ok(hit);
    }
    let history_req = format!("History of {title}");
    let url = format!(
        "https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2\
         &prop=extracts|pageimages&exintro=1&explaintext=1&redirects=1&exlimit=2\
         &piprop=thumbnail&pithumbsize=480&titles={}",
        urlencoding::encode(&format!("{title}|{history_req}"))
    );
    let resp: Resp = state
        .http
        .get(&url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    let q = resp.query.ok_or("Wikipedia returned no pages")?;
    // Follow redirects so we can tell which page answers which request.
    let resolve = |t: &str| -> String {
        q.redirects
            .iter()
            .find(|r| r.from == t)
            .map(|r| r.to.clone())
            .unwrap_or_else(|| t.to_string())
    };
    let main_title = resolve(&title);
    let hist_title = resolve(&history_req);
    let main = q
        .pages
        .iter()
        .find(|p| p.title == main_title && !p.missing)
        .ok_or_else(|| format!("No Wikipedia article for {title}"))?;
    let hist = q.pages.iter().find(|p| p.title == hist_title && !p.missing && p.title != main.title);

    let notes = Notes {
        title: main.title.clone(),
        summary: main.extract.clone().unwrap_or_default(),
        history_title: hist.map(|h| h.title.clone()),
        history: hist.and_then(|h| h.extract.clone()),
        thumbnail: main.thumbnail.as_ref().map(|t| t.source.clone()),
        url: format!(
            "https://en.wikipedia.org/wiki/{}",
            urlencoding::encode(&main.title.replace(' ', "_"))
        ),
    };
    state.cache.put(&key, &notes, true).await;
    Ok(notes)
}
