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
      extraCssText: "border-radius:0;box-shadow:none;",
    },
    legend: { textStyle: { color: C.INK, fontFamily: SANS, fontSize: 11 }, pageTextStyle: { color: C.GRAPHITE } },
  });
  registered.add(name);
  return name;
}

type Handlers = Record<string, (p: { data?: unknown }) => void>;

export function EChart({ option, className, onEvents }: { option: echarts.EChartsOption; className?: string; onEvents?: Handlers }) {
  const el = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<echarts.ECharts | null>(null);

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
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      c.dispose();
      setChart(null);
    };
  }, []);

  useEffect(() => {
    chart?.setOption(option, { notMerge: true });
  }, [chart, option]);

  return (
    <div className={className ?? "chart"}>
      <div className="echart-inner">
        <div ref={el} className="echart-canvas" />
      </div>
    </div>
  );
}
