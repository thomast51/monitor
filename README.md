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
- **Globe**
  - Click a country to select it; Ctrl+click adds or removes countries.
  - Hold Alt and drag to lasso several countries (add Shift to add them to the current selection).
  - Click the ocean to clear the selection.
- **⇱** in a panel's tab bar pops the panel out into its own window. Close that window to dock the panel back.
- Layout presets are in the top bar: Desk, Wire, Analysis.

## Data

- **World Bank** (statistics): downloaded one dataset at a time and cached on disk for 24 hours in `%LOCALAPPDATA%\app.monitor.atlasdesk\data`. The first load of a metric can be slow, because the API is slow and blocks bursts of requests.
- **Wikipedia** (country notes).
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
