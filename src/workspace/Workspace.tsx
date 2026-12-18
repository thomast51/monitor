import { useMemo } from "react";
import {
  DockviewReact,
  type DockviewTheme,
  type IDockviewHeaderActionsProps,
  type IDockviewPanelProps,
} from "dockview-react";
import { isTauri } from "@tauri-apps/api/core";
import { PANELS, isPanelKind, type PanelKind } from "./panels";
import { applyLayout, attachDock, popOut } from "./dock";

const atlasTheme: DockviewTheme = {
  name: "atlas",
  className: "dockview-theme-atlas",
  colorScheme: "light",
  gap: 0,
};

function HeaderActions({ activePanel }: IDockviewHeaderActionsProps) {
  const id = activePanel?.id ?? null;
  if (!isTauri() || !isPanelKind(id)) return null;
  return (
    <div className="dv-actions">
      <button title="Pop out into its own window" onClick={() => void popOut(id)}>
        ⇱
      </button>
    </div>
  );
}

export function Workspace() {
  const components = useMemo(() => {
    const out: Record<string, React.FunctionComponent<IDockviewPanelProps>> = {};
    for (const [kind, def] of Object.entries(PANELS) as [PanelKind, (typeof PANELS)[PanelKind]][]) {
      const C = def.component;
      out[kind] = () => <C />;
    }
    return out;
  }, []);

  return (
    <DockviewReact
      className="workspace"
      theme={atlasTheme}
      components={components}
      rightHeaderActionsComponent={HeaderActions}
      onReady={(e) => {
        attachDock(e.api);
        applyLayout("desk");
      }}
    />
  );
}
