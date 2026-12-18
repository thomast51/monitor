import type { Unit } from "./metrics";

const compact = (v: number, digits = 1) => {
  const a = Math.abs(v);
  if (a >= 1e12) return (v / 1e12).toFixed(digits) + "T";
  if (a >= 1e9) return (v / 1e9).toFixed(digits) + "B";
  if (a >= 1e6) return (v / 1e6).toFixed(digits) + "M";
  if (a >= 1e4) return (v / 1e3).toFixed(digits) + "K";
  return v.toLocaleString("en-US", { maximumFractionDigits: a < 10 ? 2 : 1 });
};

export function fmtValue(v: number | null | undefined, unit: Unit | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  switch (unit) {
    case "usd":
      return "$" + compact(v);
    case "pct":
      return v.toFixed(1) + "%";
    case "count":
      return compact(v);
    case "per1000":
      return v.toFixed(1) + "‰";
    case "years":
      return v.toFixed(1) + " yrs";
    case "births":
      return v.toFixed(2);
    case "tonnes":
      return v.toFixed(1) + " t";
    default:
      return compact(v);
  }
}

/** Short axis label variant (no unit suffix noise). */
export function fmtAxis(v: number, unit: Unit | undefined): string {
  if (unit === "usd") return "$" + compact(v, 0);
  if (unit === "pct") return v + "%";
  return compact(v, 0);
}

export function fmtAgo(ms: number, now = Date.now()): string {
  if (!ms) return "";
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  return Math.floor(s / 86400) + "d";
}
