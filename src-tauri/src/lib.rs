mod cache;
mod comtrade_key;
mod flows;
mod macro_data;
mod snapshot;
mod detail;
mod export;
mod events;
mod standing;
mod conflict;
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
    /// Trade requests from the UI in progress (the prefetch waits for them).
    pub comtrade_user: std::sync::atomic::AtomicUsize,
    /// Set when the free quota is used up: no Comtrade calls until then.
    pub comtrade_blocked: std::sync::Mutex<Option<Instant>>,
    /// The user's UN Comtrade API key (Help → Settings), if any.
    pub comtrade_key: std::sync::Mutex<Option<String>>,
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
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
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
                comtrade_user: Default::default(),
                comtrade_blocked: std::sync::Mutex::new(None),
                comtrade_key: std::sync::Mutex::new(comtrade_key::load(&comtrade_key::key_path(app.handle()))),
                regions_gate: Mutex::new(()),
                shapes_gate: Mutex::new(()),
            });
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let state = handle.state::<AppState>();
                flows::prefetch_trade(&state).await;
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
            flows::route_products,
            flows::product_trade,
            flows::product_history,
            flows::country_exports4,
            flows::country_dependencies,
            snapshot::snapshot,
            export::save_csv,
            events::country_events,
            standing::country_memberships,
            standing::sanctions_counts,
            conflict::conflict_events,
            export::save_dashboard,
            export::print_window,
            comtrade_key::comtrade_key_status,
            comtrade_key::set_comtrade_key,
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
