import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../state/store";
import { useIndicator, useSize } from "../lib/hooks";
import { latest } from "../lib/api";
import { BY_ISO, countryName } from "../lib/countries";
import { METRICS, metricByCode } from "../lib/metrics";
import { makeScale, NO_DATA } from "../lib/color";
import { fmtAxis } from "../lib/format";
import { HOME_VIEW, angle, attach, getEngine, live, refresh, subscribe } from "../globe/engine";
import { Loader } from "../components/Loader";

function pointInPolygon(x: number, y: number, pts: [number, number][]) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function GlobePanel() {
  const [wrapRef, size] = useSize<HTMLDivElement>();
  const mountRef = useRef<HTMLDivElement>(null);

  const metricCode = useStore((s) => s.metric);
  const selection = useStore((s) => s.selection);
  const flyTarget = useStore((s) => s.flyTarget);
  const { setMetric, select, setSelection, clearSelection } = useStore.getState();
  const metric = metricByCode(metricCode);
  const { data, error, loading } = useIndicator(metricCode);

  const [lasso, setLasso] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [spin, setSpin] = useState(false);
  const [path, setPath] = useState<[number, number][] | null>(null);
  const lassoActive = lasso || altHeld;

  // Build progress of the shared globe (only the first time per window).
  const [built, setBuilt] = useState(() => getEngine().built / getEngine().total);
  useEffect(() => subscribe(() => setBuilt(getEngine().built / getEngine().total)), []);

  // Latest value per country + colour scale.
  const { values, ranks, scale } = useMemo(() => {
    const values = new Map<string, [number, number]>();
    if (data) {
      for (const iso of BY_ISO.keys()) {
        const l = latest(data.series[iso]);
        if (l) values.set(iso, l);
      }
    }
    const ordered = [...values.entries()].sort((a, b) => b[1][1] - a[1][1]);
    const ranks = new Map(ordered.map(([iso], i) => [iso, i + 1]));
    const scale = makeScale([...values.values()].map((v) => v[1]), metric?.diverging);
    return { values, ranks, scale };
  }, [data, metric?.diverging]);

  // Borrow the shared globe while this panel is mounted.
  useEffect(() => (mountRef.current ? attach(mountRef.current) : undefined), []);

  useEffect(() => {
    if (size.w && size.h) getEngine().globe.width(size.w).height(size.h);
  }, [size]);

  useEffect(() => {
    Object.assign(live, { values, ranks, scale, selection, metric, total: values.size });
    refresh();
  }, [values, ranks, scale, selection, metric]);

  useEffect(() => {
    getEngine().globe.controls().autoRotate = spin;
  }, [spin]);

  useEffect(() => {
    if (!flyTarget) return;
    const f = BY_ISO.get(flyTarget.iso3);
    if (!f) return;
    const [lng, lat] = f.properties.centroid;
    getEngine().globe.pointOfView({ lat, lng, altitude: 1.6 }, 1100);
  }, [flyTarget]);

  // Holding Alt turns on the lasso temporarily.
  useEffect(() => {
    const down = (e: KeyboardEvent) => e.key === "Alt" && (e.preventDefault(), setAltHeld(true));
    const up = (e: KeyboardEvent) => e.key === "Alt" && setAltHeld(false);
    const blur = () => setAltHeld(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  const finishLasso = (pts: [number, number][], additive: boolean) => {
    const g = getEngine().globe;
    if (pts.length < 3) return;
    const pov = g.pointOfView();
    const hits: string[] = [];
    for (const [iso, f] of BY_ISO) {
      const [lng, lat] = f.properties.centroid;
      if (angle(lat, lng, pov.lat, pov.lng) > 78) continue; // far side of the globe
      const { x, y } = g.getScreenCoords(lat, lng);
      if (pointInPolygon(x, y, pts)) hits.push(iso);
    }
    if (!hits.length) return;
    setSelection(additive ? [...useStore.getState().selection, ...hits] : hits);
  };

  const onLassoDown = (e: React.PointerEvent<SVGSVGElement>) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    setPath([[e.clientX - r.left, e.clientY - r.top]]);
  };
  const onLassoMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!path) return;
    const r = e.currentTarget.getBoundingClientRect();
    setPath([...path, [e.clientX - r.left, e.clientY - r.top]]);
  };
  const onLassoUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (path) finishLasso(path, e.shiftKey || e.ctrlKey);
    setPath(null);
  };

  const groups = useMemo(() => {
    const out = new Map<string, typeof METRICS>();
    for (const m of METRICS) out.set(m.group, [...(out.get(m.group) ?? []), m]);
    return [...out.entries()];
  }, []);

  return (
    <div className="globe-panel" ref={wrapRef}>
      <div ref={mountRef} className="globe-host" />
      {built < 1 && <Loader overlay label="Drawing the globe…" progress={built} />}
      {built >= 1 && loading && <Loader compact label={`Loading ${metric?.label ?? "data"} from the World Bank…`} />}

      {lassoActive && (
        <svg
          className="lasso-layer"
          onPointerDown={onLassoDown}
          onPointerMove={onLassoMove}
          onPointerUp={onLassoUp}
        >
          {path && <polygon points={path.map((p) => p.join(",")).join(" ")} />}
        </svg>
      )}

      <div className="globe-head">
        <div className="kicker">{metric?.group ?? "Indicator"}</div>
        <select className="metric-select" value={metricCode} onChange={(e) => setMetric(e.target.value)}>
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
        <div className="byline">
          {error && <span className="err">{error}</span>}
          {data && !loading && (
            <>
              {values.size} countries · latest available year · World Bank, updated {data.updated}
            </>
          )}
        </div>
      </div>

      <div className="globe-tools">
        <button className={lasso ? "on" : ""} onClick={() => setLasso(!lasso)} title="Lasso select (or hold Alt). Shift adds to the selection.">
          Lasso
        </button>
        <button className={spin ? "on" : ""} onClick={() => setSpin(!spin)} title="Slow rotation">
          Spin
        </button>
        <button onClick={() => getEngine().globe.pointOfView(HOME_VIEW, 800)}>Reset</button>
        {selection.length > 0 && (
          <button onClick={clearSelection} title="Clear selection">
            Clear {selection.length}
          </button>
        )}
      </div>

      {selection.length > 0 && (
        <div className="globe-selection">
          {selection.slice(0, 12).map((iso) => (
            <span key={iso} className="chip" onClick={() => select(iso, "toggle")} title="Remove">
              {countryName(iso)}
            </span>
          ))}
          {selection.length > 12 && <span className="chip muted">+{selection.length - 12}</span>}
        </div>
      )}

      <div className="legend">
        <div className="legend-ramp">
          {scale.ramp.map((c, i) => (
            <div key={c + i} className="legend-cell">
              <i style={{ background: c }} />
              <span>{values.size > 0 && i < scale.breaks.length ? fmtAxis(+scale.breaks[i].toPrecision(2), metric?.unit) : ""}</span>
            </div>
          ))}
          <div className="legend-cell nodata">
            <i style={{ background: NO_DATA }} />
            <span>n/a</span>
          </div>
        </div>
        <div className="legend-note">{metric?.diverging ? "Classes centred on zero" : "Seven quantile classes"}</div>
      </div>
    </div>
  );
}
