// The globe is expensive to build (filling 241 country shapes on a sphere
// costs seconds of CPU). Each globe panel gets its own engine, kept alive in
// a pool for the window's whole life: a panel borrows its DOM element when it
// mounts and gives it back when it unmounts, so layout switches never
// rebuild it, and a new globe panel reuses a free engine when there is one.
//
// Countries are added in batches across frames, visible side first, so even
// the first build never freezes the window.
import { kindColor, type ConflictCell } from "../lib/conflict";
import { PORTS, type Port } from "../lib/ports";
import Globe, { type GlobeInstance } from "globe.gl";
import { DoubleSide, LineBasicMaterial, MeshBasicMaterial, Color, Raycaster, Sphere, Vector2, Vector3, type Mesh, type Object3D, type PerspectiveCamera } from "three";
import { discAt, discBundle, disposeObj, lineBundle, nearestLine, angDeg, setLineColor, type Disc, type LineBundle } from "./bundles";
import type { AppStore } from "../state/store";
import { BY_ISO, FEATURES, type CountryFeature } from "../lib/countries";
import { FLOW, makeScale, NO_DATA, OCEAN, PAPER, SIDE, STROKE, THEME, VERMILION, type Scale } from "../lib/color";
import { geoContains } from "d3-geo";
import { fmtValue } from "../lib/format";
import type { Metric } from "../lib/metrics";
import { CHOKEPOINTS, type Chokepoint } from "../lib/flows";
import { clearAltitude, createArrows } from "./arrows";
import { createDetail, detailElement, type DetailLabel } from "./detail";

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
    // Pushed back a little in depth: the border lines drawn at the same
    // height always win, instead of flickering against the fill.
    m = new MeshBasicMaterial({ color, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    materials.set(color, m);
  }
  return m;
};

// ---------- Region layer: one country split into its regions ----------

export interface RegionFeature {
  type: "Feature";
  geometry: { type: "MultiPolygon"; coordinates: [number, number][][][] };
  properties: { region: true; iso3: string; idx: number; name: string; code: string | null };
}
const discDeg = (c: ConflictCell) => Math.min(2.2, 0.12 + 0.07 * Math.sqrt(c.deaths + c.events));

/** A material that is never drawn (three.js skips invisible materials). */
const HIDDEN = new MeshBasicMaterial({ visible: false });
const isRegion = (d: object): d is RegionFeature => !!(d as RegionFeature).properties?.region;

/** A selected country's drop shadow (zoomed in): it seems to float above the map. */
interface ShadowFeature {
  type: "Feature";
  properties: { shadow: true; iso3: string; layer: number };
  geometry: CountryFeature["geometry"];
}
const isShadow = (d: object): d is ShadowFeature => !!(d as ShadowFeature).properties?.shadow;
const shadowMats = {
  day: new MeshBasicMaterial({ color: 0x1a1712, transparent: true, opacity: 0.22, depthWrite: false }),
  night: new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false }),
};
const shadowMat = () => (THEME === "night" ? shadowMats.night : shadowMats.day);

// ---------- Flow layers ----------

export interface Arc {
  kind: "oil" | "lng" | "exports" | "imports" | "product";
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
  kind: "lane-Major" | "lane-Middle" | "lane-Minor" | "cable" | "sea" | "sea-feed" | "pipe" | "sel";
  name: string;
  /** [lng, lat], or [lng, lat, altitude] to sit above lifted countries. */
  points: [number, number][] | [number, number, number][];
  /** Sea legs of a product's trade: 0–1, busiest = 1 (width and strength). */
  weight?: number;
  /** Tooltip HTML in place of the name. */
  tip?: string;
  /** Pipelines: their own colour, and dashes when offline or being built. */
  color?: string;
  dash?: "offline" | "building";
}

/** A strait or canal a product's sea trade leans on. */
export interface HotChoke { id: string; share: number; tip: string }

/** Pulses where trade arrives (partners for exports, the country for imports). */
export interface FlowRing { lat: number; lng: number; color: string; size: number }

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
    case "sea": return { color: FLOW.product, dash: 1, gap: 0, time: 0 };
    case "pipe": return { color: "#888", dash: 1, gap: 0, time: 0 };
    case "sea-feed": return { color: hexToRgba(FLOW.product, 0.85), dash: 0.06, gap: 0.04, time: 0 };
    default: return { color: hexToRgba(FLOW.cable, 0.5), dash: 1, gap: 0, time: 0 };
  }
}

const finitePov = (p: { lat?: number; lng?: number; altitude?: number }) =>
  [p.lat, p.lng, p.altitude].every((v) => v == null || Number.isFinite(v)) && (p.altitude == null || p.altitude > 0.02);

const isTrade = (a: Arc) => a.kind === "exports" || a.kind === "imports" || a.kind === "product";
const baseStroke = (a: Arc) => (isTrade(a) ? 0.32 + 1.05 * a.weight : 0.18 + 0.75 * a.weight);

const toRad = (d: number) => (d * Math.PI) / 180;
/** Great-circle angle between two points, in degrees. */
export function angle(lat1: number, lng1: number, lat2: number, lng2: number) {
  const a =
    Math.sin(toRad(lat1)) * Math.sin(toRad(lat2)) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng1 - lng2));
  return (Math.acos(Math.min(1, Math.max(-1, a))) * 180) / Math.PI;
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

