// The globe is expensive to build (filling 241 country shapes on a sphere
// costs seconds of CPU), so each window keeps ONE instance alive for its
// whole life. Panels borrow its DOM element when they mount and give it
// back when they unmount; layout switches never rebuild it.
//
// Countries are added in batches across frames, visible side first, so even
// the first build never freezes the window.
import Globe, { type GlobeInstance } from "globe.gl";
import { DoubleSide, MeshBasicMaterial } from "three";
import { useStore } from "../state/store";
import { FEATURES, type CountryFeature } from "../lib/countries";
import { FLOW, makeScale, NO_DATA, OCEAN, PAPER, SIDE, STROKE, VERMILION, type Scale } from "../lib/color";
import { fmtValue } from "../lib/format";
import type { Metric } from "../lib/metrics";
import { CHOKEPOINTS, type Chokepoint } from "../lib/flows";
import { clearAltitude, setArrowFocus, setArrowZoom, setArrows } from "./arrows";
import { applyDetailTheme, detailElement, detailLabels, setDetailLoaded, type DetailLabel } from "./detail";

/** Degrees between cap fill points: higher is much cheaper to build. */
const CAP_RESOLUTION = 5;
const BATCH = 18;
/** Height of country fills above the sphere, as a fraction of its radius.
 *  The fills are flat triangles between grid points, so their middles sag
 *  inward (~0.5% at CAP_RESOLUTION 5); below this the ocean shows through
 *  and flickers (z-fighting). Lines and markers sit just above it. */
const BASE_ALT = 0.007;
export const HOME_VIEW = { lat: 28, lng: 12, altitude: 2.3 };

const materials = new Map<string, MeshBasicMaterial>();
export const mat = (color: string) => {
  let m = materials.get(color);
  if (!m) {
    m = new MeshBasicMaterial({ color, side: DoubleSide });
    materials.set(color, m);
  }
  return m;
};

/** What the accessors read; panels update it, then call refresh(). */
export const live = {
  values: new Map<string, [number, number]>(),
  ranks: new Map<string, number>(),
  scale: makeScale([]) as Scale,
  selection: [] as string[],
  hover: null as string | null,
  /** Hovered region shape (region layer). */
  hoverRegion: null as number | null,
  metric: undefined as Metric | undefined,
  total: 0,
  /** Extra tooltip line per country (live modes). */
  notes: new Map<string, string>(),
  /** Extra action on a country click (markets mode charts the fund). */
  onCountryClick: null as ((iso3: string) => void) | null,
  /** Click on a flow arc (trade arcs open their route's products). */
  onArcClick: null as ((a: Arc) => void) | null,
};

// ---------- Region layer: one country split into its regions ----------

export interface RegionFeature {
  type: "Feature";
  geometry: { type: "MultiPolygon"; coordinates: [number, number][][][] };
  properties: { region: true; iso3: string; idx: number; name: string; code: string | null };
}
export const regionLayer = {
  iso3: null as string | null,
  features: [] as RegionFeature[],
  color: (_f: RegionFeature) => NO_DATA as string,
  tip: (_f: RegionFeature) => "",
  onClick: null as ((f: RegionFeature) => void) | null,
};
const isRegion = (d: object): d is RegionFeature => !!(d as RegionFeature).properties?.region;

/** Shows a country's regions in place of the country (null hides them). */
export function setRegionLayer(next: Partial<typeof regionLayer> | null) {
  if (!next) Object.assign(regionLayer, { iso3: null, features: [], onClick: null });
  else Object.assign(regionLayer, next);
  live.hoverRegion = null;
  applyPolygons();
  refresh();
}

let builtList: CountryFeature[] = [];
function applyPolygons() {
  const g = engine?.globe;
  if (!g) return;
  const iso = regionLayer.features.length ? regionLayer.iso3 : null;
  g.polygonsData(iso ? [...builtList.filter((f) => f.properties.iso3 !== iso), ...regionLayer.features] : builtList);
}

// ---------- Flow layers ----------

export interface Arc {
  kind: "oil" | "lng" | "exports" | "imports";
  from: string;
  to: string;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  color: string;
  /** 0..1, scales the stroke. */
  weight: number;
  label: string;
}
export interface PathLine {
  kind: "lane-Major" | "lane-Middle" | "lane-Minor" | "cable";
  name: string;
  points: [number, number][];
}

