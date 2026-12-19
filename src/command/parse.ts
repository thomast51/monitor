// Command-bar grammar: free-order tokens.
//   GDP FRA DEU 2000-     metric + countries + range → compare chart
//   MAP BIRTH             colour the globe
//   NEWS JPN FINANCE      news filtered to Japan, markets only
//   HIST EGY              country notes
//   SEL G7 / CLEAR        selection
//   OPEN WIRE / LAYOUT DESK / POP
//   AAPL / $MAR / GOLD    instrument → chart + quote ($ forces a ticker)
//   FAV NVDA / UNFAV NVDA watchlist
//   FLOWS OIL / FLOWS LNG  flow layers (also CABLES, LANES, TRADE CHN)
//   CHOKE / CHOKE HORMUZ   chokepoints
import { GROUPS, countryName, resolveCountry, searchCountries } from "../lib/countries";
import { METRICS, findMetric, type Metric } from "../lib/metrics";
import { PANELS, type PanelKind } from "../workspace/panels";
import { LAYOUTS, type LayoutName } from "../workspace/dock";
import { findView, listViews } from "../workspace/views";
import { COMMODITY_ALIASES, TICKER_RE } from "../lib/markets";
import { useStore } from "../state/store";
import { CHOKEPOINTS, type LayerKey } from "../lib/flows";
import { PERIODS, type Period } from "../lib/worldMarkets";
import type { GlobeMode } from "../state/store";

export const KEYWORDS = ["MAP", "NEWS", "HIST", "SEL", "CLEAR", "OPEN", "LAYOUT", "POP", "LINE", "BAR", "WORLD", "FINANCE", "ALL", "FAV", "UNFAV", "FLOWS", "TRADE", "CHOKE", "CABLES", "LANES", "NIGHT", "DAY", "REGIONS", "HELP", "ABOUT", "SOURCES", "SETTINGS", "VS", "NEW"] as const;
export type Keyword = (typeof KEYWORDS)[number];

const PANEL_WORDS: Record<string, PanelKind> = {
  GLOBE: "globe", MAP: "globe", COUNTRY: "country", COMPARE: "compare",
  NEWS: "news", WIRE: "news", RANKING: "ranking", RANK: "ranking", TABLE: "ranking",
  WATCHLIST: "watchlist", WATCH: "watchlist", CHART: "chart", PRICE: "chart", QUOTE: "quote",
  FLOWS: "flows", WORKBENCH: "workbench", WB: "workbench", BUILDER: "workbench",
  YIELDS: "yields", CURVE: "yields", RATES: "yields", CALENDAR: "calendar", CAL: "calendar",
  REGIONS: "regions", REGION: "regions", SECTORS: "sectors", HEATMAP: "sectors", CORRELATION: "correlation", CORR: "correlation", VERSUS: "versus", H2H: "versus", HEAD: "versus",
};

/** Words after FLOWS that name a layer. */
const LAYER_WORDS: Record<string, LayerKey> = {
  OIL: "oil", CRUDE: "oil", LNG: "lng", GAS: "lng", TRADE: "trade", CABLES: "cables", CABLE: "cables",
  LANES: "lanes", SHIPPING: "lanes", CHOKE: "choke", CHOKEPOINTS: "choke",
};

/** Words after MAP that switch the globe to a live mode. */
const MODE_WORDS: Record<string, GlobeMode> = {
  MARKETS: "markets", STOCKS: "markets", EQUITIES: "markets",
  FX: "fx", CURRENCY: "fx", CURRENCIES: "fx",
  NEWS: "news", ATTENTION: "news",
  NONE: "none", OFF: "none", PLAIN: "none", CLEAR: "none",
};

/** Words after CHOKE that name a chokepoint. */
function findChokepoint(t: string): string | undefined {
  const w = t.toLowerCase();
  if (w.length < 3) return;
  return CHOKEPOINTS.find((c) => c.id.startsWith(w) || c.name.toLowerCase().split(/[\s&-]+/).some((p) => p.length > 3 && p.startsWith(w)))?.id;
}