type Listener = () => void;

/** What the accessors read; panels update it, then call refresh(). */
function makeLive() {
  return {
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
}
export type Live = ReturnType<typeof makeLive>;

export interface RegionLayer {
  iso3: string | null;
  features: RegionFeature[];
  color: (f: RegionFeature) => string;
  tip: (f: RegionFeature) => string;
  onClick: ((f: RegionFeature) => void) | null;
}
interface FlowState { arcs: Arc[]; rings: FlowRing[]; paths: PathLine[]; choke: boolean; hot: HotChoke[]; ports: boolean; points: ConflictCell[] }

export interface Engine {
  globe: GlobeInstance;
  el: HTMLDivElement;
  /** Countries built so far / total. */
  built: number;
  total: number;
  live: Live;
  regionLayer: RegionLayer;
  /** The link group's store this globe selects into (set by its panel). */
  store: AppStore | null;
  /** Moves together with the other globes that have it on (tab menu). */
  camSync: boolean;
  refresh(): void;
  refreshArcs(): void;
  refreshDetail(): void;
  setFlows(next: Partial<FlowState>): void;
  /** Shows a country's regions in place of the country (null hides them). */
  setRegionLayer(next: Partial<RegionLayer> | null): void;
  applyTheme(): void;
  subscribe(l: Listener): () => void;
  /** Puts the globe into a panel's container. Returns the detach function. */
  attach(container: HTMLElement): () => void;
}

function createEngine(): Engine {
  const el = document.createElement("div");
  el.className = "globe-mount";
  const live = makeLive();
  const regionLayer: RegionLayer = { iso3: null, features: [], color: () => NO_DATA, tip: () => "", onClick: null };
  const flowState: FlowState = { arcs: [], rings: [], paths: [], choke: false, hot: [], ports: false, points: [] };
  const listeners = new Set<Listener>();
  let builtList: CountryFeature[] = [];
  let detail: DetailLabel[] = [];
  let lastPov = "";
  /** Camera close enough for map detail (smaller lifts, see refresh()). */
  let closeView = false;
  let detailTimer: number | undefined;
  const labelEls = new Map<string, HTMLElement>();
  let lastGood = { ...HOME_VIEW };
  /** Lines keep about the same width on screen: thinner as the camera closes in. */
  let arcZoom = 1;
  /** Arc under the pointer; the others fade so it can be followed. */
  let hoverArc: Arc | null = null;
  const altCache = new WeakMap<Arc, number>();

  const globe = new Globe(el, { rendererConfig: { antialias: true, powerPreference: "high-performance", precision: "highp" } });
  globe.renderer().setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));

  // globe.gl raycasts the whole scene for hover every 50 ms, even with the
  // pointer elsewhere: only do it while the pointer is over this globe.
  // (Capture phase: on before the library reads the pointer position.)
  let hoverOn = true;
  const setHover = (on: boolean) => {
    if (on === hoverOn) return;
    hoverOn = on;
    globe.enablePointerInteraction(on);
  };
  el.addEventListener("pointermove", () => setHover(true), { capture: true, passive: true });
  el.addEventListener("pointerdown", () => setHover(true), { capture: true, passive: true });
  el.addEventListener("pointerleave", () => setHover(false));
  setHover(false);

  /** The depth range follows the camera: near a tenth of the way to the
   *  surface, far just past the globe's back. The default (0.05 to 125,000)
   *  leaves too little depth precision at the globe, and borders flicker. */
  function fitDepth() {
    const cam = globe.camera() as PerspectiveCamera;
    const r = globe.getGlobeRadius();
    const dist = cam.position.length();
    const near = Math.max(0.05, (dist - r * 1.05) * 0.1);
    const far = dist + r * 1.1;
    if (Math.abs(cam.near - near) / near < 0.02 && Math.abs(cam.far - far) / far < 0.02) return;
    cam.near = near;
    cam.far = far;
    cam.updateProjectionMatrix();
  }
  // Every frame, before the matrices are used (the camera also moves in
  // tweens and synced views, not only through the controls).
  globe.scene().onBeforeRender = () => {
    fitDepth();
    if (++frame % 15 === 0) freezeStatic();
  };
  let frame = 0;

  /** Almost nothing on the globe moves once drawn, yet three.js recomputes
   *  every object's matrix every frame (8,000+ objects with all layers on).
   *  Static objects are frozen as they appear: their matrix is computed once.
   *  Rings (animated) and HTML labels (moved on update) keep updating; the
   *  discs, the one layer moved by this code, update their own matrix.
   *  Lines nobody hovers (country borders) also leave the hover raycast. */
  function freezeStatic() {
    const walk = (o: Object3D) => {
      const t = (o as { __globeObjType?: string }).__globeObjType;
      // Rings animate, labels move, and polygons rise by scale (hover,
      // selection): those layers keep updating.
      if (t === "ring" || t === "html" || t === "polygon" || o.userData.live || (o as { isCSS2DObject?: boolean }).isCSS2DObject) return;
      // Only drawable leaves: their local transform never changes once made.
      // Containers keep updating, so a transform applied to a whole layer
      // (or to the globe) still reaches everything inside it.
      const leaf = (o as { isMesh?: boolean }).isMesh || (o as { isLine?: boolean }).isLine;
      if (leaf && o.matrixAutoUpdate) {
        o.updateMatrix();
        o.matrixAutoUpdate = false;
        if ((o as { isLineSegments?: boolean }).isLineSegments) o.raycast = () => {};
      }
      for (const c of o.children) walk(c);
    };
    walk(globe.scene());
  }
  const arrows = createArrows(globe);
  const e = { store: null as AppStore | null, camSync: false };

  let shadows: ShadowFeature[] = [];
  let shadowKey = "";
  function applyPolygons() {
    const iso = regionLayer.features.length ? regionLayer.iso3 : null;
    const base = iso ? [...builtList.filter((f) => f.properties.iso3 !== iso), ...regionLayer.features] : builtList;
    globe.polygonsData(shadows.length ? [...base, ...shadows] : base);
  }

  /** Zoomed in, the camera looks straight down and a raised country shows no
   *  sides: a soft shadow offset to the bottom right gives it depth instead.
   *  Its offset follows the zoom, so the effect looks the same at any scale. */
  function updateShadows() {
    const pov = globe.pointOfView();
    const on = closeView && live.selection.length > 0;
    const key = on ? `${live.selection.join(",")}|${Math.round(pov.altitude * 40)}|${Math.round(pov.lat)}` : "";
    if (key === shadowKey) return;
    shadowKey = key;
    shadows = [];
    if (on) {
      const off = Math.min(2.4, Math.max(0.08, pov.altitude * 1.6));
      const lngScale = 1 / Math.max(0.2, Math.cos((pov.lat * Math.PI) / 180));
      // Three faint layers at growing offsets: dark near the country, soft at the edge.
      for (const [layer, k] of [0.45, 0.72, 1].entries()) {
        const dLat = -off * k;
        const dLng = off * k * lngScale;
        const shift = (ring: number[][]) => ring.map(([lng, lat]) => [lng + dLng, lat + dLat]);
        for (const iso3 of live.selection.slice(0, 6)) {
          const f = BY_ISO.get(iso3);
          if (!f) continue;
          const g = f.geometry;
          const geometry = (g.type === "Polygon"
            ? { type: "Polygon", coordinates: g.coordinates.map(shift) }
            : { type: "MultiPolygon", coordinates: g.coordinates.map((p) => p.map(shift)) }) as CountryFeature["geometry"];
          shadows.push({ type: "Feature", properties: { shadow: true, iso3, layer }, geometry });
        }
      }
    }
    applyPolygons();
  }

  /** The country under a point (a click that landed on a shadow). */
  function countryAt(lat: number, lng: number): string | null {
    for (const f of builtList) {
      if (f.properties.iso3 && live.selection.includes(f.properties.iso3)) continue;
      if (geoContains(f as never, [lng, lat])) return f.properties.iso3;
    }
    return null;
  }

  /** Arcs touching the selection stay vivid; the rest fade when a selection exists. */
  function arcAlpha(a: Arc) {
    const sel = live.selection;
    if (!sel.length) return 0.85;
    return sel.includes(a.from) || sel.includes(a.to) ? 0.95 : 0.12;
  }

  function applyHtml() {
    const hot = new Set(flowState.hot.map((h) => h.id));
    const chokes = flowState.choke ? CHOKEPOINTS : CHOKEPOINTS.filter((c) => hot.has(c.id));
    globe.htmlElementsData([...chokes, ...(flowState.ports ? PORTS : []), ...detail]);
    requestAnimationFrame(markHot);
  }

  function applyFlows() {
    hoverArc = null;
    globe.arcsData(flowState.arcs);
    applyArrows();
    applyPaths();
    updateDiscs();
    const chokes = flowState.choke ? CHOKEPOINTS : [];
    const hotRings: FlowRing[] = flowState.hot.flatMap((h) => {
      const c = CHOKEPOINTS.find((x) => x.id === h.id);
      return c ? [{ lat: c.lat, lng: c.lng, color: FLOW.product, size: 2.2 + 4 * h.share }] : [];
    });
    globe.ringsData([...chokes.filter((c) => !flowState.hot.some((h) => h.id === c.id)), ...hotRings, ...flowState.rings]);
    applyHtml();
    requestAnimationFrame(updateLabelVisibility);
  }

  const detail3d = createDetail(globe, () => refreshDetail());

  /** Recomputes the zoom detail for the current view (throttled). */
  function scheduleDetail(delay = 120) {
    if (detailTimer != null) return;
    detailTimer = window.setTimeout(() => {
      detailTimer = undefined;
      if (!el.isConnected) return;
      const pov = globe.pointOfView();
      const key = `${pov.lat.toFixed(2)},${pov.lng.toFixed(2)},${pov.altitude.toFixed(3)},${globe.width()}x${globe.height()}`;
      if (key === lastPov) return;
      lastPov = key;
      updateArcZoom(pov.altitude);
      const close = pov.altitude < 1.2;
      if (close !== closeView) {
        closeView = close;
        refresh();
        applyOverlayAlt();
      }
      updateShadows();
      const next = detail3d.labels(globe.width(), globe.height());
      if (next.length === detail.length && next.every((d, i) => d === detail[i])) return;
      detail = next;
      applyHtml();
    }, delay);
  }
  /** Forces a recompute (after detail data arrives). */
  function refreshDetail() {
    lastPov = "";
    scheduleDetail(0);
  }

  function setFlows(next: Partial<FlowState>) {
    Object.assign(flowState, next);
    applyFlows();
  }

  /** Re-evaluates arc colours (after the selection changes). */
  function refreshArcs() {
    globe.arcColor(globe.arcColor());
  }

  /** Hides labels on the far side of the globe. Done here rather than with
   *  globe.gl's visibility modifier, which only runs after the camera moves. */
  let visQueued = false;
  function queueLabelVisibility() {
    if (visQueued) return;
    visQueued = true;
    queueMicrotask(() => {
      visQueued = false;
      updateLabelVisibility();
    });
  }
  function updateLabelVisibility() {
    if (!labelEls.size) return;
    const pov = globe.pointOfView();
    for (const c of CHOKEPOINTS) {
      const lab = labelEls.get(c.id);
      if (!lab) continue;
      const visible = angle(c.lat, c.lng, pov.lat, pov.lng) < 80;
      lab.style.opacity = visible ? "1" : "0";
      lab.style.pointerEvents = visible ? "auto" : "none";
    }
    if (!flowState.ports) return;
    // Zoomed out, only the biggest ports: the rest appear closer in.
    const minTeu = pov.altitude > 2 ? 9 : pov.altitude > 1.1 ? 4 : 0;
    const sel = e.store?.getState().port;
    for (const p of PORTS) {
      const lab = labelEls.get(`port:${p.id}`);
      if (!lab) continue;
      const visible = angle(p.lat, p.lng, pov.lat, pov.lng) < 80 && (p.teu >= minTeu || p.id === sel);
      lab.style.opacity = visible ? "1" : "0";
      lab.style.pointerEvents = visible ? "auto" : "none";
      lab.classList.toggle("on", p.id === sel);
    }
  }

  /** The globe centres each label element on its point (overriding any
   *  transform it has): a zero-size anchor keeps the point exact, and the
   *  label inside it places its dot there. */
  function anchored(lab: HTMLElement) {
    const anchor = document.createElement("div");
    anchor.className = "label-anchor";
    anchor.appendChild(lab);
    return anchor;
  }

  function portLabel(p: Port) {
    const lab = document.createElement("div");
    labelEls.set(`port:${p.id}`, lab);
    lab.className = "port-label";
    const size = Math.round(5 + Math.sqrt(p.teu) * 1.3);
    lab.innerHTML = `<i style="width:${size}px;height:${size}px"></i><span>${p.name}</span>`;
    lab.style.transform = `translate(-${size / 2 + 1.5}px, -50%)`;
    lab.title = `${p.name} · ${p.teu.toFixed(1)} million TEU (2024)${p.hub ? " · transhipment hub" : ""}`;
    lab.style.pointerEvents = "auto";
    lab.onclick = (ev) => {
      ev.stopPropagation();
      const s = e.store?.getState();
      s?.setPort(p.id);
      s?.flyToPoint(p.lat, p.lng, 0.9);
      requestAnimationFrame(updateLabelVisibility);
    };
    return anchored(lab);
  }

  /** Chokepoints the shown product's sea trade crosses: coloured, with their share. */
  function markHot() {
    for (const c of CHOKEPOINTS) {
      const lab = labelEls.get(c.id);
      if (!lab) continue;
      const h = flowState.hot.find((x) => x.id === c.id);
      lab.classList.toggle("hot", !!h);
      const share = lab.querySelector("b");
      if (share) share.textContent = h ? `${Math.round(h.share * 100)}%` : "";
      lab.title = h ? h.tip : c.oil ? `${c.name} · oil ${c.oil}` : c.name;
    }
  }

  function chokeLabel(c: Chokepoint) {
    const lab = document.createElement("div");
    labelEls.set(c.id, lab);
    lab.className = "choke-label";
    lab.innerHTML = `<i></i><span>${c.name}<b></b></span>`;
    lab.title = c.oil ? `${c.name} · oil ${c.oil}` : c.name;
    requestAnimationFrame(markHot);
    lab.style.pointerEvents = "auto";
    lab.onclick = (ev) => {
      ev.stopPropagation();
      const s = e.store?.getState();
      s?.setChokepoint(c.id);
      s?.flyToPoint(c.lat, c.lng);
    };
    return anchored(lab);
  }

  // ---------- Camera guard ----------
  // A non-finite camera (NaN position) draws nothing: the globe vanishes.
  /** Refuses camera moves to invalid places, and reports where they came from. */
  function rejectBadViews() {
    const set = globe.pointOfView.bind(globe) as (pov?: object, ms?: number) => unknown;
    (globe as unknown as { pointOfView: (pov?: object, ms?: number) => unknown }).pointOfView = (pov?: object, ms?: number) => {
      if (pov === undefined) return set();
      if (!finitePov(pov as { lat?: number })) {
        console.warn("[globe] refused camera move", JSON.stringify(pov), new Error().stack?.split("\n").slice(2, 6).join(" | "));
        return globe;
      }
      const r = set(pov, ms);
      // Fly-to and reset move the synced globes the same way.
      if (e.camSync && !syncing) followMe(engine, pov, ms ?? 0);
      return r;
    };
  }

  /** Puts the camera back on its last good view if it ever becomes invalid. */
  function guardCamera() {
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

  const arcStroke = (a: Arc) => baseStroke(a) * arcZoom;
  function updateArcZoom(altitude: number) {
    const k = Math.round(Math.min(1, Math.max(0.18, altitude / 2.1)) * 20) / 20;
    if (k === arcZoom) return;
    arcZoom = k;
    arrows.zoom(k);
    if (flowState.arcs.length) globe.arcStroke(globe.arcStroke());
  }
  function arcAltitude(a: Arc) {
    let alt = altCache.get(a);
    if (alt != null) return alt;
    const span = angle(a.startLat, a.startLng, a.endLat, a.endLng) / 180;
    // Exports arc high, imports stay low: the two never sit on each other.
    const wanted = a.kind === "exports" || a.kind === "product" ? 0.05 + 0.24 * span : a.kind === "imports" ? 0.012 + 0.06 * span : 0.04 + 0.2 * span;
    // Long low arcs would dip under the map: raise them just enough. Exports
    // keep a margin above imports on the same route.
    alt = clearAltitude(a.startLat, a.startLng, a.endLat, a.endLng, wanted);
    if (a.kind === "exports") alt = Math.max(alt, clearAltitude(a.startLat, a.startLng, a.endLat, a.endLng, 0.012 + 0.06 * span) * 1.6);
    altCache.set(a, alt);
    return alt;
  }
  /** Trade arcs carry arrowheads travelling to their destination. */
  function applyArrows() {
    arrows.set(
      flowState.arcs.filter(isTrade).map((a) => ({
        startLat: a.startLat, startLng: a.startLng, endLat: a.endLat, endLng: a.endLng,
        alt: arcAltitude(a), stroke: baseStroke(a), color: FLOW[a.kind] ?? a.color,
      })),
    );
  }

  function initFlowLayers() {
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
        // Product arcs step back: the sea lanes under them carry the story.
        if (a.kind === "product") return hexToRgba(color, 0.5);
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
        arrows.focus(a && isTrade(a) ? trade.indexOf(a) : null);
      })
      .pathPoints("points")
      .pathPointLat((p: unknown) => (p as [number, number])[1])
      .pathPointLng((p: unknown) => (p as [number, number])[0])
      .pathPointAlt((p: unknown) => (p as number[])[2] ?? overlayAlt())
      // Pixels. Product lanes are fat lines; feeders thin dashed ones.
      .pathStroke((d: object) => {
        const p = d as PathLine;
        if (p.kind === "pipe") return p.dash ? 1.6 : 2.4;
        if (p.kind === "sel") return closeView ? 4 : 2.4;
        return p.kind === "sea" ? 1.5 + 4.5 * Math.sqrt(p.weight ?? 0) : p.kind === "sea-feed" ? 1.4 : null;
      })
      .pathColor((d: object) => {
        const p = d as PathLine;
        if (p.kind === "pipe") return hexToRgba(p.color ?? "#888888", p.dash ? 0.7 : 0.95);
        if (p.kind === "sel") return VERMILION;
        return p.kind === "sea" ? hexToRgba(FLOW.product, 0.6 + 0.4 * (p.weight ?? 0)) : pathStyle(p.kind).color;
      })
      .pathDashLength((d: object) => {
        const p = d as PathLine;
        return p.kind === "pipe" && p.dash ? p.dash === "building" ? 0.008 : 0.025 : pathStyle(p.kind).dash;
      })
      .pathDashGap((d: object) => {
        const p = d as PathLine;
        return p.kind === "pipe" && p.dash ? p.dash === "building" ? 0.012 : 0.018 : pathStyle(p.kind).gap;
      })
      .pathDashAnimateTime((d: object) => pathStyle((d as PathLine).kind).time)
      .pathTransitionDuration(0)
      .pathLabel((d: object) => `<div class="globe-tip">${(d as PathLine).tip ?? `<div class="tip-name">${(d as PathLine).name}</div>`}</div>`)
      .ringLat("lat")
      .ringLng("lng")
      .ringColor((d: object) => {
        const c = (d as FlowRing).color ?? VERMILION;
        return (t: number) => hexToRgba(c, 0.9 * (1 - t));
      })
      .ringMaxRadius((d: object) => (d as FlowRing).size ?? 2.6)
      .ringPropagationSpeed(1.6)
      .ringRepeatPeriod(1700)
      .ringAltitude(() => overlayAlt() + 0.001)
      .htmlLat("lat")
      .htmlLng("lng")
      .htmlAltitude((d: object) => ((d as DetailLabel).detail ? 0.0105 : BASE_ALT + 0.004))
      .htmlElement((d: object) =>
        (d as DetailLabel).detail ? detailElement(d as DetailLabel) : "teu" in d ? portLabel(d as Port) : chokeLabel(d as Chokepoint),
      )
      .htmlTransitionDuration(0)
      // Called once per label on every camera move: coalesced into one pass.
      .htmlElementVisibilityModifier(queueLabelVisibility);
    globe.controls().addEventListener("change", () => {
      updateLabelVisibility();
      scheduleDetail();
      // Dragging and zooming by hand: the synced globes follow at once.
      if (e.camSync && !syncing && el.isConnected) followMe(engine, globe.pointOfView(), 0);
    });
    // Programmatic camera moves (fly-to, reset) do not always fire "change".
    setInterval(() => {
      if (!el.isConnected) return;
      guardCamera();
      updateLabelVisibility();
      scheduleDetail(0);
    }, 300);
  }

  /** Tooltip value: signed percentages for diverging live modes. */
  function fmtTip(v: number) {
    const m = live.metric;
    if (m?.code.startsWith("@") && m.unit === "pct" && m.diverging) return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
    if (m?.code.startsWith("@") && m.unit === "count") return `${Math.round(v)} ${Math.round(v) === 1 ? "story" : "stories"}`;
    return fmtValue(v, m?.unit);
  }

  /** Height of a selected country: zoomed in, raised countries would bury
   *  the region borders and labels, so the lift shrinks. */
  const selLift = () => (closeView ? 0.0095 : 0.028);
  /** Height of the layers drawn on the map (lanes, pipelines, conflict
   *  discs, rings): above a hovered or selected country, which would
   *  otherwise bury them. Zoomed in the lifts are small, so they stay low. */
  function overlayAlt() {
    return closeView ? BASE_ALT + 0.003 : 0.0295;
  }
  /** Re-reads the overlay heights (after zooming across the close-view line). */
  function applyOverlayAlt() {
    globe.ringAltitude(() => overlayAlt() + 0.001);
    cableKey = null;
    discKey = null;
    applyPaths();
    updateDiscs();
  }

  // ---------- Merged layers (one draw call each; see bundles.ts) ----------
  const R = globe.getGlobeRadius();
  /** Cables: ~2,000 segments as one object. Other paths stay separate. */
  let cables: { bundle: LineBundle; names: string[] } | null = null;
  let cableKey: PathLine[] | null = null;
  function applyPaths() {
    const list = flowState.paths.filter((p) => p.kind === "cable");
    if (list.length !== (cables?.names.length ?? 0) || (list.length && list[0] !== cableKey?.[0])) cableKey = null;
    if (cableKey == null) {
      if (cables) disposeObj(cables.bundle.obj);
      cables = null;
      if (list.length) {
        const bundle = lineBundle(R, list.map((p) => p.points as [number, number][]), overlayAlt(), pathStyle("cable").color);
        globe.scene().add(bundle.obj);
        cables = { bundle, names: list.map((p) => p.name) };
      }
      cableKey = list;
    }
    globe.pathsData([...flowState.paths.filter((p) => p.kind !== "cable"), ...selOutline]);
  }

  /** Conflict discs: one mesh for all. */
  let discs: { obj: Mesh; list: Disc[]; cells: ConflictCell[] } | null = null;
  let discKey: ConflictCell[] | null = null;
  function updateDiscs() {
    if (flowState.points === discKey) return;
    discKey = flowState.points;
    if (discs) disposeObj(discs.obj);
    discs = null;
    if (!flowState.points.length) return;
    const list = flowState.points.map((c) => ({ lat: c.lat, lng: c.lng, deg: discDeg(c), color: kindColor(c.kind) }));
    const obj = discBundle(R, list, overlayAlt() + 0.0005, 0.78);
    globe.scene().add(obj);
    discs = { obj, list, cells: flowState.points };
  }

  /** Country borders: one object at the map's height (fills sit just under). */
  const borders = lineBundle(
    R,
    FEATURES.flatMap((f) => {
      const g = f.geometry;
      const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
      return polys.flatMap((poly) => poly.map((ring) => ring as [number, number][]));
    }),
    BASE_ALT,
    STROKE,
  );
  globe.scene().add(borders.obj);

  // Hover for the merged layers: the point under the pointer, by geometry.
  const ray = new Raycaster();
  const ndc = new Vector2();
  const hit = new Vector3();
  const tipEl = document.createElement("div");
  tipEl.className = "bundle-tip";
  tipEl.hidden = true;
  el.appendChild(tipEl);
  let hoverQueued = false;
  let lastPointer: { x: number; y: number } | null = null;
  function geoAt(x: number, y: number): { lat: number; lng: number } | null {
    const r = el.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, globe.camera());
    if (!ray.ray.intersectSphere(new Sphere(new Vector3(), R * (1 + overlayAlt())), hit)) return null;
    const lat = 90 - (Math.acos(hit.y / hit.length()) * 180) / Math.PI;
    const lng = ((90 - (Math.atan2(hit.z, hit.x) * 180) / Math.PI + 540) % 360) - 180;
    return { lat, lng };
  }
  function bundleHover() {
    hoverQueued = false;
    const p = lastPointer;
    let html = "";
    if (p && (discs || cables)) {
      const at = geoAt(p.x, p.y);
      if (at && discs) {
        const i = discAt(discs.list, at.lat, at.lng);
        if (i >= 0) html = discs.cells[i].tip;
      }
      if (at && !html && cables) {
        const near = geoAt(p.x + 5, p.y);
        const tol = near ? angDeg(at.lat, at.lng, near.lat, near.lng) : 0.5;
        const i = nearestLine(cables.bundle, at.lat, at.lng, tol);
        if (i >= 0) html = `<div class="tip-name">${cables.names[i]}</div><div class="tip-metric">Undersea cable</div>`;
      }
    }
    const libTip = el.querySelector<HTMLElement>(".float-tooltip-kap");
    if (!html) {
      tipEl.hidden = true;
      if (libTip) libTip.style.visibility = "";
      return;
    }
    const r = el.getBoundingClientRect();
    tipEl.innerHTML = `<div class="globe-tip">${html}</div>`;
    tipEl.hidden = false;
    const w = tipEl.offsetWidth;
    const left = p!.x - r.left + 14;
    tipEl.style.left = `${left + w > r.width ? p!.x - r.left - w - 14 : left}px`;
    tipEl.style.top = `${p!.y - r.top + 14}px`;
    if (libTip) libTip.style.visibility = "hidden";
  }
  el.addEventListener("pointermove", (ev) => {
    if (!discs && !cables) return;
    lastPointer = { x: ev.clientX, y: ev.clientY };
    if (!hoverQueued) {
      hoverQueued = true;
      requestAnimationFrame(bundleHover);
    }
  }, { passive: true });
  el.addEventListener("pointerleave", () => {
    lastPointer = null;
    tipEl.hidden = true;
  });

  /** A thick outline around selected countries, on top of their lifted
   *  shape: the selection stays visible on any map and at any zoom. */
  let selOutline: PathLine[] = [];
  let selKey = "";
  function updateSelOutline() {
    const key = `${live.selection.join(",")}|${closeView}`;
    if (key === selKey) return false;
    selKey = key;
    const alt = selLift() + 0.0006;
    selOutline = live.selection.slice(0, 12).flatMap((iso3) => {
      const f = BY_ISO.get(iso3);
      if (!f) return [];
      const g = f.geometry;
      const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
      // Outer rings only; tiny islands skipped (they would only add noise).
      return polys
        .map((poly) => poly[0])
        .filter((ring) => ring.length >= 4)
        .map((ring) => ({ kind: "sel" as const, name: f.properties.name, points: ring.map(([lng, lat]) => [lng, lat, alt] as [number, number, number]) }));
    });
    return true;
  }

  function refresh() {
    const L = live;
    if (updateSelOutline()) applyPaths();
    updateShadows();
    const iso = (d: object) => (d as CountryFeature).properties.iso3;
    globe
      .polygonCapMaterial((d: object) => {
        if (isShadow(d)) return shadowMat();
        if (isRegion(d)) return mat(regionLayer.color(d));
        const i = iso(d);
        const v = i ? L.values.get(i)?.[1] : undefined;
        const c = v == null ? NO_DATA : L.scale.color(v);
        // Zoomed in, a selected country is barely raised: tint it as well.
        if (closeView && i && L.selection.includes(i)) return mat(new Color(c).lerp(new Color(VERMILION), 0.3).getStyle());
        return mat(c);
      })
      // Side walls only on raised countries (selected, hovered): on the flat
      // map they are a sliver nobody sees, and cost a draw call each.
      .polygonSideMaterial((d: object) => {
        if (isShadow(d) || (!isRegion(d) && !L.selection.includes(iso(d) ?? "") && iso(d) !== L.hover)) return HIDDEN;
        return mat(!isRegion(d) && L.selection.includes(iso(d) ?? "") ? VERMILION : SIDE);
      })
      // Country borders are one merged object (see bundles); regions keep theirs.
      .polygonStrokeColor((d: object) => (isRegion(d) ? STROKE : false))
      .polygonAltitude((d: object) => {
        if (isShadow(d)) return BASE_ALT + 0.0003 + 0.0002 * d.properties.layer;
        if (isRegion(d)) return d.properties.idx === L.hoverRegion ? BASE_ALT + 0.006 : BASE_ALT + 0.001;
        const i = iso(d);
        // Zoomed in, raised countries would bury the region borders and
        // labels, so the lift shrinks to stay just under them.
        if (i && L.selection.includes(i)) return selLift();
        if (i && i === L.hover) return closeView ? 0.009 : 0.016;
        return BASE_ALT;
      });
  }

  const notify = () => listeners.forEach((l) => l());

  globe
    .backgroundColor(PAPER)
    .showAtmosphere(false)
    .showGraticules(true)
    .globeMaterial(new MeshBasicMaterial({ color: OCEAN }))
    .polygonCapCurvatureResolution(CAP_RESOLUTION)
    .polygonsTransitionDuration(0)
    .polygonLabel((d: object) => {
      if (isShadow(d)) return "";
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
      if (d && isShadow(d)) d = null;
      live.hoverRegion = d && isRegion(d) ? d.properties.idx : null;
      live.hover = d && !isRegion(d) ? (d as CountryFeature).properties.iso3 : null;
      el.style.cursor = d ? "pointer" : "grab";
      refresh();
    })
    .onPolygonClick((d: object, ev: MouseEvent, at?: { lat: number; lng: number }) => {
      if (isRegion(d)) return regionLayer.onClick?.(d);
      // A shadow lies over its neighbours: the click is meant for what is under it.
      const iso = isShadow(d) ? (at ? countryAt(at.lat, at.lng) : null) : (d as CountryFeature).properties.iso3;
      if (!iso) return;
      e.store?.getState().select(iso, ev.ctrlKey || ev.shiftKey || ev.metaKey ? "toggle" : "replace");
      live.onCountryClick?.(iso);
    })
    .onGlobeClick(() => e.store?.getState().clearSelection());
  globe.pointOfView(HOME_VIEW);
  rejectBadViews();
  const c = globe.controls();
  c.autoRotateSpeed = 0.35;
  // Zoom toward the globe's centre, not the cursor: cursor zoom moves the
  // camera off-axis and can leave it at an invalid (NaN) position.
  (c as unknown as { zoomToCursor: boolean }).zoomToCursor = false;
  c.enableDamping = true;
  initFlowLayers();
  globe.pauseAnimation(); // resumed when a panel attaches it
  arrows.run(false);

  const engine: Engine = {
    globe,
    el,
    built: 0,
    total: FEATURES.length,
    live,
    regionLayer,
    get store() {
      return e.store;
    },
    set store(s) {
      e.store = s;
    },
    get camSync() {
      return e.camSync;
    },
    set camSync(on) {
      e.camSync = on;
      // Joining: take the view of a globe already synced.
      if (on) {
        const lead = [...pool.keys()].find((o) => o !== engine && o.camSync && o.el.isConnected) ?? [...pool.keys()].find((o) => o !== engine && o.camSync);
        if (lead) {
          syncing = true;
          try {
            globe.pointOfView(lead.globe.pointOfView(), 400);
          } finally {
            syncing = false;
          }
        }
      }
    },
    refresh,
    refreshArcs,
    refreshDetail,
    setFlows,
    setRegionLayer(next) {
      if (!next) Object.assign(regionLayer, { iso3: null, features: [], onClick: null });
      else Object.assign(regionLayer, next);
      live.hoverRegion = null;
      applyPolygons();
      refresh();
    },
    applyTheme() {
      globe.backgroundColor(PAPER);
      (globe.globeMaterial() as MeshBasicMaterial).color.set(OCEAN);
      refresh();
      applyArrows();
      globe.pathColor(globe.pathColor());
      // The merged layers are not redrawn by the library: recolour them here.
      setLineColor(borders.obj.material as LineBasicMaterial, STROKE);
      if (cables) setLineColor(cables.bundle.obj.material as LineBasicMaterial, pathStyle("cable").color);
      globe.ringColor(globe.ringColor());
      refreshArcs();
      detail3d.applyTheme();
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    attach(container) {
      container.appendChild(el);
      globe.resumeAnimation();
      arrows.run(true);
      return () => {
        if (el.parentElement === container) {
          container.removeChild(el);
          globe.pauseAnimation();
          arrows.run(false);
        }
      };
    },
  };
  refresh();

  // Nearest countries to the opening view first.
  const order = [...FEATURES].sort((a, b) => {
    const [la, pa] = [a.properties.centroid[1], a.properties.centroid[0]];
    const [lb, pb] = [b.properties.centroid[1], b.properties.centroid[0]];
    return angle(la, pa, HOME_VIEW.lat, HOME_VIEW.lng) - angle(lb, pb, HOME_VIEW.lat, HOME_VIEW.lng);
  });
  const step = () => {
    engine.built = Math.min(order.length, engine.built + BATCH);
    builtList = order.slice(0, engine.built);
    applyPolygons();
    notify();
    if (engine.built < order.length) setTimeout(step, 16);
  };
  setTimeout(step, 0);
  return engine;
}

