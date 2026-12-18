# Monitor — World & Markets Dashboard

Personal desktop dashboard for watching the world: a 3D globe of country data and global flows, news, and US markets, in a workspace you can rearrange like a trading platform. It has an editorial visual identity.

Single user. Free data only. Claude writes the code; Thomas steers.

---

## 1. Decisions

| Topic | Decision |
|---|---|
| Users | Just me. No accounts, no server. |
| Platform | Desktop app on **Tauri 2**: the core (data services, cache, windows) is written in Rust; the UI is React + TypeScript rendered in WebView2. Supports multiple windows and multiple monitors. |
| Mobile | No. Designed for large screens. |
| Data budget | €0. Free sources only, including unofficial ones; good enough beats perfect. |
| Globe style | Stylised vector globe, no satellite imagery. |
| Geography | Countries only, to start. |
| Flows | All flow types, animated. Built in phases. |
| Area selection | Lasso or multi-select countries to **compare** them on a chart and **filter** news to them. |
| Time slider | No. History is shown in per-country charts instead. |
| Markets | US stocks, ETFs and commodities. 15-minute delay is fine. |
| Drawing tools | On price charts **and** on statistics charts. |
| Related info | Fundamentals, earnings, company news, country exposure on the globe. |
| Portfolio | No. A favourites watchlist only. |
| News | Shown as a list (not pinned on the globe). Filterable by selected countries. |
| AI summaries / alerts | No. |
| History notes | Wikipedia summaries. |
| Layout | Dockable panels; any panel can pop out into its own window. |
| Command bar | Yes. Keyboard-first, Bloomberg-style. |
| Custom charts | Choose metric(s) + countries + chart type. No formulas. |
| Persistence | None. Favourites and layouts reset on every launch. (A cache of downloaded data on disk is allowed, for speed only.) |
| Style | **Editorial**, very dense. |

---

## 2. Visual identity: "The Atlas Desk"

An FT / Economist data page turned into a live instrument: paper and ink, rather than the usual neon-on-black dashboard look.

- **Palette**
  - Paper `#F2ECE1` (background)
  - Off-paper `#E8E0D0` (panels)
  - Ink `#161513` (text, rules)
  - Graphite `#5E5A52` (secondary text)
  - Single accent: **Vermilion `#C8361E`** (selection, alerts, live state)
  - Up / down colours for markets: deep green `#2F6B4F` / vermilion.
  - Choropleth ramps run from paper to ink-teal (sequential) or vermilion ↔ teal (diverging).
- **Type** (free fonts, bundled with the app)
  - Serif display for headlines and panel titles: *Newsreader* or *Source Serif 4*.
  - Sans for the UI: *IBM Plex Sans* (condensed variant where space is tight).
  - Mono with tabular figures for every number: *IBM Plex Mono*.
- **Globe**: an engraved-atlas look. Paper-coloured ocean with faint graticule lines, ink country borders, choropleth fills with a subtle hatching texture, and flows drawn as thin ink or vermilion arcs with travelling dashes.
- **Density**: hairline 1px rules instead of boxes, small caps for labels, no rounded "card" UI, no drop shadows. A dateline strip runs across the top showing UTC time, market open/closed status and the active selection.
- **Dark variant** (later): "night edition", with ink background and paper-coloured text.

---

## 3. Architecture

```
Tauri 2
├── Rust core (src-tauri)
│   ├── data services: fetch + normalise + cache (avoids browser CORS limits)
│   │   ├── worldbank    country statistics
│   │   ├── wikipedia    country history notes
│   │   ├── news         GDELT + RSS aggregation, country tagging
│   │   ├── markets      quotes, candles, fundamentals
│   │   └── flows        trade/energy/shipping/cable datasets, live AIS socket
│   ├── window manager   pop-out panels as real OS windows
│   └── commands         typed Tauri commands called from the UI
└── UI (React + TypeScript, Vite, in WebView2)
    ├── workspace        dockview: docking, tabs, splits, pop-outs
    ├── command bar      cmdk-based parser
    ├── panels           Globe, Country, Compare, News, Chart, Quote, Watchlist…
    ├── state            zustand store (selection, metric, watchlist), in memory only
    └── design system    tokens, typography, chart theme
```

