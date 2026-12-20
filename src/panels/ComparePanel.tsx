import { useMemo } from "react";
import { useCsv } from "../lib/csvExport";
import { openPanel } from "../workspace/dock";
import type { EChartsOption } from "echarts";
import { useStore, useStoreApi } from "../state/store";
import { useIndicator } from "../lib/hooks";
import { latest } from "../lib/api";
import { countryName } from "../lib/countries";
import { metricByCode } from "../lib/metrics";

const QUICK = ["G7", "G20", "EU", "BRICS", "ASEAN", "OPEC"];
import { fmtAxis, fmtValue } from "../lib/format";
import { SERIES } from "../lib/color";
import { EChart } from "../charts/EChart";
import { Loader } from "../components/Loader";
import { MetricSelect } from "../components/MetricSelect";
import { CountrySearch } from "../components/CountrySearch";
import { GROUPS } from "../lib/countries";

export function ComparePanel() {
  const store = useStoreApi();
  const selection = useStore((s) => s.selection);
  const metricCode = useStore((s) => s.metric);
  const type = useStore((s) => s.compareType);
  const range = useStore((s) => s.range);
  const { setCompareType, setRange, select, setSelection } = store.getState();
  const metric = metricByCode(metricCode);
  const { data, loading, error } = useIndicator(metricCode);

  const [from, to] = range;
  const inRange = (y: number) => (from == null || y >= from) && (to == null || y <= to);

  const rows = useMemo(() => {
    if (!data) return [];
    return selection.map((iso, i) => {
      const s = (data.series[iso] ?? []).filter(([y]) => inRange(y));
      const first = s[0];
      const last = latest(s);
      let change: string = "—";
      if (first && last && first[0] !== last[0]) {
        change =
          metric?.unit === "pct" || metric?.diverging
            ? `${last[1] - first[1] >= 0 ? "+" : ""}${(last[1] - first[1]).toFixed(1)} pp`
            : first[1] !== 0
              ? `${last[1] >= first[1] ? "+" : ""}${(((last[1] - first[1]) / Math.abs(first[1])) * 100).toFixed(0)}%`
              : "—";
      }
      return { iso, color: SERIES[i % SERIES.length], series: s, first, last, change };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, selection, from, to, metric]);

  // One row per year, one column per country.
  useCsv("compare", () => {
    const years = [...new Set(rows.flatMap((r) => r.series.map(([y]) => y)))].sort((a, b) => a - b);
    const at = rows.map((r) => new Map(r.series));
    return {
      name: `compare-${metric?.label ?? metricCode}`,
      columns: ["year", ...rows.map((r) => countryName(r.iso))],
      rows: years.map((y) => [y, ...at.map((m) => m.get(y))]),
    };
  });

  const option: EChartsOption | null = useMemo(() => {
    if (!rows.length) return null;
    const unit = metric?.unit;
    if (type === "bar") {
      const sorted = rows.filter((r) => r.last).sort((a, b) => a.last![1] - b.last![1]);
      return {
        grid: { left: 4, right: 56, top: 8, bottom: 4, containLabel: true },
        tooltip: { trigger: "item", valueFormatter: (v) => fmtValue(v as number, unit) },
        xAxis: { type: "value", axisLabel: { formatter: (v: number) => fmtAxis(v, unit) } },
        yAxis: { type: "category", data: sorted.map((r) => countryName(r.iso)), axisTick: { show: false } },
        series: [
          {
            type: "bar",
            barMaxWidth: 16,
            data: sorted.map((r) => ({ value: r.last![1], itemStyle: { color: r.color } })),
            label: { show: true, position: "right", fontFamily: "IBM Plex Mono", fontSize: 10, formatter: (p) => fmtValue(p.value as number, unit) },
          },
        ],
      };
    }
    const years = [...new Set(rows.flatMap((r) => r.series.map((p) => p[0])))].sort((a, b) => a - b);
    return {
      grid: { left: 4, right: 12, top: 28, bottom: 4, containLabel: true },
      legend: { top: 0, left: 0, itemWidth: 14, itemHeight: 2, type: "scroll" },
      tooltip: { trigger: "axis", valueFormatter: (v) => fmtValue(v as number, unit) },
      xAxis: { type: "category", data: years, boundaryGap: false },
      yAxis: { type: "value", scale: true, axisLabel: { formatter: (v: number) => fmtAxis(v, unit) } },
      series: rows.map((r) => {
        const m = new Map(r.series);
        return {
          name: countryName(r.iso),
          type: "line" as const,
          connectNulls: true,
          data: years.map((y) => m.get(y) ?? null),
          lineStyle: { color: r.color },
          itemStyle: { color: r.color },
        };
      }),
    };
  }, [rows, type, metric]);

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
    <div className="panel compare">
      <div className="toolbar">
        <MetricSelect className="toolbar-metric" />
        <div className="seg">
          <button className={type === "line" ? "on" : ""} onClick={() => setCompareType("line")}>Line</button>
          <button className={type === "bar" ? "on" : ""} onClick={() => setCompareType("bar")}>Bar</button>
        </div>
        <span className="muted">Years</span>
        {yearInput(from, (n) => setRange([n, to]), "1960")}
        <span className="muted">–</span>
        {yearInput(to, (n) => setRange([from, n]), "now")}
        {error && <span className="err">{error}</span>}
        {selection.length === 2 && (
          <button className="link" onClick={() => openPanel("versus")} title="Both countries side by side: figures, trade, markets">
            Head to head →
          </button>
        )}
      </div>

      <div className="toolbar tab-countries">
        <CountrySearch placeholder="Add a country…" onPick={(iso) => select(iso, "add")} />
        {QUICK.map((g) => (
          <button key={g} className="chip muted" title={GROUPS[g]?.label} onClick={() => setSelection(GROUPS[g].members)}>
            {g}
          </button>
        ))}
        {selection.length > 0 && (
          <button className="chip muted" onClick={() => setSelection([])}>
            Clear
          </button>
        )}
        {selection.length > 0 && <span className="muted small-note">Ctrl+click a row to remove it</span>}
      </div>

      {loading && <Loader overlay label={`Loading ${metric?.label ?? "data"} from the World Bank…`} />}
      {!selection.length ? (
        <div className="empty">
          <p className="empty-title">Nothing to compare yet</p>
          <p>
            Add countries above or pick a group, <kbd>Ctrl</kbd>+click countries on the globe, lasso them (hold <kbd>Alt</kbd> and drag), or type a group such as{" "}
            <code>SEL G7</code> in the command bar.
          </p>
        </div>
      ) : (
        <>
          {option && (
            <EChart
              option={option}
              className="chart chart-fill"
            />
          )}
          <table className="grid-table">
            <thead>
              <tr>
                <th />
                <th>Country</th>
                <th className="num">From</th>
                <th className="num">Latest</th>
                <th className="num">Year</th>
                <th className="num">Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.iso} onClick={(e) => select(r.iso, e.ctrlKey ? "toggle" : "add")}>
                  <td><i className="swatch" style={{ background: r.color }} /></td>
                  <td>{countryName(r.iso)}</td>
                  <td className="num">{fmtValue(r.first?.[1], metric?.unit)}</td>
                  <td className="num">{fmtValue(r.last?.[1], metric?.unit)}</td>
                  <td className="num">{r.last?.[0] ?? "—"}</td>
                  <td className="num">{r.change}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