// ---------- Camera sync between globes ----------

/** Set while a synced move is applied, so followers do not echo it. */
let syncing = false;
function followMe(from: Engine, pov: { lat?: number; lng?: number; altitude?: number }, ms: number) {
  syncing = true;
  try {
    // Hidden ones too (a tab behind another): they are in step when shown.
    for (const o of pool.keys()) if (o !== from && o.camSync) o.globe.pointOfView(pov, o.el.isConnected ? ms : 0);
  } finally {
    syncing = false;
  }
}

export function forEachEngine(f: (e: Engine) => void) {
  for (const e of pool.keys()) f(e);
}

// ---------- Pool: one engine per globe panel ----------

const hot = import.meta.hot?.data as { pool?: Map<Engine, string | null> } | undefined;
/** Engine → the panel id using it (null: free). */
const pool: Map<Engine, string | null> = hot?.pool ?? new Map();
if (hot) hot.pool = pool;

/** The engine of a globe panel: the one it had, else a free one, else new. */
export function acquireEngine(panelId: string): Engine {
  for (const [e, id] of pool) if (id === panelId) return e;
  for (const [e, id] of pool)
    if (id == null) {
      pool.set(e, panelId);
      return e;
    }
  const e = createEngine();
  pool.set(e, panelId);
  if (import.meta.env.DEV) Object.assign(window, { __globe: [...pool.keys()][0].globe, __engines: pool });
  return e;
}

/** Called when a globe panel closes for good: its engine becomes free. */
export function releaseEngine(panelId: string) {
  for (const [e, id] of pool)
    if (id === panelId) {
      pool.set(e, null);
      e.store = null;
      e.camSync = false;
      e.live.onArcClick = null;
      e.live.onCountryClick = null;
      e.setFlows({ arcs: [], rings: [], paths: [], choke: false, hot: [], ports: false, points: [] });
      e.setRegionLayer(null);
    }
}

/** Re-applies the palette after a theme change. */
export function applyGlobeTheme() {
  for (const e of pool.keys()) e.applyTheme();
}
