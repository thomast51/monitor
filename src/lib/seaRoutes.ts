// Sea routes for trade: a small network of ocean waypoints joined through
// the real straits and canals. A trade route (exporter → buyer) follows the
// shortest path between the two countries' ports; neighbours trading over
// land are left out. Approximate by design: it shows which passages a
// product's trade leans on, not a ship's actual track.
import { centroid } from "./flows";
import { shareBorder } from "./countries";

type LatLng = [number, number];

/** Waypoints at sea. Chokepoints carry the id used in CHOKEPOINTS. `at` is [lat, lng]. */
const NODES: Record<string, { at: LatLng; choke?: string; port?: boolean }> = {
  EAS: { at: [30, 125], port: true }, // East China Sea
  SCS: { at: [12, 113], port: true }, // South China Sea
  MAL: { at: [2.5, 101.2], choke: "malacca" },
  IND: { at: [5, 80], port: true }, // south of Sri Lanka
  BOB: { at: [15, 88], port: true }, // Bay of Bengal
  ARB: { at: [15, 62], port: true }, // Arabian Sea
  HOR: { at: [26.5, 56.3], choke: "hormuz" },
  PG: { at: [27, 51], port: true }, // Persian Gulf
  BAB: { at: [12.6, 43.4], choke: "bab" },
  RED: { at: [20, 38.5], port: true },
  SUE: { at: [30.5, 32.4], choke: "suez" },
  EMED: { at: [34, 28], port: true },
  BOS: { at: [41.1, 29.05], choke: "bosporus" },
  BLK: { at: [43, 34], port: true },
  WMED: { at: [38, 5], port: true },
  GIB: { at: [35.95, -5.6], choke: "gibraltar" },
  NATE: { at: [40, -12], port: true }, // off Portugal
  DOV: { at: [51, 1.45], choke: "dover" },
  NSEA: { at: [55, 4], port: true },
  DAN: { at: [55.7, 12.7], choke: "danish" },
  BAL: { at: [57, 19], port: true },
  WAFN: { at: [14, -19], port: true }, // off Senegal
  WAF: { at: [3, 2], port: true }, // Gulf of Guinea
  CAP: { at: [-34.8, 18.3], choke: "cape" },
  SAF: { at: [-34.5, 24], port: true }, // South African coast
  EAF: { at: [-15, 42], port: true }, // Mozambique Channel
  KEN: { at: [-4, 41.5], port: true },
  NATW: { at: [37, -72], port: true }, // US east coast
  GMX: { at: [25, -90], port: true }, // Gulf of Mexico
  CAR: { at: [15, -75], port: true }, // Caribbean
  PAN: { at: [9.1, -79.7], choke: "panama" },
  PACE: { at: [7, -80.5], port: true }, // Pacific off Panama
  USW: { at: [35, -124], port: true }, // US west coast
  SAE: { at: [-20, -37], port: true }, // off Brazil
  ARG: { at: [-36, -54], port: true }, // River Plate
  SAW: { at: [-20, -73], port: true }, // off Chile and Peru
  AUSW: { at: [-32, 113], port: true },
  AUSN: { at: [-12, 128], port: true },
  AUSE: { at: [-30, 155], port: true },
};

/** Legs between waypoints, with points in between that keep them at sea. */
const EDGES: [string, string, LatLng[]][] = [
  ["EAS", "SCS", [[22, 119.5]]],
  ["SCS", "MAL", [[5, 105]]],
  ["MAL", "IND", [[6.2, 94]]],
  ["IND", "BOB", []],
  ["IND", "ARB", []],
  ["BOB", "MAL", [[8, 95]]],
  ["ARB", "HOR", [[23, 61], [25.2, 57.6]]],
  ["HOR", "PG", [[26.6, 54]]],
  ["ARB", "BAB", [[13.5, 50]]],
  ["BAB", "RED", []],
  ["RED", "SUE", [[27.8, 33.8]]],
  ["SUE", "EMED", [[31.6, 32.3]]],
  ["EMED", "WMED", [[36.5, 13]]],
  ["EMED", "BOS", [[38.5, 25.5], [40.2, 26.3]]],
  ["BOS", "BLK", []],
  ["WMED", "GIB", []],
  ["GIB", "NATE", []],
  ["NATE", "DOV", [[48.5, -6.5], [50, -2]]],
  ["DOV", "NSEA", []],
  ["NSEA", "DAN", [[57.8, 9], [56.8, 11.6]]],
  ["DAN", "BAL", []],
  ["NATE", "WAFN", [[28, -16]]],
  ["WAFN", "WAF", [[4.5, -10]]],
  ["WAF", "CAP", [[-10, 6]]],
  ["CAP", "SAF", []],
  ["SAF", "EAF", [[-30, 33.5], [-25, 36]]],
  ["EAF", "KEN", []],
  ["KEN", "ARB", []],
  ["IND", "AUSW", [[-10, 100]]],
  ["SCS", "AUSN", [[-2, 118], [-8.5, 125.5]]],
  ["AUSN", "AUSE", [[-10.3, 142.2], [-15, 150]]],
  ["AUSE", "EAS", [[-5, 155], [10, 135]]],
  ["AUSW", "AUSE", [[-40, 130], [-40, 148]]],
  ["EAS", "USW", [[31, 131], [38, 150]]],
  ["USW", "PACE", [[20, -108], [12, -92]]],
  ["PACE", "PAN", []],
  ["PAN", "CAR", []],
  ["CAR", "GMX", [[21.5, -85.5]]],
  ["CAR", "NATW", [[20, -73.8], [24, -73]]],
  ["GMX", "NATW", [[24.3, -81], [27, -79.5], [31, -79]]],
  ["NATW", "NATE", []],
  ["CAR", "SAE", [[13, -61], [8, -50], [-4, -33]]],
  ["SAE", "ARG", []],
  ["ARG", "SAW", [[-56, -66], [-50, -77], [-35, -75]]],
  ["SAW", "PACE", [[-5, -83]]],
  ["SAE", "WAF", [[-5, -15]]],
  ["SAE", "CAP", []],
];

