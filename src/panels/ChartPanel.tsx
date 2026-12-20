import { useEffect, useRef, useState } from "react";
import { useCsv } from "../lib/csvExport";
import { dispose, init, type Chart, type DeepPartial, type KLineData, type Styles } from "klinecharts";
import { useStore, useStoreApi } from "../state/store";
import { SymbolSearch } from "../components/SymbolSearch";
import { changeOf, markets, type QuoteMeta } from "../lib/api";
import { RANGES, fmtPct, fmtPrice } from "../lib/markets";
import { Loader } from "../components/Loader";
import * as C from "../lib/color";

const MONO = "IBM Plex Mono";

/** KLineChart styles from the active palette (day or night). */
function chartStyles(): DeepPartial<Styles> {
  const INK = C.INK, GRAPHITE = C.GRAPHITE, RULE = C.RULE, PAPER = C.PAPER;
  const UP = C.UP, DOWN = C.VERMILION, ACCENT = C.VERMILION;
  const S = C.SERIES;
  return {
  grid: {
    horizontal: { color: RULE, style: "dashed", dashedValue: [2, 3] },
    vertical: { show: false },
  },
  candle: {
    bar: {
      upColor: UP, downColor: DOWN, noChangeColor: GRAPHITE,
      upBorderColor: UP, downBorderColor: DOWN, noChangeBorderColor: GRAPHITE,
      upWickColor: UP, downWickColor: DOWN, noChangeWickColor: GRAPHITE,
    },
    area: { lineColor: INK, lineSize: 1.5, backgroundColor: [{ offset: 0, color: C.alpha(INK, 0.1) }, { offset: 1, color: C.alpha(INK, 0) }] },
    priceMark: {
      high: { color: GRAPHITE, textFamily: MONO },
      low: { color: GRAPHITE, textFamily: MONO },
      last: {
        upColor: UP, downColor: DOWN, noChangeColor: GRAPHITE,
        line: { style: "dashed", dashedValue: [3, 3] },
        text: { family: MONO, borderRadius: 0 },
      },
    },
    tooltip: {
      title: { color: INK, family: MONO },
      legend: { color: GRAPHITE, family: MONO },
    },
  },
  indicator: {
    lines: [
      { color: S[0] }, { color: S[1] }, { color: S[2] }, { color: S[3] }, { color: S[4] },
    ],
    bars: [{ upColor: C.alpha(UP, 0.45), downColor: C.alpha(DOWN, 0.45), noChangeColor: RULE }],
    tooltip: { title: { color: INK, family: MONO }, legend: { color: GRAPHITE, family: MONO } },
    lastValueMark: { text: { family: MONO, borderRadius: 0 } },
  },
  xAxis: {
    axisLine: { color: INK },
    tickLine: { color: INK },
    tickText: { color: GRAPHITE, family: MONO, size: 10 },
  },
  yAxis: {
    axisLine: { color: INK },
    tickLine: { color: INK },
    tickText: { color: GRAPHITE, family: MONO, size: 10 },
  },
  separator: { color: INK, activeBackgroundColor: C.alpha(ACCENT, 0.15) },
  crosshair: {
    horizontal: {
      line: { color: GRAPHITE, dashedValue: [3, 3] },
      text: { family: MONO, backgroundColor: INK, borderColor: INK, borderRadius: 0, color: PAPER },
    },
    vertical: {
      line: { color: GRAPHITE, dashedValue: [3, 3] },
      text: { family: MONO, backgroundColor: INK, borderColor: INK, borderRadius: 0, color: PAPER },
    },
  },
  overlay: {
    point: { color: ACCENT, borderColor: C.alpha(ACCENT, 0.3), activeColor: ACCENT, activeBorderColor: C.alpha(ACCENT, 0.4) },
    line: { color: ACCENT, size: 1.25 },
    rect: { color: C.alpha(ACCENT, 0.08), borderColor: ACCENT },
    polygon: { color: C.alpha(ACCENT, 0.08), borderColor: ACCENT },
    text: { family: MONO, color: PAPER, backgroundColor: ACCENT, borderColor: ACCENT, borderRadius: 0 },
  },
  };
}

