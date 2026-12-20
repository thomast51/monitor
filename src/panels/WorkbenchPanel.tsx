// Workbench: build a chart from metrics × countries × chart type, and draw on it.
import { useCsv } from "../lib/csvExport";
import { useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { useStore, type WorkbenchKind, useStoreApi } from "../state/store";
import { useIndicator } from "../lib/hooks";
import type { IndicatorData } from "../lib/api";
import { BY_ISO, GROUPS, countryName, searchCountries } from "../lib/countries";
import { METRICS, metricByCode, type Metric } from "../lib/metrics";
import { fmtAxis, fmtValue } from "../lib/format";
import * as C from "../lib/color";
import { EChart } from "../charts/EChart";
import { Loader } from "../components/Loader";

type Kind = WorkbenchKind;
const KINDS: { key: Kind; label: string; hint: string }[] = [
  { key: "line", label: "Line", hint: "Values over time; a second metric goes on the right axis (dashed)" },
  { key: "indexed", label: "Indexed", hint: "Each country = 100 in the first year shown, to compare growth" },
  { key: "stacked", label: "Stacked", hint: "Stacked areas, for totals such as GDP or population" },
  { key: "bar", label: "Bar", hint: "Latest value in the year range, sorted" },
  { key: "scatter", label: "Scatter", hint: "Metric A against metric B, one dot per country" },
];
const QUICK_GROUPS = ["G7", "G20", "EU", "BRICS", "ASEAN", "OPEC"];
const POP = "SP.POP.TOTL";

/** Value in the latest year that is within [from, to]. */
function latestIn(series: [number, number][] | undefined, from: number | null, to: number | null): [number, number] | null {
  if (!series) return null;
  for (let i = series.length - 1; i >= 0; i--) {
    const [y, v] = series[i];
    if ((to == null || y <= to) && (from == null || y >= from) && Number.isFinite(v)) return [y, v];
  }
  return null;
}

export function WorkbenchPanel() {
  const store = useStoreApi();
  const globalMetric = useStore((s) => s.metric);
  const selection = useStore((s) => s.selection);
  const range = useStore((s) => s.range);
  const { setSelection, setRange, select } = store.getState();

  // Kept in the shared store: survives theme switches and pop-outs.
  const wb = useStore((s) => s.workbench);
  const setWb = store.getState().setWorkbench;
  const codeA = wb.a ?? globalMetric;
  const { b: codeB, kind, log, sizeByPop } = wb;
  const setCodeA = (a: string) => setWb({ a });
  const setCodeB = (b: string) => setWb({ b });
  const setKind = (k: Kind) => setWb({ kind: k });
  const setLog = (l: boolean) => setWb({ log: l });
  const setSizeByPop = (v: boolean) => setWb({ sizeByPop: v });
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);

  const A = metricByCode(codeA);
  const B = codeB ? metricByCode(codeB) : undefined;
  const a = useIndicator(codeA);
  const b = useIndicator(codeB || null);
  const pop = useIndicator(kind === "scatter" && sizeByPop ? POP : null);
  const [from, to] = range;
  const inRange = (y: number) => (from == null || y >= from) && (to == null || y <= to);

  const needsB = kind === "scatter" && !B;
  const loading = a.loading || b.loading || pop.loading;

  const built = useMemo(
    () => build({ kind, A, B, a: a.data, b: b.data, pop: pop.data, selection, from, to, log, inRange }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, A, B, a.data, b.data, pop.data, selection, from, to, log],
  );

  useCsv("workbench", () => (built?.csv ? { name: `workbench-${kind}`, columns: [], rows: [], csv: built.csv } : null));

  const suggestions = query.trim() ? searchCountries(query, 6).filter((c) => !selection.includes(c)) : [];
  const add = (iso: string) => {
    select(iso, "add");
    setQuery("");
  };

  const copy = async () => {
    if (!built?.csv) return;
    await navigator.clipboard.writeText(built.csv);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const yearInput = (v: number | null, set: (n: number | null) => void, ph: string) => (
    <input
      className="year"
      placeholder={ph}
      value={v ?? ""}
      onChange={(e) => {
        const n = parseInt(e.target.value, 10);
        set(Number.isFinite(n) && n > 1900 ? n : null);
      }}
    />
  );

  return (
    <div className="panel workbench">
      <div className="toolbar wb-row">
        <label className="wb-field">
          <span>A</span>
          <MetricSelect value={codeA} onChange={setCodeA} />
        </label>
        <label className="wb-field">
          <span>B</span>
          <MetricSelect value={codeB} onChange={setCodeB} allowNone />
        </label>
        <div className="seg">
          {KINDS.map((k) => (
            <button key={k.key} className={kind === k.key ? "on" : ""} title={k.hint} onClick={() => setKind(k.key)}>
              {k.label}
            </button>
          ))}
        </div>
        <span className="muted">Years</span>
        {yearInput(from, (n) => setRange([n, to]), "1960")}
        <span className="muted">–</span>
        {yearInput(to, (n) => setRange([from, n]), "now")}
        <label className="check" title={kind === "scatter" ? "Logarithmic horizontal axis" : "Logarithmic value axis"}>
          <input type="checkbox" checked={log} onChange={(e) => setLog(e.target.checked)} /> {kind === "scatter" ? "Log X" : "Log"}
        </label>
        {kind === "scatter" && (
          <label className="check">
            <input type="checkbox" checked={sizeByPop} onChange={(e) => setSizeByPop(e.target.checked)} /> Size by population
          </label>
        )}
        <button onClick={copy} disabled={!built?.csv} title="Copy the chart's data as CSV">
          {copied ? "Copied" : "Copy data"}
        </button>
      </div>

      <div className="toolbar wb-row wb-countries">
        <span className="muted">{kind === "scatter" ? "Highlight" : "Countries"}</span>
        {selection.map((iso) => (
          <span key={iso} className="chip" onClick={() => select(iso, "toggle")} title="Remove">
            {countryName(iso)} ×
          </span>
        ))}
        <span className="wb-add">
          <input
            placeholder="Add a country…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && suggestions[0] && add(suggestions[0])}
          />
          {suggestions.length > 0 && (
            <span className="wb-suggest">
              {suggestions.map((iso) => (
                <button key={iso} onClick={() => add(iso)}>
                  {countryName(iso)}
                </button>
              ))}
            </span>
          )}
        </span>
        {QUICK_GROUPS.map((g) => (
          <button key={g} className="chip muted" title={GROUPS[g]?.label} onClick={() => setSelection(GROUPS[g].members)}>
            {g}
          </button>
        ))}
        {selection.length > 0 && (
          <button className="chip muted" onClick={() => setSelection([])}>
            Clear
          </button>
        )}
      </div>

      <div className="wb-body">
        {loading && <Loader overlay label="Loading World Bank data…" />}
        {a.error && <p className="err pad">{a.error}</p>}
        {needsB ? (
          <Empty title="Pick a metric B">A scatter plots metric A (across) against metric B (up), one dot per country.</Empty>
        ) : !selection.length && kind !== "scatter" ? (
          <Empty title="Add countries">Select them on the globe, type a name above, or pick a group.</Empty>
        ) : built ? (
          <>
            <div className="wb-title">
              <b>{built.title}</b>
              <span className="muted">{built.subtitle}</span>
            </div>
            <EChart
              option={built.option}
              className="chart wb-chart"
            />
          </>
        ) : null}
      </div>
    </div>
  );
}

function Empty({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      <p>{children}</p>
    </div>
  );
}

function MetricSelect({ value, onChange, allowNone }: { value: string; onChange: (c: string) => void; allowNone?: boolean }) {
  const groups = useMemo(() => {
    const out = new Map<string, Metric[]>();
    for (const m of METRICS) out.set(m.group, [...(out.get(m.group) ?? []), m]);
    return [...out.entries()];
  }, []);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {allowNone && <option value="">—</option>}
      {groups.map(([g, ms]) => (
        <optgroup key={g} label={g}>
          {ms.map((m) => (
            <option key={m.code} value={m.code}>
              {m.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

// ---------- Chart construction ----------

interface BuildArgs {
  kind: Kind;
  A?: Metric;
  B?: Metric;
  a: IndicatorData | null;
  b: IndicatorData | null;
  pop: IndicatorData | null;
  selection: string[];
  from: number | null;
  to: number | null;
  log: boolean;
  inRange: (y: number) => boolean;
}

interface Built {
  title: string;
  subtitle: string;
  option: EChartsOption;
  csv: string;
}

function build(p: BuildArgs): Built | null {
  const { kind, A, B, a, b, selection, log } = p;
  if (!A || !a) return null;
  const color = (i: number) => C.SERIES[i % C.SERIES.length];
  const span = `${p.from ?? "first"}–${p.to ?? "latest"}`;
  const source = `World Bank${a.updated ? `, updated ${a.updated}` : ""}`;

  if (kind === "scatter") {
    if (!B || !b) return null;
    const pts: { iso: string; x: number; y: number; yx: number; yy: number; pop: number | null }[] = [];
    for (const iso of BY_ISO.keys()) {
      const x = latestIn(a.series[iso], p.from, p.to);
      const y = latestIn(b.series[iso], p.from, p.to);
      if (!x || !y) continue;
      if (log && x[1] <= 0) continue;
      pts.push({ iso, x: x[1], y: y[1], yx: x[0], yy: y[0], pop: latestIn(p.pop?.series[iso], null, p.to)?.[1] ?? null });
    }
    const maxPop = Math.max(1, ...pts.map((q) => q.pop ?? 0));
    const size = (q: (typeof pts)[number]) => (p.pop && q.pop ? 5 + 34 * Math.sqrt(q.pop / maxPop) : 7);
    const sel = new Set(selection);
    const toItem = (q: (typeof pts)[number], hi: boolean) => ({
      name: countryName(q.iso),
      value: [q.x, q.y],
      symbolSize: size(q),
      itemStyle: hi
        ? { color: C.alpha(C.VERMILION, 0.75), borderColor: C.VERMILION, borderWidth: 1 }
        : { color: C.alpha(C.INK, 0.14), borderColor: C.alpha(C.INK, 0.45), borderWidth: 0.6 },
      label: hi ? { show: true, formatter: countryName(q.iso), position: "right" as const, fontFamily: "IBM Plex Sans Condensed", fontSize: 11, color: C.INK } : undefined,
      iso: q.iso,
      years: [q.yx, q.yy],
    });
    // Log applies to the horizontal axis only (incomes, GDP); most metrics
    // on the vertical axis (rates, years) read better linear.
    const axis = (m: Metric, isX: boolean) => ({
      type: (log && isX ? "log" : "value") as "log" | "value",
      scale: true,
      name: m.label,
      nameLocation: "middle" as const,
      axisLabel: { formatter: (v: number) => fmtAxis(v, m.unit) },
    });
    return {
      title: `${A.label} vs ${B.label}`,
      subtitle: `${pts.length} countries · latest year in ${span}${p.pop ? " · dot area ∝ population" : ""} · ${source}`,
      option: {
        grid: { left: 34, right: 30, top: 16, bottom: 30, containLabel: true },
        tooltip: {
          trigger: "item",
          formatter: (prm: unknown) => {
            const d = (prm as { data: ReturnType<typeof toItem> }).data;
            return `<b>${d.name}</b><br/>${A.label}: ${fmtValue(d.value[0], A.unit)} (${d.years[0]})<br/>${B.label}: ${fmtValue(d.value[1], B.unit)} (${d.years[1]})`;
          },
        },
        xAxis: { ...axis(A, true), nameGap: 26, splitLine: { show: true, lineStyle: { color: C.RULE, width: 0.75 } } },
        yAxis: { ...axis(B, false), nameGap: 44, nameRotate: 90 },
        series: [
          { type: "scatter", data: pts.filter((q) => !sel.has(q.iso)).map((q) => toItem(q, false)), z: 1 },
          { type: "scatter", data: pts.filter((q) => sel.has(q.iso)).map((q) => toItem(q, true)), z: 2 },
        ],
      },
      csv: ["country,iso3," + csvHead(A) + ",year_a," + csvHead(B) + ",year_b,population"]
        .concat(pts.map((q) => [csvName(q.iso), q.iso, q.x, q.yx, q.y, q.yy, q.pop ?? ""].join(",")))
        .join("\n"),
    };
  }

  if (kind === "bar") {
    const rows = selection
      .map((iso, i) => ({ iso, i, v: latestIn(a.series[iso], p.from, p.to) }))
      .filter((r): r is { iso: string; i: number; v: [number, number] } => !!r.v)
      .sort((x, y) => x.v[1] - y.v[1]);
    return {
      title: A.label,
      subtitle: `Latest value in ${span} · ${source}`,
      option: {
        grid: { left: 4, right: 70, top: 8, bottom: 4, containLabel: true },
        tooltip: { trigger: "item", formatter: (prm: unknown) => { const d = prm as { name: string; value: number; dataIndex: number }; return `<b>${d.name}</b><br/>${fmtValue(d.value, A.unit)} (${rows[d.dataIndex].v[0]})`; } },
        xAxis: { type: log ? "log" : "value", axisLabel: { formatter: (v: number) => fmtAxis(v, A.unit) } },
        yAxis: { type: "category", data: rows.map((r) => countryName(r.iso)), axisTick: { show: false } },
        series: [
          {
            type: "bar",
            barMaxWidth: 18,
            data: rows.map((r) => ({ value: r.v[1], itemStyle: { color: color(r.i) } })),
            label: { show: true, position: "right", fontFamily: "IBM Plex Mono", fontSize: 10, color: C.INK, formatter: (q) => `${fmtValue(q.value as number, A.unit)} · ${rows[q.dataIndex].v[0]}` },
          },
        ],
      },
      csv: ["country,iso3,year," + csvHead(A)].concat(rows.map((r) => [csvName(r.iso), r.iso, r.v[0], r.v[1]].join(","))).join("\n"),
    };
  }

  // Time series: line, indexed, stacked.
  const seriesOf = (d: IndicatorData | null, iso: string) => (d?.series[iso] ?? []).filter(([y]) => p.inRange(y));
  const years = [...new Set(selection.flatMap((iso) => [...seriesOf(a, iso), ...(kind === "line" && B ? seriesOf(b, iso) : [])].map(([y]) => y)))].sort((x, y) => x - y);
  if (!years.length) return { title: A.label, subtitle: "No data in this year range", option: {}, csv: "" };

  const valuesOf = (d: IndicatorData | null, iso: string) => {
    const m = new Map(seriesOf(d, iso));
    let vals = years.map((y) => m.get(y) ?? null);
    if (kind === "indexed") {
      const base = vals.find((v) => v != null && v !== 0);
      vals = vals.map((v) => (v == null || base == null ? null : (v / base) * 100));
    }
    return vals;
  };
  const unitA = kind === "indexed" ? "index" : A.unit;
  const twoAxes = kind === "line" && !!B && !!b;
  // Each line formats its values in its own statistic's unit (with two
  // statistics, B's values must not be shown in A's unit).
  const fmtIn = (unit: Metric["unit"] | "index") => (v: unknown) => (v == null ? "–" : fmtValue(v as number, unit as Metric["unit"]));
  const series: EChartsOption["series"] = [];
  const csvCols: string[] = [];
  const csvData: (number | null)[][] = [];
  selection.forEach((iso, i) => {
    const vals = valuesOf(a, iso);
    series.push({
      name: countryName(iso) + (twoAxes ? ` · ${A.short}` : ""),
      type: "line",
      connectNulls: true,
      data: vals,
      tooltip: { valueFormatter: fmtIn(unitA) },
      lineStyle: { color: color(i), width: kind === "stacked" ? 1 : 1.75 },
      itemStyle: { color: color(i) },
      ...(kind === "stacked" ? { stack: "total", areaStyle: { color: C.alpha(color(i).startsWith("#") ? color(i) : "#888888", 0.55) } } : {}),
    });
    csvCols.push(`${iso} ${A.short}`);
    csvData.push(vals);
    if (twoAxes) {
      const vb = valuesOf(b, iso);
      series.push({
        name: countryName(iso) + ` · ${B!.short}`,
        type: "line",
        yAxisIndex: 1,
        connectNulls: true,
        data: vb,
        tooltip: { valueFormatter: fmtIn(B!.unit) },
        lineStyle: { color: color(i), type: "dashed", width: 1.25 },
        itemStyle: { color: color(i) },
      });
      csvCols.push(`${iso} ${B!.short}`);
      csvData.push(vb);
    }
  });

  const yAxis = (m: Metric | undefined, unit: Metric["unit"] | "index", idx: number) => ({
    type: (log ? "log" : "value") as "log" | "value",
    scale: kind !== "stacked",
    name: twoAxes ? m?.label : undefined,
    nameTextStyle: { align: (idx === 0 ? "left" : "right") as "left" | "right" },
    position: (idx === 0 ? "left" : "right") as "left" | "right",
    splitLine: { show: idx === 0, lineStyle: { color: C.RULE, width: 0.75 } },
    axisLabel: { formatter: (v: number) => fmtAxis(v, unit as Metric["unit"]) },
  });

  return {
    title:
      kind === "indexed" ? `${A.label}, indexed (first year = 100)` : twoAxes ? `${A.label} (solid) and ${B!.label} (dashed)` : kind === "stacked" ? `${A.label}, stacked` : A.label,
    subtitle: `${years[0]}–${years[years.length - 1]} · ${selection.length} countries · ${source}`,
    option: {
      grid: { left: 4, right: twoAxes ? 8 : 14, top: twoAxes ? 46 : 30, bottom: 4, containLabel: true },
      legend: { top: 0, left: 0, itemWidth: 14, itemHeight: 2, type: "scroll" },
      tooltip: {
        trigger: "axis",
        valueFormatter: fmtIn(unitA),
      },
      xAxis: { type: "category", data: years, boundaryGap: false },
      yAxis: twoAxes ? [yAxis(A, A.unit, 0), yAxis(B, B!.unit, 1)] : [yAxis(A, unitA, 0)],
      series,
    },
    csv: ["year," + csvCols.join(",")].concat(years.map((y, r) => [y, ...csvData.map((c) => c[r] ?? "")].join(","))).join("\n"),
  };
}

const csvHead = (m: Metric) => `"${m.label}"`;
const csvName = (iso: string) => `"${countryName(iso).replace(/"/g, "'")}"`;
