// Phase 3 data: flow layers for the globe and the Flows panel.
import { invoke } from "@tauri-apps/api/core";
import isoCountries from "i18n-iso-countries";
import { BY_ISO } from "./countries";

export type LayerKey = "lanes" | "choke" | "cables" | "oil" | "lng" | "trade" | "product" | "pipes" | "ports" | "conflict";

export const LAYERS: { key: LayerKey; label: string; hint: string }[] = [
  { key: "lanes", label: "Shipping lanes", hint: "Major, middle and minor sea routes" },
  { key: "choke", label: "Chokepoints", hint: "Straits and canals that carry most seaborne oil" },
  { key: "oil", label: "Crude oil", hint: "Crude oil imports of the 16 largest buyers, by supplier" },
  { key: "lng", label: "LNG", hint: "Liquefied natural gas imports of the largest buyers" },
  { key: "trade", label: "Trade", hint: "Top export and import partners of the focused country" },
  { key: "product", label: "Product", hint: "Where the largest exporters of the chosen product sell it (Flows, Product tab)" },
  { key: "pipes", label: "Pipelines", hint: "Major cross-border oil and gas pipelines and power interconnectors (approximate routes)" },
  { key: "conflict", label: "Conflict", hint: "Organised violence in recent months (UCDP), sized by deaths" },
  { key: "ports", label: "Ports", hint: "The world's 50 largest container ports; click one for its profile" },
  { key: "cables", label: "Undersea cables", hint: "Submarine telecom cables" },
];

export { FLOW as FLOW_COLORS } from "./color";

// ---------- API ----------

export interface GeoLine { name: string; tag: string; paths: [number, number][][] }
export interface TradeRow { reporter: number; partner: number; year: number; value: number; weight: number | null }
export interface TradeData { cmd: string; flow: string; rows: TradeRow[]; missing: number[] }

/** One request per key per session, shared by every panel in the window. */
const memo = new Map<string, Promise<unknown>>();
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  let p = memo.get(key) as Promise<T> | undefined;
  if (!p) {
    p = load();
    memo.set(key, p);
    p.catch(() => memo.delete(key)); // allow a retry after a failure
  }
  return p;
}

export const flowsApi = {
  geo: (layer: "cables" | "lanes") => once(`geo:${layer}`, () => invoke<GeoLine[]>("flow_geo", { layer })),
  trade: (reporters: number[], cmd: string, flow: "M" | "X") =>
    once(`trade:${cmd}:${flow}:${reporters.join(",")}`, () => invoke<TradeData>("trade_flows", { reporters, cmd, flow })),
};

// ---------- Comtrade country codes ----------
// Comtrade uses ISO numeric codes, except for a few historical ones.
const CT_TO_ISO3: Record<number, string> = {
  842: "USA", 699: "IND", 251: "FRA", 579: "NOR", 757: "CHE", 490: "TWN", 711: "ZAF",
};
const ISO3_TO_CT = Object.fromEntries(Object.entries(CT_TO_ISO3).map(([k, v]) => [v, Number(k)]));

export function ctToIso3(code: number): string | null {
  if (CT_TO_ISO3[code]) return CT_TO_ISO3[code];
  const iso = isoCountries.numericToAlpha3(String(code).padStart(3, "0"));
  return iso && BY_ISO.has(iso) ? iso : null;
}

export function iso3ToCt(iso3: string): number | null {
  if (ISO3_TO_CT[iso3]) return ISO3_TO_CT[iso3];
  const n = isoCountries.alpha3ToNumeric(iso3);
  return n ? Number(n) : null;
}

// ---------- Commodity flows ----------

export interface Commodity {
  key: "oil" | "lng";
  label: string;
  hs: string;
  /** The biggest importers (importer-reported data is the most complete:
   *  several large exporters do not publish their partners). */
  importers: string[];
  /** Tonnes → thousand barrels per day, for crude oil. */
  perDay?: (kg: number) => number;
}

export const COMMODITIES: Record<"oil" | "lng", Commodity> = {
  oil: {
    key: "oil",
    label: "Crude oil",
    hs: "2709",
    importers: ["CHN", "USA", "IND", "JPN", "KOR", "DEU", "NLD", "ITA", "ESP", "FRA", "GBR", "THA", "SGP", "TUR", "POL", "CAN"],
    // ~7.33 barrels per tonne of crude (BP conversion factor).
    perDay: (kg) => ((kg / 1000) * 7.33) / 365 / 1000,
  },
  lng: {
    key: "lng",
    label: "Liquefied natural gas",
    hs: "271111",
    importers: ["CHN", "JPN", "KOR", "IND", "FRA", "ESP", "GBR", "ITA", "NLD", "BEL", "TUR", "THA", "PAK", "BGD", "DEU", "POL"],
  },
};

