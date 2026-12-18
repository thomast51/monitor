import { useEffect, useMemo, useRef, useState } from "react";
import Globe, { type GlobeInstance } from "globe.gl";
import { DoubleSide, MeshBasicMaterial } from "three";
import { useStore } from "../state/store";
import { useIndicator, useSize } from "../lib/hooks";
import { latest } from "../lib/api";
import { BY_ISO, FEATURES, countryName, type CountryFeature } from "../lib/countries";
import { METRICS, metricByCode } from "../lib/metrics";
import { makeScale, NO_DATA, PAPER, VERMILION } from "../lib/color";
import { fmtAxis, fmtValue } from "../lib/format";

const OCEAN = "#D6DDD8";
const STROKE = "rgba(22,21,19,0.55)";
const SIDE = "#8E877A";

// One material per colour, shared by every country with that colour.
const materials = new Map<string, MeshBasicMaterial>();
const mat = (color: string) => {
  let m = materials.get(color);
  if (!m) {
    m = new MeshBasicMaterial({ color, side: DoubleSide });
    materials.set(color, m);
  }
  return m;
};

const toRad = (d: number) => (d * Math.PI) / 180;
/** Great-circle angle between two points, in degrees. */
function angle(lat1: number, lng1: number, lat2: number, lng2: number) {
  const a =
    Math.sin(toRad(lat1)) * Math.sin(toRad(lat2)) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng1 - lng2));
  return (Math.acos(Math.min(1, Math.max(-1, a))) * 180) / Math.PI;
}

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
  const globeRef = useRef<GlobeInstance | null>(null);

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

  // Live values for the globe's accessors, which are created once.
  const live = useRef({ values, ranks, scale, selection, hover: null as string | null, metric, total: 0 });
  live.current = { ...live.current, values, ranks, scale, selection, metric, total: values.size };

  const refresh = () => {
    const g = globeRef.current;
    if (!g) return;
    const L = live.current;
    const iso = (d: object) => (d as CountryFeature).properties.iso3;
    g.polygonCapMaterial((d: object) => {
      const i = iso(d);
      const v = i ? L.values.get(i)?.[1] : undefined;
      return mat(v == null ? NO_DATA : L.scale.color(v));
    })
      .polygonSideMaterial((d: object) => mat(L.selection.includes(iso(d) ?? "") ? VERMILION : SIDE))
      .polygonStrokeColor((d: object) => (L.selection.includes(iso(d) ?? "") ? VERMILION : STROKE))
      .polygonAltitude((d: object) => {
        const i = iso(d);
        if (i && L.selection.includes(i)) return 0.028;
        if (i && i === L.hover) return 0.014;
        return 0.004;
      });
  };

  // Create the globe once per mount.
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const g = new Globe(el, { rendererConfig: { antialias: true } })
      .backgroundColor(PAPER)
      .showAtmosphere(false)
      .showGraticules(true)
      .globeMaterial(new MeshBasicMaterial({ color: OCEAN }))
      .polygonsData(FEATURES)
      .polygonCapCurvatureResolution(4)
      .polygonsTransitionDuration(250)
      .polygonLabel((d: object) => {
        const f = d as CountryFeature;
        const L = live.current;
        const iso = f.properties.iso3;
        const v = iso ? L.values.get(iso) : undefined;
        const rank = iso ? L.ranks.get(iso) : undefined;
        return `<div class="globe-tip">
          <div class="tip-name">${f.properties.name}</div>
          <div class="tip-metric">${L.metric?.label ?? ""}</div>
          <div class="tip-value">${v ? fmtValue(v[1], L.metric?.unit) : "No data"}${v ? `<span> · ${v[0]}</span>` : ""}</div>
          ${rank ? `<div class="tip-rank">Rank ${rank} of ${L.total}</div>` : ""}
        </div>`;
      })
      .onPolygonHover((d: object | null) => {
        live.current.hover = d ? (d as CountryFeature).properties.iso3 : null;
        el.style.cursor = d ? "pointer" : "grab";
        refresh();
      })
      .onPolygonClick((d: object, ev: MouseEvent) => {
        const iso = (d as CountryFeature).properties.iso3;
        if (!iso) return;
        select(iso, ev.ctrlKey || ev.shiftKey || ev.metaKey ? "toggle" : "replace");
      })
      .onGlobeClick(() => clearSelection());
    g.pointOfView({ lat: 28, lng: 12, altitude: 2.3 });
    const c = g.controls();
    c.autoRotateSpeed = 0.35;
    c.enableDamping = true;
    globeRef.current = g;
    refresh();
    return () => {
      g._destructor();
      el.innerHTML = "";
      globeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (size.w && size.h) globeRef.current?.width(size.w).height(size.h);
  }, [size]);

  useEffect(refresh, [values, scale, selection]);

  useEffect(() => {
    const c = globeRef.current?.controls();
    if (c) c.autoRotate = spin;
  }, [spin]);

  useEffect(() => {
    if (!flyTarget) return;
    const f = BY_ISO.get(flyTarget.iso3);
    if (!f) return;
    const [lng, lat] = f.properties.centroid;
    globeRef.current?.pointOfView({ lat, lng, altitude: 1.6 }, 1100);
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
    const g = globeRef.current;
    if (!g || pts.length < 3) return;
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
      <div ref={mountRef} className="globe-mount" />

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
          {loading && "Loading World Bank data…"}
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
        <button onClick={() => globeRef.current?.pointOfView({ lat: 28, lng: 12, altitude: 2.3 }, 800)}>Reset</button>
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
