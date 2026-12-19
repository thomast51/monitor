# Monitor: The Atlas Desk

Personal world and markets dashboard: a Tauri 2 app with a Rust core and a React UI. See `SPEC.md` for the plan.

## Run

```
npm install          # first time only
npm run tauri dev    # dev mode, with hot reload
npm run tauri build  # standalone .exe / installer in src-tauri/target/release/bundle
```

## Builds (GitHub Actions)

Every push to `main` builds Windows and macOS installers (`.github/workflows/build.yml`) and puts them in the **latest** pre-release on the repository's Releases page, replacing the previous build: the `.exe` (or `.msi`) for Windows, the universal `.dmg` for macOS. Pushing a tag such as `v0.2.0` also makes a permanent release. The apps are not code-signed: Windows SmartScreen asks to confirm ("More info" → "Run anyway"); on macOS, if the app "is damaged", run `xattr -cr /Applications/Monitor.app` once.

### Automatic updates

Installed copies check the **latest** release about 8 seconds after launch (and from Help → About → Check for updates) and offer "Install and restart" when a newer build exists. Each build on `main` is numbered `<major>.<minor>.<run>` (for example 0.1.12) from the version in `src-tauri/tauri.conf.json`; a `v1.2.3` tag builds 1.2.3. Updates are signed, and two things are needed once:

1. **Signing key in GitHub**: the private key is `%USERPROFILE%\.tauri\monitor-updater.key` (never commit it; back it up, since a lost key means installed copies can no longer update). In the repository: Settings → Secrets and variables → Actions → New repository secret, name `TAURI_SIGNING_PRIVATE_KEY`, value = the whole content of that file. It has no password, so `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` is not needed. Without the secret, builds still work but carry no update files.
2. **A public repository**: the app downloads `latest.json` and the update from the release without signing in, which GitHub only allows for public repositories.

The first build made after both steps is the one to install by hand; from then on it updates itself.

## Use

- **Pipelines & power links** (globe layer, Flows → Pipelines): about 60 major cross-border oil and gas pipelines and power interconnectors (Nord Stream, TurkStream, Druzhba, Power of Siberia, ESPO, BTC, the Saudi East–West line, North Sea Link…), coloured by kind, dashed when offline, dotted while being built, with capacity, route and status; the tab lists them, narrowed to the selected countries. Curated by hand; routes are approximate.
- **What it sells** (Country tab): a treemap of the country's exports by product (HS 4 digits, grouped by chapter); click a product to see it worldwide in Flows → Product.
- **Import dependencies** (Country tab, on demand): among the country's 150 largest imports, those where one supplier provides at least 50%, 70% or 90%, with a count by supplier (Germany: laptops, batteries and phones mostly from China). About four UN Comtrade requests, kept for a week.
- **Conflict** (globe layer, Flows → Conflict): organised violence of the last month or three months from the Uppsala Conflict Data Program's monthly candidate events (free, CC BY 4.0; released about six weeks after each month): discs sized by deaths and coloured by kind (state-based, non-state, against civilians), deaths by country and the deadliest events with their source headline.
- **Ports** (globe layer, Flows → Ports): the world's ~50 largest container ports, sized by 2024 throughput (bigger ones first when zoomed out). A port's profile gives its rank, whether it is a gateway or a transhipment hub, the countries it serves, and the straits and canals its country's main sea trade passes through. Throughput curated from published rankings; approximate.
- **Memberships & sanctions** (Country tab): the main blocs a country belongs to (UN Security Council, EU, NATO, G7, BRICS, OPEC…, with the year it joined; all its organisations on demand) from Wikidata, and how many people, companies and vessels linked to it each of nine sanctions lists names (US, EU, UK, UN, Switzerland, Canada, Australia, Japan, Ukraine) from OpenSanctions (free for non-commercial use).
- **Products** (Flows, Product tab): pick a product by name (semiconductors, smartphones, cars, wheat, gold, lithium-ion batteries…) or type any HS code (2, 4 or 6 digits): its exporters and importers worldwide, with each one's share of world trade, and the main routes; the globe's **Product** layer draws where the six largest exporters sell it, and traces those routes by sea: the busiest legs are drawn thicker, and the straits and canals they pass through are highlighted with their share (Malacca and Hormuz for crude oil, the Turkish Straits for wheat). Routes traced by sea are drawn only as their lanes (a dashed feeder joins each country to its lane; hover a lane for the routes on it); trade between countries that share a border, or across a single sea, keeps an arc. Needs the UN Comtrade key; about ten requests the first time, then kept for a week. **Look back ten years** loads the last ten years (three requests): drag the slider or press play to watch exporters, buyers and sea routes change year by year; recent years still filling in are marked partial.
- **Layouts are independent**: Desk, Markets, Flows… and your saved views each keep their own arrangement and settings (what the globe shows, unlinked tabs), so a product shown in Flows does not appear on the Desk globe. Right-click a layout button to reset it.
- **Flow chips on the globe**: each flow layer drawn on a globe (product, trade, oil, LNG, cables) has a chip in its corner; click it to take the layer off.
- **Tab menu**: right-click anywhere on a tab, on the empty part of a tab bar or inside a panel.
- **Country timeline**: national elections, coups, wars, revolutions and economic or financial crises since 1960, from Wikidata, drawn on the Country tab's history chart (dashed lines for elections, bands for the rest) and listed under it with filters; each one opens its Wikipedia article. The first load of a country takes a few seconds (longer when Wikidata asks to slow down), then it is kept for 30 days.
- **Country tab search**: the box in the Country tab's top-right corner switches its country (type a name or code, Enter or click). A Country tab works on its own, without a globe; when a globe shares its colour, the globe selects the country and flies there too ("Locate on globe" only shows then).
- **Tab menu** (right-click a tab): rename it, duplicate it (same colour or unlinked), change its colour, pop it out, **print or save it as PDF** (the tab alone, on paper colours, landscape), and **export or import a dashboard**: the whole arrangement with its colour groups, as a `.monitor.json` file in `Downloads\Monitor`, opened elsewhere as a new saved view. On a globe tab, **Sync camera with other globes**: every synced globe turns and zooms together (two statistics side by side, say).
- **Dashboards**: every tab is its own panel, and you can open several of the same kind (two globes, three charts…) with the **+** in any tab bar. The coloured dot in each tab is its **link group**: panels of the same colour (Red, Blue, Green, Gold) share their selection, metric, years, instrument, layers and so on; click the dot to move a panel to another colour, or to **Unlinked** so it keeps its own. New panels join Red, so everything works as before until you change it. A second panel of a kind added to the same colour starts **unlinked**, so it can show something else, and dragging a country off the globe onto the dock while a Country tab is open opens a new Country tab for it: two countries side by side. Panels opened from a panel (a trade route from a globe, say) join its colour; the top bar and the command bar act on the active panel's colour. Saved views and the last layout keep each colour's settings (Red is the main session, remembered on its own).

