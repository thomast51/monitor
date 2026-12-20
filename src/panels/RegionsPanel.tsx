// Regions: how a metric splits across the focused country's regions. The
// globe shows the same regions while this panel is open.
import { useCsv } from "../lib/csvExport";
import { useEffect, useMemo, useRef, useState } from "react";
import type { EChartsOption } from "echarts";
import { useStore, useStoreApi } from "../state/store";
import { CountrySearch } from "../components/CountrySearch";
import { useRegionView } from "../lib/regionHooks";
import { levelLabel, REGION_METRICS, regionMetric, type RegionMetric } from "../lib/regions";
import { countryName } from "../lib/countries";
import { fmtAxis, fmtValue } from "../lib/format";
import * as C from "../lib/color";
import { EChart } from "../charts/EChart";
import { Loader } from "../components/Loader";
import { REGION_PICK } from "../globe/RegionOverlay";
import { useSize } from "../lib/hooks";

export function RegionsPanel() {
  const store = useStoreApi();
  const focus = useStore((s) => s.focus);
  const rv = useStore((s) => s.regionView);
  const setRegionView = useStore((s) => s.setRegionView);
  const v = useRegionView(focus);
  const metric = regionMetric(rv.metric);
  const [picked, setPicked] = useState<string | null>(null);
  useCsv("regions", () =>
    focus
      ? {
          name: `regions-${focus}-${metric?.label ?? rv.metric}-${v.level ?? ""}-${v.year ?? ""}`,
          columns: ["region", "code", "level", "year", `${metric?.label ?? rv.metric} (${metric?.unit ?? ""})`],
          rows: v.regions.map((r) => [r.row.name, r.row.code, r.row.level, v.year, r.value]),
        }
      : null,
  );
  const listRef = useRef<HTMLDivElement>(null);

  // The globe shows regions while this panel is visible (a tab hidden
  // behind another keeps it mounted, at zero size).
  const [rootRef, size] = useSize<HTMLDivElement>();
  const visible = size.w > 0 && size.h > 0;
  useEffect(() => {
    store.getState().setRegionView({ active: visible });
  }, [visible]);
  useEffect(() => () => store.getState().setRegionView({ active: false }), []);
  useEffect(() => setPicked(null), [focus]);
  // Frame the country once its regions are known (zoomed to its size).
  useEffect(() => {
    if (!focus || !visible || !v.shapes?.length) return;
    // Middle 80% of areas: overseas parts (French Guiana, Hawaii…) would
    // otherwise zoom far out.
    const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)];
    const lats = v.shapes.map((s) => s.lat);
    const lngs = v.shapes.map((s) => s.lng);
    const lat = q(lats, 0.5);
    const span = Math.max(q(lats, 0.9) - q(lats, 0.1), (q(lngs, 0.9) - q(lngs, 0.1)) * Math.cos((lat * Math.PI) / 180));
    store.getState().flyToPoint(lat, q(lngs, 0.5), Math.min(1.6, Math.max(0.3, span / 22)));
  }, [focus, visible, v.shapes]);

  // A click on a region on the globe selects its row here.
  useEffect(() => {
    const f = (e: Event) => setPicked((e as CustomEvent<string>).detail);
    window.addEventListener(REGION_PICK, f);
    return () => window.removeEventListener(REGION_PICK, f);
  }, []);
  useEffect(() => {
    if (picked) listRef.current?.querySelector(`[data-code="${CSS.escape(picked)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [picked]);

  const ranked = useMemo(
    () => v.regions.filter((r) => r.value != null).sort((a, b) => b.value! - a.value!),
    [v.regions],
  );
  const max = ranked[0]?.value ?? 1;
  const min = ranked[ranked.length - 1]?.value;

  // Where each region sits on the map: the middle of its matched shapes.
  const centres = useMemo(() => {
    const acc = new Map<string, [number, number, number]>();
    v.shapes?.forEach((s, i) => {
      const c = v.match[i];
      if (!c) return;
      const a = acc.get(c) ?? [0, 0, 0];
      acc.set(c, [a[0] + s.lat, a[1] + s.lng, a[2] + 1]);
    });
    return new Map([...acc].map(([c, [la, ln, n]]) => [c, [la / n, ln / n] as [number, number]]));
  }, [v.shapes, v.match]);

  const pick = (code: string) => {
    setPicked(code);
    const c = centres.get(code);
    if (c) store.getState().flyToPoint(c[0], c[1]);
  };

  const treemap = useMemo((): EChartsOption | null => {
    if (!metric.additive || !ranked.length || !v.national) return null;
    const scale = C.makeScale(ranked.map((r) => r.value!), C.scaleKind(metric));
    return {
      tooltip: { formatter: (p) => { const d = (p as unknown as { data: { name: string; value: number } }).data; return `<b>${d.name}</b><br/>${fmtValue(d.value, metric.unit)} · ${((d.value / v.national!) * 100).toFixed(1)}%`; } },
      series: [{
        type: "treemap", roam: false, nodeClick: false, breadcrumb: { show: false },
        width: "100%", height: "100%", top: 0, left: 0,
        itemStyle: { borderColor: C.PAPER, borderWidth: 1, gapWidth: 1 },
        label: {
          show: true, overflow: "truncate",
          formatter: (p) => { const d = (p as unknown as { data: { name: string; value: number } }).data; return `${d.name}\n${((d.value / v.national!) * 100).toFixed(1)}%`; },
          fontFamily: "IBM Plex Sans Condensed", fontSize: 11, lineHeight: 14,
        },
        data: ranked.map((r) => {
          const bg = scale.color(r.value!);
          return { name: r.row.name, value: r.value!, itemStyle: { color: bg, borderColor: r.row.code === picked ? C.VERMILION : C.PAPER, borderWidth: r.row.code === picked ? 3 : 1 }, label: { color: luminance(bg) > 150 ? C.INK : "#F7F2E8" } };
        }),
      }],
    };
  }, [ranked, v.national, metric, picked]);

  const trend = useMemo((): EChartsOption | null => {
    const top = ranked.slice(0, 6);
    if (top.length < 2) return null;
    const years = [...new Set(top.flatMap((r) => r.row.points.map((p) => p[0])))].sort((a, b) => a - b);
    const lead = picked && !top.some((r) => r.row.code === picked) ? v.regions.find((r) => r.row.code === picked) : undefined;
    const series = [...top, ...(lead ? [lead] : [])];
    return {
      grid: { left: 4, right: 12, top: 30, bottom: 4, containLabel: true },
      legend: { top: 0, left: 0, itemWidth: 14, itemHeight: 2, type: "scroll" },
      tooltip: { trigger: "axis", valueFormatter: (x) => fmtValue(x as number, metric.unit) },
      xAxis: { type: "category", data: years, boundaryGap: false },
      yAxis: { type: "value", scale: true, axisLabel: { formatter: (x: number) => fmtAxis(x, metric.unit) } },
      series: series.map((r, i) => {
        const m = new Map(r.row.points);
        const hot = r.row.code === picked;
        const color = hot ? C.VERMILION : C.SERIES[i % C.SERIES.length];
        return { name: r.row.name, type: "line", symbol: "none", data: years.map((y) => m.get(y) ?? null), lineStyle: { color, width: hot ? 2.5 : 1.5 }, itemStyle: { color }, z: hot ? 5 : 2 };
      }),
    };
  }, [ranked, v.regions, metric, picked]);

  if (!focus) {
    return (
      <div className="panel empty" ref={rootRef}>
        <p className="empty-title">No country selected</p>
        <p>Find a country, or click one on a linked globe, to see its regions.</p>
        <CountrySearch className="empty-search" />
      </div>
    );
  }

  const loading = v.loadingData && !v.data;
  const top = ranked[0];
  return (
    <div className="panel regions" ref={rootRef}>
      <header className="regions-head">
        <CountrySearch placeholder="Another country…" />
        <div className="kicker">Regions · {focus}</div>
        <h1>{countryName(focus)}</h1>
        <div className="regions-controls">
          <select value={rv.metric} onChange={(e) => setRegionView({ metric: e.target.value as RegionMetric, year: null })}>
            {REGION_METRICS.map((m) => (
              <option key={m.key} value={m.key}>{m.label}</option>
            ))}
          </select>
          {v.levels.length > 1 && (
            <div className="seg small">
              {v.levels.map((l) => (
                <button key={l} className={v.level === l ? "on" : ""} onClick={() => setRegionView({ level: l, year: null })}>
                  {levelLabel(l)}
                </button>
              ))}
            </div>
          )}
          {v.years.length > 0 && (
            <select value={v.year ?? ""} onChange={(e) => setRegionView({ year: +e.target.value })}>
              {v.years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          )}
        </div>
      </header>

      {loading && <Loader label={`Loading ${metric.label.toLowerCase()} by region… (the first time downloads the dataset)`} />}
      {v.error && <p className="err pad">{v.error}</p>}
      {v.data && !v.data.rows.length && (
        <p className="pad muted">
          No regional figures for {countryName(focus)}. The OECD covers about 50 countries; DOSE adds about 80 more, up to 2019.
        </p>
      )}

      {v.data && v.data.rows.length > 0 && (
        <div className="scroll regions-body" ref={listRef}>
          <section className="figures regions-figs">
            <div className="figure">
              <div className="fig-label">{countryName(focus)}</div>
              <div className="fig-value">{fmtValue(v.national, metric.unit)}</div>
              <div className="fig-sub">{v.year}</div>
            </div>
            <div className="figure">
              <div className="fig-label">Highest</div>
              <div className="fig-value">{fmtValue(top?.value, metric.unit)}</div>
              <div className="fig-sub">{top?.row.name ?? "–"}{metric.additive && top?.value && v.national ? ` · ${((top.value / v.national) * 100).toFixed(1)}%` : ""}</div>
            </div>
            <div className="figure">
              <div className="fig-label">{metric.additive ? "Top 3 regions" : "Lowest"}</div>
              <div className="fig-value">
                {metric.additive
                  ? v.national ? `${((ranked.slice(0, 3).reduce((a, r) => a + r.value!, 0) / v.national) * 100).toFixed(0)}%` : "–"
                  : fmtValue(min, metric.unit)}
              </div>
              <div className="fig-sub">{metric.additive ? `of the country, of ${ranked.length} regions` : ranked[ranked.length - 1]?.row.name ?? "–"}</div>
            </div>
          </section>

          {treemap && (
            <>
              <div className="section-title">Share of {countryName(focus)}</div>
              <EChart option={treemap} className="chart regions-treemap" />
            </>
          )}

          <div className="section-title">
            {levelLabel(v.level ?? "")} <span className="muted">· {metric.label.toLowerCase()}, {v.year}{metric.additive ? ", share of the country" : ", gap to the national figure"} · click to locate</span>
          </div>
          <table className="grid-table dense regions-table">
            <tbody>
              {ranked.map((r, i) => {
                const rel = v.national ? (metric.additive ? (r.value! / v.national) * 100 : (r.value! / v.national - 1) * 100) : null;
                return (
                  <tr key={r.row.code} data-code={r.row.code} className={r.row.code === picked ? "picked" : ""} onClick={() => pick(r.row.code)}>
                    <td className="num muted">{i + 1}</td>
                    <td>
                      {r.row.name}
                      {!centres.has(r.row.code) && <span className="muted" title="Not matched to a map area"> ·</span>}
                    </td>
                    <td className="bar-col"><i style={{ width: `${Math.max(0, (r.value! / max) * 100)}%`, background: r.row.code === picked ? "var(--vermilion)" : "var(--ink)" }} /></td>
                    <td className="num">{fmtValue(r.value, metric.unit)}</td>
                    <td className="num muted">
                      {rel == null ? "" : metric.additive ? `${rel.toFixed(1)}%` : `${rel >= 0 ? "+" : ""}${rel.toFixed(0)}%`}
                    </td>
                  </tr>
                );
              })}
              {v.regions.filter((r) => r.value == null).length > 0 && (
                <tr className="muted">
                  <td />
                  <td colSpan={4}>
                    No {v.year} figure: {v.regions.filter((r) => r.value == null).map((r) => r.row.name).join(", ")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          {trend && (
            <>
              <div className="section-title">Over time <span className="muted">· top {Math.min(6, ranked.length)} regions</span></div>
              <EChart option={trend} className="chart regions-trend" />
            </>
          )}
          <p className="muted small-note">
            {v.data.source}{metric.note ? ` · ${v.data.source.startsWith("DOSE") ? (metric.unit === "usd" ? "current US dollars" : "manufacturing only") : metric.note}` : ""} · {v.match.filter(Boolean).length} of {v.shapes?.length ?? 0} map areas matched to a region
          </p>
        </div>
      )}
    </div>
  );
}

function luminance(hex: string) {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b;
}
