// Map detail that appears as you zoom in: country names, cities (capitals
// marked), region names, region borders and rivers.
//
// Borders and rivers are one LineSegments mesh each (one draw call for
// hundreds of thousands of points). Labels are chosen per view: only what is
// near the centre of the view, at the current zoom, and not overlapping a
// label already placed.
import { invoke } from "@tauri-apps/api/core";
import { BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments } from "three";
import type { GlobeInstance } from "globe.gl";
import { FEATURES } from "../lib/countries";
import { THEME } from "../lib/color";

interface City { name: string; iso3: string; region: string; lat: number; lng: number; pop: number; cap: number }
interface Region { name: string; iso3: string; lat: number; lng: number; rank: number }
interface Detail { cities: City[]; regions: Region[]; borders: number[][]; rivers: number[][] }

export interface DetailLabel {
  detail: "country" | "city" | "region";
  id: string;
  lat: number;
  lng: number;
  name: string;
  /** Tooltip. */
  title: string;
  /** 2 national capital, 1 regional capital, 0 other (cities). */
  cap?: number;
  /** Size class for cities: 0 small .. 3 megacity. */
  size?: number;
}

/** Altitude (globe radii) below which detail starts to show. */
export const DETAIL_ALT = 1.6;
/** Above every country fill when zoomed in (see the engine's lifts). */
const LINE_ALT = 0.0105;

let data: Detail | null = null;
let loading: Promise<void> | null = null;
let failed: string | null = null;
/** Each globe's line meshes, built when the data arrives. */
const loadedListeners = new Set<() => void>();
const status = new Set<(s: string | null) => void>();

/** Loading state for the globe panel's loader ("" = idle). */
export function onDetailStatus(f: (s: string | null) => void) {
  status.add(f);
  return () => {
    status.delete(f);
  };
}
const setStatus = (s: string | null) => status.forEach((f) => f(s));

function toXYZ(globe: GlobeInstance, lat: number, lng: number) {
  const c = globe.getCoords(lat, lng, LINE_ALT);
  return [c.x, c.y, c.z];
}

