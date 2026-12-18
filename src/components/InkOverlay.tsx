// Freehand pen over the whole window: annotate anything.
//   D          pen on / off (when not typing in a field)
//   Shift+D    erase every drawing in this window
//   Ctrl+Z     undo the last stroke (pen on)
//   1–6        pick a colour (pen on);  Esc  pen off
// Strokes stay on screen while the pen is off, until erased. Each window
// (main and pop-outs) has its own. Nothing is saved.
import { useEffect, useRef, useState } from "react";

/** The top-bar Pen button talks to the overlay through these window events. */
export const PEN_TOGGLE = "monitor:pen-toggle";
export const PEN_STATE = "monitor:pen-state";

interface Stroke {
  color: string;
  width: number;
  points: [number, number][];
}

const COLORS = [
  { color: "#C8361E", name: "Vermilion" },
  { color: "#161513", name: "Ink" },
  { color: "#2D6E7E", name: "Teal" },
  { color: "#D9A441", name: "Gold" },
  { color: "#2F6B4F", name: "Green" },
  { color: "#6B4C7A", name: "Violet" },
];
const WIDTHS = [2, 4, 8];

/** Smooth path through the points (quadratic curves via midpoints). */
function pathOf(pts: [number, number][]): string {
  if (!pts.length) return "";
  if (pts.length < 3) return `M${pts[0][0]},${pts[0][1]} ` + pts.map((p) => `L${p[0]},${p[1]}`).join(" ");
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    d += ` Q${x},${y} ${(x + nx) / 2},${(y + ny) / 2}`;
  }
  const last = pts[pts.length - 1];
  return d + ` L${last[0]},${last[1]}`;
}

function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || !!el.closest?.("input, textarea, select, [cmdk-root]"));
}

export function InkOverlay() {
  const [on, setOn] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [current, setCurrent] = useState<Stroke | null>(null);
  const [color, setColor] = useState(COLORS[0].color);
  const [width, setWidth] = useState(WIDTHS[1]);
  const drawing = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === "d" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (e.shiftKey) {
          setStrokes([]);
          setCurrent(null);
        } else setOn((v) => !v);
        return;
      }
      if (!on) return;
      if (e.key === "Escape") setOn(false);
      else if ((e.ctrlKey || e.metaKey) && k === "z") {
        e.preventDefault();
        setStrokes((s) => s.slice(0, -1));
      } else if (/^[1-6]$/.test(e.key) && !e.ctrlKey) setColor(COLORS[Number(e.key) - 1].color);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);

  useEffect(() => {
    const toggle = () => setOn((v) => !v);
    window.addEventListener(PEN_TOGGLE, toggle);
    return () => window.removeEventListener(PEN_TOGGLE, toggle);
  }, []);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(PEN_STATE, { detail: on }));
  }, [on]);

  // The stroke being drawn lives in a ref (updated on every pointer move)
  // and is mirrored to state for rendering.
  const cur = useRef<Stroke | null>(null);
  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    drawing.current = true;
    cur.current = { color, width, points: [[e.clientX, e.clientY]] };
    setCurrent(cur.current);
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawing.current || !cur.current) return;
    // Coalesced events give smooth lines on fast strokes.
    const co = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const evs = co.length ? co : [e.nativeEvent];
    cur.current = { ...cur.current, points: [...cur.current.points, ...evs.map((p) => [p.clientX, p.clientY] as [number, number])] };
    setCurrent(cur.current);
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    const c = cur.current;
    cur.current = null;
    setCurrent(null);
    if (!c) return;
    // A click without movement leaves a dot.
    const done = c.points.length === 1 ? { ...c, points: [c.points[0], [c.points[0][0] + 0.1, c.points[0][1]] as [number, number]] } : c;
    setStrokes((s) => [...s, done]);
  };

  const all = current ? [...strokes, current] : strokes;
  if (!on && !all.length) return null;

  return (
    <>
      <svg
        className={"ink-layer" + (on ? " on" : "")}
        onPointerDown={on ? down : undefined}
        onPointerMove={on ? move : undefined}
        onPointerUp={on ? up : undefined}
        onPointerCancel={on ? up : undefined}
      >
        {all.map((s, i) => (
          <path key={i} d={pathOf(s.points)} stroke={s.color} strokeWidth={s.width} />
        ))}
      </svg>

      {on && (
        <div className="ink-bar" onPointerDown={(e) => e.stopPropagation()}>
          <span className="ink-title">Pen</span>
          {COLORS.map((c, i) => (
            <button
              key={c.color}
              className={"ink-swatch" + (color === c.color ? " on" : "")}
              style={{ background: c.color }}
              title={`${c.name} (${i + 1})`}
              onClick={() => setColor(c.color)}
            />
          ))}
          <label className="ink-custom" title="Any colour">
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          </label>
          <span className="ink-sep" />
          {WIDTHS.map((w) => (
            <button key={w} className={"ink-width" + (width === w ? " on" : "")} title={`${w}px`} onClick={() => setWidth(w)}>
              <i style={{ height: w, background: color }} />
            </button>
          ))}
          <span className="ink-sep" />
          <button onClick={() => setStrokes((s) => s.slice(0, -1))} disabled={!strokes.length} title="Undo (Ctrl+Z)">
            Undo
          </button>
          <button onClick={() => setStrokes([])} disabled={!strokes.length} title="Erase all (Shift+D)">
            Erase all
          </button>
          <button onClick={() => setOn(false)} title="Pen off (D or Esc); drawings stay">
            Done
          </button>
        </div>
      )}
    </>
  );
}