**Libraries**

| Need | Choice |
|---|---|
| App shell | Tauri 2 (Rust: reqwest, feed-rs, serde, tokio) |
| Dockable panels, pop-outs | dockview |
| Globe | three.js via globe.gl / three-globe (polygons, arcs, paths, animated dashes), with custom materials for the atlas look |
| Country shapes | Natural Earth via `world-atlas` TopoJSON |
| Price charts + drawing tools | KLineChart (trend lines, Fibonacci, rays, annotations built in) |
| Statistics charts | ECharts, plus our own SVG annotation layer for drawings |
| Command bar | cmdk |
| State | zustand |

**Linking between panels**: everything shares one selection model (selected countries, active metric, active ticker). Clicking Japan on the globe updates the Country panel, the Compare chart and the News filter, including panels popped out into other windows.

---

## 4. Data sources (all free)

| Domain | Source | Key needed? | Notes |
|---|---|---|---|
| Country stats | World Bank API v2 | No | About 1,400 indicators. Yearly data. We start with a curated list of about 20 metrics plus search. |
| Extra stats | Our World in Data (CSV) | No | Energy, CO₂, demographics. |
| History notes | Wikipedia REST + action API | No | Summary plus the "History" section. |
| World news | GDELT DOC 2.0 API | No | Updated every 15 min, filterable by country and theme. |
| News headlines | RSS: BBC World, Al Jazeera, NPR, Guardian, CNBC, MarketWatch, Yahoo Finance | No | Tagged with countries by matching names and demonyms. |
| Quotes and candles | Yahoo Finance chart endpoint (unofficial) | No | Delayed, US stocks, ETFs and futures (CL=F, GC=F…). |
| Fundamentals, earnings, company news | Yahoo Finance quoteSummary + search (unofficial; needs a session cookie and crumb, handled in Rust) | No | Finnhub (free key) remains a fallback if Yahoo blocks it. |
| Oil and gas trade | Energy Institute Statistical Review, EIA | No (EIA: free key) | Yearly bilateral flows, bundled as static data. |
| Goods trade, oil, LNG | UN Comtrade public preview API | No | One period and 500 rows per call, ~1 call/s. Importer-reported, as several big exporters hide partners. Cached a week. |
| Shipping lanes, chokepoints | Public GeoJSON (Natural Earth / CIA-derived lanes) + hand-curated chokepoints | No | Static. |
| Country markets, currencies | Yahoo Finance chart endpoint: US-listed country funds, `XXX=X` pairs | No | One year of daily closes; 1D/5D/1M/YTD/1Y changes. |
| US yields | U.S. Treasury daily par yield curve CSV | No | Current and previous year; cached 6 h. |
| Calendar | Federal Reserve FOMC page, BEA schedule, Census indicator calendar (HTML) | No | BLS (CPI, jobs) blocks automated requests: not included. |
| Regional statistics | OECD Regional Database (SDMX REST, CSV), then DOSE V2.18 (Zenodo, CC BY 4.0) | No | TL2/TL3 regions for OECD members and partners; DOSE first-level regions of 83 countries to 2019. Matched to Natural Earth admin-1 shapes by name. Cached a month. |
| Undersea cables | TeleGeography Submarine Cable Map GeoJSON | No | Static. |
| Migration | UN DESA bilateral migrant stock | No | Static. |

Rule: every number shown in the app displays its source and date.

---

## 5. Command bar

Opened with `Ctrl+K` or `/`, or by typing anywhere outside a text field. The syntax is `<thing> <target> [range]`; autocomplete suggests completions as you type.

```
GDP FRA                 France GDP history chart
GDP FRA DEU ITA 2000-   Compare chart from 2000 onwards
MAP BIRTHRATE           Colour the globe by birth rate
MAP MARKETS 1M          Colour the globe by country stock markets (also FX, NEWS)
OPEN YIELDS             Open the yield curve panel (also CALENDAR, SECTORS, CORR)
REGIONS FRA             France by region (Regions panel and globe)
FLOW OIL                Show the oil trade flow layer
NEWS JPN                News filtered to Japan
HIST EGY                Egypt history notes
AAPL                    Quote + chart for Apple
FAV NVDA                Add NVDA to the watchlist
CL=F                    Crude oil futures
LAYOUT MARKETS          Switch to a preset layout
POP                     Pop the focused panel out into its own window
```