function buildLines(globe: GlobeInstance, lines: number[][], color: string, opacity: number) {
  const pos: number[] = [];
  for (const l of lines) {
    let prev: number[] | null = null;
    for (let i = 0; i < l.length; i += 2) {
      const p = toXYZ(globe, l[i + 1], l[i]);
      // Skip segments that jump across the antimeridian.
      if (prev && Math.abs(l[i] - l[i - 2]) < 90) pos.push(...prev, ...p);
      prev = p;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  const m = new LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  const mesh = new LineSegments(g, m);
  mesh.renderOrder = 2;
  mesh.visible = false;
  globe.scene().add(mesh);
  return mesh;
}

function load() {
  if (loading || data || failed) return loading;
  setStatus("Loading map detail (cities, regions, rivers)…");
  loading = invoke<Detail>("globe_detail")
    .then((d) => {
      data = d;
      setStatus(null);
      loadedListeners.forEach((f) => f());
    })
    .catch((e) => {
      failed = String(e);
      setStatus(`Map detail unavailable: ${failed}`);
      setTimeout(() => setStatus(null), 6000);
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** Mid-tone: visible on both pale and dark country fills. */
const borderColor = () => (THEME === "night" ? "#9A9384" : "#8E8778");
const riverColor = () => (THEME === "night" ? "#7FB8DE" : "#7DB6E3");

export interface Detail3D {
  /** Labels for the current view (also shows or hides the lines). */
  labels(width: number, height: number): DetailLabel[];
  /** Re-applies the palette to the line meshes. */
  applyTheme(): void;
}

/** One globe's map detail; `onLoaded` runs once the data has arrived. */
export function createDetail(globe: GlobeInstance, onLoaded: () => void): Detail3D {
  let borders: LineSegments | null = null;
  let rivers: LineSegments | null = null;
  const build = () => {
    if (!data || borders) return;
    borders = buildLines(globe, data.borders, borderColor(), 0.6);
    rivers = buildLines(globe, data.rivers, riverColor(), 0.85);
  };
  loadedListeners.add(() => {
    build();
    onLoaded();
  });
  return {
    labels: (w, h) => {
      build();
      return detailLabels(globe, w, h, borders, rivers);
    },
    applyTheme: () => {
      (borders?.material as LineBasicMaterial | undefined)?.color.set(borderColor());
      (rivers?.material as LineBasicMaterial | undefined)?.color.set(riverColor());
    },
  };
}

const toRad = (d: number) => (d * Math.PI) / 180;
function angle(lat1: number, lng1: number, lat2: number, lng2: number) {
  const a = Math.sin(toRad(lat1)) * Math.sin(toRad(lat2)) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng1 - lng2));
  return (Math.acos(Math.min(1, Math.max(-1, a))) * 180) / Math.PI;
}

const fmtPop = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1e3)}k`);

// Label objects are created once and reused, so the globe keeps their DOM nodes.
const cache = new Map<string, DetailLabel>();
function label(l: DetailLabel) {
  const hit = cache.get(l.id);
  if (hit) return hit;
  cache.set(l.id, l);
  return l;
}

/** Minimum city population and region rank shown at an altitude. */
function thresholds(alt: number) {
  if (alt > 1.15) return { pop: 8e6, region: -1, country: true, caps: true };
  if (alt > 0.75) return { pop: 2e6, region: 2, country: true, caps: true };
  if (alt > 0.45) return { pop: 6e5, region: 3, country: true, caps: true };
  if (alt > 0.25) return { pop: 2e5, region: 5, country: true, caps: true };
  if (alt > 0.12) return { pop: 6e4, region: 8, country: false, caps: true };
  return { pop: 0, region: 11, country: false, caps: true };
}

/** Labels for the current view, decluttered on screen. */
function detailLabels(globe: GlobeInstance, width: number, height: number, borders: LineSegments | null, rivers: LineSegments | null): DetailLabel[] {
  const pov = globe.pointOfView();
  const alt = pov.altitude;
  const show = alt < DETAIL_ALT;
  if (borders) {
    borders.visible = show && alt < 1.2;
    (borders.material as LineBasicMaterial).opacity = Math.min(0.75, 0.35 + (1.2 - alt) * 0.5);
  }
  if (rivers) rivers.visible = show && alt < 1.3;
  if (!show) return [];
  // Country names need no download; the rest loads on the first zoom-in.
  if (!data) load();
  const t = thresholds(alt);
  // How far from the view centre labels are considered (degrees).
  const reach = Math.min(80, 12 + alt * 45);
  const near = (lat: number, lng: number) => angle(lat, lng, pov.lat, pov.lng) < reach;

  const candidates: DetailLabel[] = [];
  const cities = data?.cities ?? [];
  // National capitals first, then by population (the list is pre-sorted).
  for (const c of cities) {
    if (c.cap === 2 ? !t.caps : c.pop < t.pop) continue;
    if (!near(c.lat, c.lng)) continue;
    candidates.push(
      label({
        detail: "city",
        id: `c:${c.name}:${c.lat}`,
        lat: c.lat,
        lng: c.lng,
        name: c.name,
        cap: c.cap,
        size: c.pop >= 1e7 ? 3 : c.pop >= 2e6 ? 2 : c.pop >= 5e5 ? 1 : 0,
        title: `${c.name}${c.region ? ` · ${c.region}` : ""} · ${c.iso3}${c.pop ? ` · pop. ${fmtPop(c.pop)}` : ""}${c.cap === 2 ? " · capital" : ""}`,
      }),
    );
  }
  candidates.sort((a, b) => (b.cap === 2 ? 1 : 0) - (a.cap === 2 ? 1 : 0) || (b.size ?? 0) - (a.size ?? 0));

  const countries: DetailLabel[] = [];
  if (t.country)
    for (const f of FEATURES) {
      const [lng, lat] = f.properties.centroid;
      const iso = f.properties.iso3;
      if (!iso || !near(lat, lng)) continue;
      countries.push(label({ detail: "country", id: `k:${iso}`, lat, lng, name: f.properties.name, title: f.properties.name }));
    }

  const regions: DetailLabel[] = [];
  if (t.region >= 0)
    for (const r of data?.regions ?? []) {
      if (r.rank > t.region || !near(r.lat, r.lng)) continue;
      regions.push(label({ detail: "region", id: `r:${r.iso3}:${r.name}`, lat: r.lat, lng: r.lng, name: r.name, title: `${r.name} · ${r.iso3}` }));
    }

  // Priority: far out, capitals and big cities, then country names, then
  // the rest; close in, cities first.
  const major = (l: DetailLabel) => l.cap === 2 || (l.size ?? 0) >= 2;
  const ordered =
    alt > 0.6
      ? [...candidates.filter(major), ...countries, ...candidates.filter((l) => !major(l)), ...regions]
      : [...candidates, ...regions, ...countries];

  // Greedy placement on screen.
  const placed: [number, number, number, number][] = [];
  const out: DetailLabel[] = [];
  const MAX = 140;
  for (const l of ordered) {
    if (out.length >= MAX) break;
    if (angle(l.lat, l.lng, pov.lat, pov.lng) > 75) continue;
    const p = globe.getScreenCoords(l.lat, l.lng, LINE_ALT);
    if (!p || p.x < -20 || p.y < -10 || p.x > width + 20 || p.y > height + 10) continue;
    const big = l.detail === "country";
    const w = l.name.length * (big ? 8 : 6.4) + (l.detail === "city" ? 12 : 4);
    const h = big ? 16 : 14;
    // Cities sit right of their dot; others are centred.
    const box: [number, number, number, number] =
      l.detail === "city" ? [p.x - 4, p.y - h / 2, p.x + w, p.y + h / 2] : [p.x - w / 2, p.y - h / 2, p.x + w / 2, p.y + h / 2];
    if (placed.some((b) => box[0] < b[2] + 3 && box[2] + 3 > b[0] && box[1] < b[3] + 1 && box[3] + 1 > b[1])) continue;
    placed.push(box);
    out.push(l);
  }
  return out;
}

/** The DOM for a detail label. */
export function detailElement(l: DetailLabel) {
  const el = document.createElement("div");
  el.className = `geo-label geo-${l.detail}` + (l.cap === 2 ? " capital" : l.cap === 1 ? " regional" : "") + (l.size != null ? ` s${l.size}` : "");
  el.title = l.title;
  el.innerHTML = l.detail === "city" ? `<i></i><span>${escape(l.name)}</span>` : `<span>${escape(l.name)}</span>`;
  return el;
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
