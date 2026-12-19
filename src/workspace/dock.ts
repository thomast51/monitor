// Imperative control of the dock layout, used by the command bar and pop-outs.
//
// Panels are instances: the first of a kind has the kind as its id ("globe"),
// more get "globe~2", "globe~3"… Each carries its link group in its params
// ({ link: "a" | "b" | "c" | "d" | "p:<id>" }), saved with the layout.
import { hasScope, isLink, mainStore, onScopeCreated, pickShared, scopeStore, setTargetStore, type SharedState } from "../state/store";
import type { DockviewApi, IDockviewPanel, SerializedDockview } from "dockview-react";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";
import { PANELS, isPanelKind, type PanelKind } from "./panels";

interface PoppedOut { label: string; kind: PanelKind; link: string }

// Kept across dev hot reloads: a reloaded copy of this module must still
// drive the dock the workspace attached (otherwise layout buttons go dead).
const hot = import.meta.hot?.data as { dock?: DockviewApi | null; poppedOut?: Map<string, PoppedOut>; spots?: unknown } | undefined;
let dock: DockviewApi | null = hot?.dock ?? null;
const POPIN_EVT = "monitor://popin";
/** Panels currently living in their own window, by panel id. */
const poppedOut: Map<string, PoppedOut> = hot?.poppedOut ?? new Map();
if (hot) hot.poppedOut = poppedOut;

export const LAYOUTS = ["desk", "markets", "flows", "wire", "analysis"] as const;
export type LayoutName = (typeof LAYOUTS)[number];

/** "globe~2" → "globe". */
export function kindOf(id: string | null | undefined): PanelKind | null {
  const k = id?.split("~")[0] ?? null;
  return isPanelKind(k) ? k : null;
}
/** A panel's link group (scope id). */
export const linkOf = (p: IDockviewPanel | null | undefined): string => (p?.params as { link?: string } | undefined)?.link ?? "a";

function newId(kind: PanelKind): string {
  const used = (id: string) => !!dock?.getPanel(id) || poppedOut.has(id);
  if (!used(kind)) return kind;
  let n = 2;
  while (used(`${kind}~${n}`)) n++;
  return `${kind}~${n}`;
}
const titleOf = (id: string, kind: PanelKind) => {
  const n = id.split("~")[1];
  return n ? `${PANELS[kind].title} ${n}` : PANELS[kind].title;
};

/** Set while a command runs in a new scope (NEW …). */
let forcedScope: string | null = null;
/** The group the active panel belongs to (commands act on it). */
export const activeScope = () => forcedScope ?? linkOf(dock?.activePanel);

/**
 * Runs `fn` (a command) in a new, unlinked scope started from the active
 * panel's: the panels it opens are new tabs that follow that scope.
 */
export function inNewScope(fn: () => void) {
  const from = activeScope();
  const scope = `p:new-${Date.now().toString(36)}`;
  scopeStore(scope).setState(pickShared(scopeStore(from).getState()));
  forcedScope = scope;
  try {
    fn();
  } finally {
    forcedScope = null;
  }
  activeChanged();
}
setTargetStore(() => scopeStore(activeScope()));

/** Where each panel last sat, so a closed panel can come back to its spot. */
type Spot = { rect: DOMRect; alone: boolean; link: string };
const spots: Map<string, Spot> = (hot?.spots as Map<string, Spot> | undefined) ?? new Map();
if (hot) hot.spots = spots;
function recordSpots() {
  if (!dock) return;
  for (const p of dock.panels) {
    const r = p.group.element.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) spots.set(p.id, { rect: r, alone: p.group.panels.length === 1, link: linkOf(p) });
  }
}

/** Re-adds a closed panel as its own column or row where it used to be,
 *  sized as before. Returns false when there is no such spot. */
function restoreSpot(id: string, kind: PanelKind): boolean {
  const spot = spots.get(id);
  if (!dock || !spot?.alone) return false;
  const old = spot.rect;
  // The group that grew into the freed space overlaps it the most.
  let best: { g: (typeof dock.groups)[number]; area: number } | null = null;
  for (const g of dock.groups) {
    const r = g.element.getBoundingClientRect();
    const w = Math.min(r.right, old.right) - Math.max(r.left, old.left);
    const h = Math.min(r.bottom, old.bottom) - Math.max(r.top, old.top);
    const area = w > 0 && h > 0 ? w * h : 0;
    if (area > (best?.area ?? 0)) best = { g, area };
  }
  if (!best || best.area < old.width * old.height * 0.5) return false;
  const r = best.g.element.getBoundingClientRect();
  const tol = 8;
  const direction =
    old.left > r.left + tol ? "right" : old.right < r.right - tol ? "left" : old.top > r.top + tol ? "below" : old.bottom < r.bottom - tol ? "above" : null;
  if (!direction) return false;
  const panel = dock.addPanel({
    id,
    component: kind,
    title: titleOf(id, kind),
    params: { link: spot.link },
    position: { referenceGroup: best.g, direction },
  });
  panel.group.api.setSize(direction === "left" || direction === "right" ? { width: Math.round(old.width) } : { height: Math.round(old.height) });
  return true;
}

