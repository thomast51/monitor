// Panel state, per link group. Each colour group (and each unlinked panel)
// has its own store of the same shape; a panel reads the store of its group
// through ScopeContext, so panels of one colour stay in step and the others
// are independent. Theme and watchlist are app-wide: kept equal in every
// store. Stores are mirrored across windows (see sync.ts). Mostly in memory;
// group A's main choices are remembered between launches (below).
import { createContext, useContext } from "react";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import { DEFAULT_METRIC } from "../lib/metrics";
import { DEFAULT_WATCHLIST, type Instrument } from "../lib/markets";
import type { LayerKey, Route } from "../lib/flows";
import type { Theme } from "../lib/color";
import type { Period } from "../lib/worldMarkets";
import type { RegionMetric } from "../lib/regions";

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
  /** Bumped to ask the globe to fly to a country or a point. */
  flyTarget: { iso3?: string; lat?: number; lng?: number; alt?: number; n: number } | null;
  /** Active instrument for the Chart and Quote panels. */
  symbol: string;
  /** Favourites (seeded each launch; not persisted). */
  watchlist: Instrument[];
  /** Chart range key, see RANGES. */
  chartRange: string;
  /** Flow layers drawn on the globe. */
  layers: Record<LayerKey, boolean>;
  /** Chokepoint highlighted in the Flows panel. */
  chokepoint: string | null;
  /** Active tab of the Flows panel. */
  flowsTab: FlowsTab;
  /** Day (paper) or night edition. */
  theme: Theme;
  /** Regions view of the focused country (the Regions panel drives it). */
  regionView: RegionView;
  /** What colours the globe: a World Bank metric, or a live mode. */
  globeMode: GlobeMode;
  /** Period for the markets and currency modes. */
  marketPeriod: Period;
  /** Futures symbol whose exporters colour the globe in "exposure" mode. */
  exposure: string;
  /** HS code shown in the Flows Product tab (and on the globe Product layer). */
  product: string;
  /** Year shown for that product (null: the latest). */
  productYear: number | null;
  /** Port shown in the Flows Ports tab. */
  port: string | null;
  /** Days of conflict events shown (counted back from the newest). */
  conflictDays: number;
  /** Trade route whose products the Flows panel shows. */
  route: Route | null;
  /** Workbench chart settings (metric B "" = none). */
  workbench: WorkbenchConfig;
}

export interface RegionView {
  /** True while a Regions panel is open: the globe shows the regions. */
  active: boolean;
  metric: RegionMetric;
  /** TL2, TL3 or ADM1; null = the coarsest available. */
  level: string | null;
  /** null = the latest year most regions report. */
  year: number | null;
}

export type GlobeMode = "metric" | "markets" | "fx" | "news" | "exposure" | "none";

export type WorkbenchKind = "line" | "indexed" | "stacked" | "bar" | "scatter";
export interface WorkbenchConfig {
  a: string | null;
  b: string;
  kind: WorkbenchKind;
  log: boolean;
  sizeByPop: boolean;
}

export type FlowsTab = "oil" | "lng" | "trade" | "choke" | "product" | "pipes" | "ports" | "conflict";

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
  flyToPoint: (lat: number, lng: number, alt?: number) => void;
  setLayer: (key: LayerKey, on?: boolean) => void;
  setChokepoint: (id: string | null) => void;
  /** Shows a Flows tab, turning its globe layer on. */
  setFlowsTab: (tab: FlowsTab) => void;
  setTheme: (t: Theme) => void;
  setWorkbench: (patch: Partial<WorkbenchConfig>) => void;
  setGlobeMode: (m: GlobeMode, opts?: { period?: Period; exposure?: string }) => void;
  setMarketPeriod: (p: Period) => void;
  setRegionView: (patch: Partial<RegionView>) => void;
  setSymbol: (symbol: string) => void;
  addFavourite: (symbol: string, label?: string) => void;
  removeFavourite: (symbol: string) => void;
  setChartRange: (key: string) => void;
  /** Shows a trade route's products in the Flows panel (null closes it). */
  setRoute: (r: Route | null) => void;
  /** Shows a product in the Flows Product tab, with its layer on the globe. */
  setProduct: (hs: string) => void;
  setProductYear: (year: number | null) => void;
  /** Shows a port's profile (Flows, Ports tab), with the Ports layer on. */
  setPort: (id: string | null) => void;
  setConflictDays: (days: number) => void;
}

