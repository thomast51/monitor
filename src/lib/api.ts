// Typed wrappers around the Rust commands in src-tauri/src.
import { invoke } from "@tauri-apps/api/core";

export interface IndicatorData {
  code: string;
  name: string;
  updated: string;
  /** ISO3 -> [year, value][] ascending */
  series: Record<string, [number, number][]>;
}

/** A dated event from a country's Wikidata timeline. */
export interface CountryEvent {
  /** "1976-03-24", "1976-03" or "1976". */
  date: string;
  end: string | null;
  kind: "election" | "coup" | "conflict" | "revolution" | "crisis";
  label: string;
  url: string;
}

export interface Notes {
  title: string;
  summary: string;
  history_title: string | null;
  history: string | null;
  thumbnail: string | null;
  url: string;
}

export interface NewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  category: "world" | "finance";
  published: number;
  summary: string;
}

export interface NewsFeed {
  items: NewsItem[];
  feeds_ok: number;
  feeds_failed: string[];
  gdelt: string | null;
}

export interface Membership { id: string; label: string; since: string | null; url: string }
export interface SanctionsList { id: string; label: string; updated: string | null; total: number; counts: Record<string, number> }

export const api = {
  indicator: (code: string) => invoke<IndicatorData>("wb_indicator", { code }),
  notes: (title: string) => invoke<Notes>("wiki_notes", { title }),
  events: (iso3: string) => invoke<CountryEvent[]>("country_events", { iso3 }),
  memberships: (iso3: string) => invoke<Membership[]>("country_memberships", { iso3 }),
  sanctions: () => invoke<SanctionsList[]>("sanctions_counts"),
  news: (terms: string[], category: string | null) =>
    invoke<NewsFeed>("news_feed", { terms, category }),
};

// Indicator datasets are large (all countries × all years) and shared by many
// panels, so keep one promise per code for the window's lifetime.
//
// The World Bank is slow and blocks bursts, so downloads go one at a time
// through a priority queue: what's on screen ("high") before background
// figures ("low"). A queued low request is promoted if something needs it now.
type Priority = "high" | "low";
interface Job {
  code: string;
  priority: Priority;
  resolve: (d: IndicatorData) => void;
  reject: (e: unknown) => void;
}
const indicatorCache = new Map<string, Promise<IndicatorData>>();
const queue: Job[] = [];
let busy = false;

function pump() {
  if (busy) return;
  const i = queue.findIndex((j) => j.priority === "high");
  const job = queue.splice(i >= 0 ? i : 0, 1)[0];
  if (!job) return;
  busy = true;
  api
    .indicator(job.code)
    .then(job.resolve, job.reject)
    .finally(() => {
      busy = false;
      pump();
    });
}

export function loadIndicator(code: string, priority: Priority = "high"): Promise<IndicatorData> {
  const queued = queue.find((j) => j.code === code);
  if (queued && priority === "high") queued.priority = "high";
  let p = indicatorCache.get(code);
  if (!p) {
    p = new Promise<IndicatorData>((resolve, reject) => {
      queue.push({ code, priority, resolve, reject });
      pump();
    }).catch((e) => {
      indicatorCache.delete(code);
      throw e;
    });
    indicatorCache.set(code, p);
  }
  return p;
}

export function latest(series: [number, number][] | undefined): [number, number] | null {
  return series && series.length ? series[series.length - 1] : null;
}

// ---------- Markets (Yahoo Finance via the Rust core) ----------

export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }

export interface QuoteMeta {
  symbol: string;
  name: string;
  currency: string;
  exchange: string;
  instrument: string;
  price: number | null;
  previous_close: number | null;
  day_high: number | null;
  day_low: number | null;
  volume: number | null;
  high_52w: number | null;
  low_52w: number | null;
  time: number;
  timezone: string;
}

export interface ChartData { meta: QuoteMeta; candles: Candle[] }

export interface WatchQuote { symbol: string; meta: QuoteMeta | null; spark: number[]; error: string | null }

export interface SearchHit { symbol: string; name: string; kind: string; exchange: string }
export interface MarketNews { title: string; url: string; publisher: string; published: number }
export interface SearchResult { quotes: SearchHit[]; news: MarketNews[] }

export interface Profile {
  symbol: string;
  name: string;
  kind: string;
  sector: string;
  industry: string;
  country: string;
  city: string;
  website: string;
  employees: number | null;
  summary: string;
  market_cap: number | null;
  trailing_pe: number | null;
  forward_pe: number | null;
  eps: number | null;
  dividend_yield: number | null;
  beta: number | null;
  avg_volume: number | null;
  profit_margin: number | null;
  revenue_growth: number | null;
  revenue: number | null;
  target_mean: number | null;
  recommendation: string;
  analysts: number | null;
  earnings: number[];
  ex_dividend: number | null;
  expense_ratio: number | null;
  total_assets: number | null;
}

export const markets = {
  chart: (symbol: string, range: string, interval: string) =>
    invoke<ChartData>("market_chart", { symbol, range, interval }),
  quotes: (symbols: string[]) => invoke<WatchQuote[]>("market_quotes", { symbols }),
  search: (query: string, newsCount = 0) => invoke<SearchResult>("market_search", { query, newsCount }),
  profile: (symbol: string) => invoke<Profile>("market_profile", { symbol }),
};

export function changeOf(m: QuoteMeta | null | undefined): { abs: number; pct: number } | null {
  if (!m || m.price == null || !m.previous_close) return null;
  const abs = m.price - m.previous_close;
  return { abs, pct: (abs / m.previous_close) * 100 };
}
