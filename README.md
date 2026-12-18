# Monitor: The Atlas Desk

Personal world and markets dashboard: a Tauri 2 app with a Rust core and a React UI. See `SPEC.md` for the plan.

## Run

```
npm install          # first time only
npm run tauri dev    # dev mode, with hot reload
npm run tauri build  # standalone .exe / installer in src-tauri/target/release/bundle
```

## Use

- **Ctrl+K** (or `/`): command bar. Examples:
  - `GDP FRA DEU ITA 2000-`
  - `MAP BIRTH`
  - `NEWS JPN`
  - `HIST EGY`
  - `SEL G7`
  - `INFL BRICS BAR`
  - `LAYOUT WIRE`
  - `POP`
  - `NVDA`, `$MAR` (`$` forces a ticker when it collides with a country code), `GOLD`, `WTI`, `BRENT`
  - `FAV TSM`, `UNFAV TSM`, `LAYOUT MARKETS`
- **Globe**
  - Click a country to select it; Ctrl+click adds or removes countries.
  - Hold Alt and drag to lasso several countries (add Shift to add them to the current selection).
  - Click the ocean to clear the selection.
- **⇱** in a panel's tab bar pops the panel out into its own window. Close that window to dock the panel back.
- Layout presets are in the top bar: Desk, Markets, Wire, Analysis.
- **Markets**
  - Watchlist: click a row to load it in the chart and quote panels, double-click to focus the chart. Add tickers with the search box at the top. It resets on every launch.
  - Chart: range buttons, candles or line, indicators (MA, EMA, BOLL on the price; VOL, MACD, RSI below). Drawing tools are in the left rail; ⊙ snaps points to prices and ⌫ clears this symbol's drawings. Drawings are kept per ticker while the app runs.

## Data

- **World Bank** (statistics): downloaded one dataset at a time and cached on disk for 24 hours in `%LOCALAPPDATA%\app.monitor.atlasdesk\data`. The first load of a metric can be slow, because the API is slow and blocks bursts of requests.
- **Wikipedia** (country notes).
- **Markets**: Yahoo Finance public endpoints (unofficial, no key, about 15 minutes delayed): prices, candles, fundamentals, search and company news.
- **News**: RSS feeds from 16 outlets, plus GDELT for country-filtered news. GDELT allows at most one request every 5 seconds; when it refuses, the feed falls back to RSS only.

## Layout

```
src-tauri/src/   Rust: worldbank.rs, wiki.rs, news.rs, cache.rs, lib.rs
src/panels/      Globe, Country, Compare, Ranking, News
src/command/     command bar parser and actions
src/workspace/   dockview layout, pop-out windows
src/state/       shared selection store, synced across windows
src/styles/      the Atlas Desk theme
```