/** Countries with coasts on several seas, or where the nearest waypoint misleads. */
const PORTS: Record<string, string[]> = {
  USA: ["NATW", "GMX", "USW"], CAN: ["NATW", "USW"], MEX: ["GMX", "PACE"], RUS: ["BAL", "BLK", "EAS"],
  AUS: ["AUSE", "AUSW", "AUSN"], CHN: ["EAS", "SCS"], IND: ["ARB", "BOB"], EGY: ["EMED", "RED"],
  SAU: ["PG", "RED"], FRA: ["NATE", "WMED"], ESP: ["NATE", "WMED"], ITA: ["WMED", "EMED"],
  TUR: ["EMED", "BLK"], ZAF: ["SAF"], COL: ["CAR", "PACE"], JPN: ["EAS"], KOR: ["EAS"], PRK: ["EAS"],
  TWN: ["EAS"], HKG: ["SCS"], SGP: ["SCS"], MYS: ["SCS"], IDN: ["SCS", "AUSN"], THA: ["SCS"],
  VNM: ["SCS"], PHL: ["SCS"], DEU: ["NSEA"], NLD: ["NSEA"], BEL: ["NSEA"], GBR: ["NSEA", "NATE"],
  IRL: ["NATE"], NOR: ["NSEA"], SWE: ["BAL"], FIN: ["BAL"], POL: ["BAL"], DNK: ["NSEA"], EST: ["BAL"],
  LVA: ["BAL"], LTU: ["BAL"], ARE: ["PG"], QAT: ["PG"], KWT: ["PG"], IRN: ["PG"], IRQ: ["PG"], BHR: ["PG"],
  OMN: ["ARB"], PAK: ["ARB"], ISR: ["EMED"], GRC: ["EMED"], BRA: ["SAE"], ARG: ["ARG"], URY: ["ARG"],
  CHL: ["SAW"], PER: ["SAW"], ECU: ["PACE"], NGA: ["WAF"], GHA: ["WAF"], CIV: ["WAF"], KEN: ["KEN"],
  TZA: ["KEN"], MOZ: ["EAF"], BGD: ["BOB"], MMR: ["BOB"], LKA: ["IND"], NZL: ["AUSE"], PAN: ["CAR", "PACE"],
};