/** Called after every layout change (custom views save themselves). */
const layoutListeners = new Set<() => void>();
export function onDockLayout(f: () => void) {
  layoutListeners.add(f);
  return () => layoutListeners.delete(f);
}
const changed = () => {
  for (const f of layoutListeners) f();
};

const removedListeners = new Set<(id: string) => void>();
/** A panel left the dock (closed, or cleared by a layout switch). */
export function onPanelRemoved(f: (id: string) => void) {
  removedListeners.add(f);
  return () => removedListeners.delete(f);
}

/** Makes a panel the active one (a click inside it: commands then act on
 *  its link group). */
export function activatePanel(id: string) {
  const p = dock?.getPanel(id);
  if (p && dock?.activePanel !== p) p.api.setActive();
}

const activeListeners = new Set<(scope: string) => void>();
/** Follows the active panel's link group. */
export function onActiveScope(f: (scope: string) => void) {
  activeListeners.add(f);
  return () => {
    activeListeners.delete(f);
  };
}
const activeChanged = () => {
  const s = activeScope();
  activeListeners.forEach((f) => f(s));
};

export function attachDock(api: DockviewApi) {
  dock = api;
  api.onDidActivePanelChange(activeChanged);
  api.onDidRemovePanel((p) => {
    // Re-added straight away by layout switches: wait a moment.
    setTimeout(() => {
      if (!dock?.getPanel(p.id) && !poppedOut.has(p.id)) removedListeners.forEach((f) => f(p.id));
    }, 0);
  });
  api.onDidLayoutChange(() => {
    recordSpots();
    changed();
  });
  if (hot) hot.dock = api;
  if (import.meta.env.DEV) Object.assign(window, { __dock: api, __applyLayout: applyLayout });
}

/** Panels of a kind, docked or popped out: [id, link]. */
function instances(kind: PanelKind): { id: string; link: string; panel?: IDockviewPanel }[] {
  const out: { id: string; link: string; panel?: IDockviewPanel }[] = [];
  for (const p of dock?.panels ?? []) if (kindOf(p.id) === kind) out.push({ id: p.id, link: linkOf(p), panel: p });
  for (const [id, po] of poppedOut) if (po.kind === kind) out.push({ id, link: po.link });
  return out;
}

/** Is there a panel of this kind in this link group? */
export const hasInstance = (kind: PanelKind, link: string) => instances(kind).some((i) => i.link === link);

function focus(inst: { id: string; panel?: IDockviewPanel }) {
  const po = poppedOut.get(inst.id);
  if (po) void WebviewWindow.getByLabel(po.label).then((w) => w?.setFocus());
  else inst.panel?.api.setActive();
}

/**
 * Shows a panel of this kind in `scope` (default: the active panel's link
 * group), so it shows what that group shows; a new one joins the group when
 * it has none. With `loose`, any existing panel of the kind will do.
 */
export function openPanel(kind: PanelKind, opts: { scope?: string; loose?: boolean } = {}) {
  if (!dock) return;
  const scope = opts.scope ?? activeScope();
  const all = instances(kind);
  const found = all.find((i) => i.link === scope) ?? (opts.loose ? all[0] : undefined);
  if (found) return focus(found);
  addInstance(kind, { scope });
}

/** A new panel of this kind (a second globe, say), in `group` or next to a
 *  related panel, linked to `scope`. */
export function addInstance(kind: PanelKind, opts: { scope?: string; group?: IDockviewPanel["group"] } = {}) {
  if (!dock) return null;
  const scope = opts.scope ?? activeScope();
  const id = newId(kind);
  if (!opts.group && restoreSpot(id, kind)) return dock.getPanel(id) ?? null;
  // Open as a tab next to a related panel when one is docked here.
  const ref = opts.group
    ? undefined
    : [kind, ...(NEIGHBOURS[kind] ?? [])].flatMap((k) => dock!.panels.filter((p) => kindOf(p.id) === k)).sort((a, b) => Number(linkOf(b) === scope) - Number(linkOf(a) === scope))[0] ??
      dock.activePanel;
  return dock.addPanel({
    id,
    component: kind,
    title: titleOf(id, kind),
    params: { link: scope },
    position: opts.group ? { referenceGroup: opts.group, direction: "within" } : ref ? { referencePanel: ref, direction: "within" } : undefined,
  });
}

