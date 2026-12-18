// Values that colour the globe, by mode: a World Bank statistic, country
// stock markets, currencies against the dollar, news attention, or how much
// each country depends on exporting a commodity.
import { useEffect, useMemo, useState } from "react";
import { useStore, type GlobeMode } from "../state/store";
import { useIndicator } from "../lib/hooks";
import { api, latest, type NewsFeed } from "../lib/api";
import { BY_ISO, newsTerms } from "../lib/countries";
import { metricByCode, type Metric } from "../lib/metrics";
import { fmtBig } from "../lib/markets";
import {
  COMMODITY_HS, COUNTRY_CURRENCY, COUNTRY_ETF, fxSymbol, worldApi, type Perf,
} from "../lib/worldMarkets";

export interface GlobeData {
  mode: GlobeMode;
  /** iso3 → [year, value]; year 0 when not meaningful. */
  values: Map<string, [number, number]>;
  /** Label and unit for tooltips and the legend. */
  metric: Metric;
  /** Extra tooltip line per country. */
  notes: Map<string, string>;
  /** Byline under the title. */
  byline: string;
  loading: boolean;
  error: string | null;
}

const pseudo = (label: string, unit: Metric["unit"], diverging: boolean): Metric => ({
  code: "@" + label, short: "", label, unit, diverging, group: "Economy",
});

interface Async<T> { data: T | null; error: string | null; loading: boolean }