const toRad = (d: number) => (d * Math.PI) / 180;
/** Great-circle distance in km. */
function km([a, b]: LatLng, [c, d]: LatLng) {
  const x = Math.sin(toRad(c - a) / 2) ** 2 + Math.cos(toRad(a)) * Math.cos(toRad(c)) * Math.sin(toRad(d - b) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

interface Leg { a: string; b: string; points: LatLng[]; len: number }
const LEGS: Leg[] = EDGES.map(([a, b, via]) => {
  const points: LatLng[] = [NODES[a].at, ...via, NODES[b].at];
  let len = 0;
  for (let i = 1; i < points.length; i++) len += km(points[i - 1], points[i]);
  return { a, b, points, len };
});
const ADJ = new Map<string, { to: string; leg: number }[]>();
LEGS.forEach((l, i) => {
  ADJ.set(l.a, [...(ADJ.get(l.a) ?? []), { to: l.b, leg: i }]);
  ADJ.set(l.b, [...(ADJ.get(l.b) ?? []), { to: l.a, leg: i }]);
});

function portsOf(iso3: string): string[] {
  if (PORTS[iso3]) return PORTS[iso3];
  const c = centroid(iso3);
  if (!c) return [];
  const here: LatLng = [c[1], c[0]];
  let best = "", d = Infinity;
  for (const [id, n] of Object.entries(NODES)) {
    if (!n.port) continue;
    const k = km(here, n.at);
    if (k < d) (d = k), (best = id);
  }
  return best ? [best] : [];
}

/** Shortest path (Dijkstra) from any of `from` to any of `to`: leg indexes. */
function shortest(from: string[], to: string[]): number[] | null {
  const dist = new Map<string, number>();
  const prev = new Map<string, { node: string; leg: number }>();
  const open = new Set<string>();
  for (const f of from) (dist.set(f, 0), open.add(f));
  const goal = new Set(to);
  while (open.size) {
    let u = "", du = Infinity;
    for (const n of open) if ((dist.get(n) ?? Infinity) < du) (du = dist.get(n)!), (u = n);
    open.delete(u);
    if (goal.has(u)) {
      const legs: number[] = [];
      for (let n = u; prev.has(n); n = prev.get(n)!.node) legs.unshift(prev.get(n)!.leg);
      return legs;
    }
    for (const { to: v, leg } of ADJ.get(u) ?? []) {
      const nd = du + LEGS[leg].len;
      if (nd < (dist.get(v) ?? Infinity)) {
        dist.set(v, nd);
        prev.set(v, { node: u, leg });
        open.add(v);
      }
    }
  }
  return null;
}

export interface SeaLane { points: LatLng[]; value: number; share: number; /** Routes on this leg, largest first. */ routes: { from: string; to: string; value: number }[] }
export interface SeaChoke { id: string; value: number; share: number }
export interface SeaPicture {
  lanes: SeaLane[];
  /** Busiest first. */
  chokes: SeaChoke[];
  /** Value traced by sea, and the value between near neighbours (not traced). */
  bySea: number;
  overLand: number;
  /** "FROM>TO" of the routes traced by sea. */
  traced: Set<string>;
  /** Country → the sea waypoint its traced trade leaves or arrives at. */
  feeders: { iso3: string; from: LatLng; to: LatLng; exporter: boolean }[];
}

/** Where routes (exporter → buyer, with values) travel by sea. */
export function seaPicture(routes: { from: string; to: string; value: number }[]): SeaPicture {
  const legValue = new Map<number, number>();
  const legRoutes = new Map<number, { from: string; to: string; value: number }[]>();
  const traced = new Set<string>();
  const feeders = new Map<string, { iso3: string; from: LatLng; to: LatLng; exporter: boolean }>();
  const feed = (iso3: string, node: string, exporter: boolean) => {
    const c = centroid(iso3);
    const k = `${iso3}:${node}`;
    if (c && !feeders.has(k)) feeders.set(k, { iso3, from: [c[1], c[0]], to: NODES[node].at, exporter });
  };
  const chokeValue = new Map<string, number>();
  let bySea = 0, overLand = 0;
  for (const r of routes) {
    const a = centroid(r.from), b = centroid(r.to);
    // Neighbours over land trade by road, rail or pipe.
    if (!a || !b || shareBorder(r.from, r.to)) {
      overLand += r.value;
      continue;
    }
    const path = shortest(portsOf(r.from), portsOf(r.to));
    if (!path || !path.length) {
      // Same sea (Korea → Japan, say): a short hop, nothing to trace.
      overLand += r.value;
      continue;
    }
    bySea += r.value;
    traced.add(`${r.from}>${r.to}`);
    const first = LEGS[path[0]], last = LEGS[path[path.length - 1]];
    const fromPorts = portsOf(r.from), toPorts = portsOf(r.to);
    feed(r.from, fromPorts.includes(first.a) ? first.a : first.b, true);
    feed(r.to, toPorts.includes(last.b) ? last.b : last.a, false);
    const seen = new Set<string>();
    for (const i of path) {
      legValue.set(i, (legValue.get(i) ?? 0) + r.value);
      legRoutes.set(i, [...(legRoutes.get(i) ?? []), { from: r.from, to: r.to, value: r.value }]);
      for (const n of [LEGS[i].a, LEGS[i].b]) {
        const c = NODES[n].choke;
        if (c && !seen.has(c)) {
          seen.add(c);
          chokeValue.set(c, (chokeValue.get(c) ?? 0) + r.value);
        }
      }
    }
  }
  const lanes = [...legValue.entries()].map(([i, value]) => ({
    points: LEGS[i].points,
    value,
    share: bySea ? value / bySea : 0,
    routes: (legRoutes.get(i) ?? []).sort((x, y) => y.value - x.value),
  }));
  const chokes = [...chokeValue.entries()].map(([id, value]) => ({ id, value, share: bySea ? value / bySea : 0 })).sort((x, y) => y.value - x.value)
    // Under 1%: a stray route, not a passage the product depends on.
    .filter((c) => c.share >= 0.01);
  return { lanes, chokes, bySea, overLand, traced, feeders: [...feeders.values()] };
}