- **?** (or Help in the top bar, or `HELP`): shortcuts and mouse gestures. **Settings** in the top bar (or `SETTINGS`, `SOURCES`, `ABOUT`): the UN Comtrade key, the data sources with their licences, and the version and updates.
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
  - `FLOWS OIL`, `FLOWS LNG`, `TRADE CHN`, `CHOKE HORMUZ`, `CABLES`, `LANES`, `LAYOUT FLOWS`
  - `OPEN WORKBENCH`, `NIGHT`, `DAY`
  - `OPEN COUNTRY` with a Country tab already open adds a second one beside it, unlinked: it keeps its country while the first follows the globe (the same for any panel).
  - `NEW JPN`: Japan in a new, unlinked Country tab next to the open one; then `KOR` changes only that tab while it is active. `NEW` works with any command (`NEW NVDA`, `NEW FRA DEU`, `NEW OPEN GLOBE`).
  - `VS FRA DEU` (two countries head to head), `HELP`, `ABOUT`, `SOURCES`
  - `MAP MARKETS 1M`, `MAP FX YTD`, `MAP NEWS` (periods 1D, 5D, 1M, YTD, 1Y), `OPEN YIELDS`, `OPEN CALENDAR`, `OPEN SECTORS`, `OPEN CORR`, `REGIONS FRA` (or `OPEN REGIONS`)
- **Globe**
  - The × next to the statistic's name (or "Plain map" at the top of the list, or `MAP NONE`) clears the colours: plain countries, no legend. Pick any statistic to colour them again.
  - Click a country to select it; Ctrl+click adds or removes countries.
  - Hold Alt and drag to lasso several countries (add Shift to add them to the current selection).
  - Click the ocean to clear the selection.
  - Press and hold a country for a moment, then drag: its name follows the cursor and the globe stops turning. Drop it on any panel to open its Country panel there as a tab (dropped over the globe, it opens in its usual place). Esc cancels. A quick drag still spins the globe.
  - Zoom in for map detail: country names, then capitals (red squares) and big cities, region names and borders (states, provinces, départements) and rivers; closer still, smaller cities. Overlapping names are dropped. Hover a city's dot for its region and population. The detail (Natural Earth, public domain) downloads once on the first zoom-in, about 30 MB, then is cached for a month.
