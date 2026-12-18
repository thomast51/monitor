// Imperative control of the dock layout, used by the command bar and pop-outs.
import { useStore } from "../state/store";
import type { DockviewApi } from "dockview-react";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";
import { PANELS, isPanelKind, type PanelKind } from "./panels";

// Kept across dev hot reloads: a reloaded copy of this module must still
// drive the dock the workspace attached (otherwise layout buttons go dead).
const hot = import.meta.hot?.data as { dock?: DockviewApi | null; poppedOut?: Map<PanelKind, string> } | undefined;
let dock: DockviewApi | null = hot?.dock ?? null;
const POPIN_EVT = "monitor://popin";
/** Panels currently living in their own window. */
const poppedOut: Map<PanelKind, string> = hot?.poppedOut ?? new Map();
if (hot) hot.poppedOut = poppedOut;

export const LAYOUTS = ["desk", "markets", "flows", "wire", "analysis"] as const;
export type LayoutName = (typeof LAYOUTS)[number];

export function attachDock(api: DockviewApi) {
  dock = api;
  if (hot) hot.dock = api;
  if (import.meta.env.DEV) Object.assign(window, { __dock: api, __applyLayout: applyLayout });
}

export function openPanel(kind: PanelKind) {
  if (!dock) return;
  const label = poppedOut.get(kind);
  if (label) {
    void WebviewWindow.getByLabel(label).then((w) => w?.setFocus());
    return;
  }
  const existing = dock.getPanel(kind);
  if (existing) {
    existing.api.setActive();
    return;
  }
  // Open as a tab next to a related panel when one is docked here.
  const ref = (NEIGHBOURS[kind] ?? []).map((k) => dock!.getPanel(k)).find(Boolean) ?? dock.activePanel;
  dock.addPanel({
    id: kind,
    component: kind,
    title: PANELS[kind].title,
    position: ref ? { referencePanel: ref, direction: "within" } : undefined,
  });
}

/** Opens (or moves) a panel into the dock group under a screen point,
 *  as a tab there; elsewhere falls back to openPanel. */
export function openPanelAt(kind: PanelKind, x: number, y: number) {
  if (!dock || poppedOut.has(kind)) return openPanel(kind);
  const target = document.elementFromPoint(x, y);
  const group = target && dock.groups.find((g) => g.element.contains(target));
  if (!group) return openPanel(kind);
  const existing = dock.getPanel(kind);
  if (existing) {
    if (existing.group !== group) existing.api.moveTo({ group });
    existing.api.setActive();
    return;
  }
  dock.addPanel({ id: kind, component: kind, title: PANELS[kind].title, position: { referenceGroup: group, direction: "within" } });
}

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
    const { layers, setLayer } = useStore.getState();
    if (!layers.oil && !layers.lng && !layers.trade) setLayer("oil", true);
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

/** Moves a panel into its own OS window (another monitor, for instance). */
export async function popOut(kind: PanelKind) {
  if (!dock || !isTauri()) return;
  const panel = dock.getPanel(kind);
  const label = `popout-${kind}-${Date.now()}`;
  const win = new WebviewWindow(label, {
    url: `/?popout=${kind}`,
    title: `${PANELS[kind].title} — Monitor`,
    width: 1000,
    height: 720,
    backgroundColor: "#F2ECE1",
  });
  await new Promise<void>((resolve, reject) => {
    void win.once("tauri://created", () => resolve());
    void win.once("tauri://error", (e) => reject(e.payload));
  });
  poppedOut.set(kind, label);
  if (panel) dock.removePanel(panel);
}

export function popOutActive() {
  const id = dock?.activePanel?.id ?? null;
  if (isPanelKind(id)) void popOut(id);
}

/** Main window: re-dock a panel when its pop-out window is closed. */
export async function listenForPopIn() {
  if (!isTauri()) return;
  await listen<{ kind: string }>(POPIN_EVT, (e) => {
    const kind = e.payload.kind;
    if (!isPanelKind(kind)) return;
    poppedOut.delete(kind);
    openPanel(kind);
  });
}

/** Pop-out window: tell the main window when we close. */
export async function announcePopInOnClose(kind: PanelKind) {
  if (!isTauri()) return;
  const w = getCurrentWindow();
  await w.onCloseRequested(async () => {
    await emit(POPIN_EVT, { kind });
  });
}
