// Arrowheads that travel along the trade arcs, from source to destination.
// The curve repeats three-globe's own arc shape, so they ride on the lines.
import type { GlobeInstance } from "globe.gl";
import { CircleGeometry, CubicBezierCurve3, DoubleSide, Group, Matrix4, Mesh, MeshBasicMaterial, Shape, ShapeGeometry, Vector3 } from "three";
import { geoInterpolate } from "d3-geo";

export interface ArrowArc {
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  /** Arc altitude, as given to the arcs layer. */
  alt: number;
  /** Arc stroke width, as given to the arcs layer. */
  stroke: number;
  color: string;
}

interface Runner {
  /** Index of the arc it belongs to (for hover focus). */
  arc: number;
  curve: CubicBezierCurve3;
  mesh: Mesh;
  /** Fraction of the trip at time 0. */
  phase: number;
  /** Milliseconds for one trip. */
  period: number;
}

const fwd = new Vector3();
const up = new Vector3();
const side = new Vector3();
const basis = new Matrix4();
const geometries = new Map<number, ShapeGeometry>();
const dots = new Map<number, CircleGeometry>();
function dot(radius: number) {
  const key = Math.round(radius * 10) / 10;
  let g = dots.get(key);
  if (!g) dots.set(key, (g = new CircleGeometry(key, 20)));
  return g;
}
const materials = new Map<string, MeshBasicMaterial>();

/** A flat notched arrowhead pointing along +X, lying in the XY plane. */
function head(length: number) {
  const key = Math.round(length * 10) / 10;
  let g = geometries.get(key);
  if (!g) {
    const L = key, W = key * 0.8;
    const s = new Shape();
    s.moveTo(L / 2, 0);
    s.lineTo(-L / 2, W / 2);
    s.lineTo(-L / 5, 0);
    s.lineTo(-L / 2, -W / 2);
    s.closePath();
    g = new ShapeGeometry(s);
    geometries.set(key, g);
  }
  return g;
}
function material(color: string) {
  let m = materials.get(color);
  if (!m) {
    m = new MeshBasicMaterial({ color, side: DoubleSide });
    materials.set(color, m);
  }
  return m;
}

