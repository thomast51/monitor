import { useMemo, useState } from "react";
import { mainStore } from "../state/store";
import { PanelBoundary } from "../components/PanelBoundary";
import {
  DockviewReact,
  type DockviewTheme,
  DockviewDefaultTab,
  type IDockviewHeaderActionsProps,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import { PanelShell, useParams } from "./PanelShell";
import { TabMenu } from "./TabMenu";
import { LinkChip } from "./LinkChip";
import { AddPanelButton } from "./AddPanelMenu";
import { isTauri } from "@tauri-apps/api/core";
import { PANELS, type PanelKind } from "./panels";
import { attachDock, kindOf, popOut } from "./dock";
import { restoreLastLayout } from "./views";
import { exportCsv, useHasCsv } from "../lib/csvExport";

const atlasTheme: DockviewTheme = {
  name: "atlas",
  className: "dockview-theme-atlas",
  colorScheme: "light" as "light" | "dark",
  gap: 0,
};

function HeaderActions({ activePanel, group }: IDockviewHeaderActionsProps) {
  const id = activePanel?.id ?? null;
  const csv = useHasCsv(kindOf(id) ? id : null);
  if (!id || !kindOf(id)) return <div className="dv-actions"><AddPanelButton group={group} activePanel={activePanel} /></div>;
  return (
    <div className="dv-actions">
      <AddPanelButton group={group} activePanel={activePanel} />
      {csv && (
        <button className="dv-csv" title="Export this panel's data as CSV (Downloads\\Monitor)" onClick={() => void exportCsv(id)}>
          CSV
        </button>
      )}
      {isTauri() && (
        <button title="Pop out into its own window" onClick={() => void popOut(id)}>
          ⇱
        </button>
      )}
    </div>
  );
}

function Themed({ C }: { C: React.FunctionComponent }) {
  const theme = mainStore((s) => s.theme);
  return <C key={theme} />;
}

/** The tab: its title plus the link-group chip. */
function Tab(props: IDockviewPanelHeaderProps) {
  const params = useParams(props.api, props.params as Record<string, unknown>);
  const link = (params.link as string | undefined) ?? "a";
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div
      className="atlas-tab"
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        props.api.setActive();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <LinkChip panelId={props.api.id} link={link} />
      <DockviewDefaultTab {...props} />
      {menu && <TabMenu panelId={props.api.id} link={link} params={params} at={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** Dock panel content: re-keyed by link group, so a panel moved to another
 *  group starts cleanly from that group's state. */
function Panel({ kind, C, props }: { kind: PanelKind; C: React.FunctionComponent; props: IDockviewPanelProps }) {
  const params = useParams(props.api, props.params as Record<string, unknown>);
  const link = (params.link as string | undefined) ?? "a";
  return (
    <PanelShell key={link} id={props.api.id} kind={kind} link={link} params={params}>
      <PanelBoundary name={kind}>
        <Themed C={C} />
      </PanelBoundary>
    </PanelShell>
  );
}

export function Workspace() {
  const theme = mainStore((s) => s.theme);
  const components = useMemo(() => {
    const out: Record<string, React.FunctionComponent<IDockviewPanelProps>> = {};
    for (const [kind, def] of Object.entries(PANELS) as [PanelKind, (typeof PANELS)[PanelKind]][]) {
      const C = def.component;
      // Keyed by theme: panels re-mount (and re-read the palette) on a
      // theme switch, while the dock layout itself stays put.
      out[kind] = (props) => <Panel kind={kind} C={C} props={props} />;
    }
    return out;
  }, []);

  return (
    <DockviewReact
      className="workspace"
      theme={{ ...atlasTheme, colorScheme: theme === "night" ? "dark" : "light" }}
      components={components}
      rightHeaderActionsComponent={HeaderActions}
      defaultTabComponent={Tab}
      onReady={(e) => {
        attachDock(e.api);
        restoreLastLayout();
      }}
    />
  );
}
