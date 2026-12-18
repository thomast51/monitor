// One selection model shared by every panel, in every window (see sync.ts).
// In memory only: nothing survives a restart, by design.
import { create } from "zustand";
import { DEFAULT_METRIC } from "../lib/metrics";
import { DEFAULT_WATCHLIST, type Instrument } from "../lib/markets";

export type ChartType = "line" | "bar";
export type NewsCategory = "all" | "world" | "finance";

export interface SharedState {
  /** Active World Bank indicator code (colours the globe). */
  metric: string;
  /** Selected countries (ISO3), drives Compare and the News filter. */
  selection: string[];
  /** Country shown in the Country panel. */
  focus: string | null;
  /** Year range for charts; null bounds are open. */
  range: [number | null, number | null];
  compareType: ChartType;
  newsCategory: NewsCategory;
  newsFollowSelection: boolean;
  /** Bumped to ask the globe to fly somewhere. */
  flyTarget: { iso3: string; n: number } | null;
  /** Active instrument for the Chart and Quote panels. */
  symbol: string;
  /** Favourites (seeded each launch; not persisted). */
  watchlist: Instrument[];
  /** Chart range key, see RANGES. */
  chartRange: string;
}

export interface Actions {
  setMetric: (code: string) => void;
  /** replace: just this one; toggle: add/remove; add: union. */
  select: (iso3: string, mode?: "replace" | "toggle" | "add") => void;
  setSelection: (list: string[]) => void;
  clearSelection: () => void;
  setFocus: (iso3: string | null) => void;
  setRange: (r: [number | null, number | null]) => void;
  setCompareType: (t: ChartType) => void;
  setNewsCategory: (c: NewsCategory) => void;
  setNewsFollowSelection: (b: boolean) => void;
  flyTo: (iso3: string) => void;
  setSymbol: (symbol: string) => void;
  addFavourite: (symbol: string, label?: string) => void;
  removeFavourite: (symbol: string) => void;
  setChartRange: (key: string) => void;
}

export const SHARED_KEYS: (keyof SharedState)[] = [
  "metric", "selection", "focus", "range", "compareType", "newsCategory", "newsFollowSelection", "flyTarget",
  "symbol", "watchlist", "chartRange",
];

export const useStore = create<SharedState & Actions>((set, get) => ({
  metric: DEFAULT_METRIC,
  selection: [],
  focus: null,
  range: [null, null],
  compareType: "line",
  newsCategory: "all",
  newsFollowSelection: true,
  flyTarget: null,
  symbol: "SPY",
  watchlist: DEFAULT_WATCHLIST,
  chartRange: "6M",

  setMetric: (metric) => set({ metric }),
  select: (iso3, mode = "replace") => {
    const cur = get().selection;
    if (mode === "replace") return set({ selection: [iso3], focus: iso3 });
    if (mode === "add") return set({ selection: cur.includes(iso3) ? cur : [...cur, iso3], focus: iso3 });
    const next = cur.includes(iso3) ? cur.filter((c) => c !== iso3) : [...cur, iso3];
    set({ selection: next, focus: next.includes(iso3) ? iso3 : get().focus });
  },
  setSelection: (list) => set({ selection: [...new Set(list)], focus: list[0] ?? get().focus }),
  clearSelection: () => set({ selection: [] }),
  setFocus: (focus) => set({ focus }),
  setRange: (range) => set({ range }),
  setCompareType: (compareType) => set({ compareType }),
  setNewsCategory: (newsCategory) => set({ newsCategory }),
  setNewsFollowSelection: (newsFollowSelection) => set({ newsFollowSelection }),
  flyTo: (iso3) => set({ flyTarget: { iso3, n: (get().flyTarget?.n ?? 0) + 1 } }),
  setSymbol: (symbol) => set({ symbol: symbol.toUpperCase() }),
  addFavourite: (symbol, label) => {
    const sym = symbol.toUpperCase();
    if (get().watchlist.some((w) => w.symbol === sym)) return;
    const group = sym.endsWith("=F") ? "Commodities" : "Stocks";
    set({ watchlist: [...get().watchlist, { symbol: sym, label: label ?? sym, group }] });
  },
  removeFavourite: (symbol) => set({ watchlist: get().watchlist.filter((w) => w.symbol !== symbol.toUpperCase()) }),
  setChartRange: (chartRange) => set({ chartRange }),
}));

export function pickShared(s: SharedState): SharedState {
  const out = {} as Record<string, unknown>;
  for (const k of SHARED_KEYS) out[k] = s[k];
  return out as unknown as SharedState;
}