export interface Flow {
  from: string;
  to: string;
  value: number;
  weight: number | null;
  year: number;
}

/** Turns importer-reported rows into exporter → importer flows, largest first. */
export function commodityFlows(data: TradeData): Flow[] {
  const out: Flow[] = [];
  for (const r of data.rows) {
    if (r.partner === 0) continue;
    const to = ctToIso3(r.reporter);
    const from = ctToIso3(r.partner);
    if (!to || !from || to === from) continue;
    out.push({ from, to, value: r.value, weight: r.weight, year: r.year });
  }
  return out.sort((a, b) => b.value - a.value);
}

export interface Partners {
  iso3: string;
  year: number | null;
  /** Reported total with the world. */
  total: number;
  partners: { iso3: string; value: number; share: number }[];
}

export function partnersOf(iso3: string, data: TradeData): Partners {
  const total = data.rows.find((r) => r.partner === 0)?.value ?? 0;
  const partners = data.rows
    .filter((r) => r.partner !== 0)
    .map((r) => ({ iso3: ctToIso3(r.partner), value: r.value }))
    .filter((p): p is { iso3: string; value: number } => !!p.iso3 && p.iso3 !== iso3)
    .sort((a, b) => b.value - a.value)
    .map((p) => ({ ...p, share: total ? p.value / total : 0 }));
  return { iso3, year: data.rows[0]?.year ?? null, total, partners };
}

// ---------- Chokepoints ----------

export interface Chokepoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** Oil in transit, million barrels/day (EIA estimates, approximate). */
  oil?: string;
  note: string;
  /** Countries on its shores (for the news filter). */
  shores: string[];
}

export const CHOKEPOINTS: Chokepoint[] = [
  {
    id: "hormuz", name: "Strait of Hormuz", lat: 26.57, lng: 56.25, oil: "≈ 21 mb/d",
    note: "Exit of the Persian Gulf. About a fifth of world oil consumption and most Qatari LNG pass here; few pipelines can bypass it.",
    shores: ["IRN", "OMN", "ARE"],
  },
  {
    id: "malacca", name: "Strait of Malacca", lat: 2.5, lng: 101.4, oil: "≈ 24 mb/d",
    note: "Shortest sea route between the Indian Ocean and the Pacific; the main path for Gulf oil to China, Japan and Korea.",
    shores: ["MYS", "IDN", "SGP"],
  },
  {
    id: "suez", name: "Suez Canal & SUMED", lat: 30.5, lng: 32.35, oil: "≈ 9 mb/d (2023)",
    note: "Links the Mediterranean and the Red Sea. Traffic fell sharply from 2024 when ships avoided the Red Sea.",
    shores: ["EGY"],
  },
  {
    id: "bab", name: "Bab el-Mandeb", lat: 12.6, lng: 43.3, oil: "≈ 9 mb/d (2023)",
    note: "Southern gate of the Red Sea. Attacks on shipping from late 2023 diverted much traffic around Africa.",
    shores: ["YEM", "DJI", "ERI"],
  },
  {
    id: "cape", name: "Cape of Good Hope", lat: -34.36, lng: 18.47,
    note: "Not a strait but the main alternative to Suez; took over much Europe–Asia traffic during the Red Sea crisis.",
    shores: ["ZAF"],
  },
  {
    id: "danish", name: "Danish Straits", lat: 55.7, lng: 12.7, oil: "≈ 5 mb/d",
    note: "Baltic outlet, used by Russian oil exports from its Baltic ports.",
    shores: ["DNK", "SWE"],
  },
  {
    id: "bosporus", name: "Turkish Straits", lat: 41.1, lng: 29.05, oil: "≈ 3 mb/d",
    note: "Bosporus and Dardanelles: the only sea route out of the Black Sea, for Russian, Kazakh and Azeri oil and Ukrainian grain.",
    shores: ["TUR"],
  },
  {
    id: "panama", name: "Panama Canal", lat: 9.1, lng: -79.7, oil: "≈ 2 mb/d",
    note: "Atlantic–Pacific shortcut, important for US LNG and container trade; a drought limited transits in 2023–24.",
    shores: ["PAN"],
  },
  {
    id: "gibraltar", name: "Strait of Gibraltar", lat: 35.95, lng: -5.6,
    note: "The Atlantic entrance of the Mediterranean, on the Suez route between Asia and northern Europe.",
    shores: ["ESP", "MAR"],
  },
  {
    id: "dover", name: "Strait of Dover", lat: 51.0, lng: 1.45,
    note: "Among the busiest waterways in the world by number of ships, the approach to Rotterdam, Antwerp and Hamburg.",
    shores: ["GBR", "FRA"],
  },
  {
    id: "taiwan", name: "Taiwan Strait", lat: 24.5, lng: 119.5,
    note: "Main route for container ships between northeast Asia and the rest of the world.",
    shores: ["TWN", "CHN"],
  },
];

