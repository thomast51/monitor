// Phase 3 data: flow layers for the globe and the Flows panel.
import { invoke } from "@tauri-apps/api/core";
import isoCountries from "i18n-iso-countries";
import { BY_ISO } from "./countries";

export type LayerKey = "lanes" | "choke" | "cables" | "oil" | "lng" | "trade";

export const LAYERS: { key: LayerKey; label: string; hint: string }[] = [
  { key: "lanes", label: "Shipping lanes", hint: "Major, middle and minor sea routes" },
  { key: "choke", label: "Chokepoints", hint: "Straits and canals that carry most seaborne oil" },
  { key: "oil", label: "Crude oil", hint: "Crude oil imports of the 16 largest buyers, by supplier" },
  { key: "lng", label: "LNG", hint: "Liquefied natural gas imports of the largest buyers" },
  { key: "trade", label: "Trade", hint: "Top export and import partners of the focused country" },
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