/** Pulses where trade arrives (partners for exports, the country for imports). */
export interface FlowRing { lat: number; lng: number; color: string; size: number }

const flowState = {
  arcs: [] as Arc[],
  rings: [] as FlowRing[],
  paths: [] as PathLine[],
  choke: false,
};

const hexToRgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
function pathStyle(kind: PathLine["kind"]) {
  const lane = (a: number) => `rgba(${FLOW.lane},${a})`;
  switch (kind) {
    case "lane-Major": return { color: lane(0.62), dash: 0.012, gap: 0.006, time: 90000 };
    case "lane-Middle": return { color: lane(0.38), dash: 0.012, gap: 0.008, time: 120000 };
    case "lane-Minor": return { color: lane(0.2), dash: 1, gap: 0, time: 0 };
    default: return { color: hexToRgba(FLOW.cable, 0.5), dash: 1, gap: 0, time: 0 };
  }
}

/** Arcs touching the selection stay vivid; the rest fade when a selection exists. */
function arcAlpha(a: Arc) {
  const sel = live.selection;
  if (!sel.length) return 0.85;
  return sel.includes(a.from) || sel.includes(a.to) ? 0.95 : 0.12;
}

function applyFlows() {
  const g = engine?.globe;
  if (!g) return;
  hoverArc = null;
  g.arcsData(flowState.arcs);
  applyArrows();
  g.pathsData(flowState.paths);
  const chokes = flowState.choke ? CHOKEPOINTS : [];
  g.ringsData([...chokes, ...flowState.rings]);
  applyHtml();
  requestAnimationFrame(updateLabelVisibility);
}

// ---------- HTML labels: chokepoints + zoom detail ----------

let detail: DetailLabel[] = [];
function applyHtml() {
  const g = engine?.globe;
  if (!g) return;
  g.htmlElementsData([...(flowState.choke ? CHOKEPOINTS : []), ...detail]);
}

let lastPov = "";
/** Camera close enough for map detail (smaller lifts, see refresh()). */
let closeView = false;
let detailTimer: number | undefined;
/** Recomputes the zoom detail for the current view (throttled). */
function scheduleDetail(delay = 120) {
  if (detailTimer != null) return;
  detailTimer = window.setTimeout(() => {
    detailTimer = undefined;
    const g = engine?.globe;
    if (!g || !engine?.el.isConnected) return;
    const pov = g.pointOfView();
    const key = `${pov.lat.toFixed(2)},${pov.lng.toFixed(2)},${pov.altitude.toFixed(3)},${g.width()}x${g.height()}`;
    if (key === lastPov) return;
    lastPov = key;
    updateArcZoom(pov.altitude);
    const close = pov.altitude < 1.2;
    if (close !== closeView) {
      closeView = close;
      refresh();
    }
    const next = detailLabels(g, g.width(), g.height());
    if (next.length === detail.length && next.every((d, i) => d === detail[i])) return;
    detail = next;
    applyHtml();
  }, delay);
}
/** Forces a recompute (after detail data arrives). */
export function refreshDetail() {
  lastPov = "";
  scheduleDetail(0);
}

export function setFlows(next: Partial<typeof flowState>) {
  Object.assign(flowState, next);
  applyFlows();
}

/** Re-evaluates arc colours (after the selection changes). */
export function refreshArcs() {
  engine?.globe.arcColor(engine.globe.arcColor());
}

const labelEls = new Map<string, HTMLElement>();

/** Hides labels on the far side of the globe. Done here rather than with
 *  globe.gl's visibility modifier, which only runs after the camera moves. */
function updateLabelVisibility() {
  const g = engine?.globe;
  if (!g || !labelEls.size) return;
  const pov = g.pointOfView();
  for (const c of CHOKEPOINTS) {
    const el = labelEls.get(c.id);
    if (!el) continue;
    const visible = angle(c.lat, c.lng, pov.lat, pov.lng) < 80;
    el.style.opacity = visible ? "1" : "0";
    el.style.pointerEvents = visible ? "auto" : "none";
  }
}

