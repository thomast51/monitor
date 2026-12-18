// Atlas colour system. Ramps are tuned to sit on the paper background.

export const INK = "#161513";
export const PAPER = "#F2ECE1";
export const PAPER_2 = "#E8E0D0";
export const GRAPHITE = "#5E5A52";
export const RULE = "#CFC6B4";
export const VERMILION = "#C8361E";
export const NO_DATA = "#DCD3C1";

/** Light → dark, paper to ink-teal. */
export const SEQ = ["#EAE0C8", "#D2D5BA", "#AFC3AC", "#83AA9E", "#598B89", "#356A71", "#1C4752"];
/** Vermilion (negative) ↔ teal (positive), paper in the middle. */
export const DIV = ["#9E2E1B", "#C7624A", "#E3A88C", "#EFE5D2", "#A2C3B6", "#5B8F8C", "#1C4752"];

/** Categorical series colours for comparisons (ink-first, editorial). */
export const SERIES = [INK, VERMILION, "#2D6E7E", "#B8862B", "#6B4C7A", "#5F7A3A", "#8A8578", "#A0522D"];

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

export function makeScale(values: number[], diverging = false): Scale {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!diverging) {
    const n = SEQ.length;
    const breaks = Array.from({ length: n - 1 }, (_, i) => quantile(sorted, (i + 1) / n));
    return {
      ramp: SEQ,
      breaks,
      color: (v) => {
        if (v == null || !Number.isFinite(v)) return NO_DATA;
        let i = 0;
        while (i < breaks.length && v > breaks[i]) i++;
        return SEQ[i];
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