/** [lng, lat] of a country's main landmass. */
export function centroid(iso3: string): [number, number] | null {
  return BY_ISO.get(iso3)?.properties.centroid ?? null;
}

// ---------- Products (HS chapters) ----------

export interface Products { year: number; total: number; rows: { code: string; desc: string; value: number }[] }

/** Short names for the HS chapters that top most countries' exports. */
export const CHAPTER: Record<string, string> = {
  "02": "Meat", "03": "Fish and seafood", "04": "Dairy, eggs, honey", "07": "Vegetables", "08": "Fruit and nuts",
  "09": "Coffee, tea, spices", "10": "Cereals", "12": "Oilseeds", "15": "Animal and vegetable oils", "17": "Sugar",
  "18": "Cocoa", "22": "Beverages", "23": "Animal feed", "24": "Tobacco", "25": "Salt, stone, cement", "26": "Ores",
  "27": "Oil, gas, coal, power", "28": "Inorganic chemicals", "29": "Organic chemicals", "30": "Pharmaceuticals",
  "31": "Fertilisers", "33": "Perfumes and cosmetics", "38": "Chemical products", "39": "Plastics", "40": "Rubber",
  "44": "Wood", "47": "Wood pulp", "48": "Paper", "52": "Cotton", "61": "Clothing (knit)", "62": "Clothing (woven)",
  "64": "Footwear", "71": "Gold, gems, precious metals", "72": "Iron and steel", "73": "Iron and steel goods",
  "74": "Copper", "75": "Nickel", "76": "Aluminium", "79": "Zinc", "81": "Other base metals", "84": "Machinery, computers",
  "85": "Electrical equipment, electronics", "86": "Railway equipment", "87": "Vehicles and parts", "88": "Aircraft and spacecraft",
  "89": "Ships and boats", "90": "Optical and medical instruments", "93": "Arms and ammunition", "94": "Furniture, lighting",
  "95": "Toys and sports goods", "97": "Art and antiques", "99": "Not specified",
};
export const chapterName = (code: string, desc: string) =>
  CHAPTER[code] ?? (desc.split(/[;(]/)[0].split(",").slice(0, 2).join(",").trim().slice(0, 44) || `HS ${code}`);


/** One trade route: what `reporter` exports to (X) or imports from (M) `partner`. */
export interface Route { reporter: string; partner: string; flow: "X" | "M" }

export function routeProducts(r: Route): Promise<Products> {
  const reporter = iso3ToCt(r.reporter), partner = iso3ToCt(r.partner);
  if (reporter == null || partner == null) return Promise.reject(new Error("No trade code for this country"));
  return once(`route:${reporter}:${partner}:${r.flow}`, () => invoke<Products>("route_products", { reporter, partner, flow: r.flow }));
}

// ---------- One product, worldwide (Flows, Product tab) ----------

/** Products to pick from by name; any HS code of 2, 4 or 6 digits works too. */
export const PRODUCTS: { hs: string; label: string }[] = [
  { hs: "8542", label: "Semiconductors (integrated circuits)" },
  { hs: "851713", label: "Smartphones" },
  { hs: "8471", label: "Computers" },
  { hs: "854142", label: "Solar cells and panels" },
  { hs: "850760", label: "Lithium-ion batteries" },
  { hs: "8703", label: "Cars" },
  { hs: "8802", label: "Aircraft" },
  { hs: "3004", label: "Medicines" },
  { hs: "2709", label: "Crude oil" },
  { hs: "271111", label: "Liquefied natural gas (LNG)" },
  { hs: "2701", label: "Coal" },
  { hs: "7108", label: "Gold" },
  { hs: "7102", label: "Diamonds" },
  { hs: "2603", label: "Copper ores" },
  { hs: "7403", label: "Refined copper" },
  { hs: "2601", label: "Iron ore" },
  { hs: "7601", label: "Aluminium" },
  { hs: "283691", label: "Lithium carbonate" },
  { hs: "2846", label: "Rare-earth compounds" },
  { hs: "1001", label: "Wheat" },
  { hs: "1005", label: "Maize (corn)" },
  { hs: "1006", label: "Rice" },
  { hs: "1201", label: "Soybeans" },
  { hs: "1511", label: "Palm oil" },
  { hs: "0901", label: "Coffee" },
  { hs: "1801", label: "Cocoa beans" },
  { hs: "1701", label: "Sugar" },
  { hs: "5201", label: "Cotton" },
  { hs: "4001", label: "Natural rubber" },
  { hs: "0201", label: "Beef" },
  { hs: "2204", label: "Wine" },
  { hs: "9302", label: "Revolvers and pistols" },
];

export const productLabel = (hs: string) =>
  PRODUCTS.find((p) => p.hs === hs)?.label ?? (hs.length === 2 && CHAPTER[hs] ? CHAPTER[hs] : `HS ${hs}`);

export interface ProductTrade {
  hs: string;
  exporters: { iso3: string; year: number; value: number; share: number | null }[];
  importers: { iso3: string; year: number; value: number }[];
  routes: { from: string; to: string; year: number; value: number }[];
}
interface RawProduct {
  hs: string;
  exporters: { reporter: number; year: number; value: number; total: number | null }[];
  importers: { reporter: number; year: number; value: number }[];
  routes: { from: number; to: number; year: number; value: number }[];
}
const productMemo = new Map<string, Promise<ProductTrade>>();
/** Exporters, importers and main routes of one product (cached per session). */
export function productTrade(hs: string): Promise<ProductTrade> {
  let p = productMemo.get(hs);
  if (!p) {
    p = invoke<RawProduct>("product_trade", { hs }).then((r) => ({
      hs: r.hs,
      exporters: r.exporters.flatMap((e) => {
        const iso3 = ctToIso3(e.reporter);
        return iso3 ? [{ iso3, year: e.year, value: e.value, share: e.total ? Math.min(1, e.value / e.total) : null }] : [];
      }),
      importers: r.importers.flatMap((e) => {
        const iso3 = ctToIso3(e.reporter);
        return iso3 ? [{ iso3, year: e.year, value: e.value }] : [];
      }),
      routes: r.routes.flatMap((e) => {
        const from = ctToIso3(e.from), to = ctToIso3(e.to);
        return from && to ? [{ from, to, year: e.year, value: e.value }] : [];
      }),
    }));
    productMemo.set(hs, p);
    p.catch(() => productMemo.delete(hs));
  }
  return p;
}

// ---------- One product over ten years (the Product tab's time slider) ----------

export interface ProductHistory {
  hs: string;
  years: number[];
  /** Countries reporting their exports, per year (recent years fill in late). */
  reporting: Record<number, number>;
  byYear: Record<number, ProductTrade>;
}
interface RawHistory {
  hs: string;
  years: number[];
  exporters: { reporter: number; year: number; value: number }[];
  importers: { reporter: number; year: number; value: number }[];
  routes: { from: number; to: number; year: number; value: number }[];
}
const historyMemo = new Map<string, Promise<ProductHistory>>();
export function productHistory(hs: string): Promise<ProductHistory> {
  let p = historyMemo.get(hs);
  if (!p) {
    p = invoke<RawHistory>("product_history", { hs }).then((r) => {
      const byYear: Record<number, ProductTrade> = {};
      const reporting: Record<number, number> = {};
      for (const y of r.years) byYear[y] = { hs: r.hs, exporters: [], importers: [], routes: [] };
      for (const e of r.exporters) {
        const iso3 = ctToIso3(e.reporter);
        if (!iso3 || !byYear[e.year]) continue;
        byYear[e.year].exporters.push({ iso3, year: e.year, value: e.value, share: null });
        reporting[e.year] = (reporting[e.year] ?? 0) + 1;
      }
      for (const e of r.importers) {
        const iso3 = ctToIso3(e.reporter);
        if (iso3 && byYear[e.year]) byYear[e.year].importers.push({ iso3, year: e.year, value: e.value });
      }
      for (const e of r.routes) {
        const from = ctToIso3(e.from), to = ctToIso3(e.to);
        if (from && to && byYear[e.year]) byYear[e.year].routes.push({ from, to, year: e.year, value: e.value });
      }
      for (const t of Object.values(byYear)) {
        t.exporters.sort((a, b) => b.value - a.value);
        t.importers.sort((a, b) => b.value - a.value);
        t.routes.sort((a, b) => b.value - a.value);
      }
      return { hs: r.hs, years: r.years, reporting, byYear };
    });
    historyMemo.set(hs, p);
    p.catch(() => historyMemo.delete(hs));
  }
  return p;
}