/** Opens (or moves) a panel of `scope` into the dock group under a screen
 *  point, as a tab there; elsewhere falls back to openPanel. */
export function openPanelAt(kind: PanelKind, x: number, y: number, scope: string = activeScope()) {
  if (!dock) return;
  const target = document.elementFromPoint(x, y);
  const group = target && dock.groups.find((g) => g.element.contains(target));
  if (!group) return openPanel(kind, { scope });
  const existing = instances(kind).find((i) => i.link === scope);
  if (existing && !existing.panel) return focus(existing);
  if (existing?.panel) {
    if (existing.panel.group !== group) existing.panel.api.moveTo({ group });
    existing.panel.api.setActive();
    return;
  }
  addInstance(kind, { scope, group });
}

/**
 * Adds a new, unlinked panel of this kind in the tab group under a screen
 * point: it starts from `from`'s state plus `patch` (a second Country tab
 * showing another country, say). Returns false when there is no tab group
 * there, or no panel of this kind yet (then the usual opening applies).
 */
export function addUnlinkedAt(kind: PanelKind, x: number, y: number, from: string, patch: Partial<SharedState>): boolean {
  if (!dock || !instances(kind).length) return false;
  const target = document.elementFromPoint(x, y);
  const group = target && dock.groups.find((g) => g.element.contains(target));
  if (!group) return false;
  const scope = `p:${kind}-${Date.now().toString(36)}`;
  scopeStore(scope).setState({ ...pickShared(scopeStore(from).getState()), ...patch });
  addInstance(kind, { scope, group })?.api.setActive();
  changed();
  return true;
}

/** Renames a tab (empty: back to its default name). Saved with the layout. */
export function renamePanel(id: string, title: string) {
  const p = dock?.getPanel(id);
  const kind = kindOf(id);
  if (!p || !kind) return;
  p.api.setTitle(title.trim().slice(0, 40) || titleOf(id, kind));
  changed();
}

/** A copy of a tab beside it: in the same colour, or unlinked (starting from
 *  what it shows). Panel settings (camera sync…) come along. */
export function duplicatePanel(id: string, unlinked: boolean) {
  const p = dock?.getPanel(id);
  const kind = kindOf(id);
  if (!p || !kind) return;
  const from = linkOf(p);
  let scope = from;
  if (unlinked) {
    scope = `p:${kind}-${Date.now().toString(36)}`;
    scopeStore(scope).setState(pickShared(scopeStore(from).getState()));
  }
  const copy = addInstance(kind, { scope, group: p.group });
  if (copy) {
    const { link: _l, ...rest } = (p.params ?? {}) as Record<string, unknown>;
    if (Object.keys(rest).length) copy.api.updateParameters({ ...rest, link: scope });
    copy.api.setActive();
  }
}

/** Sets one of a tab's own settings (kept in its params, saved with the layout). */
export function setPanelParam(id: string, key: string, value: unknown) {
  const p = dock?.getPanel(id);
  if (!p) return;
  p.api.updateParameters({ ...((p.params ?? {}) as object), [key]: value });
  changed();
}

/** The panel a right-click landed on: its tab, its group's tab bar (the
 *  active tab there) or its content. */
export function panelAt(el: HTMLElement): string | null {
  const tab = el.closest(".dv-tab")?.querySelector<HTMLElement>(".atlas-tab[data-panel]");
  if (tab?.dataset.panel) return tab.dataset.panel;
  const shell = el.closest<HTMLElement>(".panel-shell[data-panel]");
  if (shell?.dataset.panel) return shell.dataset.panel;
  const group = dock?.groups.find((g) => g.element.contains(el));
  return group?.activePanel?.id ?? null;
}

/** A panel's params (link group, camera sync…). */
export const panelParams = (id: string): Record<string, unknown> => ({ ...((dock?.getPanel(id)?.params ?? {}) as Record<string, unknown>) });

/** A panel's tab title. */
export const panelTitle = (id: string) => dock?.getPanel(id)?.title ?? id;

/**
 * Moves a panel to another link group. "unlinked" gives it a private scope,
 * starting from what it showed, so nothing jumps.
 */
