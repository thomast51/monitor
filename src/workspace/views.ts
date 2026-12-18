// Custom views: named dock arrangements the user saves next to the preset
// layouts. Kept on this computer (localStorage) — the only thing the app
// remembers between launches.
import { useSyncExternalStore } from "react";
import type { SerializedDockview } from "dockview-react";
import { applySaved, onDockLayout, snapshotLayout } from "./dock";

export interface View {
  name: string;
  layout: SerializedDockview;
}

const KEY = "monitor.views.v1";
let views: View[] = load();
/** The view (preset or custom) last applied, for highlighting its button. */
let current: string | null = "desk";
const listeners = new Set<() => void>();

function load(): View[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.name === "string" && x.layout) : [];
  } catch {
    return [];
  }
}
function changed() {
  try {
    localStorage.setItem(KEY, JSON.stringify(views));
  } catch {
    /* storage full or blocked: the views still work for this session */
  }
  for (const f of listeners) f();
}
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const listViews = () => views;
export const findView = (name: string) => views.find((v) => same(v.name, name));

/** Saves the current arrangement; an existing view of that name is replaced. */
export function saveView(name: string) {
  const n = name.trim().slice(0, 24);
  const layout = snapshotLayout();
  if (!n || !layout) return;
  const i = views.findIndex((v) => same(v.name, n));
  if (i >= 0) views = views.map((v, j) => (j === i ? { name: v.name, layout } : v));
  else views = [...views, { name: n, layout }];
  current = i >= 0 ? views[i].name : n;
  changed();
}

export function applyView(name: string): boolean {
  const v = findView(name);
  if (!v) return false;
  // Set first: layout events fired while applying belong to this view.
  const prev = current;
  current = v.name;
  if (!applySaved(v.layout)) {
    current = prev;
    return false;
  }
  for (const f of listeners) f();
  return true;
}

// While one of the user's views is current, every change to the dock
// (panels opened, moved, closed, resized) is saved into it.
let saveTimer: number | undefined;
const stopAutosave = onDockLayout(() => {
  if (!current || !findView(current)) return;
  window.clearTimeout(saveTimer);
  const name = current;
  saveTimer = window.setTimeout(() => {
    if (current !== name) return;
    const layout = snapshotLayout();
    if (!layout) return;
    views = views.map((v) => (same(v.name, name) ? { name: v.name, layout } : v));
    changed();
  }, 300);
});
// A hot-reloaded copy of this module takes over; the old one stops saving.
import.meta.hot?.dispose(() => {
  stopAutosave();
  window.clearTimeout(saveTimer);
});

export function deleteView(name: string) {
  views = views.filter((v) => !same(v.name, name));
  if (current && same(current, name)) current = null;
  changed();
}

/** Called just before a preset layout is applied (so its changes are not
 *  saved into the view being left). */
export function markCurrent(name: string | null) {
  window.clearTimeout(saveTimer);
  current = name;
  for (const f of listeners) f();
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
let snap: { views: View[]; current: string | null } = { views, current };
const getSnap = () => (snap.views === views && snap.current === current ? snap : (snap = { views, current }));
export const useViews = () => useSyncExternalStore(subscribe, getSnap);
