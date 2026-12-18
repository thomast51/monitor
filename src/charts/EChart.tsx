import { useEffect, useRef } from "react";
import * as echarts from "echarts";
import { GRAPHITE, INK, PAPER, RULE, SERIES } from "../lib/color";

const MONO = "'IBM Plex Mono', monospace";
const SANS = "'IBM Plex Sans Condensed', 'IBM Plex Sans', sans-serif";

echarts.registerTheme("atlas", {
  color: SERIES,
  backgroundColor: "transparent",
  textStyle: { fontFamily: SANS, color: INK },
  grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
  categoryAxis: {
    axisLine: { lineStyle: { color: INK } },
    axisTick: { lineStyle: { color: INK } },
    axisLabel: { color: GRAPHITE, fontFamily: MONO, fontSize: 10 },
    splitLine: { show: false },
  },
  valueAxis: {
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: GRAPHITE, fontFamily: MONO, fontSize: 10 },
    splitLine: { lineStyle: { color: RULE, width: 0.75 } },
  },
  line: { symbol: "none", lineStyle: { width: 1.75 } },
  tooltip: {
    backgroundColor: PAPER,
    borderColor: INK,
    borderWidth: 1,
    padding: [6, 8],
    textStyle: { color: INK, fontFamily: MONO, fontSize: 11 },
    extraCssText: "border-radius:0;box-shadow:none;",
  },
  legend: { textStyle: { color: INK, fontFamily: SANS, fontSize: 11 } },
});

export function EChart({ option, className }: { option: echarts.EChartsOption; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, "atlas", { renderer: "canvas" });
    chart.current = c;
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(option, { notMerge: true });
  }, [option]);

  return <div ref={el} className={className ?? "chart"} />;
}
