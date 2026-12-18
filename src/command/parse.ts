// Command-bar grammar: free-order tokens.
//   GDP FRA DEU 2000-     metric + countries + range → compare chart
//   MAP BIRTH             colour the globe
//   NEWS JPN FINANCE      news filtered to Japan, markets only
//   HIST EGY              country notes
//   SEL G7 / CLEAR        selection
//   OPEN WIRE / LAYOUT DESK / POP
//   AAPL / $MAR / GOLD    instrument → chart + quote ($ forces a ticker)
//   FAV NVDA / UNFAV NVDA watchlist
import { GROUPS, countryName, resolveCountry, searchCountries } from "../lib/countries";
import { METRICS, findMetric, type Metric } from "../lib/metrics";
import { PANELS, type PanelKind } from "../workspace/panels";
import { LAYOUTS, type LayoutName } from "../workspace/dock";
import { COMMODITY_ALIASES, TICKER_RE } from "../lib/markets";
import { useStore } from "../state/store";

export const KEYWORDS = ["MAP", "NEWS", "HIST", "SEL", "CLEAR", "OPEN", "LAYOUT", "POP", "LINE", "BAR", "WORLD", "FINANCE", "ALL", "FAV", "UNFAV"] as const;
export type Keyword = (typeof KEYWORDS)[number];

const PANEL_WORDS: Record<string, PanelKind> = {
  GLOBE: "globe", MAP: "globe", COUNTRY: "country", COMPARE: "compare",
  NEWS: "news", WIRE: "news", RANKING: "ranking", RANK: "ranking", TABLE: "ranking",
  WATCHLIST: "watchlist", WATCH: "watchlist", CHART: "chart", PRICE: "chart", QUOTE: "quote",
};

export interface Parsed {
  keywords: Keyword[];
  metric?: Metric;
  countries: string[];
  groups: string[];
  range?: [number | null, number | null];
  panel?: PanelKind;
  layout?: LayoutName;
  /** Market instrument (Yahoo symbol). */
  ticker?: string;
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
  if (p.unknown.length) return null;
  const k = new Set(p.keywords);
  const who = p.groups.length
    ? p.groups.map((g) => GROUPS[g].label).join(" + ")
    : p.countries.slice(0, 4).map((c) => countryName(c)).join(", ") + (p.countries.length > 4 ? ` +${p.countries.length - 4}` : "");
  const yrs = p.range ? ` · ${p.range[0] ?? ""}–${p.range[1] ?? "now"}` : "";

  if (k.has("FAV")) return p.ticker ? `Add ${p.ticker} to the watchlist` : null;
  if (k.has("UNFAV")) return p.ticker ? `Remove ${p.ticker} from the watchlist` : null;
  if (p.ticker && !p.metric && !p.countries.length && !k.has("NEWS")) return `${p.ticker}: chart and quote`;
  if (k.has("CLEAR")) return "Clear the selection";
  if (k.has("LAYOUT")) return p.layout ? `Switch to the ${p.layout} layout` : null;
  if (k.has("OPEN")) return p.panel ? `Open the ${PANELS[p.panel].title} panel` : null;
  if (k.has("POP")) return p.panel ? `Pop ${PANELS[p.panel].title} out into a window` : "Pop the active panel out into a window";
  if (k.has("NEWS")) {
    const cat = k.has("FINANCE") ? "markets news" : k.has("WORLD") ? "world news" : "news";
    return p.countries.length ? `Show ${cat} about ${who}` : `Show all ${cat}`;
  }
  if (k.has("HIST")) return p.countries[0] ? `Notes and history of ${countryName(p.countries[0])}` : null;
  if (k.has("SEL")) return p.countries.length ? `Select ${who}` : null;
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
  if (prev === "LAYOUT") {
    for (const l of LAYOUTS) if (l.toUpperCase().startsWith(last)) out.push({ insert: l.toUpperCase(), label: l.toUpperCase(), hint: "Layout" });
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
