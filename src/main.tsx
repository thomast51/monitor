import { createRoot } from "react-dom/client";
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

const popout = new URLSearchParams(window.location.search).get("popout");
const isMain = !isPanelKind(popout);

void startSync(isMain);

createRoot(document.getElementById("root")!).render(
  isPanelKind(popout) ? <PopoutApp kind={popout} /> : <MainApp />,
);