export function setPanelLink(panelId: string, link: string | "unlinked") {
  const p = dock?.getPanel(panelId);
  if (!p) return;
  const from = linkOf(p);
  let to = link;
  // A new private scope, or a colour not used yet, starts from what the
  // panel showed, so nothing jumps.
  if (link === "unlinked") to = `p:${panelId}-${Date.now().toString(36)}`;
  if (!hasScope(to) || (isLink(to) && !usedScopes().includes(to))) scopeStore(to).setState(pickShared(scopeStore(from).getState()));
  if (to === from) return;
  p.api.updateParameters({ ...((p.params ?? {}) as object), link: to });
  changed();
  activeChanged();
}
export const isPrivate = (link: string) => !isLink(link);

const NEIGHBOURS: Partial<Record<PanelKind, PanelKind[]>> = {
  chart: ["compare", "ranking", "country"],
  quote: ["country", "news"],
  watchlist: ["news", "ranking", "country"],
  compare: ["chart", "ranking"],
  ranking: ["compare", "chart"],
  country: ["quote", "news"],
  news: ["quote", "watchlist", "country"],
  globe: ["chart"],
  flows: ["compare", "ranking", "news", "country"],
  workbench: ["compare", "ranking", "chart", "country"],
  yields: ["globe", "chart", "compare"],
  calendar: ["news", "quote", "country"],
  sectors: ["chart", "globe", "watchlist"],
  correlation: ["chart", "globe", "watchlist"],
  regions: ["country", "globe", "compare"],
  versus: ["compare", "country", "ranking"],
};

export function applyLayout(name: LayoutName) {
  if (!dock) return;
  const d = dock;
  d.clear();
  const ok = (k: PanelKind) => !poppedOut.has(k);
  const add = (kind: PanelKind, ref?: PanelKind, direction?: "right" | "left" | "below" | "within") => {
    if (!ok(kind)) return;
    d.addPanel({
      id: kind,
      component: kind,
      title: PANELS[kind].title,
      params: { link: "a" },
      position: ref && ok(ref) ? { referencePanel: ref, direction: direction ?? "within" } : undefined,
    });
  };
  // Sizes are applied once every panel is placed, as fractions of the window.
  const size = (kind: PanelKind, s: { w?: number; h?: number }) => {
    const g = d.getPanel(kind)?.group;
    if (!g) return;
    g.api.setSize({
      width: s.w ? Math.round(window.innerWidth * s.w) : undefined,
      height: s.h ? Math.round(window.innerHeight * s.h) : undefined,
    });
  };

  if (name === "desk") {
    add("globe");
    add("news", "globe", "right");
    add("country", "news", "left");
    add("compare", "globe", "below");
    add("ranking", "compare", "within");
    d.getPanel("compare")?.api.setActive();
    // A resize takes its space from the views after it: size left to right
    // and let the last column (news) keep the rest.
    size("globe", { w: 0.49 });
    size("country", { w: 0.24 });
    size("compare", { h: 0.3 });
  } else if (name === "markets") {
    add("watchlist");
    add("chart", "watchlist", "right");
    add("quote", "chart", "right");
    add("news", "quote", "within");
    add("calendar", "quote", "within");
    add("globe", "chart", "below");
    add("yields", "globe", "within");
    add("sectors", "chart", "within");
    add("correlation", "chart", "within");
    d.getPanel("chart")?.api.setActive();
    d.getPanel("quote")?.api.setActive();
    d.getPanel("globe")?.api.setActive();
    size("watchlist", { w: 0.2 });
    size("chart", { w: 0.52, h: 0.64 });
  } else if (name === "flows") {
    add("globe");
    add("flows", "globe", "right");
    add("news", "flows", "below");
    size("globe", { w: 0.6 });
    size("flows", { h: 0.62 });
    // Something to look at straight away.
    const { layers, setLayer } = scopeStore("a").getState();
    if (!layers.oil && !layers.lng && !layers.trade) setLayer("trade", true);
    if (!layers.choke) setLayer("choke", true);
  } else if (name === "wire") {
    add("news");
    add("globe", "news", "right");
    add("country", "globe", "below");
    size("news", { w: 0.38 });
    size("country", { h: 0.42 });
  } else {
    add("workbench");
    add("compare", "workbench", "within");
    add("ranking", "workbench", "right");
    add("globe", "workbench", "below");
    add("country", "globe", "right");
    add("regions", "country", "within");
    d.getPanel("country")?.api.setActive();
    d.getPanel("workbench")?.api.setActive();
    size("workbench", { w: 0.66, h: 0.6 });
    size("globe", { w: 0.4 });
  }
}

