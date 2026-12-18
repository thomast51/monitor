mod cache;
mod flows;
mod macro_data;
mod snapshot;
mod detail;
mod regions;
mod markets;
mod news;
mod wiki;
mod worldbank;

use std::time::{Duration, Instant};
use tauri::Manager;
use tokio::sync::Mutex;

/// Shared state for every Tauri command.
pub struct AppState {
    pub http: reqwest::Client,
    pub cache: cache::Cache,
    pub gdelt_last: Mutex<Option<Instant>>,
    /// Serialises World Bank requests (its firewall blocks bursts).
    pub wb_gate: Mutex<Option<Instant>>,
    /// Yahoo Finance session token for quoteSummary.
    pub yahoo_crumb: Mutex<Option<String>>,
    /// Spaces UN Comtrade requests (about one per second allowed).
    pub comtrade_gate: Mutex<Option<Instant>>,
    /// One regional dataset download at a time (OECD, DOSE).
    pub regions_gate: Mutex<()>,
    /// One region-shape download at a time.
    pub shapes_gate: Mutex<()>,
}

/// Prints frontend errors in the terminal running `tauri dev`.
#[tauri::command]
fn log_frontend(window: tauri::Window, level: String, message: String) {
    eprintln!("[ui:{}:{}] {}", window.label(), level, message);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let http = reqwest::Client::builder()
                // Generic client name, as Wikimedia's API policy asks for one.
                .user_agent("MonitorDesktop/0.1 (personal dashboard)")
                .timeout(Duration::from_secs(60))
                .gzip(true)
                // Yahoo's fundamentals endpoint needs a session cookie.
                .cookie_store(true)
                .build()?;
            let cache_dir = app.path().app_cache_dir().ok().map(|d| d.join("data"));
            app.manage(AppState {
                http,
                cache: cache::Cache::new(cache_dir),
                gdelt_last: Mutex::new(None),
                wb_gate: Mutex::new(None),
                yahoo_crumb: Mutex::new(None),
                comtrade_gate: Mutex::new(None),
                regions_gate: Mutex::new(()),
                shapes_gate: Mutex::new(()),
            });
            Ok(())
        })
        // Closing the main window quits the app, including pop-out windows.
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                window.app_handle().exit(0);
            }
        })
        .invoke_handler(tauri::generate_handler![
            log_frontend,
            worldbank::wb_indicator,
            wiki::wiki_notes,
            news::news_feed,
            markets::market_chart,
            markets::market_quotes,
            markets::market_search,
            markets::market_profile,
            flows::flow_geo,
            flows::trade_flows,
            flows::commodity_exporters,
            flows::country_products,
            snapshot::snapshot,
            detail::globe_detail,
            regions::regional_data,
            regions::region_shapes,
            markets::market_perf,
            macro_data::treasury_yields,
            macro_data::econ_calendar,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Monitor");
}
