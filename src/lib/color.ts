// Atlas colour system. Ramps are tuned to sit on the paper background.

export type Theme = "day" | "night";

interface Palette {
  ink: string; paper: string; paper2: string; graphite: string; rule: string; vermilion: string; up: string;
  noData: string; ocean: string; stroke: string; side: string;
  seq: string[]; bad: string[]; div: string[]; series: string[];
  flow: { oil: string; lng: string; exports: string; imports: string; product: string; power: string; cable: string; lane: string };
}

const DAY: Palette = {
  ink: "#161513", paper: "#F2ECE1", paper2: "#E8E0D0", graphite: "#5E5A52", rule: "#CFC6B4",
  vermilion: "#C8361E", up: "#2F6B4F",
  noData: "#DCD3C1", ocean: "#D6DDD8", stroke: "rgba(22,21,19,0.55)", side: "#8E877A",
  /** Light → dark, paper to ink-teal. */
  seq: ["#EAE0C8", "#D2D5BA", "#AFC3AC", "#83AA9E", "#598B89", "#356A71", "#1C4752"],
  /** Light → deep red, for metrics where more is worse (inflation, debt…). */
  bad: ["#F0E4CC", "#EBCBA9", "#E2A785", "#D47F63", "#BE5644", "#9A3229", "#6A1A17"],
  /** Vermilion (negative) ↔ teal (positive), paper in the middle. */
  div: ["#9E2E1B", "#C7624A", "#E3A88C", "#EFE5D2", "#A2C3B6", "#5B8F8C", "#1C4752"],
  /** Categorical series colours for comparisons (ink-first, editorial). */
  series: ["#161513", "#C8361E", "#2D6E7E", "#B8862B", "#6B4C7A", "#5F7A3A", "#8A8578", "#A0522D"],
  flow: { oil: "#4A3423", lng: "#2F5F8A", exports: "#F2542D", imports: "#1C86EE", product: "#7B3FB8", power: "#3F7D3A", cable: "#2F5F8A", lane: "22,21,19" },
};

/** Night edition: ink paper, paper-coloured type; ramps run dark → bright. */
const NIGHT: Palette = {
  ink: "#ECE4D3", paper: "#141311", paper2: "#1F1D1A", graphite: "#A9A193", rule: "#3A3630",
  vermilion: "#E0583E", up: "#5FA37F",
  noData: "#2E2B27", ocean: "#1C2629", stroke: "rgba(236,228,211,0.35)", side: "#3A3630",
  seq: ["#2B2F2A", "#2F4A45", "#3B6560", "#4F837A", "#6FA393", "#9DC3AE", "#D6E6CF"],
  bad: ["#2E2A26", "#4A2D27", "#6A332B", "#8D3D30", "#B44A36", "#DA6347", "#F59A78"],
  div: ["#E0583E", "#B4553F", "#7A4434", "#38342E", "#3C6461", "#5B938C", "#9FD0C2"],
  series: ["#ECE4D3", "#E0583E", "#5BA3B3", "#D9A441", "#A88BC0", "#93B062", "#A9A193", "#D08A5F"],
  flow: { oil: "#D9A441", lng: "#6CB2D6", exports: "#FF6B3D", imports: "#38B6FF", product: "#C08CFF", power: "#8BD17C", cable: "#5BA3B3", lane: "236,228,211" },
};

// Live bindings: importers always read the active palette.
export let INK = DAY.ink;
export let PAPER = DAY.paper;
export let PAPER_2 = DAY.paper2;
export let GRAPHITE = DAY.graphite;
export let RULE = DAY.rule;
export let VERMILION = DAY.vermilion;
export let UP = DAY.up;
export let NO_DATA = DAY.noData;
export let OCEAN = DAY.ocean;
export let STROKE = DAY.stroke;
export let SIDE = DAY.side;
export let SEQ = DAY.seq;
export let SEQ_BAD = DAY.bad;
export let DIV = DAY.div;
export let SERIES = DAY.series;
/** Mutated in place, so it can be re-exported (flows.ts). */
export const FLOW = { ...DAY.flow };
export let THEME: Theme = "day";

export function applyPalette(theme: Theme) {
  const p = theme === "night" ? NIGHT : DAY;
  THEME = theme;
  INK = p.ink; PAPER = p.paper; PAPER_2 = p.paper2; GRAPHITE = p.graphite; RULE = p.rule;
  VERMILION = p.vermilion; UP = p.up; NO_DATA = p.noData; OCEAN = p.ocean; STROKE = p.stroke; SIDE = p.side;
  SEQ = p.seq; SEQ_BAD = p.bad; DIV = p.div; SERIES = p.series;
  Object.assign(FLOW, p.flow);
  document.documentElement.dataset.theme = theme;
}

/** "#rrggbb" + alpha → rgba(). */
export function alpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export interface Scale {
  color: (v: number | undefined) => string;
  breaks: number[]; // upper bounds of each class except the last
  ramp: string[];
}

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** How a metric is coloured: neutral ramp, centred on zero, or red where
 *  higher is worse. `true` means "div" (older call sites). */
export type ScaleKind = "seq" | "div" | "bad";

export function scaleKind(m: { diverging?: boolean; worse?: "high" } | undefined | null): ScaleKind {
  return m?.worse === "high" ? "bad" : m?.diverging ? "div" : "seq";
}

export function makeScale(values: number[], kind: ScaleKind | boolean = "seq"): Scale {
  const k: ScaleKind = kind === true ? "div" : kind === false ? "seq" : kind;
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (k !== "div") {
    const ramp = k === "bad" ? SEQ_BAD : SEQ;
    const n = ramp.length;
    const breaks = Array.from({ length: n - 1 }, (_, i) => quantile(sorted, (i + 1) / n));
    return {
      ramp,
      breaks,
      color: (v) => {
        if (v == null || !Number.isFinite(v)) return NO_DATA;
        let i = 0;
        while (i < breaks.length && v > breaks[i]) i++;
        return ramp[i];
      },
    };
  }
  // Symmetric classes around zero, sized by the 95th percentile magnitude.
  const mags = sorted.map(Math.abs).sort((a, b) => a - b);
  const m = quantile(mags, 0.95) || 1;
  const step = m / 3;
  const breaks = [-2.5 * step, -1.5 * step, -0.5 * step, 0.5 * step, 1.5 * step, 2.5 * step];
  return {
    ramp: DIV,
    breaks,
    color: (v) => {
      if (v == null || !Number.isFinite(v)) return NO_DATA;
      let i = 0;
      while (i < breaks.length && v > breaks[i]) i++;
      return DIV[i];
    },
  };
}
