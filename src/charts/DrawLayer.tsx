// SVG drawing layer over an ECharts chart: trend lines, horizontal and
// vertical lines, zones and notes, in data coordinates.
import { useEffect, useRef, useState } from "react";
import type { ECharts } from "echarts";
import { drawingsStore, newId, useDrawings, type DPoint, type Drawing, type DrawTool } from "./drawings";

const TOOLS: { tool: DrawTool; glyph: string; title: string }[] = [
  { tool: "trend", glyph: "╱", title: "Trend line: drag between two points" },
  { tool: "hline", glyph: "─", title: "Horizontal line: click a level" },
  { tool: "vline", glyph: "│", title: "Vertical line: click a year" },
  { tool: "zone", glyph: "▭", title: "Zone: drag a rectangle" },
  { tool: "note", glyph: "T", title: "Note: click, type, press Enter" },
];

interface Rect { x: number; y: number; width: number; height: number }

interface Axes {
  xCat: (string | number)[] | null;
  yCat: (string | number)[] | null;
}

function axesOf(chart: ECharts): Axes {
  const opt = chart.getOption() as { xAxis?: { type?: string; data?: unknown[] }[]; yAxis?: { type?: string; data?: unknown[] }[] };
  const cat = (a?: { type?: string; data?: unknown[] }) =>
    a?.type === "category" ? ((a.data ?? []) as unknown[]).map((d) => (typeof d === "object" && d && "value" in d ? (d as { value: string | number }).value : (d as string | number))) : null;
  return { xCat: cat(opt.xAxis?.[0]), yCat: cat(opt.yAxis?.[0]) };
}

function gridRect(chart: ECharts): Rect | null {
  // Not in the public typings, but stable across ECharts 5 and 6. The model
  // only exists once the chart has an option.
  if (chart.isDisposed()) return null;
  const model = (chart as unknown as { getModel(): { getComponent(t: string, i: number): { coordinateSystem?: { getRect(): Rect } } | undefined } | undefined }).getModel();
  return model?.getComponent("grid", 0)?.coordinateSystem?.getRect() ?? null;
}

const FINDER = { xAxisIndex: 0, yAxisIndex: 0 };