function chokeLabel(c: Chokepoint) {
  const el = document.createElement("div");
  labelEls.set(c.id, el);
  el.className = "choke-label";
  el.innerHTML = `<i></i><span>${c.name}</span>`;
  el.title = c.oil ? `${c.name} · oil ${c.oil}` : c.name;
  el.style.pointerEvents = "auto";
  el.onclick = (ev) => {
    ev.stopPropagation();
    const s = useStore.getState();
    s.setChokepoint(c.id);
    s.flyToPoint(c.lat, c.lng);
  };
  return el;
}

// ---------- Camera guard ----------
// A non-finite camera (NaN position) draws nothing: the globe vanishes.
const finitePov = (p: { lat?: number; lng?: number; altitude?: number }) =>
  [p.lat, p.lng, p.altitude].every((v) => v == null || Number.isFinite(v)) && (p.altitude == null || p.altitude > 0.02);
let lastGood = { ...HOME_VIEW };

/** Refuses camera moves to invalid places, and reports where they came from. */
function rejectBadViews(globe: GlobeInstance) {
  const set = globe.pointOfView.bind(globe) as (pov?: object, ms?: number) => unknown;
  (globe as unknown as { pointOfView: (pov?: object, ms?: number) => unknown }).pointOfView = (pov?: object, ms?: number) => {
    if (pov === undefined) return set();
    if (!finitePov(pov as { lat?: number })) {
      console.warn("[globe] refused camera move", JSON.stringify(pov), new Error().stack?.split("\n").slice(2, 6).join(" | "));
      return globe;
    }
    return set(pov, ms);
  };
}

/** Puts the camera back on its last good view if it ever becomes invalid. */
function guardCamera(globe: GlobeInstance) {
  const p = globe.camera().position;
  const pov = globe.pointOfView();
  if (Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) && finitePov(pov)) {
    lastGood = { lat: pov.lat, lng: pov.lng, altitude: pov.altitude };
    return;
  }
  console.warn("[globe] camera was invalid, restored", JSON.stringify(lastGood));
  // Reset the controls' own state too: their speeds and pending motion are
  // derived from the camera and stay NaN otherwise, breaking it again.
  type V = { set: (...a: number[]) => void };
  const c = globe.controls() as unknown as Record<string, unknown> & {
    target: V; update: () => void; state: number; rotateSpeed: number; zoomSpeed: number;
  };
  c.target.set(0, 0, 0);
  for (const k of ["_sphericalDelta", "_panOffset", "_rotateDelta", "_rotateStart", "_rotateEnd", "_dollyDirection", "_lastPosition", "_lastTargetPosition"]) {
    const v = c[k] as V | undefined;
    v?.set(0, 0, 0);
  }
  const q = c._lastQuaternion as V | undefined;
  q?.set(0, 0, 0, 1);
  c._scale = 1;
  c._performCursorZoom = false;
  c.state = -1;
  c.rotateSpeed = lastGood.altitude * 0.3;
  c.zoomSpeed = Math.sqrt(lastGood.altitude) * 0.5;
  globe.camera().position.set(0, 0, 300);
  globe.camera().quaternion.set(0, 0, 0, 1);
  globe.pointOfView(lastGood, 0);
  c.update();
}

