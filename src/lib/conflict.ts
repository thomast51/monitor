// Recent organised violence (UCDP candidate events), grouped for the globe.
import { invoke } from "@tauri-apps/api/core";

export interface ConflictEvent {
  id: string;
  date: string;
  country: string;
  lat: number;
  lng: number;
  /** 1 state-based, 2 non-state, 3 one-sided (against civilians). */
  kind: 1 | 2 | 3;
  deaths: number;
  conflict: string;
  place: string;
  headline: string;
}
export interface ConflictData {
  versions: string[];
  latest: string;
  events: ConflictEvent[];
}

export const CONFLICT_KINDS: { kind: 1 | 2 | 3; label: string; hint: string; color: string }[] = [
  { kind: 1, label: "State-based", hint: "Armed conflict where a government is one side", color: "#C8361E" },
  { kind: 2, label: "Non-state", hint: "Fighting between armed groups, no government involved", color: "#D98A1E" },
  { kind: 3, label: "Against civilians", hint: "One-sided violence: an armed group or government killing civilians", color: "#8A63C9" },
];
export const kindColor = (k: number) => CONFLICT_KINDS.find((c) => c.kind === k)?.color ?? "#888";

let memo: Promise<ConflictData> | null = null;
/** Fetched once per session (the app keeps it a day). */
export function conflictData(): Promise<ConflictData> {
  if (!memo) {
    memo = invoke<ConflictData>("conflict_events");
    memo.catch(() => (memo = null));
  }
  return memo;
}

/** Events within `days` of the newest one. */
export function recent(d: ConflictData, days: number): ConflictEvent[] {
  const end = new Date(d.latest + "T00:00:00Z").getTime();
  const from = new Date(end - days * 86400000).toISOString().slice(0, 10);
  return d.events.filter((e) => e.date > from);
}

export interface ConflictCell {
  lat: number;
  lng: number;
  events: number;
  deaths: number;
  kind: 1 | 2 | 3;
  tip: string;
}

/** Events grouped in half-degree cells: one disc per place. */
export function cells(events: ConflictEvent[]): ConflictCell[] {
  const by = new Map<string, ConflictEvent[]>();
  for (const e of events) {
    const k = `${Math.round(e.lat * 2) / 2},${Math.round(e.lng * 2) / 2}`;
    (by.get(k) ?? by.set(k, []).get(k)!).push(e);
  }
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return [...by.values()].map((list) => {
    const deaths = list.reduce((a, e) => a + e.deaths, 0);
    const byKind = [1, 2, 3].map((k) => list.filter((e) => e.kind === k).reduce((a, e) => a + e.deaths + 0.1, 0));
    const kind = (byKind.indexOf(Math.max(...byKind)) + 1) as 1 | 2 | 3;
    const lat = list.reduce((a, e) => a + e.lat, 0) / list.length;
    const lng = list.reduce((a, e) => a + e.lng, 0) / list.length;
    const latest = [...list].sort((a, b) => b.date.localeCompare(a.date))[0];
    const worst = [...list].sort((a, b) => b.deaths - a.deaths)[0];
    return {
      lat,
      lng,
      events: list.length,
      deaths,
      kind,
      tip:
        `<div class="tip-metric">${esc(latest.country)} · ${list.length} event${list.length > 1 ? "s" : ""}</div>` +
        `<div class="tip-name">${esc(latest.place)}</div>` +
        `<div class="tip-value">${deaths.toLocaleString("en-US")}<span> deaths · ${esc(worst.conflict)}</span></div>` +
        `<div class="tip-routes">${latest.date}: ${esc(latest.headline)}</div>`,
    };
  });
}
