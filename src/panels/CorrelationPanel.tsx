// Correlation matrix of the watchlist's daily returns, and a close-up of
// any pair: both lines indexed to 100 and how often they moved together.
import { useCsv } from "../lib/csvExport";
import { useEffect, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { useStore, useStoreApi } from "../state/store";
import { SymbolSearch } from "../components/SymbolSearch";
import { markets, type ChartData } from "../lib/api";
import * as C from "../lib/color";
import { EChart } from "../charts/EChart";
import { Loader } from "../components/Loader";

const WINDOWS = [
  { key: "3M", days: 63 },
  { key: "6M", days: 126 },
  { key: "1Y", days: 252 },
] as const;
type WindowKey = (typeof WINDOWS)[number]["key"];

/** date → close, one map per symbol. */
type Closes = Map<string, number>;
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Daily log returns on days both symbols traded, newest `days` kept. */
function pairReturns(a: Closes, b: Closes, dates: string[]) {
  const ra: number[] = [];
  const rb: number[] = [];
  let pa: number | undefined;
  let pb: number | undefined;
  for (const d of dates) {
    const ca = a.get(d);
    const cb = b.get(d);
    if (ca == null || cb == null) continue;
    if (pa != null && pb != null) {
      ra.push(Math.log(ca / pa));
      rb.push(Math.log(cb / pb));
    }
    pa = ca;
    pb = cb;
  }
  return [ra, rb] as const;
}

function pearson(x: number[], y: number[]) {
  const n = x.length;
  if (n < 10) return null;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; }
  const mx = sx / n, my = sy / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

export function CorrelationPanel() {
  const store = useStoreApi();
  const watchlist = useStore((s) => s.watchlist);
  const symbols = watchlist.map((w) => w.symbol);
  const key = symbols.join(",");
  const [closes, setCloses] = useState<Map<string, Closes>>(new Map());
  const [loaded, setLoaded] = useState(0);
  const [win, setWin] = useState<WindowKey>("6M");
  const [order, setOrder] = useState<"similar" | "list">("similar");
  const [pair, setPair] = useState<[string, string] | null>(null);

  useEffect(() => {
    let alive = true;
    setLoaded(0);
    (async () => {
      const out = new Map<string, Closes>();
      for (let i = 0; i < symbols.length; i += 4) {
        const batch = symbols.slice(i, i + 4);
        const res = await Promise.allSettled(batch.map((s) => markets.chart(s, "1y", "1d")));
        res.forEach((r, j) => {
          if (r.status === "fulfilled") out.set(batch[j], new Map((r.value as ChartData).candles.map((c) => [dayOf(c.t), c.c])));
        });
        if (!alive) return;
        setLoaded(Math.min(symbols.length, i + 4));
      }
      if (alive) setCloses(out);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const done = closes.size > 0;

  const matrix = useMemo(() => {
    if (!done) return null;
    const days = WINDOWS.find((w) => w.key === win)!.days;
    // Calendar of trading days from the S&P fund (or the longest series).
    const ref = [...closes.values()].sort((a, b) => b.size - a.size)[0];
    const dates = [...ref.keys()].sort().slice(-(days + 1));
    const syms = symbols.filter((s) => closes.has(s));
    const r = new Map<string, number | null>();
    for (const a of syms)
      for (const b of syms) {
        if (a === b) { r.set(`${a}|${b}`, 1); continue; }
        if (r.has(`${b}|${a}`)) { r.set(`${a}|${b}`, r.get(`${b}|${a}`)!); continue; }
        const [x, y] = pairReturns(closes.get(a)!, closes.get(b)!, dates);
        r.set(`${a}|${b}`, pearson(x, y));
      }
    // Greedy ordering: each next symbol is the one closest to the last.
    let ordered = syms;
    if (order === "similar" && syms.length > 2) {
      const rest = new Set(syms);
      const avg = (s: string) => syms.reduce((t, o) => t + (r.get(`${s}|${o}`) ?? 0), 0);
      let cur = [...rest].sort((a, b) => avg(b) - avg(a))[0];
      ordered = [];
      while (rest.size) {
        ordered.push(cur);
        rest.delete(cur);
        cur = [...rest].sort((a, b) => (r.get(`${cur}|${b}`) ?? -2) - (r.get(`${cur}|${a}`) ?? -2))[0];
      }
    }
    return { r, syms: ordered, dates, missing: symbols.filter((s) => !closes.has(s)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closes, win, order, done]);

  useCsv("correlation", () =>
    matrix
      ? {
          name: `correlation-${win}`,
          columns: ["", ...matrix.syms],
          rows: matrix.syms.map((a) => [a, ...matrix.syms.map((b) => matrix.r.get(`${a}|${b}`))]),
        }
      : null,
  );

  const heat = useMemo((): EChartsOption | null => {
    if (!matrix) return null;
    const { r, syms } = matrix;
    const data: [number, number, number | null][] = [];
    syms.forEach((a, i) => syms.forEach((b, j) => data.push([j, i, r.get(`${a}|${b}`) ?? null])));
    const small = syms.length > 16;
    return {
      grid: { left: 4, right: 8, top: 4, bottom: 40, containLabel: true },
      tooltip: {
        formatter: (p) => {
          const [j, i, v] = (p as unknown as { data: [number, number, number | null] }).data;
          return `<b>${syms[i]}</b> and <b>${syms[j]}</b><br/>correlation ${v == null ? "n/a" : v.toFixed(2)}`;
        },
      },
      xAxis: { type: "category", data: syms, position: "top", axisLabel: { rotate: 90, fontSize: small ? 9 : 10, interval: 0 }, splitArea: { show: false } },
      yAxis: { type: "category", data: syms, inverse: true, axisLabel: { fontSize: small ? 9 : 10, interval: 0 } },
      visualMap: {
        min: -1, max: 1, calculable: false, orient: "horizontal", left: "center", bottom: 0, itemHeight: 140, itemWidth: 10,
        text: ["move together", "opposite"], textStyle: { fontSize: 10 },
        inRange: { color: [...C.DIV] },
      },
      series: [
        {
          type: "heatmap",
          data,
          label: { show: true, fontSize: small ? 8 : 9, fontFamily: "IBM Plex Mono", formatter: (p) => { const v = (p.data as number[])[2]; if (v == null) return ""; const t = Math.abs(v) < 0.05 ? ".0" : v.toFixed(1).replace("0.", ".").replace("-.", "−."); return t; } },
          itemStyle: { borderColor: C.PAPER, borderWidth: 1 },
          emphasis: { itemStyle: { borderColor: C.INK, borderWidth: 1.5 } },
        },
      ],
    };
  }, [matrix]);

  const onEvents = useMemo(
    () => ({
      click: (p: { data?: unknown }) => {
        if (!matrix || !Array.isArray(p?.data)) return;
        const [j, i] = p.data as number[];
        if (i !== j) setPair([matrix.syms[i], matrix.syms[j]]);
      },
    }),
    [matrix],
  );

  const pairView = useMemo(() => {
    if (!pair || !matrix) return null;
    const [a, b] = pair;
    const ca = closes.get(a), cb = closes.get(b);
    if (!ca || !cb) return null;
    const dates = matrix.dates.filter((d) => ca.has(d) && cb.has(d));
    if (dates.length < 2) return null;
    const ia = ca.get(dates[0])!, ib = cb.get(dates[0])!;
    const [x, y] = pairReturns(ca, cb, dates);
    const same = x.filter((v, k) => Math.sign(v) === Math.sign(y[k])).length / (x.length || 1);
    const r = pearson(x, y);
    const option: EChartsOption = {
      grid: { left: 4, right: 12, top: 26, bottom: 4, containLabel: true },
      legend: { top: 0, left: 0, itemWidth: 14, itemHeight: 2 },
      tooltip: { trigger: "axis", valueFormatter: (v) => (v == null ? "–" : (v as number).toFixed(1)) },
      xAxis: { type: "category", data: dates, boundaryGap: false, axisLabel: { formatter: (d: string) => d.slice(5) } },
      yAxis: { type: "value", scale: true },
      series: [
        { name: a, type: "line", symbol: "none", data: dates.map((d) => +((ca.get(d)! / ia) * 100).toFixed(2)), lineStyle: { color: C.VERMILION, width: 1.75 }, itemStyle: { color: C.VERMILION } },
        { name: b, type: "line", symbol: "none", data: dates.map((d) => +((cb.get(d)! / ib) * 100).toFixed(2)), lineStyle: { color: C.INK, width: 1.5 }, itemStyle: { color: C.INK } },
      ],
    };
    return { a, b, r, same, option };
  }, [pair, matrix, closes]);

  return (
    <div className="panel correlation">
      <div className="toolbar">
        <SymbolSearch className="toolbar-search" placeholder="Add a ticker…" onPick={(h) => store.getState().addFavourite(h.symbol, h.name || h.symbol)} />
        <div className="seg">
          {WINDOWS.map((w) => (
            <button key={w.key} className={win === w.key ? "on" : ""} onClick={() => setWin(w.key)}>
              {w.key}
            </button>
          ))}
        </div>
        <div className="seg">
          <button className={order === "similar" ? "on" : ""} onClick={() => setOrder("similar")}>Grouped</button>
          <button className={order === "list" ? "on" : ""} onClick={() => setOrder("list")}>Watchlist order</button>
        </div>
      </div>
      {!done && <Loader label={`Loading daily prices… ${loaded}/${symbols.length}`} progress={symbols.length ? loaded / symbols.length : 0} />}
      {done && heat && (
        <div className="scroll correlation-body">
          <EChart option={heat} className="chart corr-map" onEvents={onEvents} />
          <p className="muted small-note">
            Correlation of daily returns over {win} ({matrix!.dates.length - 1} trading days): 1 means they move as one, 0 unrelated, −1 opposite.
            Click a square to compare the pair.{matrix!.missing.length > 0 && ` No data: ${matrix!.missing.join(", ")}.`}
          </p>
          {pairView && (
            <section className="corr-pair">
              <div className="section-title">
                {pairView.a} and {pairView.b}
                <span className="muted"> · r {pairView.r?.toFixed(2) ?? "n/a"} · same direction on {Math.round(pairView.same * 100)}% of days</span>
              </div>
              <EChart option={pairView.option} className="chart corr-chart" />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
