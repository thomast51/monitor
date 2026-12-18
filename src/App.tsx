import { useEffect } from "react";
import { Dateline } from "./components/Dateline";
import { Workspace } from "./workspace/Workspace";
import { CommandBar } from "./command/CommandBar";
import { PANELS, type PanelKind } from "./workspace/panels";
import { announcePopInOnClose, listenForPopIn } from "./workspace/dock";
import { useStore } from "./state/store";
import { PanelBoundary } from "./components/PanelBoundary";
import { InkOverlay } from "./components/InkOverlay";
import { SnapshotHandler } from "./components/Snapshot";
import { HelpSheet } from "./components/HelpSheet";
import { UpdateBanner } from "./components/UpdateBanner";
import { applyPalette } from "./lib/color";
import { applyGlobeTheme } from "./globe/engine";

/** Applies the day/night palette before panels re-render with it. */
function useTheme() {
  const theme = useStore((s) => s.theme);
  // Synchronously during render, so that keyed panels read the new colours.
  if (document.documentElement.dataset.theme !== theme) applyPalette(theme);
  useEffect(() => applyGlobeTheme(), [theme]);
  return theme;
}

export function MainApp() {
  useTheme();
  useEffect(() => {
    void listenForPopIn();
  }, []);
  return (
    <div className="app">
      <Dateline />
      <main className="app-body">
        <Workspace />
      </main>
      <CommandBar />
      <InkOverlay />
      <SnapshotHandler />
      <HelpSheet />
      <UpdateBanner />
    </div>
  );
}

/** A single panel in its own window. Closing it docks the panel back. */
export function PopoutApp({ kind }: { kind: PanelKind }) {
  const theme = useTheme();
  useEffect(() => {
    void announcePopInOnClose(kind);
  }, [kind]);
  const C = PANELS[kind].component;
  return (
    <div className="app popout">
      <header className="popout-head">
        <span className="brand-name">Monitor</span>
        <span className="popout-title">{PANELS[kind].title}</span>
        <span className="muted">Close this window to dock the panel back</span>
      </header>
      <main className="app-body popout-body">
        <PanelBoundary name={kind}>
          <C key={theme} />
        </PanelBoundary>
      </main>
      <InkOverlay />
      <SnapshotHandler />
    </div>
  );
}
