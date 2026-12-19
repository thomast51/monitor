import { useEffect, useMemo, useRef, useState } from "react";
import { useCsv } from "../lib/csvExport";
import { useStore, useStoreApi } from "../state/store";
import { useSize } from "../lib/hooks";
import { useGlobeData } from "../globe/modes";
import { COMMODITY_HS, COUNTRY_ETF, PERIODS } from "../lib/worldMarkets";
import { openPanel } from "../workspace/dock";
import { BY_ISO, countryName } from "../lib/countries";
import { METRICS } from "../lib/metrics";
import { makeScale, NO_DATA, scaleKind } from "../lib/color";
import { fmtAxis } from "../lib/format";
import { HOME_VIEW, acquireEngine, angle, releaseEngine } from "../globe/engine";
import { onPanelRemoved, kindOf } from "../workspace/dock";
import { usePanel } from "../workspace/PanelShell";
import { Loader } from "../components/Loader";
import { useFlowLayers } from "../globe/layers";
import { onDetailStatus } from "../globe/detail";
import { RegionOverlay } from "../globe/RegionOverlay";
import { useCountryDragOut } from "../globe/DragOut";
import { FLOW_COLORS, LAYERS, productLabel, type LayerKey } from "../lib/flows";

function pointInPolygon(x: number, y: number, pts: [number, number][]) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// A globe closed for good gives its engine back to the pool. (Registered on
// first mount: the dock module imports this one, so it may not be ready yet.)
let releasing = false;
function releaseOnClose() {
  if (releasing) return;
  releasing = true;
  onPanelRemoved((id) => {
    if (kindOf(id) === "globe") releaseEngine(id);
  });
}