const isTrade = (a: Arc) => a.kind === "exports" || a.kind === "imports";
const baseStroke = (a: Arc) => (isTrade(a) ? 0.32 + 1.05 * a.weight : 0.18 + 0.75 * a.weight);
/** Lines keep about the same width on screen: thinner as the camera closes in. */
let arcZoom = 1;
const arcStroke = (a: Arc) => baseStroke(a) * arcZoom;
/** Arc under the pointer; the others fade so it can be followed. */
let hoverArc: Arc | null = null;
function updateArcZoom(altitude: number) {
  const k = Math.round(Math.min(1, Math.max(0.18, altitude / 2.1)) * 20) / 20;
  if (k === arcZoom) return;
  arcZoom = k;
  setArrowZoom(k);
  const g = engine?.globe;
  if (g && flowState.arcs.length) g.arcStroke(g.arcStroke());
}
const altCache = new WeakMap<Arc, number>();
function arcAltitude(a: Arc) {
  let alt = altCache.get(a);
  if (alt != null) return alt;
  const span = angle(a.startLat, a.startLng, a.endLat, a.endLng) / 180;
  // Exports arc high, imports stay low: the two never sit on each other.
  const wanted = a.kind === "exports" ? 0.05 + 0.24 * span : a.kind === "imports" ? 0.012 + 0.06 * span : 0.04 + 0.2 * span;
  // Long low arcs would dip under the map: raise them just enough. Exports
  // keep a margin above imports on the same route.
  alt = clearAltitude(a.startLat, a.startLng, a.endLat, a.endLng, wanted);
  if (a.kind === "exports") alt = Math.max(alt, clearAltitude(a.startLat, a.startLng, a.endLat, a.endLng, 0.012 + 0.06 * span) * 1.6);
  altCache.set(a, alt);
  return alt;
}
/** Trade arcs carry arrowheads travelling to their destination. */
function applyArrows() {
  const g = engine?.globe;
  if (!g) return;
  setArrows(
    g,
    flowState.arcs.filter(isTrade).map((a) => ({
      startLat: a.startLat, startLng: a.startLng, endLat: a.endLat, endLng: a.endLng,
      alt: arcAltitude(a), stroke: baseStroke(a), color: FLOW[a.kind] ?? a.color,
    })),
  );
}

function initFlowLayers(globe: GlobeInstance) {
  globe
    .arcStartLat("startLat")
    .arcStartLng("startLng")
    .arcEndLat("endLat")
    .arcEndLng("endLng")
    .arcColor((d: object) => {
      const a = d as Arc;
      const alpha = arcAlpha(a);
      const color = FLOW[a.kind] ?? a.color;
      if (hoverArc && a !== hoverArc) return hexToRgba(color, 0.12);
      return isTrade(a) ? hexToRgba(color, 1) : [hexToRgba(color, alpha * 0.35), hexToRgba(color, alpha)];
    })
    .arcStroke((d: object) => arcStroke(d as Arc))
    // Height grows with distance but stays close to the surface: the default
    // sends intercontinental arcs far off the globe.
    .arcAltitude((d: object) => arcAltitude(d as Arc))
    // Trade arcs are solid; their direction comes from travelling arrowheads.
    .arcDashLength((d: object) => (isTrade(d as Arc) ? 1 : 0.4))
    .arcDashGap((d: object) => (isTrade(d as Arc) ? 0 : 0.25))
    // The shader hides the line up to the initial gap: solid trade lines
    // need none, or a random stretch at their destination end goes missing.
    .arcDashInitialGap((d: object) => (isTrade(d as Arc) ? 0 : Math.random()))
    .arcDashAnimateTime((d: object) => (isTrade(d as Arc) ? 0 : 5200 - 2400 * (d as Arc).weight))
    .arcsTransitionDuration(0)
    .arcLabel((d: object) => `<div class="globe-tip">${(d as Arc).label}</div>`)
    .onArcClick((d: object) => live.onArcClick?.(d as Arc))
    .onArcHover((d: object | null) => {
      const a = (d as Arc | null) ?? null;
      if (a === hoverArc) return;
      hoverArc = a;
      globe.arcColor(globe.arcColor());
      const trade = flowState.arcs.filter(isTrade);
      setArrowFocus(a && isTrade(a) ? trade.indexOf(a) : null);
    })
    .pathPoints("points")
    .pathPointLat((p: unknown) => (p as [number, number])[1])
    .pathPointLng((p: unknown) => (p as [number, number])[0])
    .pathPointAlt(BASE_ALT + 0.001)
    .pathStroke(null)
    .pathColor((d: object) => pathStyle((d as PathLine).kind).color)
    .pathDashLength((d: object) => pathStyle((d as PathLine).kind).dash)
    .pathDashGap((d: object) => pathStyle((d as PathLine).kind).gap)
    .pathDashAnimateTime((d: object) => pathStyle((d as PathLine).kind).time)
    .pathTransitionDuration(0)
    .pathLabel((d: object) => `<div class="globe-tip"><div class="tip-name">${(d as PathLine).name}</div></div>`)
    .ringLat("lat")
    .ringLng("lng")
    .ringColor((d: object) => {
      const c = (d as FlowRing).color ?? VERMILION;
      return (t: number) => hexToRgba(c, 0.9 * (1 - t));
    })
    .ringMaxRadius((d: object) => (d as FlowRing).size ?? 2.6)
    .ringPropagationSpeed(1.6)
    .ringRepeatPeriod(1700)
    .ringAltitude(BASE_ALT + 0.002)
    .htmlLat("lat")
    .htmlLng("lng")
    .htmlAltitude((d: object) => ((d as DetailLabel).detail ? 0.0105 : BASE_ALT + 0.004))
    .htmlElement((d: object) => ((d as DetailLabel).detail ? detailElement(d as DetailLabel) : chokeLabel(d as Chokepoint)))
    .htmlTransitionDuration(0)
    .htmlElementVisibilityModifier(() => updateLabelVisibility());
  globe.controls().addEventListener("change", () => {
    updateLabelVisibility();
    scheduleDetail();
  });
  // Programmatic camera moves (fly-to, reset) do not always fire "change".
  setInterval(() => {
    guardCamera(globe);
    updateLabelVisibility();
    scheduleDetail(0);
  }, 300);
}