/** Drawing tools offered in the left rail. */
const TOOLS: { name: string; label: string; title: string }[] = [
  { name: "segment", label: "╱", title: "Trend line" },
  { name: "rayLine", label: "↗", title: "Ray" },
  { name: "straightLine", label: "⟋", title: "Extended line" },
  { name: "horizontalStraightLine", label: "─", title: "Horizontal line" },
  { name: "verticalStraightLine", label: "│", title: "Vertical line" },
  { name: "priceLine", label: "$", title: "Price line" },
  { name: "parallelStraightLine", label: "∥", title: "Parallel channel" },
  { name: "priceChannelLine", label: "⫽", title: "Price channel" },
  { name: "fibonacciLine", label: "φ", title: "Fibonacci retracement" },
  { name: "simpleAnnotation", label: "✎", title: "Annotation" },
  { name: "simpleTag", label: "⚑", title: "Tag" },
];

const MAIN_INDICATORS = ["MA", "EMA", "BOLL"] as const;
const SUB_INDICATORS = ["VOL", "MACD", "RSI"] as const;

/** Drawings per symbol, kept while the app runs. */
type SavedDrawing = { name: string; points: { timestamp?: number; value?: number }[] };
const drawings = new Map<string, SavedDrawing[]>();

function saveDrawings(chart: Chart, symbol: string) {
  // Skip drawings that were started but never finished.
  const done = chart.getOverlays().filter((o) => o.points.length >= o.totalStep - 1);
  const list = done.map((o) => ({
    name: o.name,
    points: o.points.map((p) => ({ timestamp: p.timestamp, value: p.value })),
  }));
  drawings.set(symbol, list);
}

