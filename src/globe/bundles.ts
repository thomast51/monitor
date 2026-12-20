// Merged layers: many similar things drawn as one object (one draw call)
// instead of one object each. Undersea cables (~2,000 segments), conflict
// discs (~800) and the country borders (~900 strokes) cost thousands of draw
// calls a frame as separate objects; merged they cost three. Hover tooltips,
// which the globe library gives per object, are found here by position.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from "three";

type Pt = [number, number]; // [lng, lat]

/** Cartesian position of lat/lng at a relative altitude (globe radius R). */
export function cart(R: number, lat: number, lng: number, alt: number, out = new Vector3()) {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((90 - lng) * Math.PI) / 180;
  const r = R * (1 + alt);
  // three-globe's convention (polar2Cartesian)
  return out.set(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}

/** Angular distance in degrees. */
export function angDeg(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return (2 * Math.asin(Math.min(1, Math.sqrt(a)))) / r;
}

// ---------- Lines (cables, borders) ----------

export interface LineBundle {
  obj: LineSegments;
  /** Per segment: index into the source list (for tooltips). */
  owner: Int32Array;
  /** Segment ends in lng/lat, for hit tests: [lng1, lat1, lng2, lat2] each. */
  ends: Float32Array;
}

/** Sets a line material from any CSS colour, rgba() opacity included. */
export function setLineColor(mat: LineBasicMaterial, css: string) {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/.exec(css);
  const a = m && m[4] != null ? Number(m[4]) : 1;
  mat.color.set(m ? `rgb(${m[1]}, ${m[2]}, ${m[3]})` : css);
  mat.opacity = a;
  mat.transparent = a < 1;
  mat.depthWrite = a >= 1;
}

/** One LineSegments for many polylines at one altitude. Long legs are split
 *  so they follow the globe's curve instead of cutting under it. */
export function lineBundle(R: number, lines: Pt[][], alt: number, color: string): LineBundle {
  const pos: number[] = [];
  const own: number[] = [];
  const ends: number[] = [];
  const v = new Vector3();
  lines.forEach((pts, li) => {
    for (let i = 1; i < pts.length; i++) {
      const [lng1, lat1] = pts[i - 1];
      let [lng2, lat2] = pts[i];
      // Across the antimeridian: the short way round.
      if (lng2 - lng1 > 180) lng2 -= 360;
      else if (lng1 - lng2 > 180) lng2 += 360;
      const steps = Math.max(1, Math.ceil(Math.hypot(lng2 - lng1, lat2 - lat1) / 2));
      for (let s = 0; s < steps; s++) {
        const a = s / steps, b = (s + 1) / steps;
        const la = lat1 + (lat2 - lat1) * a, lo = lng1 + (lng2 - lng1) * a;
        const lb = lat1 + (lat2 - lat1) * b, lob = lng1 + (lng2 - lng1) * b;
        cart(R, la, lo, alt, v);
        pos.push(v.x, v.y, v.z);
        cart(R, lb, lob, alt, v);
        pos.push(v.x, v.y, v.z);
        own.push(li);
        ends.push(lo, la, lob, lb);
      }
    }
  });
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.computeBoundingSphere();
  const mat = new LineBasicMaterial();
  setLineColor(mat, color);
  const obj = new LineSegments(geo, mat);
  obj.raycast = () => {}; // hovered by position, not by the library
  obj.matrixAutoUpdate = false;
  return { obj, owner: Int32Array.from(own), ends: Float32Array.from(ends) };
}

/** The line nearest to lat/lng within `tolDeg` degrees, or -1. */
export function nearestLine(b: LineBundle, lat: number, lng: number, tolDeg: number): number {
  const k = Math.cos((lat * Math.PI) / 180);
  let best = -1, bestD = tolDeg * tolDeg;
  const e = b.ends;
  for (let i = 0; i < b.owner.length; i++) {
    const o = i * 4;
    // Quick reject on the bounding box.
    const x1 = e[o], y1 = e[o + 1], x2 = e[o + 2], y2 = e[o + 3];
    if (lat < Math.min(y1, y2) - tolDeg || lat > Math.max(y1, y2) + tolDeg) continue;
    let px = lng;
    if (px - Math.min(x1, x2) > 180) px -= 360;
    else if (Math.max(x1, x2) - px > 180) px += 360;
    if (px < Math.min(x1, x2) - tolDeg / k || px > Math.max(x1, x2) + tolDeg / k) continue;
    // Distance to the segment in a local flat frame.
    const ax = (x2 - x1) * k, ay = y2 - y1, bx = (px - x1) * k, by = lat - y1;
    const len = ax * ax + ay * ay;
    const t = len ? Math.max(0, Math.min(1, (ax * bx + ay * by) / len)) : 0;
    const dx = bx - ax * t, dy = by - ay * t;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = b.owner[i];
    }
  }
  return best;
}

