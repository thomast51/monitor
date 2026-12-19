import { createRoot } from "react-dom/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import "@fontsource/newsreader/400.css";
import "@fontsource/newsreader/400-italic.css";
import "@fontsource/newsreader/600.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans-condensed/400.css";
import "@fontsource/ibm-plex-sans-condensed/500.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "dockview-react/dist/styles/dockview.css";
import "./styles/atlas.css";
import { MainApp, PopoutApp } from "./App";
import { isPanelKind } from "./workspace/panels";
import { startSync } from "./state/sync";

// Dev only: mirror uncaught errors and console.error into the terminal.
if (import.meta.env.DEV && isTauri()) {
  const send = (level: string, message: string) =>
    void invoke("log_frontend", { level, message }).catch(() => {});
  window.addEventListener("error", (e) => send("error", `${e.message} @ ${e.filename}:${e.lineno}`));
  window.addEventListener("unhandledrejection", (e) => send("rejection", String(e.reason?.stack ?? e.reason)));
  const orig = console.error;
  console.error = (...args: unknown[]) => {
    send("console", args.map((a) => (a instanceof Error ? a.stack : String(a))).join(" "));
    orig(...args);
  };
}

const q = new URLSearchParams(window.location.search);
const popout = q.get("popout");
const isMain = !isPanelKind(popout);

void startSync(isMain);

createRoot(document.getElementById("root")!).render(
  isPanelKind(popout) ? <PopoutApp kind={popout} id={q.get("id") ?? popout} link={q.get("link") ?? "a"} /> : <MainApp />,
);