- **Arrange panels**: drag a tab by its title onto another panel: onto its tab bar to join it as a tab, onto one of its edges (a shaded half shows where) to split it, or onto the window edge for a full-height or full-width column. Drag the lines between panels to resize. A closed panel reopened with `OPEN <panel>` comes back where it was, as its own column or row if it had one.
- **⇱** in a panel's tab bar pops the panel out into its own window. Close that window to dock the panel back.
- Layout presets are in the top bar: Desk, Markets, Flows, Wire, Analysis.
- **Your own views**: click **+** after the presets, name the view and press Enter. It starts from the panels on screen, and every change you make while on it (panels opened, moved, closed, resized) is saved into it. Its button (or `LAYOUT <name>`) brings it back. The presets never change. × deletes a view. Views are kept on this computer.
- **Last session**: the panel arrangement (and which layout or view it was), the theme, the mapped metric, the selection, the chart instrument and range, and the watchlist come back at the next launch.
- **Workbench** (Analysis layout): pick metric A (and B), countries and a chart type: Line (B on a right axis), Indexed (first year = 100), Stacked, Bar (latest value) or Scatter (A across, B up, one dot per country). "Copy data" puts the chart's numbers on the clipboard as CSV.
- **Pen**: press `D` (or the Pen button in the top bar) to draw anywhere in the window, over any panel. Colours 1–6 or the rainbow swatch for any colour, three widths, `Ctrl+Z` undo, `D` or `Esc` to stop (the drawing stays), `Shift+D` erases everything. Each window, pop-outs included, has its own drawings; nothing is saved. Stock charts keep their own drawing tools in the Chart panel's left rail.
- **Live globe modes**: the globe's selector has a Live group above the statistics.
  - Stock markets: each country's US-listed fund (EWJ, EWG, …, in dollars) over the chosen period; click a country to chart its fund.
  - Currencies: change against the US dollar (+ means the currency gained).
  - News attention: how many stories on the wire right now mention each country.
  - Exports of a commodity: its share of each country's goods exports. Set from a commodity quote's "Show on globe".