type Listener = () => void;
interface Engine {
  globe: GlobeInstance;
  el: HTMLDivElement;
  /** Countries built so far / total. */
  built: number;
  total: number;
  listeners: Set<Listener>;
}
let engine: Engine | null = null;

const toRad = (d: number) => (d * Math.PI) / 180;
/** Great-circle angle between two points, in degrees. */
export function angle(lat1: number, lng1: number, lat2: number, lng2: number) {
  const a =
    Math.sin(toRad(lat1)) * Math.sin(toRad(lat2)) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng1 - lng2));
  return (Math.acos(Math.min(1, Math.max(-1, a))) * 180) / Math.PI;
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Tooltip value: signed percentages for diverging live modes. */
function fmtTip(v: number) {
  const m = live.metric;
  if (m?.code.startsWith("@") && m.unit === "pct" && m.diverging) return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
  if (m?.code.startsWith("@") && m.unit === "count") return `${Math.round(v)} ${Math.round(v) === 1 ? "story" : "stories"}`;
  return fmtValue(v, m?.unit);
}

export function refresh() {
  const g = engine?.globe;
  if (!g) return;
  const L = live;
  const iso = (d: object) => (d as CountryFeature).properties.iso3;
  g.polygonCapMaterial((d: object) => {
    if (isRegion(d)) return mat(regionLayer.color(d));
    const i = iso(d);
    const v = i ? L.values.get(i)?.[1] : undefined;
    return mat(v == null ? NO_DATA : L.scale.color(v));
  })
    .polygonSideMaterial((d: object) => mat(!isRegion(d) && L.selection.includes(iso(d) ?? "") ? VERMILION : SIDE))
    .polygonStrokeColor((d: object) => (!isRegion(d) && L.selection.includes(iso(d) ?? "") ? VERMILION : STROKE))
    .polygonAltitude((d: object) => {
      if (isRegion(d)) return d.properties.idx === L.hoverRegion ? BASE_ALT + 0.006 : BASE_ALT + 0.001;
      const i = iso(d);
      // Zoomed in, raised countries would bury the region borders and
      // labels, so the lift shrinks to stay just under them.
      if (i && L.selection.includes(i)) return closeView ? 0.0095 : 0.028;
      if (i && i === L.hover) return closeView ? 0.009 : 0.016;
      return BASE_ALT;
    });
}

function notify() {
  engine?.listeners.forEach((l) => l());
}

function buildProgressively(e: Engine) {
  // Nearest countries to the opening view first.
  const order = [...FEATURES].sort((a, b) => {
    const [la, pa] = [a.properties.centroid[1], a.properties.centroid[0]];
    const [lb, pb] = [b.properties.centroid[1], b.properties.centroid[0]];
    return angle(la, pa, HOME_VIEW.lat, HOME_VIEW.lng) - angle(lb, pb, HOME_VIEW.lat, HOME_VIEW.lng);
  });
  const step = () => {
    e.built = Math.min(order.length, e.built + BATCH);
    builtList = order.slice(0, e.built);
    applyPolygons();
    notify();
    if (e.built < order.length) setTimeout(step, 16);
  };
  setTimeout(step, 0);
}

