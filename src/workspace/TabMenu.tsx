// Right-click on a tab: rename, duplicate, colour, camera sync (globes),
// pop out, print or save as PDF, export or import a dashboard, close.
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { LINKS } from "../state/store";
import { LINK_NAMES } from "./LinkChip";
import { duplicatePanel, isPrivate, kindOf, panelTitle, popOut, renamePanel, setPanelLink, setPanelParam, snapshotLayout } from "./dock";
import { applyView, importView } from "./views";
import { printTab } from "../lib/printTab";
import { SAVED } from "../components/Snapshot";
import type { SerializedDockview } from "dockview-react";

const toast = (detail: object) => void window.dispatchEvent(new CustomEvent(SAVED, { detail }));
const WHERE = "Downloads\\Monitor";

/** The dashboard file: a saved view (layout + colour groups) to carry over. */
interface DashboardFile { app: "monitor"; kind: "dashboard"; version: 1; name: string; layout: SerializedDockview }

async function exportDashboard(name: string) {
  const layout = snapshotLayout();
  if (!layout) return;
  const file: DashboardFile = { app: "monitor", kind: "dashboard", version: 1, name, layout };
  try {
    const path = await invoke<string>("save_dashboard", { name, content: JSON.stringify(file, null, 1) });
    toast({ path, where: WHERE });
  } catch (e) {
    toast({ where: WHERE, error: String(e) });
  }
}

async function importDashboard(f: File) {
  try {
    const d = JSON.parse(await f.text()) as Partial<DashboardFile>;
    if (d.app !== "monitor" || d.kind !== "dashboard" || !d.layout || typeof d.layout !== "object") throw new Error("not a Monitor dashboard file");
    const name = importView(d.name || f.name.replace(/\.monitor\.json$|\.json$/i, ""), d.layout);
    if (!applyView(name)) throw new Error("its layout could not be opened");
    toast({ where: `views, as "${name}"`, path: `Imported "${name}"` });
  } catch (e) {
    toast({ where: "views", error: `Could not import ${f.name}: ${e instanceof Error ? e.message : e}` });
  }
}

export function TabMenu({ panelId, link, params, at, onClose }: { panelId: string; link: string; params: Record<string, unknown>; at: { x: number; y: number }; onClose: () => void }) {
  const kind = kindOf(panelId);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(panelTitle(panelId));
  const [exporting, setExporting] = useState(false);
  const [dashName, setDashName] = useState("My dashboard");
  const fileRef = useRef<HTMLInputElement>(null);
  const priv = isPrivate(link);
  const go = (f: () => void) => () => {
    f();
    onClose();
  };
  const left = Math.min(at.x, window.innerWidth - 250);
  const top = Math.min(at.y, window.innerHeight - 420);

  return createPortal(
    <div className="link-menu-scrim" onPointerDown={onClose} onContextMenu={(e) => (e.preventDefault(), onClose())}>
      <div className="link-menu tab-menu" style={{ left, top }} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        {renaming ? (
          <form
            className="tab-menu-field"
            onSubmit={(e) => {
              e.preventDefault();
              renamePanel(panelId, name);
              onClose();
            }}
          >
            <input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={(e) => e.key === "Escape" && onClose()} />
            <button type="submit">OK</button>
          </form>
        ) : (
          <button onClick={() => setRenaming(true)}>Rename…</button>
        )}
        <button onClick={go(() => duplicatePanel(panelId, false))}>Duplicate</button>
        <button onClick={go(() => duplicatePanel(panelId, true))}>Duplicate, unlinked</button>

        <div className="tab-menu-sep" />
        <div className="kicker">Link group</div>
        <div className="tab-menu-chips">
          {LINKS.map((l) => (
            <button key={l} title={LINK_NAMES[l]} className={l === link ? "on" : ""} onClick={go(() => setPanelLink(panelId, l))}>
              <i className={`link-chip link-${l}`} />
            </button>
          ))}
          <button title="Unlinked" className={priv ? "on" : ""} onClick={go(() => setPanelLink(panelId, "unlinked"))}>
            <i className="link-chip link-none" />
          </button>
        </div>

        {kind === "globe" && (
          <>
            <div className="tab-menu-sep" />
            <button onClick={go(() => setPanelParam(panelId, "camSync", params.camSync !== true))}>
              <span className="tab-menu-check">{params.camSync === true ? "✓" : ""}</span>Sync camera with other globes
            </button>
          </>
        )}

        <div className="tab-menu-sep" />
        {isTauri() && <button onClick={go(() => void popOut(panelId))}>Pop out into a window</button>}
        <button
          onClick={go(() => void printTab(panelId, panelTitle(panelId)))}
        >
          Print or save as PDF…
        </button>

        <div className="tab-menu-sep" />
        {exporting ? (
          <form
            className="tab-menu-field"
            onSubmit={(e) => {
              e.preventDefault();
              void exportDashboard(dashName.trim() || "dashboard");
              onClose();
            }}
          >
            <input autoFocus value={dashName} maxLength={40} onChange={(e) => setDashName(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={(e) => e.key === "Escape" && onClose()} />
            <button type="submit">Save</button>
          </form>
        ) : (
          <button onClick={() => setExporting(true)} title="Saves every tab and its colour group as a file in Downloads\Monitor">
            Export dashboard…
          </button>
        )}
        <button onClick={() => fileRef.current?.click()} title="Opens a .monitor.json file as a new saved view">
          Import dashboard…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importDashboard(f);
            onClose();
          }}
        />
      </div>
    </div>,
    document.body,
  );
}