/** Saved with a layout: what each group other than Red shows (Red is the
 *  main session, remembered on its own). */
type Scoped = SerializedDockview & { scopes?: Record<string, Partial<SharedState>> };
const TRANSIENT: (keyof SharedState)[] = ["flyTarget", "theme", "watchlist"];

/** The current arrangement, for a custom view. */
export function snapshotLayout(): SerializedDockview | null {
  if (!dock) return null;
  const out: Scoped = dock.toJSON();
  const scopes: Record<string, Partial<SharedState>> = {};
  // Every group, Red included: each layout keeps its own settings.
  for (const id of usedScopes()) {
    const st = pickShared(scopeStore(id).getState()) as Partial<SharedState>;
    for (const k of TRANSIENT) delete st[k];
    scopes[id] = st;
  }
  if (Object.keys(scopes).length) out.scopes = scopes;
  return out;
}

// A group's settings changing counts as a layout change: views and the last
// layout save them.
let scopeTimer: number | undefined;
const scopeChanged = () => {
  window.clearTimeout(scopeTimer);
  scopeTimer = window.setTimeout(changed, 400);
};
onScopeCreated((id, st) => {
  if (id !== "a") st.subscribe(scopeChanged);
});
mainStore.subscribe(scopeChanged);

/** Restores a saved arrangement. Panels living in their own window stay
 *  there. Returns false (layout untouched) if it cannot be read. */
export function applySaved(saved: SerializedDockview): boolean {
  if (!dock) return false;
  const before = dock.toJSON();
  const { scopes, ...layout } = saved as Scoped;
  for (const [id, st] of Object.entries(scopes ?? {})) {
    if (!st || typeof st !== "object") continue;
    const clean = { ...(st as Partial<SharedState>) };
    for (const k of TRANSIENT) delete clean[k];
    scopeStore(id).setState(clean);
  }
  try {
    dock.fromJSON(layout as SerializedDockview);
  } catch (e) {
    console.error("custom view", e);
    try {
      dock.fromJSON(before);
    } catch {
      applyLayout("desk");
    }
    return false;
  }
  for (const id of poppedOut.keys()) {
    const p = dock.getPanel(id);
    if (p) dock.removePanel(p);
  }
  return true;
}

/** Link groups used by the docked and popped-out panels. */
export function usedScopes(): string[] {
  const s = new Set<string>((dock?.panels ?? []).map(linkOf));
  for (const po of poppedOut.values()) s.add(po.link);
  return [...s];
}

/** Moves a panel into its own OS window (another monitor, for instance). */
export async function popOut(id: string) {
  const kind = kindOf(id);
  if (!dock || !isTauri() || !kind) return;
  const panel = dock.getPanel(id);
  const link = linkOf(panel);
  const label = `popout-${id.replace("~", "-")}-${Date.now()}`;
  const q = new URLSearchParams({ popout: kind, id, link });
  const win = new WebviewWindow(label, {
    url: `/?${q}`,
    title: `${titleOf(id, kind)} — Monitor`,
    width: 1000,
    height: 720,
    backgroundColor: "#F2ECE1",
    // Leaves drag and drop to the page, so dock tabs can be dragged.
    dragDropEnabled: false,
  });
  await new Promise<void>((resolve, reject) => {
    void win.once("tauri://created", () => resolve());
    void win.once("tauri://error", (e) => reject(e.payload));
  });
  poppedOut.set(id, { label, kind, link });
  if (panel) dock.removePanel(panel);
}

export function popOutActive() {
  const id = dock?.activePanel?.id;
  if (id) void popOut(id);
}

/** Main window: re-dock a panel when its pop-out window is closed. */
export async function listenForPopIn() {
  if (!isTauri()) return;
  await listen<{ id: string; kind: string; link: string }>(POPIN_EVT, (e) => {
    const { id, kind, link } = e.payload;
    if (!isPanelKind(kind) || !dock) return;
    poppedOut.delete(id);
    if (dock.getPanel(id)) return;
    if (restoreSpot(id, kind)) return;
    const ref = dock.activePanel;
    dock.addPanel({ id, component: kind, title: titleOf(id, kind), params: { link }, position: ref ? { referencePanel: ref, direction: "within" } : undefined });
  });
}

/** Pop-out window: tell the main window when we close. */
export async function announcePopInOnClose(id: string, kind: PanelKind, link: string) {
  if (!isTauri()) return;
  const w = getCurrentWindow();
  await w.onCloseRequested(async () => {
    await emit(POPIN_EVT, { id, kind, link });
  });
}