---

## 6. Roadmap

### Phase 1: MVP (globe, dockable panels, news): done
- Tauri shell, design system (tokens, fonts, chart theme)
- dockview workspace; panels can pop out as OS windows; preset layouts
- Command bar (country and metric commands)
- Globe: atlas styling, hover tooltip, click to select, Ctrl+click / lasso to multi-select
- Choropleth from World Bank data (curated metric list), with a legend
- Country panel: key figures, metric history chart, Wikipedia notes
- Compare panel: multiple countries on one chart (line / bar)
- News panel: GDELT + RSS, filtered by selection

### Phase 2: Markets: done (company "key markets" exposure limited to HQ country; no free source for revenue by geography)
- Watchlist (favourites, in memory only)
- Price chart panel with KLineChart drawing tools
- Quote panel: price, fundamentals, earnings, company news
- Commodities (futures + ETFs)
- Country exposure: a company's HQ and key markets highlighted on the globe

### Phase 3: Flows: done, except migration and live ships
- Done: shipping lanes (Benden 2022, CC BY 4.0), 11 chokepoints, undersea cables, crude oil and LNG arcs (importer-reported, UN Comtrade), goods trade of the focused country, animated dashes, stroke scaled by value; Flows panel and layout; FLOWS/TRADE/CHOKE/CABLES/LANES commands
- Not done: migration (no good free bilateral source), live AIS ships (needs a free AISStream.io key)

### Phase 4: Workbench: done
- Pen over the whole window (replaced the per-chart tools on statistics charts): D on/off, Shift+D erase, colours, widths, undo; per window, not saved. Stock charts keep KLineChart's tools
- Workbench panel: metric A and optional B × countries × Line / Indexed / Stacked / Bar / Scatter (dot area by population, log X), copy data as CSV
- Night edition: one palette swapped for CSS, charts, stock chart and globe; NIGHT / DAY commands and a top-bar toggle

### Phase 5: Markets on the map: done
- Live globe modes: country stock markets (via US-listed country funds), currencies vs USD, news attention, commodity export dependence
- Commodity quotes: "Who depends on it" (UN Comtrade share of exports), Show on globe
- Yield curve panel (Treasury): curve now / 1M / 1Y ago, 10Y−2Y and 10Y−3M spreads, inversion flag
- Calendar panel: FOMC, BEA, Census releases, watchlist earnings
- Dropped: live AIS ships (AISStream.io shuts down on 31 December 2026)

### Phase 6: Desk tools: done
- Sectors panel: S&P 500 sector treemap (area by approximate weight), industry and benchmark tiles, 1D to 1Y
- Correlation panel: watchlist daily-return correlation matrix (3M / 6M / 1Y), similarity ordering, pair close-up
- Country dossier: country fund, currency, exports by HS chapter (UN Comtrade), top partners, current headlines
- Snapshot: Ctrl+Shift+S saves the window as PNG (WebView2 CapturePreview) in Pictures\Monitor
- Borderless app icon (the globe without its square plate)

### Phase 7: Map detail and new icon: done
- Zoom detail on the globe: country names, cities by population (capitals marked), region names, region borders and rivers (Natural Earth 10m/50m), decluttered per view; borders and rivers as single line meshes
- App icon: blue Earth watched through binoculars (generated by scripts/make-icon.mjs)

### Phase 8: Regions: done
- Regions panel: a metric split across a country's regions (GDP, GDP per person, population, unemployment, life expectancy, sector shares), with share of the country or gap to the national figure, treemap, top-six trend, level and year choice
- Globe: the focused country drawn as its regions while the panel is visible
- Sources: OECD first, DOSE for the rest; Natural Earth admin-1 shapes, matched by name, then by OECD code prefix, then by Natural Earth's parent region. A few regions stay unmatched (Poland, Portugal, Slovenia, Serbia…)

---

## 7. Out of scope (for now)
Accounts, sync, mobile, alerts, AI summaries, portfolio/P&L, time slider, persistence (except the user's saved views, kept in local storage).
