// One country's regions for the current Regions view: data, shapes, the
// chosen level and year, values, and which shape shows which region.
import { useEffect, useMemo, useState } from "react";
import { useStore } from "../state/store";
import {
  bestYear, levelsOf, matchShapes, regionMetric, regionsApi, valueAt,
  type RegionalData, type RegionSeries, type RegionShape,
} from "./regions";

export interface RegionViewData {
  iso3: string | null;
  data: RegionalData | null;
  shapes: RegionShape[] | null;
  loadingData: boolean;
  loadingShapes: boolean;
  error: string | null;
  levels: string[];
  level: string | null;
  years: number[];
  year: number | null;
  /** Regions of the level, with their value for the year (may be undefined). */
  regions: { row: RegionSeries; value: number | undefined }[];
  /** The country's own figure, from the source or summed for additive metrics. */
  national: number | undefined;
  /** For each shape, the region code it shows (null = no match). */
  match: (string | null)[];
}

export function useRegionView(iso3: string | null): RegionViewData {
  const rv = useStore((s) => s.regionView);
  const [data, setData] = useState<RegionalData | null>(null);
  const [shapes, setShapes] = useState<RegionShape[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [loadingShapes, setLoadingShapes] = useState(false);

  useEffect(() => {
    if (!iso3) return;
    let alive = true;
    setData(null);
    setError(null);
    setLoadingData(true);
    regionsApi.data(rv.metric, iso3).then(
      (d) => alive && (setData(d), setLoadingData(false)),
      (e) => alive && (setError(String(e)), setLoadingData(false)),
    );
    return () => {
      alive = false;
    };
  }, [iso3, rv.metric]);

  useEffect(() => {
    if (!iso3) return;
    let alive = true;
    setShapes(null);
    setLoadingShapes(true);
    regionsApi.shapes(iso3).then(
      (s) => alive && (setShapes(s), setLoadingShapes(false)),
      () => alive && (setShapes([]), setLoadingShapes(false)),
    );
    return () => {
      alive = false;
    };
  }, [iso3]);

  const derived = useMemo(() => {
    const levels = data ? levelsOf(data) : [];
    const level = rv.level && levels.includes(rv.level as never) ? rv.level : levels[0] ?? null;
    const rows = data?.rows.filter((r) => r.level === level) ?? [];
    const years = [...new Set(rows.flatMap((r) => r.points.map((p) => p[0])))].sort((a, b) => b - a);
    const year = rv.year != null && years.includes(rv.year) ? rv.year : bestYear(rows);
    const regions = rows.map((row) => ({ row, value: year == null ? undefined : valueAt(row, year) }));
    const ctry = data?.rows.find((r) => r.level === "CTRY");
    let national = ctry && year != null ? valueAt(ctry, year) : undefined;
    if (national == null && regionMetric(rv.metric).additive) {
      const vals = regions.map((r) => r.value).filter((v): v is number => v != null);
      national = vals.length ? vals.reduce((a, b) => a + b, 0) : undefined;
    }
    return { levels, level, years, year, regions, national };
  }, [data, rv.level, rv.year, rv.metric]);

  const match = useMemo(
    () => (shapes && data && derived.level ? matchShapes(shapes, data.rows, derived.level) : []),
    [shapes, data, derived.level],
  );

  return { iso3, data, shapes, loadingData, loadingShapes, error, match, ...derived };
}