- **Commodity quotes** (CL=F, NG=F, GC=F, HG=F, ZW=F, KC=F, …) end with "Who depends on it": the countries whose exports rest most on that commodity, by share or by value (UN Comtrade).
- **Yield curve** (Markets layout, behind the globe): US Treasury curve today against a month and a year ago, the 10Y−2Y and 10Y−3M spreads over two years, inversion flagged.
- **Calendar** (Markets layout, behind the quote): Fed rate decisions, BEA and Census releases, and the next earnings of the stocks in the watchlist (click one to open its quote). CPI and jobs-report dates are missing because BLS blocks automated requests.
- **Sectors** (Markets layout, next to the chart): S&P 500 sectors as a map sized by index weight, plus 24 industries and 10 benchmarks, coloured by change over 1D to 1Y (the period is shared with the globe's market modes). Click a tile to chart it.
- **Correlation** (Markets layout, next to the chart): how the watchlist's daily returns move together over 3M, 6M or 1Y, grouped by similarity or in watchlist order. Click a square to compare the two lines, indexed to 100.
- **Regions** (Analysis layout, next to the Country panel; also "By region →" in the Country panel): how GDP, GDP per person, population, unemployment, life expectancy or the agriculture, industry and services shares split across the focused country's regions. While the panel is visible, the globe draws that country as its regions, coloured by the metric, and frames it. The panel lists the regions with their share of the country (or their gap to the national figure for rates), a treemap of shares and the trend of the top six. Click a row to fly to the region, or click a region on the globe to pick its row. Switch between large regions and smaller areas (départements, provinces…) where the OECD has both, and pick the year. A few regions don't match a map shape and stay grey.
- **Head to head** (`VS FRA DEU`, or "Head to head →" in Compare when two countries are selected): the first two selected countries side by side: sixteen key figures with their rank among all countries and a two-sided bar, the trade between them (each way, share of the total, partner rank, balance, and the other side's own figure; click a line for its products), and their stock market funds and currencies. Click a figure to map it.
- **Country dossier** (Country panel, "Markets and trade"): the country's stock market fund and currency over 1D to 1Y, its top exports by product, its main customers and suppliers, and the current headlines that mention it.
- **Export to CSV**: the CSV button in a panel's tab bar (next to ⇱) saves what the panel shows as a spreadsheet file in Downloads\Monitor: the globe's values, the ranking, compared series, regions, trade partners and oil or LNG flows, the Workbench chart, the watchlist, the stock chart's candles, sectors, the correlation matrix, the yield curve history, the calendar and the news list.
- **Snapshot**: `Ctrl+Shift+S` or Snap in the top bar saves the window as a PNG in Pictures\Monitor, pen drawings included. Works in pop-out windows too.
- **Zoom on charts**: drag a box over any chart to zoom into it (a thin box zooms the time axis only); double-click or "Reset zoom" to go back. On stock charts, hold Shift and drag (plain drag pans).
- **Night edition**: the Night/Day button in the top bar, or `NIGHT` / `DAY`.
- **Flows**: the globe's Layers button toggles shipping lanes, chokepoints, crude oil, LNG, trade (of the focused country) and undersea cables. Trade shows the selected country's top partners: exports as high orange-red arcs, imports as low blue arcs, with arrowheads travelling along each arc toward its destination; lines thin out as you zoom in, and hovering one fades the others; clicking one (or a partner in the Flows panel) shows what is traded on that route, by product (HS chapter); clearing the selection removes them. The Flows panel holds the tables behind them; clicking a row selects the countries, so the News panel follows. Hover an arc for its value.
- **Markets**
  - Watchlist: click a row to load it in the chart and quote panels, double-click to focus the chart. Add tickers with the search box at the top. It is remembered between launches.
  - Chart: range buttons, candles or line, indicators (MA, EMA, BOLL on the price; VOL, MACD, RSI below). Drawing tools are in the left rail; ⊙ snaps points to prices and ⌫ clears this symbol's drawings. Drawings are kept per ticker while the app runs.

## Data

- **World Bank** (statistics): downloaded one dataset at a time and cached on disk for 24 hours in `%LOCALAPPDATA%\app.monitor.atlasdesk\data`. The first load of a metric can be slow, because the API is slow and blocks bursts of requests.
- **Wikipedia** (country notes).
- **Markets**: Yahoo Finance public endpoints (unofficial, no key, about 15 minutes delayed): prices, candles, fundamentals, search and company news.
- **UN Comtrade key**: trade flows, route products, commodity exporters and the dossier's exports need a free UN Comtrade API key (comtradedeveloper.un.org → subscribe to "comtrade - v1" → primary key). Paste it in Help → Settings; it is saved in `%APPDATA%\app.monitor.atlasdesk\comtrade-key.txt` on this computer only (or set `COMTRADE_API_KEY` for development). Without a key the app falls back to the old keyless preview while it still answers. The free key allows 500 requests a day; everything downloaded is cached for a week.
- **Flows**: UN Comtrade (trade, crude oil HS 2709, LNG HS 271111; importer-reported, cached a week; the trade of the 30 largest economies is fetched quietly in the background after launch, so it shows at once), TeleGeography submarine cable map, Global Shipping Lanes by P. Benden (CC BY 4.0), chokepoint volumes from U.S. EIA estimates.
- **Map detail**: Natural Earth cities, first-level regions (borders and label points) and rivers.
- **Regions**: OECD Regional Database (SDMX API, about 50 countries, to 2024–25); for other countries DOSE V2.18 (Wenz et al., CC BY 4.0, 83 countries, to 2019, current US dollars). Region shapes: Natural Earth admin-1 polygons. Each dataset downloads once (OECD a few MB per metric, DOSE 22 MB, shapes 40 MB) and is cached a month.
- **Live globe**: Yahoo Finance (country funds, currency pairs), UN Comtrade all-exporter totals (cached a week).
- **Yields and calendar**: U.S. Treasury daily par yield curve CSV (cached 6 hours); Federal Reserve FOMC calendar, BEA release schedule, Census economic indicator calendar (cached a day).
- **News**: RSS feeds from 16 outlets, plus GDELT for country-filtered news. GDELT allows at most one request every 5 seconds; when it refuses, the feed falls back to RSS only.

## Layout

```
src-tauri/src/   Rust: worldbank.rs, wiki.rs, news.rs, markets.rs, flows.rs, macro_data.rs, snapshot.rs, detail.rs, cache.rs, lib.rs
src/panels/      Globe, Country, Compare, Ranking, News, Chart, Quote, Watchlist, Flows, Workbench, Yields, Calendar, Sectors, Correlation
src/globe/       shared globe engine, flow layers, live modes
src/command/     command bar parser and actions
src/workspace/   dockview layout, pop-out windows
src/state/       shared selection store, synced across windows
src/styles/      the Atlas Desk theme
```