// ---------- Discs ----------

export interface Disc {
  lat: number;
  lng: number;
  /** Radius in degrees of arc. */
  deg: number;
  color: string;
}

const SEG = 20;

/** One mesh of flat discs lying on the globe at `alt`. */
export function discBundle(R: number, discs: Disc[], alt: number, opacity: number): Mesh {
  const n = discs.length;
  const pos = new Float32Array(n * (SEG + 1) * 3);
  const col = new Float32Array(n * (SEG + 1) * 3);
  const idx = new Uint32Array(n * SEG * 3);
  const c = new Vector3(), east = new Vector3(), north = new Vector3(), p = new Vector3(), up = new Vector3(0, 1, 0);
  const color = new Color();
  discs.forEach((d, i) => {
    cart(R, d.lat, d.lng, alt, c);
    const normal = c.clone().normalize();
    east.crossVectors(up, normal);
    if (east.lengthSq() < 1e-9) east.set(1, 0, 0);
    east.normalize();
    north.crossVectors(normal, east).normalize();
    const r = ((d.deg * Math.PI) / 180) * R * (1 + alt);
    color.set(d.color);
    const base = i * (SEG + 1);
    pos.set([c.x, c.y, c.z], base * 3);
    col.set([color.r, color.g, color.b], base * 3);
    for (let s = 0; s < SEG; s++) {
      const a = (s / SEG) * Math.PI * 2;
      p.copy(c).addScaledVector(east, Math.cos(a) * r).addScaledVector(north, Math.sin(a) * r);
      pos.set([p.x, p.y, p.z], (base + 1 + s) * 3);
      col.set([color.r, color.g, color.b], (base + 1 + s) * 3);
      idx.set([base, base + 1 + s, base + 1 + ((s + 1) % SEG)], (i * SEG + s) * 3);
    }
  });
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("color", new BufferAttribute(col, 3));
  geo.setIndex(new BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  const mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity, side: DoubleSide, depthWrite: false, forceSinglePass: true });
  const obj = new Mesh(geo, mat);
  obj.raycast = () => {};
  obj.matrixAutoUpdate = false;
  obj.renderOrder = 2;
  return obj;
}

/** The disc under lat/lng (the smallest, so small ones under big ones stay reachable), or -1. */
export function discAt(discs: Disc[], lat: number, lng: number): number {
  let best = -1, bestDeg = Infinity;
  discs.forEach((d, i) => {
    if (Math.abs(d.lat - lat) > d.deg + 0.01) return;
    if (d.deg < bestDeg && angDeg(lat, lng, d.lat, d.lng) <= d.deg) {
      best = i;
      bestDeg = d.deg;
    }
  });
  return best;
}

export function disposeObj(o: Mesh | LineSegments | null) {
  if (!o) return;
  o.removeFromParent();
  o.geometry.dispose();
  (o.material as { dispose(): void }).dispose();
}
