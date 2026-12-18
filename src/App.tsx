import { useEffect } from "react";
import { Dateline } from "./components/Dateline";
import { Workspace } from "./workspace/Workspace";
import { CommandBar } from "./command/CommandBar";
import { PANELS, type PanelKind } from "./workspace/panels";
import { announcePopInOnClose, listenForPopIn } from "./workspace/dock";

export function MainApp() {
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
    </div>
  );
}

/** A single panel in its own window. Closing it docks the panel back. */
export function PopoutApp({ kind }: { kind: PanelKind }) {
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
        <C />
      </main>
    </div>
  );
}