export function ChartPanel() {
  const store = useStoreApi();
  const symbol = useStore((s) => s.symbol);
  const rangeKey = useStore((s) => s.chartRange);
  const { setChartRange } = store.getState();
  const range = RANGES.find((r) => r.key === rangeKey) ?? RANGES[3];

  const el = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Chart | null>(null);
  const live = useRef({ symbol, range });
  const [meta, setMeta] = useState<QuoteMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [style, setStyle] = useState<"candle_solid" | "area">("candle_solid");
  const [main, setMain] = useState<string[]>(["MA"]);
  const [subs, setSubs] = useState<string[]>(["VOL"]);
  const [magnet, setMagnet] = useState(false);
  const [tool, setTool] = useState<string | null>(null);
  // Day change comes from the 1-day quote, whatever range the chart shows.
  const [quote, setQuote] = useState<QuoteMeta | null>(null);
  useEffect(() => {
    let alive = true;
    setQuote(null);
    const load = () => markets.quotes([symbol]).then((q) => alive && setQuote(q[0]?.meta ?? null), () => {});
    void load();
    const id = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [symbol]);

  // Create the chart once.
  useEffect(() => {
    if (!el.current) return;
    const chart = init(el.current, { styles: chartStyles(), locale: "en-US", timezone: "America/New_York" });
    if (!chart) return;
    chartRef.current = chart;
    if (import.meta.env.DEV) Object.assign(window, { __chart: chart });
    chart.setDataLoader({
      getBars: async ({ type, callback }) => {
        if (type !== "init") return callback([], false);
        const { symbol: sym, range: r } = live.current;
        setLoading(true);
        try {
          const d = await markets.chart(sym, r.range, r.interval);
          if (live.current.symbol !== sym) return callback([], false); // switched meanwhile
          setMeta(d.meta);
          setError(null);
          if (d.meta.timezone) chart.setTimezone(d.meta.timezone);
          const bars: KLineData[] = d.candles.map((c) => ({ timestamp: c.t, open: c.o, high: c.h, low: c.l, close: c.c, volume: c.v }));
          callback(bars, false);
          // Restore this symbol's drawings once its data is on screen.
          chart.removeOverlay();
          for (const dr of drawings.get(sym) ?? []) chart.createOverlay({ name: dr.name, points: dr.points });
        } catch (e) {
          setError(String(e));
          callback([], false);
        } finally {
          setLoading(false);
        }
      },
    });
    chart.setSymbol({ ticker: live.current.symbol, pricePrecision: 2, volumePrecision: 0 });
    chart.setPeriod(live.current.range.period);
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(el.current);
    return () => {
      saveDrawings(chart, live.current.symbol);
      ro.disconnect();
      dispose(chart);
      chartRef.current = null;
    };
  }, []);

  // Symbol or range change → reload.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const prev = live.current;
    if (prev.symbol === symbol && prev.range.key === range.key) return;
    saveDrawings(chart, prev.symbol);
    live.current = { symbol, range };
    if (prev.symbol !== symbol) {
      setMeta(null);
      chart.setSymbol({ ticker: symbol, pricePrecision: 2, volumePrecision: 0 });
    }
    const samePeriod = prev.range.period.type === range.period.type && prev.range.period.span === range.period.span;
    if (!samePeriod) chart.setPeriod(range.period);
    else if (prev.symbol === symbol) chart.resetData();
  }, [symbol, range]);

  // Intraday ranges refresh every minute.
  useEffect(() => {
    if (!["1D", "5D"].includes(range.key)) return;
    const id = setInterval(() => chartRef.current?.resetData(), 60_000);
    return () => clearInterval(id);
  }, [range.key]);

  useEffect(() => {
    chartRef.current?.setStyles({ candle: { type: style } });
  }, [style]);

  // Indicators: main-pane overlays stacked on the candles; others in their own panes.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const n of MAIN_INDICATORS) chart.removeIndicator({ name: n, paneId: "candle_pane" });
    for (const n of main) chart.createIndicator({ name: n, paneId: "candle_pane" }, true);
  }, [main]);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const n of SUB_INDICATORS) chart.removeIndicator({ name: n, paneId: `pane-${n}` });
    for (const n of subs) chart.createIndicator({ name: n, paneId: `pane-${n}` });
  }, [subs]);

  const startTool = (name: string) => {
    const chart = chartRef.current;
    if (!chart) return;
    setTool(name);
    chart.createOverlay({
      name,
      mode: magnet ? "weak_magnet" : "normal",
      onDrawEnd: () => {
        setTool(null);
        saveDrawings(chart, live.current.symbol);
        return false;
      },
    });
  };

  // Shift+drag over the candles zooms to that stretch of time (plain drag
  // keeps panning, as before).
  const [box, setBox] = useState<{ x0: number; x1: number } | null>(null);
  useCsv("chart", () => {
    const list = chartRef.current?.getDataList() ?? [];
    const when = (t: number) => new Date(t).toISOString().replace("T", " ").slice(0, 16);
    return {
      name: `${symbol}-${rangeKey}`,
      columns: ["time_utc", "open", "high", "low", "close", "volume"],
      rows: list.map((d) => [when(d.timestamp), d.open, d.high, d.low, d.close, d.volume]),
    };
  });
  const [zoomBase, setZoomBase] = useState<number | null>(null);
  useEffect(() => {
    const host = el.current;
    if (!host) return;
    const down = (e: MouseEvent | PointerEvent) => {
      if (!e.shiftKey || e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      if (e.type !== "pointerdown") return;
      const chart = chartRef.current;
      if (!chart) return;
      const r = host.getBoundingClientRect();
      const x0 = e.clientX - r.left;
      let x1 = x0;
      const move = (ev: PointerEvent) => {
        x1 = Math.max(0, Math.min(r.width, ev.clientX - r.left));
        setBox({ x0, x1 });
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        setBox(null);
        if (Math.abs(x1 - x0) < 8) return;
        const at = (x: number) => (chart.convertFromPixel([{ x, y: 10 }], { paneId: "candle_pane" }) as { dataIndex?: number }[])[0]?.dataIndex;
        const n = chart.getDataList().length;
        let a = at(Math.min(x0, x1)), b = at(Math.max(x0, x1));
        if (a == null || b == null || !n) return;
        a = Math.max(0, a);
        b = Math.min(n - 1, b);
        if (b - a < 2) return;
        const width = chart.getSize("candle_pane", "main" as never)?.width ?? r.width;
        const base = chart.getBarSpace().bar;
        setZoomBase((z) => z ?? base);
        const bar = width / (b - a + 1);
        chart.setBarSpace(bar);
        chart.scrollToDataIndex(b, 0);
        // The chart keeps a gap on the right: shift so the box fills the view.
        const over = chart.getVisibleRange().to - 1 - b;
        if (over) chart.scrollByDistance(over * bar, 0);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    };
    // Capture, so the chart's own drag (panning) never sees it.
    host.addEventListener("pointerdown", down, true);
    host.addEventListener("mousedown", down, true);
    return () => {
      host.removeEventListener("pointerdown", down, true);
      host.removeEventListener("mousedown", down, true);
    };
  }, []);
  const resetZoom = () => {
    const chart = chartRef.current;
    if (chart && zoomBase != null) {
      chart.setBarSpace(zoomBase);
      chart.scrollToRealTime(0);
    }
    setZoomBase(null);
  };
  useEffect(() => setZoomBase(null), [symbol, range]);

  const clearDrawings = () => {
    chartRef.current?.removeOverlay();
    drawings.delete(live.current.symbol);
  };

  const toggle = (list: string[], set: (l: string[]) => void, n: string) =>
    set(list.includes(n) ? list.filter((x) => x !== n) : [...list, n]);

  const ch = changeOf(quote);

  return (
    <div className="panel chartpanel">
      <div className="chart-head">
        <div className="chart-title">
          <span className="chart-symbol">{symbol}</span>
          <span className="chart-name">{meta?.name ?? ""}</span>
        </div>
        <div className="chart-price">
          <b>{quote || meta ? fmtPrice((quote ?? meta)!.price, (quote ?? meta)!.currency) : "—"}</b>
          {ch && (
            <span className={ch.abs >= 0 ? "up" : "down"}>
              {ch.abs >= 0 ? "+" : ""}
              {ch.abs.toFixed(2)} ({fmtPct(ch.pct)})
            </span>
          )}
          {meta && <i>{meta.exchange} · {meta.currency}</i>}
        </div>
      </div>
      <div className="toolbar">
        <SymbolSearch className="toolbar-search" placeholder="Ticker…" onPick={(h) => store.getState().setSymbol(h.symbol)} />
        <div className="seg">
          {RANGES.map((r) => (
            <button key={r.key} className={r.key === range.key ? "on" : ""} onClick={() => setChartRange(r.key)}>
              {r.key}
            </button>
          ))}
        </div>
        <div className="seg">
          <button className={style === "candle_solid" ? "on" : ""} onClick={() => setStyle("candle_solid")}>Candles</button>
          <button className={style === "area" ? "on" : ""} onClick={() => setStyle("area")}>Line</button>
        </div>
        <div className="seg">
          {MAIN_INDICATORS.map((n) => (
            <button key={n} className={main.includes(n) ? "on" : ""} onClick={() => toggle(main, setMain, n)}>{n}</button>
          ))}
        </div>
        <div className="seg">
          {SUB_INDICATORS.map((n) => (
            <button key={n} className={subs.includes(n) ? "on" : ""} onClick={() => toggle(subs, setSubs, n)}>{n}</button>
          ))}
        </div>
        {error && <span className="err">{error}</span>}
      </div>
      <div className="chart-body">
        <div className="draw-rail">
          {TOOLS.map((t) => (
            <button key={t.name} className={tool === t.name ? "on" : ""} title={t.title} onClick={() => startTool(t.name)}>
              {t.label}
            </button>
          ))}
          <hr />
          <button className={magnet ? "on" : ""} title="Magnet: snap points to candle prices" onClick={() => setMagnet(!magnet)}>⊙</button>
          <button title="Delete all drawings on this symbol" onClick={clearDrawings}>⌫</button>
        </div>
        <div ref={el} className="kline" title="Shift+drag to zoom on a period" />
        {box && <div className="zoom-box kline-box" style={{ left: Math.min(box.x0, box.x1) + (el.current?.offsetLeft ?? 0), width: Math.abs(box.x1 - box.x0) }} />}
        {zoomBase != null && (
          <button className="zoom-reset" onClick={resetZoom} title="Back to the full range">
            Reset zoom
          </button>
        )}
        {loading && <Loader overlay label={`Loading ${symbol} · ${range.key}…`} />}
      </div>
    </div>
  );
}