export function DrawLayer({
  chart,
  drawKey,
  formatY,
}: {
  chart: ECharts | null;
  drawKey: string;
  formatY?: (v: number) => string;
}) {
  const drawings = useDrawings(drawKey);
  const [tool, setTool] = useState<DrawTool | null>(null);
  const [draft, setDraft] = useState<Drawing | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState<{ at: DPoint; px: [number, number]; text: string } | null>(null);
  const [, setTick] = useState(0);
  const svgRef = useRef<SVGSVGElement>(null);

  // Re-project whenever the chart re-renders (data, resize, zoom).
  useEffect(() => {
    if (!chart) return;
    const bump = () => setTick((t) => t + 1);
    chart.on("finished", bump);
    return () => {
      chart.off("finished", bump);
    };
  }, [chart]);

  // Delete / Escape on the selected drawing.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "Escape") {
        setTool(null);
        setDraft(null);
        setSelected(null);
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selected) {
        drawingsStore.remove(drawKey, selected);
        setSelected(null);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [selected, drawKey]);

  const rect = chart ? gridRect(chart) : null;
  if (!chart || !rect) return null;
  const axes = axesOf(chart);

  const toData = (px: number, py: number): DPoint | null => {
    const r = chart.convertFromPixel(FINDER, [px, py]) as number[] | undefined;
    if (!r || !Number.isFinite(r[0]) || !Number.isFinite(r[1])) return null;
    const x = axes.xCat ? axes.xCat[Math.max(0, Math.min(axes.xCat.length - 1, Math.round(r[0])))] : r[0];
    return { x, y: r[1] };
  };
  const toPx = (p: DPoint): [number, number] | null => {
    let xv: number;
    if (axes.xCat) {
      const i = axes.xCat.findIndex((c) => String(c) === String(p.x));
      if (i < 0) return null;
      xv = i;
    } else xv = Number(p.x);
    const r = chart.convertToPixel(FINDER, [xv, p.y]) as number[] | undefined;
    return r && Number.isFinite(r[0]) && Number.isFinite(r[1]) ? [r[0], r[1]] : null;
  };
  const local = (e: React.PointerEvent): [number, number] => {
    const b = svgRef.current!.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top];
  };

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!tool) return;
    const [px, py] = local(e);
    const p = toData(px, py);
    if (!p) return;
    if (tool === "hline" || tool === "vline") {
      drawingsStore.add(drawKey, { id: newId(), tool, a: p });
      setTool(null);
      return;
    }
    if (tool === "note") {
      setNote({ at: p, px: [px, py], text: "" });
      setTool(null);
      return;
    }
    (e.target as Element).setPointerCapture(e.pointerId);
    setDraft({ id: newId(), tool, a: p, b: p });
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draft) return;
    const [px, py] = local(e);
    const p = toData(px, py);
    if (p) setDraft({ ...draft, b: p });
  };
  const onUp = () => {
    if (!draft) return;
    const a = toPx(draft.a);
    const b = draft.b && toPx(draft.b);
    if (a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) > 6) drawingsStore.add(drawKey, draft);
    setDraft(null);
    setTool(null);
  };

  const clipId = "clip-" + drawKey.replace(/[^a-zA-Z0-9_-]/g, "_");
  const fy = (v: number) => (formatY ? formatY(v) : v.toPrecision(3));

  const render = (d: Drawing, isDraft = false) => {
    const a = toPx(d.a);
    if (!a || !rect) return null;
    const cls = "dw" + (isDraft ? " draft" : "") + (selected === d.id ? " sel" : "");
    const pick = isDraft ? undefined : (e: React.MouseEvent) => (e.stopPropagation(), setSelected(selected === d.id ? null : d.id));
    const L = rect.x, R = rect.x + rect.width, T = rect.y, B = rect.y + rect.height;

    if (d.tool === "hline") {
      if (a[1] < T || a[1] > B) return null;
      return (
        <g key={d.id} className={cls} onClick={pick}>
          <line className="hit" x1={L} x2={R} y1={a[1]} y2={a[1]} />
          <line x1={L} x2={R} y1={a[1]} y2={a[1]} strokeDasharray="5 3" />
          <text x={R - 2} y={a[1] - 4} textAnchor="end">{fy(d.a.y)}</text>
        </g>
      );
    }
    if (d.tool === "vline") {
      if (a[0] < L || a[0] > R) return null;
      return (
        <g key={d.id} className={cls} onClick={pick}>
          <line className="hit" x1={a[0]} x2={a[0]} y1={T} y2={B} />
          <line x1={a[0]} x2={a[0]} y1={T} y2={B} strokeDasharray="5 3" />
          <text x={a[0] + 4} y={T + 11}>{String(d.a.x)}</text>
        </g>
      );
    }
    if (d.tool === "note") {
      return (
        <g key={d.id} className={cls + " note"} onClick={pick}>
          <circle cx={a[0]} cy={a[1]} r={2.5} />
          <text x={a[0] + 6} y={a[1] - 6}>{d.text}</text>
        </g>
      );
    }
    const b = d.b && toPx(d.b);
    if (!b) return null;
    if (d.tool === "zone") {
      return (
        <g key={d.id} className={cls + " zone"} onClick={pick}>
          <rect x={Math.min(a[0], b[0])} y={Math.min(a[1], b[1])} width={Math.abs(a[0] - b[0])} height={Math.abs(a[1] - b[1])} />
        </g>
      );
    }
    // Trend: change between the two ends.
    const dy = d.b!.y - d.a.y;
    const pct = d.a.y !== 0 ? (dy / Math.abs(d.a.y)) * 100 : null;
    const years = Number(d.b!.x) - Number(d.a.x);
    const label =
      `${dy >= 0 ? "+" : "−"}${fy(Math.abs(dy))}` +
      (pct != null && Number.isFinite(pct) ? ` (${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%)` : "") +
      (Number.isFinite(years) && years !== 0 ? ` · ${Math.abs(years)} y` : "");
    return (
      <g key={d.id} className={cls} onClick={pick}>
        <line className="hit" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
        <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
        <circle cx={a[0]} cy={a[1]} r={2.5} />
        <circle cx={b[0]} cy={b[1]} r={2.5} />
        <text x={b[0] + 5} y={b[1] - 5}>{label}</text>
      </g>
    );
  };

  return (
    <>
      <svg
        ref={svgRef}
        className={"draw-layer" + (tool ? " active" : "")}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onClick={() => !tool && setSelected(null)}
      >
        {rect && (
          <defs>
            <clipPath id={clipId}>
              <rect x={rect.x} y={rect.y - 14} width={rect.width + 60} height={rect.height + 14} />
            </clipPath>
          </defs>
        )}
        <g clipPath={rect ? `url(#${clipId})` : undefined}>
          {drawings.map((d) => render(d))}
          {draft && render(draft, true)}
        </g>
      </svg>

      {note && (
        <input
          className="draw-note-input"
          style={{ left: note.px[0] + 6, top: note.px[1] - 22 }}
          autoFocus
          placeholder="Note, then Enter"
          value={note.text}
          onChange={(e) => setNote({ ...note, text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && note.text.trim()) {
              drawingsStore.add(drawKey, { id: newId(), tool: "note", a: note.at, text: note.text.trim() });
              setNote(null);
            }
            if (e.key === "Escape") setNote(null);
          }}
          onBlur={() => setNote(null)}
        />
      )}

      <div className={"draw-tools" + (tool || selected ? " open" : "")}>
        {TOOLS.map((t) => (
          <button key={t.tool} className={tool === t.tool ? "on" : ""} title={t.title} onClick={() => setTool(tool === t.tool ? null : t.tool)}>
            {t.glyph}
          </button>
        ))}
        {selected && (
          <button title="Delete the selected drawing (Delete)" onClick={() => (drawingsStore.remove(drawKey, selected), setSelected(null))}>
            ✕
          </button>
        )}
        {drawings.length > 0 && (
          <button title="Clear all drawings on this chart" onClick={() => (drawingsStore.clear(drawKey), setSelected(null))}>
            ⌫
          </button>
        )}
      </div>
    </>
  );
}