export function getEngine(): Engine {
  if (engine) return engine;
  const el = document.createElement("div");
  el.className = "globe-mount";
  const { select, clearSelection } = useStore.getState();
  const globe = new Globe(el, { rendererConfig: { antialias: true } })
    .backgroundColor(PAPER)
    .showAtmosphere(false)
    .showGraticules(true)
    .globeMaterial(new MeshBasicMaterial({ color: OCEAN }))
    .polygonCapCurvatureResolution(CAP_RESOLUTION)
    .polygonsTransitionDuration(0)
    .polygonLabel((d: object) => {
      if (isRegion(d)) return regionLayer.tip(d);
      const f = d as CountryFeature;
      const iso = f.properties.iso3;
      const v = iso ? live.values.get(iso) : undefined;
      const rank = iso ? live.ranks.get(iso) : undefined;
      return `<div class="globe-tip">
        <div class="tip-name">${f.properties.name}</div>
        ${live.metric?.code === "@Plain map" ? "" : `<div class="tip-metric">${live.metric?.label ?? ""}</div>
        <div class="tip-value">${v ? fmtTip(v[1]) : "No data"}${v && v[0] ? `<span> · ${v[0]}</span>` : ""}</div>`}
        ${rank ? `<div class="tip-rank">Rank ${rank} of ${live.total}</div>` : ""}
        ${iso && live.notes.get(iso) ? `<div class="tip-note">${escapeHtml(live.notes.get(iso)!)}</div>` : ""}
      </div>`;
    })
    .onPolygonHover((d: object | null) => {
      live.hoverRegion = d && isRegion(d) ? d.properties.idx : null;
      live.hover = d && !isRegion(d) ? (d as CountryFeature).properties.iso3 : null;
      el.style.cursor = d ? "pointer" : "grab";
      refresh();
    })
    .onPolygonClick((d: object, ev: MouseEvent) => {
      if (isRegion(d)) return regionLayer.onClick?.(d);
      const iso = (d as CountryFeature).properties.iso3;
      if (!iso) return;
      select(iso, ev.ctrlKey || ev.shiftKey || ev.metaKey ? "toggle" : "replace");
      live.onCountryClick?.(iso);
    })
    .onGlobeClick(() => clearSelection());
  globe.pointOfView(HOME_VIEW);
  rejectBadViews(globe);
  const c = globe.controls();
  c.autoRotateSpeed = 0.35;
  // Zoom toward the globe's centre, not the cursor: cursor zoom moves the
  // camera off-axis and can leave it at an invalid (NaN) position.
  (c as unknown as { zoomToCursor: boolean }).zoomToCursor = false;
  c.enableDamping = true;
  initFlowLayers(globe);
  setDetailLoaded(refreshDetail);
  globe.pauseAnimation(); // resumed when a panel attaches it
  engine = { globe, el, built: 0, total: FEATURES.length, listeners: new Set() };
  if (import.meta.env.DEV) (window as unknown as { __globe: GlobeInstance }).__globe = globe;
  refresh();
  buildProgressively(engine);
  return engine;
}

/** Re-applies the palette after a theme change. */
export function applyGlobeTheme() {
  const g = engine?.globe;
  if (!g) return;
  g.backgroundColor(PAPER);
  (g.globeMaterial() as MeshBasicMaterial).color.set(OCEAN);
  refresh();
  applyArrows();
  g.pathColor(g.pathColor());
  g.ringColor(g.ringColor());
  refreshArcs();
  applyDetailTheme();
}

/** Puts the globe into a panel's container. Returns the detach function. */
export function attach(container: HTMLElement): () => void {
  const e = getEngine();
  container.appendChild(e.el);
  e.globe.resumeAnimation();
  return () => {
    if (e.el.parentElement === container) {
      container.removeChild(e.el);
      e.globe.pauseAnimation();
    }
  };
}

export function subscribe(l: Listener): () => void {
  const e = getEngine();
  e.listeners.add(l);
  return () => e.listeners.delete(l);
}
