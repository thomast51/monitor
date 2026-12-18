// US Treasury yield curve: today against a month and a year ago, the key
// rates, and the two classic recession-signal spreads.
import { useCsv } from "../lib/csvExport";
import { useEffect, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { worldApi, type Yields } from "../lib/worldMarkets";
import * as C from "../lib/color";
import { EChart } from "../charts/EChart";
import { Loader } from "../components/Loader";

const SHORT: Record<string, string> = {
  "1 Mo": "1M", "1.5 Month": "6W", "2 Mo": "2M", "3 Mo": "3M", "4 Mo": "4M", "6 Mo": "6M",
  "1 Yr": "1Y", "2 Yr": "2Y", "3 Yr": "3Y", "5 Yr": "5Y", "7 Yr": "7Y", "10 Yr": "10Y", "20 Yr": "20Y", "30 Yr": "30Y",
};

type Row = Yields["rows"][number];

/** Last row on or before the date. */
function rowAt(rows: Row[], iso: string): Row | undefined {
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].date <= iso) return rows[i];
  return undefined;
}
const shift = (iso: string, days: number) => new Date(Date.parse(iso) - days * 864e5).toISOString().slice(0, 10);
const fmtDate = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function YieldsPanel() {
  const [data, setData] = useState<Yields | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    worldApi.yields().then((d) => alive && setData(d), (e) => alive && setErr(String(e)));
    return () => {
      alive = false;
    };
  }, []);

  useCsv("yields", () =>
    data ? { name: "us-treasury-yields", columns: ["date", ...data.maturities], rows: data.rows.map((r) => [r.date, ...r.values]) } : null,
  );
  const view = useMemo(() => {
    if (!data?.rows.length) return null;
    const idx = (m: string) => data.maturities.indexOf(m);
    const rows = data.rows;
    const now = rows[rows.length - 1];
    const month = rowAt(rows, shift(now.date, 30));
    const year = rowAt(rows, shift(now.date, 365));
    const v = (r: Row | undefined, m: string) => (r ? r.values[idx(m)] ?? null : null);
    // Maturities present today, in curve order.
    const mats = data.maturities.filter((m) => v(now, m) != null);
    const spread = (r: Row, long: string, short: string) => {
      const a = v(r, long);
      const b = v(r, short);
      return a != null && b != null ? +(a - b).toFixed(2) : null;
    };
    return { rows, now, month, year, mats, v, spread };
  }, [data]);

  const curveOption = useMemo((): EChartsOption | null => {
    if (!view) return null;
    const { now, month, year, mats, v } = view;
    const line = (r: Row | undefined, name: string, color: string, width: number, dashed = false) => ({
      name,
      type: "line" as const,
      data: mats.map((m) => v(r, m)),
      symbol: "circle",
      symbolSize: width > 2 ? 5 : 3,
      lineStyle: { color, width, type: dashed ? ("dashed" as const) : ("solid" as const) },
      itemStyle: { color },
    });
    return {
      grid: { left: 4, right: 12, top: 28, bottom: 4, containLabel: true },
      legend: { top: 0, left: 0, itemWidth: 14, itemHeight: 2 },
      tooltip: { trigger: "axis", valueFormatter: (x) => (x == null ? "–" : `${(x as number).toFixed(2)}%`) },
      xAxis: { type: "category", data: mats.map((m) => SHORT[m] ?? m), boundaryGap: false },
      yAxis: { type: "value", scale: true, axisLabel: { formatter: (x: number) => `${x.toFixed(1)}%` } },
      series: [
        ...(year ? [line(year, `Year ago · ${fmtDate(year.date)}`, C.GRAPHITE, 1.25, true)] : []),
        ...(month ? [line(month, `Month ago · ${fmtDate(month.date)}`, C.INK, 1.25)] : []),
        line(now, `Latest · ${fmtDate(now.date)}`, C.VERMILION, 2.5),
      ],
    };
  }, [view]);

  const spreadOption = useMemo((): EChartsOption | null => {
    if (!view) return null;
    const { rows, spread } = view;
    const s1 = rows.map((r) => spread(r, "10 Yr", "2 Yr"));
    const s2 = rows.map((r) => spread(r, "10 Yr", "3 Mo"));
    const area = (color: string) => ({ origin: 0 as const, color: C.alpha(color, 0.12) });
    return {
      grid: { left: 4, right: 12, top: 28, bottom: 4, containLabel: true },
      legend: { top: 0, left: 0, itemWidth: 14, itemHeight: 2 },
      tooltip: { trigger: "axis", valueFormatter: (x) => (x == null ? "–" : `${(x as number) >= 0 ? "+" : ""}${(x as number).toFixed(2)} pp`) },
      xAxis: { type: "category", data: rows.map((r) => r.date), boundaryGap: false, axisLabel: { formatter: (d: string) => d.slice(0, 7) } },
      yAxis: { type: "value", axisLabel: { formatter: (x: number) => `${x.toFixed(1)}` } },
      series: [
        { name: "10Y − 2Y", type: "line", data: s1, lineStyle: { color: C.INK, width: 1.5 }, itemStyle: { color: C.INK }, areaStyle: area(C.INK),
          markLine: { silent: true, symbol: "none", label: { show: false }, lineStyle: { color: C.VERMILION, type: "solid", width: 1 }, data: [{ yAxis: 0 }] } },
        { name: "10Y − 3M", type: "line", data: s2, lineStyle: { color: C.SERIES[2], width: 1.25 }, itemStyle: { color: C.SERIES[2] } },
      ],
    };
  }, [view]);

  if (err) return <div className="panel yields"><p className="err pad">{err}</p></div>;
  if (!view || !curveOption || !spreadOption) return <div className="panel yields"><Loader label="Loading Treasury yields…" /></div>;

  const { now, month, v, spread } = view;
  const kpi = (m: string) => {
    const x = v(now, m);
    const before = v(month, m);
    const bp = x != null && before != null ? Math.round((x - before) * 100) : null;
    return (
      <div className="figure" key={m}>
        <div className="fig-label">{SHORT[m]} yield</div>
        <div className="fig-value">{x != null ? `${x.toFixed(2)}%` : "–"}</div>
        <div className="fig-sub">{bp != null ? `${bp >= 0 ? "+" : ""}${bp} bp in a month` : ""}</div>
      </div>
    );
  };
  const spreadFig = (label: string, long: string, short: string) => {
    const x = spread(now, long, short);
    const inverted = x != null && x < 0;
    return (
      <div className="figure">
        <div className="fig-label">{label}</div>
        <div className={"fig-value" + (inverted ? " down" : "")}>{x != null ? `${x >= 0 ? "+" : ""}${x.toFixed(2)} pp` : "–"}</div>
        <div className="fig-sub">{inverted ? <b className="down">Inverted</b> : "Normal (long above short)"}</div>
      </div>
    );
  };

  return (
    <div className="panel yields">
      <div className="yields-body">
        <div className="figures yields-figs">
          {["3 Mo", "2 Yr", "10 Yr", "30 Yr"].map(kpi)}
          {spreadFig("10Y − 2Y spread", "10 Yr", "2 Yr")}
          {spreadFig("10Y − 3M spread", "10 Yr", "3 Mo")}
        </div>
        <div className="section-title">Yield curve</div>
        <EChart option={curveOption} className="chart yields-chart" />
        <div className="section-title">Spreads, two years</div>
        <p className="flows-note">
          Below zero, short-term rates pay more than long-term ones (an inverted curve). That has come before most US recessions, often a year or more ahead.
        </p>
        <EChart option={spreadOption} className="chart yields-chart" />
        <p className="muted small-note">U.S. Treasury, daily par yield curve rates · latest {fmtDate(now.date)}</p>
      </div>
    </div>
  );
}