export const SHARED_KEYS: (keyof SharedState)[] = [
  "metric", "selection", "focus", "range", "compareType", "newsCategory", "newsFollowSelection", "flyTarget",
  "symbol", "watchlist", "chartRange", "layers", "chokepoint", "flowsTab", "theme", "workbench", "globeMode", "marketPeriod", "exposure", "regionView", "route", "product", "productYear", "port", "conflictDays",
];

export type AppStore = UseBoundStore<StoreApi<SharedState & Actions>>;

function createScopeStore(): AppStore {
  return create<SharedState & Actions>((set, get) => ({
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
  layers: { lanes: true, choke: true, cables: false, oil: false, lng: false, trade: false, product: false, pipes: false, ports: false, conflict: false },
  conflictDays: 30,
  port: null,
  product: "8542",
  productYear: null,
  chokepoint: null,
  flowsTab: "trade",
  theme: "day",
  regionView: { active: false, metric: "gdp", level: null, year: null },
  globeMode: "metric",
  marketPeriod: "1D",
  exposure: "CL=F",
  workbench: { a: null, b: "", kind: "line", log: false, sizeByPop: true },
  route: null,

  // Picking a statistic puts the globe back on statistics.
  setMetric: (metric) => set({ metric, globeMode: "metric" }),
  setMarketPeriod: (marketPeriod) => set({ marketPeriod }),
  setRegionView: (patch) => set((s) => ({ regionView: { ...s.regionView, ...patch } })),
  setGlobeMode: (globeMode, opts) =>
    set({
      globeMode,
      ...(opts?.period ? { marketPeriod: opts.period } : {}),
      ...(opts?.exposure ? { exposure: opts.exposure } : {}),
    }),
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
  flyToPoint: (lat, lng, alt) => set({ flyTarget: { lat, lng, alt, n: (get().flyTarget?.n ?? 0) + 1 } }),
  setLayer: (key, on) => set({ layers: { ...get().layers, [key]: on ?? !get().layers[key] } }),
  setChokepoint: (chokepoint) => set(chokepoint ? { chokepoint, flowsTab: "choke" } : { chokepoint }),
  setTheme: (theme) => set({ theme }),
  setWorkbench: (patch) => set({ workbench: { ...get().workbench, ...patch } }),
  setFlowsTab: (flowsTab) => set({ flowsTab, layers: { ...get().layers, [flowsTab]: true } }),
  setSymbol: (symbol) => set({ symbol: symbol.toUpperCase() }),
  addFavourite: (symbol, label) => {
    const sym = symbol.toUpperCase();
    if (get().watchlist.some((w) => w.symbol === sym)) return;
    const group = sym.endsWith("=F") ? "Commodities" : "Stocks";
    set({ watchlist: [...get().watchlist, { symbol: sym, label: label ?? sym, group }] });
  },
  removeFavourite: (symbol) => set({ watchlist: get().watchlist.filter((w) => w.symbol !== symbol.toUpperCase()) }),
  setChartRange: (chartRange) => set({ chartRange }),
  setRoute: (route) => set({ route }),
  setProduct: (product) => set({ product, productYear: null, flowsTab: "product", layers: { ...get().layers, product: true } }),
  setProductYear: (productYear) => set({ productYear }),
  setConflictDays: (conflictDays) => set({ conflictDays }),
  setPort: (port) => set(port ? { port, flowsTab: "ports", layers: { ...get().layers, ports: true } } : { port }),
}));
}


// ---------- Link groups ----------

/** Colour groups; an unlinked panel has a private scope "p:<id>". */
export const LINKS = ["a", "b", "c", "d"] as const;
export type LinkId = (typeof LINKS)[number];
export const isLink = (id: string): id is LinkId => (LINKS as readonly string[]).includes(id);
/** Same in every store, whichever panel changes them. */
export const APP_KEYS = ["theme", "watchlist"] as const;

