// Custom views: named dock arrangements the user saves next to the preset
// layouts. Kept on this computer (localStorage), with the last arrangement
// on screen, which comes back at the next launch.
import { useSyncExternalStore } from "react";
import type { SerializedDockview } from "dockview-react";
import { applyLayout, applySaved, onDockLayout, snapshotLayout, LAYOUTS, type LayoutName } from "./dock";
import { defaultDisplay, mainStore } from "../state/store";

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

/** Adds a view from a dashboard file (a free name is found if taken). */
export function importView(name: string, layout: SerializedDockview): string {
  const base = name.trim().slice(0, 20) || "Imported";
  let n = base;
  for (let i = 2; findView(n); i++) n = `${base} ${i}`;
  views = [...views, { name: n, layout }];
  changed();
  return n;
}

export function applyView(name: string): boolean {
  const v = findView(name);
  if (!v) return false;
  leaveCurrent();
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

// The arrangement on screen, restored at the next launch.
const LAST_KEY = "monitor.lastLayout.v1";
let lastTimer: number | undefined;
let restoring = false;
const stopLast = onDockLayout(() => {
  if (restoring) return;
  window.clearTimeout(lastTimer);
  lastTimer = window.setTimeout(() => {
    const layout = snapshotLayout();
    if (!layout) return;
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify({ current, layout }));
    } catch {
      /* storage blocked */
    }
  }, 500);
});

/** At launch: the last arrangement (and its view or preset), else Desk. */
export function restoreLastLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_KEY) ?? "null");
    if (saved?.layout) {
      restoring = true;
      const name: string | null = typeof saved.current === "string" ? saved.current : null;
      // A deleted view is no longer current.
      current = name && ((LAYOUTS as readonly string[]).includes(name) || findView(name)) ? name : null;
      const ok = applySaved(saved.layout);
      restoring = false;
      if (ok) {
        for (const f of listeners) f();
        return;
      }
    }
  } catch {
    restoring = false;
  }
  current = "desk";
  applyLayout("desk" as LayoutName);
  for (const f of listeners) f();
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
  stopLast();
  window.clearTimeout(lastTimer);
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

// ---------- Preset layouts remember their own state ----------
// Desk, Markets, Flows… each keep the arrangement and the group settings they
// were left with (what the globe shows, unlinked tabs…), so a change in one
// does not show up in another. Right-click a layout button to reset it.

const PRESET_KEY = "monitor.presetLayouts.v1";
const isPreset = (n: string | null): n is LayoutName => !!n && (LAYOUTS as readonly string[]).includes(n);
let presets: Record<string, SerializedDockview> = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(PRESET_KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
})();
function savePresets() {
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(presets));
  } catch {
    /* storage blocked */
  }
}

/** Saves the layout being left (preset or view) with its settings. */
function leaveCurrent() {
  const layout = snapshotLayout();
  if (!layout || !current) return;
  window.clearTimeout(saveTimer);
  if (isPreset(current)) {
    presets[current] = layout;
    savePresets();
  } else if (findView(current)) {
    const name = current;
    views = views.map((v) => (same(v.name, name) ? { name: v.name, layout } : v));
    changed();
  }
}

/** Switches to a preset layout as it was left, or fresh the first time. */
export function switchLayout(name: LayoutName) {
  if (current === name) return;
  leaveCurrent();
  markCurrent(name);
  const saved = presets[name];
  if (saved && applySaved(saved)) return;
  applyLayout(name);
  mainStore.setState(defaultDisplay());
}

/** Puts a preset layout back to how it comes. */
export function resetLayout(name: LayoutName) {
  delete presets[name];
  savePresets();
  if (current !== name) return;
  markCurrent(name);
  applyLayout(name);
  mainStore.setState(defaultDisplay());
}