function useAsync<T>(key: string | null, load: () => Promise<T>): Async<T> {
  const [s, set] = useState<Async<T>>({ data: null, error: null, loading: !!key });
  useEffect(() => {
    if (!key) return set({ data: null, error: null, loading: false });
    let alive = true;
    set((p) => ({ data: p.data, error: null, loading: true }));
    load().then(
      (data) => alive && set({ data, error: null, loading: false }),
      (e) => alive && set({ data: null, error: String(e), loading: false }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return s;
}

const ETF_SYMBOLS = [...new Set(Object.values(COUNTRY_ETF))];
const FX_SYMBOLS = [...new Set(Object.values(COUNTRY_CURRENCY))].map(fxSymbol);

let newsPatterns: { iso: string; parts: RegExp[] }[] | null = null;
function patterns() {
  if (newsPatterns) return newsPatterns;
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  newsPatterns = [...BY_ISO.keys()].map((iso) => {
    const terms = newsTerms(iso).filter((t) => t.length >= 2);
    // Short or all-caps terms (US, UK) must match case; names need not.
    const exact = terms.filter((t) => t.length <= 3 || t === t.toUpperCase());
    const loose = terms.filter((t) => !exact.includes(t));
    const parts: RegExp[] = [];
    if (exact.length) parts.push(new RegExp(`(^|[^\\w])(${exact.map(esc).join("|")})(?![\\w])`));
    if (loose.length) parts.push(new RegExp(`\\b(${loose.map(esc).join("|")})\\b`, "i"));
    return { iso, parts };
  });
  return newsPatterns;
}

/** Whether a text mentions the country (same rules as the news heat map). */
export function mentions(iso3: string, text: string) {
  return patterns().find((p) => p.iso === iso3)?.parts.some((r) => r.test(text)) ?? false;
}

/** Stories per country in the current wire (title + summary). */
export function newsCounts(items: { title: string; summary: string }[]) {
  const counts = new Map<string, { n: number; top: string }>();
  const pats = patterns();
  for (const it of items) {
    const text = `${it.title} ${it.summary}`;
    for (const { iso, parts } of pats) {
      if (parts.some((r) => r.test(text))) {
        const c = counts.get(iso);
        if (c) c.n++;
        else counts.set(iso, { n: 1, top: it.title });
      }
    }
  }
  return counts;
}

export function useGlobeData(): GlobeData {
  const mode = useStore((s) => s.globeMode);
  const period = useStore((s) => s.marketPeriod);
  const exposure = useStore((s) => s.exposure);
  const metricCode = useStore((s) => s.metric);
  const hs = COMMODITY_HS[exposure];

  const wb = useIndicator(mode === "metric" ? metricCode : null);
  const etf = useAsync<Perf[]>(mode === "markets" ? "etf" : null, () => worldApi.perf(ETF_SYMBOLS));
  const fx = useAsync<Perf[]>(mode === "fx" ? "fx" : null, () => worldApi.perf(FX_SYMBOLS));
  const news = useAsync<NewsFeed>(mode === "news" ? "news" : null, () => api.news([], null));
  const exp = useAsync(mode === "exposure" && hs ? `exp:${hs.hs}` : null, () => worldApi.exporters(hs!.hs));

  return useMemo((): GlobeData => {
    const values = new Map<string, [number, number]>();
    const notes = new Map<string, string>();
    const base = { values, notes, mode };

    if (mode === "markets" || mode === "fx") {
      const res = mode === "markets" ? etf : fx;
      const bySym = new Map<string, Perf>((res.data ?? []).map((p) => [p.symbol, p]));
      if (mode === "markets") {
        for (const [iso, sym] of Object.entries(COUNTRY_ETF)) {
          const ch = bySym.get(sym)?.changes[period];
          if (ch == null) continue;
          values.set(iso, [0, ch]);
          notes.set(iso, `Fund ${sym}, in US dollars · click to chart it`);
        }
      } else {
        for (const [iso, ccy] of Object.entries(COUNTRY_CURRENCY)) {
          const ch = bySym.get(fxSymbol(ccy))?.changes[period];
          if (ch == null) continue;
          // Yahoo quotes units per dollar: the currency gains when that falls.
          values.set(iso, [0, 100 / (1 + ch / 100) - 100]);
          notes.set(iso, `${ccy} against the US dollar`);
        }
      }
      const failed = (res.data ?? []).filter((p) => p.error).length;
      return {
        ...base,
        metric: pseudo(mode === "markets" ? `Stock market, ${period} (USD)` : `Currency vs US dollar, ${period}`, "pct", true),
        byline:
          mode === "markets"
            ? `${values.size} markets · change of each country's US-listed fund, in dollars · Yahoo Finance, ~15 min delay`
            : `${values.size} countries · + means the currency gained on the dollar · Yahoo Finance${failed ? ` · ${failed} unavailable` : ""}`,
        loading: res.loading,
        error: res.error,
      };
    }

    if (mode === "none") {
      return { ...base, metric: pseudo("Plain map", "index", false), byline: "No statistic · pick one above to colour the countries", loading: false, error: null };
    }

    if (mode === "news") {
      const items = news.data?.items ?? [];
      for (const [iso, c] of newsCounts(items)) {
        values.set(iso, [0, c.n]);
        notes.set(iso, "Latest: " + (c.top.length > 90 ? c.top.slice(0, 88) + "…" : c.top));
      }
      return {
        ...base,
        metric: pseudo("Stories mentioning the country", "count", false),
        byline: `${values.size} countries in the news · ${items.length} stories from ${news.data?.feeds_ok ?? 0} feeds on the wire now`,
        loading: news.loading,
        error: news.error,
      };
    }

    if (mode === "exposure") {
      for (const r of exp.data ?? []) {
        if (r.share == null) continue;
        values.set(r.iso3, [r.year, r.share * 100]);
        notes.set(r.iso3, `$${fmtBig(r.value)} of ${hs?.label.toLowerCase() ?? "exports"}`);
      }
      return {
        ...base,
        metric: pseudo(`${hs?.label ?? exposure}, % of the country's exports`, "pct", false),
        byline: `${values.size} exporters · UN Comtrade, as reported by each exporter`,
        loading: exp.loading,
        error: hs ? exp.error : `No export data for ${exposure}`,
      };
    }

    const m = metricByCode(metricCode) ?? pseudo(metricCode, "index", false);
    if (wb.data) {
      for (const iso of BY_ISO.keys()) {
        const l = latest(wb.data.series[iso]);
        if (l) values.set(iso, l);
      }
    }
    return {
      ...base,
      metric: m,
      byline: wb.data ? `${values.size} countries · latest available year · World Bank, updated ${wb.data.updated}` : "",
      loading: wb.loading,
      error: wb.error,
    };
  }, [mode, period, exposure, hs, metricCode, wb.data, wb.loading, wb.error, etf, fx, news, exp]);
}
