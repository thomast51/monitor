// Statistics by region inside one country (OECD, then DOSE), and matching
// them to the map's region shapes (Natural Earth admin-1).
import { invoke } from "@tauri-apps/api/core";
import type { Unit } from "./metrics";

export type RegionMetric = "gdp" | "gdp_pc" | "pop" | "unemp" | "life" | "agri" | "industry" | "services";
export type RegionLevel = "TL2" | "TL3";

export const REGION_METRICS: { key: RegionMetric; label: string; unit: Unit; additive: boolean; note?: string; worse?: "high" }[] = [
  { key: "gdp", label: "GDP", unit: "usd", additive: true, note: "US dollars at purchasing power parity" },
  { key: "gdp_pc", label: "GDP per person", unit: "usd", additive: false, note: "US dollars at purchasing power parity" },
  { key: "pop", label: "Population", unit: "count", additive: true },
  { key: "unemp", label: "Unemployment rate", unit: "pct", additive: false, worse: "high" },
  { key: "life", label: "Life expectancy", unit: "years", additive: false },
  { key: "agri", label: "Agriculture, % of output", unit: "pct", additive: false },
  { key: "industry", label: "Industry, % of output", unit: "pct", additive: false, note: "Industry and construction (DOSE: manufacturing)" },
  { key: "services", label: "Services, % of output", unit: "pct", additive: false },
];
export const regionMetric = (k: RegionMetric) => REGION_METRICS.find((m) => m.key === k)!;

export interface RegionSeries {
  code: string;
  name: string;
  level: "CTRY" | "TL2" | "TL3" | "ADM1";
  points: [number, number][];
}
export interface RegionalData { source: string; metric: RegionMetric; rows: RegionSeries[] }
export interface RegionShape {
  name: string;
  names: string[];
  parent: string;
  lat: number;
  lng: number;
  polygons: [number, number][][][];
}

const memo = new Map<string, Promise<unknown>>();
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  let p = memo.get(key) as Promise<T> | undefined;
  if (!p) {
    p = load();
    memo.set(key, p);
    p.catch(() => memo.delete(key));
  }
  return p;
}

export const regionsApi = {
  data: (metric: RegionMetric, iso3: string) =>
    once(`d:${metric}:${iso3}`, () => invoke<RegionalData>("regional_data", { metric, iso3 })),
  shapes: (iso3: string) => once(`s:${iso3}`, () => invoke<RegionShape[]>("region_shapes", { iso3 })),
};

// ---------- Levels and years ----------

/** Levels present in the data, coarsest first; DOSE has a single level. */
export function levelsOf(d: RegionalData): ("TL2" | "TL3" | "ADM1")[] {
  const has = new Set(d.rows.map((r) => r.level));
  return (["TL2", "TL3", "ADM1"] as const).filter((l) => has.has(l));
}

export const levelLabel = (l: string) => (l === "TL2" ? "Large regions" : l === "TL3" ? "Smaller areas" : "Regions");

/** Latest year that most regions of the level report. */
export function bestYear(rows: RegionSeries[]): number | null {
  const count = new Map<number, number>();
  for (const r of rows) for (const [y] of r.points) count.set(y, (count.get(y) ?? 0) + 1);
  if (!count.size) return null;
  const max = Math.max(...count.values());
  return Math.max(...[...count.entries()].filter(([, n]) => n >= max * 0.8).map(([y]) => y));
}

export const valueAt = (r: RegionSeries, year: number) => r.points.find((p) => p[0] === year)?.[1];

// ---------- Matching regions to shapes ----------

const STOP = /\b(region|regione|province|provincia|state|of|the|prefecture|oblast|krai|kray|republic|autonomous|county|voivodeship|departement|land|federal|district|capital|metropolitan|city)\b/g;
export function norm(s: string) {
  return (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(STOP, "")
    .replace(/[^a-z]/g, "");
}

/** For each shape, the code of the region it belongs to at this level. */
export function matchShapes(shapes: RegionShape[], rows: RegionSeries[], level: string): (string | null)[] {
  const at = rows.filter((r) => r.level === level);
  const byName = new Map<string, string>();
  for (const r of at) {
    const n = norm(r.name);
    if (n && !byName.has(n)) byName.set(n, r.code);
  }
  // Smaller areas, to reach large regions through their codes (FR101 → FR10).
  const tl3 = new Map<string, string>();
  if (level === "TL2") for (const r of rows.filter((x) => x.level === "TL3")) tl3.set(norm(r.name), r.code);
  const tl2Codes = at.map((r) => r.code).sort((a, b) => b.length - a.length);

  return shapes.map((s) => {
    const names = [s.name, ...s.names].map(norm).filter(Boolean);
    for (const n of names) if (byName.has(n)) return byName.get(n)!;
    if (level === "TL2") {
      for (const n of names) {
        const c3 = tl3.get(n);
        const parent = c3 && tl2Codes.find((c) => c3.startsWith(c));
        if (parent) return parent;
      }
      const p = norm(s.parent);
      if (p && byName.has(p)) return byName.get(p)!;
    }
    // Last resort: a unique name containing, or contained in, the shape's.
    const n0 = norm(s.name);
    if (n0.length >= 5) {
      const hits = [...byName.entries()].filter(([n]) => n.length >= 5 && (n.includes(n0) || n0.includes(n)));
      if (hits.length === 1) return hits[0][1];
    }
    return null;
  });
}
