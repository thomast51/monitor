import { useMemo } from "react";
import { useStore } from "../state/store";
import { PanelBoundary } from "../components/PanelBoundary";
import {
  DockviewReact,
  type DockviewTheme,
  type IDockviewHeaderActionsProps,
  type IDockviewPanelProps,
} from "dockview-react";
import { isTauri } from "@tauri-apps/api/core";
import { PANELS, isPanelKind, type PanelKind } from "./panels";
import { attachDock, popOut } from "./dock";
import { restoreLastLayout } from "./views";
import { exportCsv, useHasCsv } from "../lib/csvExport";

const atlasTheme: DockviewTheme = {
  name: "atlas",
  className: "dockview-theme-atlas",
  colorScheme: "light" as "light" | "dark",
  gap: 0,
};

function HeaderActions({ activePanel }: IDockviewHeaderActionsProps) {
  const id = activePanel?.id ?? null;
  const csv = useHasCsv(isPanelKind(id) ? id : null);
  if (!isTauri() || !isPanelKind(id)) return null;
  return (
    <div className="dv-actions">
      {csv && (
        <button className="dv-csv" title="Export this panel's data as CSV (Downloads\\Monitor)" onClick={() => void exportCsv(id)}>
          CSV
        </button>
      )}
      <button title="Pop out into its own window" onClick={() => void popOut(id)}>
        ⇱
      </button>
    </div>
  );
}

function Themed({ C }: { C: React.FunctionComponent }) {
  const theme = useStore((s) => s.theme);
  return <C key={theme} />;
}

export function Workspace() {
  const theme = useStore((s) => s.theme);
  const components = useMemo(() => {
    const out: Record<string, React.FunctionComponent<IDockviewPanelProps>> = {};
    for (const [kind, def] of Object.entries(PANELS) as [PanelKind, (typeof PANELS)[PanelKind]][]) {
      const C = def.component;
      // Keyed by theme: panels re-mount (and re-read the palette) on a
      // theme switch, while the dock layout itself stays put.
      out[kind] = () => (
        <PanelBoundary name={kind}>
          <Themed C={C} />
        </PanelBoundary>
      );
    }
    return out;
  }, []);

  return (
    <DockviewReact
      className="workspace"
      theme={{ ...atlasTheme, colorScheme: theme === "night" ? "dark" : "light" }}
      components={components}
      rightHeaderActionsComponent={HeaderActions}
      onReady={(e) => {
        attachDock(e.api);
        restoreLastLayout();
      }}
    />
  );
}