/** Group A: the default group, and the store of code outside panels. */
export const mainStore = createScopeStore();

/** What a globe and the Flows tab show (layers, product…), as a fresh group has it. */
export function defaultDisplay(): Partial<SharedState> {
  const s = createScopeStore().getState();
  return { layers: { ...s.layers }, flowsTab: s.flowsTab, product: s.product, productYear: null, route: s.route, chokepoint: s.chokepoint };
}
const stores = new Map<string, AppStore>([["a", mainStore]]);
const createdListeners = new Set<(id: string, store: AppStore) => void>();
export function onScopeCreated(f: (id: string, store: AppStore) => void) {
  createdListeners.add(f);
  for (const [id, st] of stores) f(id, st);
  return () => createdListeners.delete(f);
}
function shareAppKeys(st: AppStore) {
  st.subscribe((s, prev) => {
    for (const k of APP_KEYS) {
      if (s[k] === prev[k]) continue;
      for (const other of stores.values()) if (other !== st && other.getState()[k] !== s[k]) other.setState({ [k]: s[k] });
    }
  });
}
shareAppKeys(mainStore);

/** The store of a scope, created on first use (from `seed`, else defaults). */
export function scopeStore(id: string, seed?: Partial<SharedState>): AppStore {
  let st = stores.get(id);
  if (st) return st;
  st = createScopeStore();
  const app: Record<string, unknown> = {};
  for (const k of APP_KEYS) app[k] = mainStore.getState()[k];
  st.setState({ ...(seed ?? {}), ...app } as Partial<SharedState>);
  stores.set(id, st);
  shareAppKeys(st);
  for (const f of createdListeners) f(id, st);
  return st;
}
export const allScopes = () => [...stores.keys()];
export const hasScope = (id: string) => stores.has(id);

export const ScopeContext = createContext<{ id: string; store: AppStore }>({ id: "a", store: mainStore });
/** The panel's store (its link group's). */
export const useStoreApi = () => useContext(ScopeContext).store;
export const useScopeId = () => useContext(ScopeContext).id;

/** Outside panels (commands, top bar), the store of the active panel's group. */
let target: () => AppStore = () => mainStore;
export function setTargetStore(f: () => AppStore) {
  target = f;
}
export const targetStore = () => target();

/** Reads the panel's store in components; `useStore.getState()` and friends
 *  act on the active panel's group (or the store the caller passes). */
export function useStore<T>(selector: (s: SharedState & Actions) => T): T {
  return useContext(ScopeContext).store(selector);
}
useStore.getState = () => target().getState();
useStore.setState = (patch: Partial<SharedState>) => target().setState(patch);
useStore.subscribe = (f: (s: SharedState & Actions, prev: SharedState & Actions) => void) => target().subscribe(f);

// Last session: a few choices are remembered on this computer and restored
// at the next launch (theme, metric, selection, instrument, favourites).
const SESSION_KEY = "monitor.session.v1";
const SESSION_KEYS = ["theme", "metric", "globeMode", "selection", "focus", "symbol", "chartRange", "watchlist"] as const;
try {
  const saved = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null");
  if (saved && typeof saved === "object") {
    const patch: Record<string, unknown> = {};
    for (const k of SESSION_KEYS) if (k in saved && saved[k] != null) patch[k] = saved[k];
    mainStore.setState(patch as Partial<SharedState>);
  }
} catch {
  /* unreadable: start fresh */
}
let sessionTimer: number | undefined;
mainStore.subscribe((st) => {
  window.clearTimeout(sessionTimer);
  sessionTimer = window.setTimeout(() => {
    const out: Record<string, unknown> = {};
    for (const k of SESSION_KEYS) out[k] = st[k];
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(out));
    } catch {
      /* storage blocked */
    }
  }, 500);
});

export function pickShared(s: SharedState): SharedState {
  const out = {} as Record<string, unknown>;
  for (const k of SHARED_KEYS) out[k] = s[k];
  return out as unknown as SharedState;
}

// Dev only: lets the debugging scripts drive the real store instance.
if (import.meta.env.DEV) Object.assign(window, { __store: mainStore, __scopeStore: scopeStore });
