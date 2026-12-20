import { useEffect, useRef, useState } from "react";
import * as echarts from "echarts";
import * as C from "../lib/color";

const MONO = "'IBM Plex Mono', monospace";
const SANS = "'IBM Plex Sans Condensed', 'IBM Plex Sans', sans-serif";

/** Registers the ECharts theme for the active palette, once per theme. */
const registered = new Set<string>();
function themeName(): string {
  const name = `atlas-${C.THEME}`;
  if (registered.has(name)) return name;
  echarts.registerTheme(name, {
    color: C.SERIES,
    backgroundColor: "transparent",
    textStyle: { fontFamily: SANS, color: C.INK },
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    categoryAxis: {
      axisLine: { lineStyle: { color: C.INK } },
      axisTick: { lineStyle: { color: C.INK } },
      axisLabel: { color: C.GRAPHITE, fontFamily: MONO, fontSize: 10 },
      splitLine: { show: false },
    },
    valueAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: C.GRAPHITE, fontFamily: MONO, fontSize: 10 },
      splitLine: { lineStyle: { color: C.RULE, width: 0.75 } },
      nameTextStyle: { color: C.GRAPHITE, fontFamily: SANS, fontSize: 11 },
    },
    logAxis: {
      axisLabel: { color: C.GRAPHITE, fontFamily: MONO, fontSize: 10 },
      splitLine: { lineStyle: { color: C.RULE, width: 0.75 } },
      nameTextStyle: { color: C.GRAPHITE, fontFamily: SANS, fontSize: 11 },
    },
    line: { symbol: "none", lineStyle: { width: 1.75 } },
    tooltip: {
      backgroundColor: C.PAPER,
      borderColor: C.INK,
      borderWidth: 1,
      padding: [6, 8],
      textStyle: { color: C.INK, fontFamily: MONO, fontSize: 11 },
      // Attached to the page, not the chart: in a narrow tab the tooltip would
      // otherwise be cut off by the tab's edge or hidden under the next one.
      appendTo: "body",
      extraCssText: "border-radius:0;box-shadow:none;max-width:min(340px,90vw);white-space:normal;",
    },
    legend: { textStyle: { color: C.INK, fontFamily: SANS, fontSize: 11 }, pageTextStyle: { color: C.GRAPHITE } },
  });
  registered.add(name);
  return name;
}

type Handlers = Record<string, (p: { data?: unknown }) => void>;

/** Pixels a press must travel before it counts as a zoom drag, not a click. */
const DRAG_MIN = 6;

type Box = { x0: number; y0: number; x1: number; y1: number };

/** Axis option list, whether the option gives one axis or several. */
const axes = (a: unknown): Record<string, unknown>[] => (Array.isArray(a) ? a : a ? [a] : []) as Record<string, unknown>[];

/** Zooms every axis of the first grid to the dragged box. Returns false for
 *  charts without axes (treemaps, pies). */
function zoomTo(chart: echarts.ECharts, option: echarts.EChartsOption, b: Box): boolean {
  const xs = axes(option.xAxis);
  const ys = axes(option.yAxis);
  if (!xs.length || !ys.length) return false;
  const left = Math.min(b.x0, b.x1), right = Math.max(b.x0, b.x1);
  const top = Math.min(b.y0, b.y1), bottom = Math.max(b.y0, b.y1);
  // A thin horizontal box zooms the horizontal axis only.
  const zoomY = bottom - top > 14;
  const range = (dim: "x" | "y", i: number, p0: number, p1: number, ax: Record<string, unknown>) => {
    const finder = dim === "x" ? { xAxisIndex: i } : { yAxisIndex: i };
    const a = chart.convertFromPixel(finder, p0) as unknown as number;
    const c = chart.convertFromPixel(finder, p1) as unknown as number;
    if (!Number.isFinite(a) || !Number.isFinite(c)) return {};
    let lo = Math.min(a, c), hi = Math.max(a, c);
    if (ax.type === "category") {
      lo = Math.max(0, Math.round(lo));
      hi = Math.max(lo, Math.round(hi));
    } else if (ax.type !== "time") {
      const d = Math.abs(hi - lo) || Math.abs(hi) || 1;
      const step = 10 ** Math.floor(Math.log10(d) - 2);
      lo = Math.floor(lo / step) * step;
      hi = Math.ceil(hi / step) * step;
    }
    return { min: lo, max: hi };
  };
  // A horizontal category/value axis can sit on x or y (bar charts lie down).
  chart.setOption({
    xAxis: xs.map((ax, i) => range("x", i, left, right, ax)),
    yAxis: ys.map((ax, i) => (zoomY || ax.type === "category" ? range("y", i, bottom, top, ax) : {})),
  });
  return true;
}

export function EChart({ option, className, onEvents }: { option: echarts.EChartsOption; className?: string; onEvents?: Handlers }) {
  const el = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<echarts.ECharts | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!chart || !onEvents) return;
    for (const [name, fn] of Object.entries(onEvents)) chart.on(name, fn as never);
    return () => {
      for (const [name, fn] of Object.entries(onEvents)) chart.off(name, fn as never);
    };
  }, [chart, onEvents]);

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, themeName(), { renderer: "canvas" });
    setChart(c);
    const node = el.current;
    // The tooltip lives on the page (not in the chart): hide it when the
    // chart is hidden (its tab switched away) or the pointer leaves it.
    const hideTip = () => c.dispatchAction({ type: "hideTip" });
    const ro = new ResizeObserver(() => {
      if (!node.offsetWidth || !node.offsetHeight) hideTip();
      c.resize();
    });
    ro.observe(node);
    node.addEventListener("pointerleave", hideTip);
    return () => {
      node.removeEventListener("pointerleave", hideTip);
      ro.disconnect();
      c.dispose();
      setChart(null);
    };
  }, []);

  useEffect(() => {
    chart?.setOption(option, { notMerge: true });
    setZoomed(false);
  }, [chart, option]);

  const reset = () => {
    chart?.setOption(option, { notMerge: true });
    setZoomed(false);
  };

  // Drag a box over the plot to zoom into it.
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !chart || !el.current) return;
    const xs = axes(option.xAxis);
    if (!xs.length || !axes(option.yAxis).length) return;
    const r = el.current.getBoundingClientRect();
    const x0 = e.clientX - r.left, y0 = e.clientY - r.top;
    if (!chart.containPixel({ gridIndex: 0 }, [x0, y0])) return;
    let b: Box | null = null;
    const move = (ev: PointerEvent) => {
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top;
      if (!b && Math.hypot(x1 - x0, y1 - y0) < DRAG_MIN) return;
      b = { x0, y0, x1, y1 };
      setBox(b);
      chart.dispatchAction({ type: "hideTip" });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setBox(null);
      if (b && Math.abs(b.x1 - b.x0) > DRAG_MIN && zoomTo(chart, option, b)) setZoomed(true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div className={className ?? "chart"}>
      <div className="echart-inner" onPointerDown={onPointerDown} onDoubleClick={zoomed ? reset : undefined}>
        <div ref={el} className="echart-canvas" />
        {box && (
          <div
            className="zoom-box"
            style={{
              left: Math.min(box.x0, box.x1),
              top: Math.min(box.y0, box.y1),
              width: Math.abs(box.x1 - box.x0),
              height: Math.abs(box.y1 - box.y0),
            }}
          />
        )}
        {zoomed && (
          <button className="zoom-reset" onClick={reset} title="Back to the full chart (or double-click the chart)">
            Reset zoom
          </button>
        )}
      </div>
    </div>
  );
}