export function GlobePanel() {
  const store = useStoreApi();
  const panel = usePanel();
  const panelId = panel.id || "globe";
  const camSync = panel.params.camSync === true;
  const engine = useMemo(() => acquireEngine(panelId), [panelId]);
  const live = engine.live;
  // Clicks on this globe select into this panel's link group.
  engine.store = store;
  releaseOnClose();
  const [wrapRef, size] = useSize<HTMLDivElement>();
  const mountRef = useRef<HTMLDivElement>(null);

  const metricCode = useStore((s) => s.metric);
  const selection = useStore((s) => s.selection);
  const flyTarget = useStore((s) => s.flyTarget);
  // The regions view brings its own legend.
  const regionsOn = useStore((s) => s.regionView.active && !!s.focus);
  const { setMetric, select, setSelection, clearSelection, setGlobeMode } = store.getState();
  const globeMode = useStore((s) => s.globeMode);
  const marketPeriod = useStore((s) => s.marketPeriod);
  const exposure = useStore((s) => s.exposure);
  const gd = useGlobeData();
  const { values, error, loading } = gd;
  const metric = gd.metric;

  const [lasso, setLasso] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [spin, setSpin] = useState(false);
  const [path, setPath] = useState<[number, number][] | null>(null);
  const lassoActive = lasso || altHeld;
  const [layersOpen, setLayersOpen] = useState(false);
  const layers = useStore((s) => s.layers);
  const product = useStore((s) => s.product);
  const productYear = useStore((s) => s.productYear);
  const focus = useStore((s) => s.focus);
  const flowStatus = useFlowLayers(engine);

  // Map detail download (first zoom-in only).
  const [detailStatus, setDetailStatus] = useState<string | null>(null);
  useEffect(() => onDetailStatus(setDetailStatus), []);

  // Build progress of the shared globe (only the first time per window).
  const [built, setBuilt] = useState(() => engine.built / engine.total);
  useEffect(() => engine.subscribe(() => setBuilt(engine.built / engine.total)), [engine]);

  // Latest value per country + colour scale.
  const { ranks, scale } = useMemo(() => {
    const ordered = [...values.entries()].sort((a, b) => b[1][1] - a[1][1]);
    const ranks = new Map(ordered.map(([iso], i) => [iso, i + 1]));
    const scale = makeScale([...values.values()].map((v) => v[1]), scaleKind(metric));
    return { ranks, scale };
  }, [values, metric]);

  // What colours the globe, country by country.
  useCsv("globe", () => ({
    name: `globe-${metric?.label ?? "values"}`,
    columns: ["country", "iso3", "year", metric?.label ?? "value", "rank"],
    rows: [...values.entries()]
      .sort((a, b) => b[1][1] - a[1][1])
      .map(([iso, [y, v]]) => [countryName(iso), iso, y, v, ranks.get(iso)]),
  }));

  // Tab menu: move together with the other synced globes.
  useEffect(() => {
    engine.camSync = camSync;
  }, [engine, camSync]);

  // Borrow the shared globe while this panel is mounted.
  useEffect(() => (mountRef.current ? engine.attach(mountRef.current) : undefined), [engine]);

  useEffect(() => {
    if (size.w && size.h) engine.globe.width(size.w).height(size.h);
  }, [size]);

  useEffect(() => {
    Object.assign(live, { values, ranks, scale, selection, metric, total: values.size, notes: gd.notes });
    engine.refresh();
  }, [values, ranks, scale, selection, metric, gd.notes]);

  // A trade line opens what is traded on that route, in the Flows panel.
  useEffect(() => {
    live.onArcClick = (a) => {
      if (a.kind !== "exports" && a.kind !== "imports") return;
      const s = store.getState();
      s.setRoute(a.kind === "exports" ? { reporter: a.from, partner: a.to, flow: "X" } : { reporter: a.to, partner: a.from, flow: "M" });
      s.setFlowsTab("trade");
      openPanel("flows");
    };
    return () => {
      live.onArcClick = null;
    };
  }, []);

  // In markets mode a click also charts the country's fund.
  useEffect(() => {
    live.onCountryClick =
      globeMode === "markets"
        ? (iso: string) => {
            const sym = COUNTRY_ETF[iso];
            if (!sym) return;
            store.getState().setSymbol(sym);
            openPanel("chart");
          }
        : null;
    return () => {
      live.onCountryClick = null;
    };
  }, [globeMode]);

  useEffect(() => {
    engine.globe.controls().autoRotate = spin;
  }, [spin]);

  useEffect(() => {
    if (!flyTarget) return;
    if (flyTarget.lat != null && flyTarget.lng != null) {
      engine.globe.pointOfView({ lat: flyTarget.lat, lng: flyTarget.lng, altitude: flyTarget.alt ?? 1.4 }, 1100);
      return;
    }
    const f = flyTarget.iso3 ? BY_ISO.get(flyTarget.iso3) : undefined;
    if (!f) return;
    const [lng, lat] = f.properties.centroid;
    engine.globe.pointOfView({ lat, lng, altitude: 1.6 }, 1100);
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
    const g = engine.globe;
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
    setSelection(additive ? [...store.getState().selection, ...hits] : hits);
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

  const dragGhost = useCountryDragOut(wrapRef, engine);

  return (
    <div className="globe-panel" ref={wrapRef}>
      <div ref={mountRef} className="globe-host" />
      {dragGhost}
      {built < 1 && <Loader overlay label="Drawing the globe…" progress={built} />}
      {built >= 1 && detailStatus && !loading && <Loader compact label={detailStatus} />}
      {built >= 1 && (loading || flowStatus.loading.length > 0) && (
        <Loader
          compact
          label={
            loading
              ? `Loading ${metric?.label ?? "data"}…`
              : `Loading ${flowStatus.loading.join(", ")}…`
          }
        />
      )}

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
        <div className="kicker">{globeMode === "metric" ? metric?.group ?? "Indicator" : globeMode === "none" ? "Map" : "Live"}</div>
        <div className="metric-row">
        <select
          className="metric-select"
          value={globeMode === "metric" ? metricCode : "@" + globeMode}
          onChange={(e) => {
            const v = e.target.value;
            if (v.startsWith("@")) setGlobeMode(v.slice(1) as "markets");
            else setMetric(v);
          }}
        >
          <option value="@none">Plain map (no statistic)</option>
          <optgroup label="Live">
            <option value="@markets">Stock markets (country funds)</option>
            <option value="@fx">Currencies vs US dollar</option>
            <option value="@news">News attention</option>
            <option value="@exposure">Exports of {COMMODITY_HS[exposure]?.label.toLowerCase() ?? exposure}</option>
          </optgroup>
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
        {globeMode !== "none" && (
          <button className="metric-clear" title="Clear the map: back to plain countries" onClick={() => setGlobeMode("none")}>
            ×
          </button>
        )}
        </div>
        <div className="byline">
          {error && <span className="err">{error}</span>}
          {!loading && gd.byline}
        </div>
        {(globeMode === "markets" || globeMode === "fx") && (
          <div className="seg small globe-period">
            {PERIODS.map((p) => (
              <button key={p} className={marketPeriod === p ? "on" : ""} onClick={() => setGlobeMode(globeMode, { period: p })}>
                {p}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="globe-tools">
        <button className={lasso ? "on" : ""} onClick={() => setLasso(!lasso)} title="Lasso select (or hold Alt). Shift adds to the selection.">
          Lasso
        </button>
        <button className={spin ? "on" : ""} onClick={() => setSpin(!spin)} title="Slow rotation">
          Spin
        </button>
        <button onClick={() => engine.globe.pointOfView(HOME_VIEW, 800)}>Reset</button>
        <button className={layersOpen ? "on" : ""} onClick={() => setLayersOpen(!layersOpen)} title="Flow layers">
          Layers
        </button>
        {selection.length > 0 && (
          <button onClick={clearSelection} title="Clear selection">
            Clear {selection.length}
          </button>
        )}
      </div>

      {layersOpen && (
        <div className="layer-menu">
          <div className="kicker">Flows</div>
          {LAYERS.map((l) => (
            <label key={l.key} title={l.hint}>
              <input type="checkbox" checked={layers[l.key]} onChange={() => store.getState().setLayer(l.key)} />
              <span className={`swatch swatch-${l.key}`} />
              {l.label}
              {l.key === "trade" && layers.trade && <em>{focus && selection.includes(focus) ? countryName(focus) : "select a country"}</em>}
            </label>
          ))}
          {layers.trade && (
            <div className="trade-key">
              <span><i style={{ background: FLOW_COLORS.exports }} />Exports: high arcs, arrows out to partners</span>
              <span><i style={{ background: FLOW_COLORS.imports }} />Imports: low arcs, arrows in to the country</span>
            </div>
          )}
          {flowStatus.errors.map((e) => (
            <div key={e} className="err">{e}</div>
          ))}
        </div>
      )}

      <FlowChips layers={layers} product={productYear ? `${productLabel(product)} · ${productYear}` : productLabel(product)} onOff={(k) => store.getState().setLayer(k, false)} />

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

      <RegionOverlay engine={engine} />
      <div className="legend" hidden={regionsOn || globeMode === "none"}>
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
        <div className="legend-note">{metric?.worse === "high" ? "Seven quantile classes · deeper red is worse" : metric?.diverging ? "Classes centred on zero" : "Seven quantile classes"}</div>
      </div>
    </div>
  );
}

/** Flow layers drawn on top of the map, each with a × to take it off. */
const REMOVABLE: LayerKey[] = ["product", "trade", "oil", "lng", "conflict", "pipes", "ports", "cables"];
function FlowChips({ layers, product, onOff }: { layers: Record<LayerKey, boolean>; product: string; onOff: (k: LayerKey) => void }) {
  const on = REMOVABLE.filter((k) => layers[k]);
  if (!on.length) return null;
  return (
    <div className="globe-flow-chips">
      {on.map((k) => (
        <button key={k} className="chip" onClick={() => onOff(k)} title="Remove from this globe">
          <span className={`swatch swatch-${k}`} />
          {LAYERS.find((l) => l.key === k)?.label}
          {k === "product" && <em>{product}</em>}
          <b>×</b>
        </button>
      ))}
    </div>
  );
}