const unit = (lng: number, lat: number, alt: number) => {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((90 - lng) * Math.PI) / 180;
  const r = 1 + alt;
  return new Vector3(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
};

/** Lowest altitude, at least `wanted`, at which the arc clears the map.
 *  three-globe's arcs are cubic Béziers through two raised control points;
 *  over long distances a low one cuts through the sphere. */
export function clearAltitude(startLat: number, startLng: number, endLat: number, endLng: number, wanted: number) {
  const lerp = geoInterpolate([startLng, startLat], [endLng, endLat]);
  const [m1, m2] = [0.25, 0.75].map((t) => lerp(t));
  const p0 = unit(startLng, startLat, 0);
  const p3 = unit(endLng, endLat, 0);
  const pt = new Vector3();
  let alt = wanted;
  for (let i = 0; i < 40; i++) {
    const c = new CubicBezierCurve3(p0, unit(m1[0], m1[1], alt * 1.5), unit(m2[0], m2[1], alt * 1.5), p3);
    let ok = true;
    // Countries sit at altitude 0.007: keep the middle of the arc above them.
    for (let t = 0.08; t <= 0.92 && ok; t += 0.04) if (c.getPoint(t, pt).length() < 1.012) ok = false;
    if (ok) return alt;
    alt = alt * 1.12 + 0.002;
  }
  return alt;
}

/** Same construction as three-globe's arcs (start and end on the ground). */
function arcCurve(g: GlobeInstance, a: ArrowArc) {
  const v = (lng: number, lat: number, alt: number) => {
    const c = g.getCoords(lat, lng, alt);
    return new Vector3(c.x, c.y, c.z);
  };
  const lerp = geoInterpolate([a.startLng, a.startLat], [a.endLng, a.endLat]);
  const [m1, m2] = [0.25, 0.75].map((t) => lerp(t));
  const cp = a.alt * 1.5;
  return new CubicBezierCurve3(v(a.startLng, a.startLat, 0), v(m1[0], m1[1], cp), v(m2[0], m2[1], cp), v(a.endLng, a.endLat, 0));
}

export interface Arrows {
  set(arcs: ArrowArc[]): void;
  /** Size factor from the camera's zoom (thinner when close). */
  zoom(k: number): void;
  /** Arc under the pointer: only its arrows and dot stay visible. */
  focus(arc: number | null): void;
  /** Pauses (false) or resumes the animation. */
  run(on: boolean): void;
}

/** The travelling arrowheads of one globe. */
export function createArrows(g: GlobeInstance): Arrows {
  let group: Group | null = null;
  let runners: Runner[] = [];
  let raf = 0;
  let zoomScale = 1;
  let focusArc: number | null = null;
  let marks: { arc: number; mesh: Mesh }[] = [];
  let running = true;

  const zoom = (k: number) => {
    zoomScale = k;
    for (const m of marks) m.mesh.scale.setScalar(k);
  };
  const focus = (arc: number | null) => {
    focusArc = arc;
    for (const r of runners) r.mesh.visible = focusArc == null || r.arc === focusArc;
    for (const m of marks) m.mesh.visible = focusArc == null || m.arc === focusArc;
  };

  function tick(now: number) {
    raf = 0;
    if (!runners.length || !running) return;
    for (const r of runners) {
      // Stop just short of the end, where the head would sink into the ground.
      const t = 0.03 + 0.92 * ((now / r.period + r.phase) % 1);
      const p = r.curve.getPointAt(t);
      r.mesh.position.copy(p);
      // Lie flat, parallel to the ground below, pointing the way the arc
      // travels: reads as an arrow from above even where the arc climbs.
      up.copy(p).normalize();
      r.curve.getTangentAt(t, fwd);
      fwd.addScaledVector(up, -fwd.dot(up)).normalize();
      side.crossVectors(up, fwd);
      r.mesh.quaternion.setFromRotationMatrix(basis.makeBasis(fwd, side, up));
      r.mesh.scale.setScalar(zoomScale);
    }
    raf = requestAnimationFrame(tick);
  }

  /** Replaces the travelling arrowheads. */
  function set(arcs: ArrowArc[]) {
    if (!group) {
      group = new Group();
      group.userData.live = true; // animated every frame: never frozen
      group.renderOrder = 3;
      g.scene().add(group);
    }
    group.clear();
    runners = [];
    marks = [];
    for (const [ai, a] of arcs.entries()) {
      const curve = arcCurve(g, a);
      const length = curve.getLength();
      // Constant speed (about 14 globe units a second), a head every ~45 units.
      const count = Math.max(1, Math.min(4, Math.round(length / 45)));
      const period = Math.max(3500, (length / 14) * 1000);
      const geo = head(2.4 + a.stroke * 1.8);
      const seed = Math.random();
      // A dot where the flow lands, lying flat on the ground.
      const end = curve.getPoint(1);
      const mark = new Mesh(dot(0.5 + a.stroke * 0.9), material(a.color));
      mark.position.copy(end).multiplyScalar(1.0015);
      mark.lookAt(end.clone().multiplyScalar(2));
      mark.scale.setScalar(zoomScale);
      group.add(mark);
      marks.push({ arc: ai, mesh: mark });
      for (let i = 0; i < count; i++) {
        const mesh = new Mesh(geo, material(a.color));
        group.add(mesh);
        runners.push({ arc: ai, curve, mesh, phase: seed + i / count, period });
      }
    }
    focus(null);
    if (runners.length && !raf && running) raf = requestAnimationFrame(tick);
  }

  const run = (on: boolean) => {
    running = on;
    if (on && runners.length && !raf) raf = requestAnimationFrame(tick);
  };
  return { set, zoom, focus, run };
}