export interface Parsed {
  keywords: Keyword[];
  metric?: Metric;
  countries: string[];
  groups: string[];
  range?: [number | null, number | null];
  panel?: PanelKind;
  layout?: LayoutName;
  /** A saved custom view, named after LAYOUT. */
  view?: string;
  /** Market instrument (Yahoo symbol). */
  ticker?: string;
  /** Flow layer named after FLOWS. */
  layer?: LayerKey;
  /** Chokepoint id named after CHOKE. */
  chokepoint?: string;
  /** Live globe mode named after MAP (MARKETS, FX, NEWS). */
  globeMode?: GlobeMode;
  period?: Period;
  unknown: string[];
}

function parseRange(t: string): [number | null, number | null] | undefined {
  const m = /^(\d{4})(?:-(\d{4})?)?$/.exec(t);
  if (!m) return;
  return [parseInt(m[1], 10), m[2] ? parseInt(m[2], 10) : null];
}

export function parse(input: string): Parsed {
  const tokens = input.trim().split(/\s+/).filter(Boolean);
  const p: Parsed = { keywords: [], countries: [], groups: [], unknown: [] };
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    const t = raw.toUpperCase();

    const prev = p.keywords[p.keywords.length - 1];
    if (prev === "OPEN" && !p.panel && PANEL_WORDS[t]) { p.panel = PANEL_WORDS[t]; continue; }
    if (prev === "POP" && !p.panel && PANEL_WORDS[t]) { p.panel = PANEL_WORDS[t]; continue; }
    if (prev === "LAYOUT" && !p.layout && (LAYOUTS as readonly string[]).includes(t.toLowerCase())) {
      p.layout = t.toLowerCase() as LayoutName;
      continue;
    }
    if (prev === "LAYOUT" && !p.layout && !p.view) {
      const v = findView(tokens.slice(i).join(" "));
      if (v) {
        p.view = v.name;
        break;
      }
    }

    if (prev === "FLOWS" && !p.layer && LAYER_WORDS[t]) { p.layer = LAYER_WORDS[t]; continue; }
    if (prev === "MAP" && !p.globeMode && MODE_WORDS[t]) { p.globeMode = MODE_WORDS[t]; continue; }
    if (p.globeMode && !p.period && (PERIODS as string[]).includes(t)) { p.period = t as Period; continue; }
    if (prev === "CHOKE" && !p.chokepoint) {
      const id = findChokepoint(t);
      if (id) { p.chokepoint = id; continue; }
    }

    // $ forces a ticker; watchlist symbols and commodity words are tickers too.
    if (raw.startsWith("$") && raw.length > 1) { p.ticker = raw.slice(1).toUpperCase(); continue; }
    if (!p.ticker && useStore.getState().watchlist.some((w) => w.symbol === t)) { p.ticker = t; continue; }
    if (!p.ticker && COMMODITY_ALIASES[t]) { p.ticker = COMMODITY_ALIASES[t]; continue; }

    // Multi-word country names first ("south korea", "united states").
    let matched = false;
    for (let j = Math.min(tokens.length, i + 4); j > i + 1; j--) {
      const iso = resolveCountry(tokens.slice(i, j).join(" "));
      if (iso) {
        p.countries.push(iso);
        i = j - 1;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    if ((KEYWORDS as readonly string[]).includes(t) && !(t === "MAP" && p.keywords.includes("MAP"))) {
      p.keywords.push(t as Keyword);
      continue;
    }
    const metric = findMetric(t);
    if (metric && !p.metric) { p.metric = metric; continue; }
    if (GROUPS[t]) { p.groups.push(t); p.countries.push(...GROUPS[t].members); continue; }
    const range = parseRange(t);
    if (range) { p.range = range; continue; }
    // No ISO2 codes here: they collide with tickers (BA, GE, KO, MA…).
    const iso = resolveCountry(raw, false);
    if (iso) { p.countries.push(iso); continue; }
    if (!p.ticker && TICKER_RE.test(t)) { p.ticker = t; continue; }
    p.unknown.push(raw);
  }
  p.countries = [...new Set(p.countries)];
  return p;
}

/** Human description of what Enter will do, or null if nothing sensible. */
export function describe(p: Parsed): string | null {
  const base = describeBase(p);
  if (!p.keywords.includes("NEW")) return base;
  if (!base && !p.keywords.some((k) => k !== "NEW")) return "NEW + a country or command: opens it in a new, unlinked tab";
  return base ? `${base} · in a new, unlinked tab` : null;
}

function describeBase(p: Parsed): string | null {
  if (p.unknown.length) return null;
  const k = new Set(p.keywords);
  const who = p.groups.length
    ? p.groups.map((g) => GROUPS[g].label).join(" + ")
    : p.countries.slice(0, 4).map((c) => countryName(c)).join(", ") + (p.countries.length > 4 ? ` +${p.countries.length - 4}` : "");
  const yrs = p.range ? ` · ${p.range[0] ?? ""}–${p.range[1] ?? "now"}` : "";

  if (k.has("HELP")) return "Shortcuts and gestures";
  if (k.has("SETTINGS")) return "Settings (UN Comtrade key)";
  if (k.has("ABOUT")) return "About Monitor";
  if (k.has("SOURCES")) return "Data sources and licences";
  if (k.has("NIGHT")) return "Night edition (dark theme)";
  if (k.has("DAY")) return "Day edition (paper theme)";
  if (k.has("FLOWS")) return p.layer ? `Show ${p.layer === "oil" ? "crude oil" : p.layer === "lng" ? "LNG" : p.layer} flows on the globe` : "Open the Flows panel";
  if (k.has("TRADE")) return p.countries[0] ? `Trade partners of ${countryName(p.countries[0])}` : "Show trade partners of the focused country";
  if (k.has("CHOKE")) return p.chokepoint ? `Go to ${CHOKEPOINTS.find((c) => c.id === p.chokepoint)?.name}` : "Show the oil chokepoints";
  if (k.has("CABLES")) return "Show undersea cables";
  if (k.has("LANES")) return "Show shipping lanes";
  if (k.has("FAV")) return p.ticker ? `Add ${p.ticker} to the watchlist` : null;
  if (k.has("UNFAV")) return p.ticker ? `Remove ${p.ticker} from the watchlist` : null;
  if (p.ticker && !p.metric && !p.countries.length && !k.has("NEWS")) return `${p.ticker}: chart and quote`;
  if (k.has("CLEAR")) return "Clear the selection";
  if (k.has("LAYOUT")) return p.layout ? `Switch to the ${p.layout} layout` : p.view ? `Switch to your "${p.view}" view` : null;
  if (k.has("OPEN")) return p.panel ? `Open the ${PANELS[p.panel].title} panel` : null;
  if (k.has("POP")) return p.panel ? `Pop ${PANELS[p.panel].title} out into a window` : "Pop the active panel out into a window";
  if (k.has("NEWS")) {
    const cat = k.has("FINANCE") ? "markets news" : k.has("WORLD") ? "world news" : "news";
    return p.countries.length ? `Show ${cat} about ${who}` : `Show all ${cat}`;
  }
  if (k.has("VS")) return p.countries.length >= 2 ? `${countryName(p.countries[0])} vs ${countryName(p.countries[1])}, head to head` : "Head to head of the first two selected countries";
  if (k.has("REGIONS")) return p.countries[0] ? `Regions of ${countryName(p.countries[0])}` : "Open the Regions panel";
  if (k.has("HIST")) return p.countries[0] ? `Notes and history of ${countryName(p.countries[0])}` : null;
  if (k.has("SEL")) return p.countries.length ? `Select ${who}` : null;
  if (k.has("MAP") && p.globeMode)
    return p.globeMode === "markets" ? `Colour the globe by stock market performance${p.period ? `, ${p.period}` : ""}`
      : p.globeMode === "fx" ? `Colour the globe by currency moves against the dollar${p.period ? `, ${p.period}` : ""}`
      : p.globeMode === "none" ? "Plain map: no statistic on the globe"
      : "Colour the globe by news attention";
  if (k.has("MAP")) return p.metric ? `Colour the globe by ${p.metric.label}` : null;
  if (k.has("LINE") || k.has("BAR")) return `${k.has("BAR") ? "Bar" : "Line"} chart${p.metric ? " of " + p.metric.label : ""}${who ? " for " + who : ""}`;
  if (p.metric && p.countries.length === 1) return `${p.metric.label} of ${who}${yrs}`;
  if (p.metric && p.countries.length > 1) return `Compare ${p.metric.label}: ${who}${yrs}`;
  if (p.metric) return `Colour the globe by ${p.metric.label}${yrs}`;
  if (p.countries.length === 1) return `Go to ${who}`;
  if (p.countries.length > 1) return `Select and compare ${who}`;
  if (p.range) return `Set chart years to${yrs.slice(2)}`;
  return null;
}

export interface Completion {
  insert: string;
  label: string;
  hint: string;
}

/** Suggestions for the token being typed (the last one). */
export function complete(input: string): Completion[] {
  if (/\s$/.test(input) || !input.trim()) return [];
  const tokens = input.trim().split(/\s+/);
  const last = tokens[tokens.length - 1].toUpperCase();
  const prev = tokens[tokens.length - 2]?.toUpperCase();
  const out: Completion[] = [];

  if (prev === "OPEN" || prev === "POP") {
    for (const [w, k] of Object.entries(PANEL_WORDS)) if (w.startsWith(last)) out.push({ insert: w, label: w, hint: PANELS[k].title + " panel" });
    return out.slice(0, 8);
  }
  if (prev === "FLOWS") {
    for (const [w, l] of Object.entries(LAYER_WORDS)) if (w.startsWith(last)) out.push({ insert: w, label: w, hint: `${l} layer` });
    return out.slice(0, 8);
  }
  if (prev === "CHOKE") {
    for (const c of CHOKEPOINTS) if (c.id.toUpperCase().startsWith(last)) out.push({ insert: c.id.toUpperCase(), label: c.id.toUpperCase(), hint: c.name });
    return out;
  }
  if (prev === "LAYOUT") {
    for (const l of LAYOUTS) if (l.toUpperCase().startsWith(last)) out.push({ insert: l.toUpperCase(), label: l.toUpperCase(), hint: "Layout" });
    for (const v of listViews()) if (v.name.toUpperCase().startsWith(last)) out.push({ insert: v.name.toUpperCase(), label: v.name.toUpperCase(), hint: "Your view" });
    return out;
  }
  for (const k of KEYWORDS) if (k.startsWith(last) && k !== last) out.push({ insert: k, label: k, hint: "Command" });
  for (const m of METRICS) {
    if (m.short.startsWith(last) || m.label.toUpperCase().startsWith(last) || m.aliases?.some((a) => a.startsWith(last)))
      out.push({ insert: m.short, label: m.short, hint: m.label });
  }
  for (const [g, def] of Object.entries(GROUPS)) if (g.startsWith(last)) out.push({ insert: g, label: g, hint: def.label });
  for (const iso of searchCountries(last, 6)) out.push({ insert: iso, label: iso, hint: countryName(iso) });
  for (const w of useStore.getState().watchlist)
    if (w.symbol.startsWith(last)) out.push({ insert: w.symbol, label: w.symbol, hint: w.label });
  for (const [word, sym] of Object.entries(COMMODITY_ALIASES))
    if (word.startsWith(last)) out.push({ insert: word, label: word, hint: sym });
  const seen = new Set<string>();
  return out.filter((c) => !seen.has(c.insert) && seen.add(c.insert)).slice(0, 10);
}
