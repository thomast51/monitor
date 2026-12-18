// Help, data sources and About, in one sheet: press ? (or the Help button,
// or HELP / ABOUT / SOURCES in the command bar).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { checkForUpdate, installUpdate, useUpdate } from "../lib/updates";

export const HELP_OPEN = "monitor:help";
export type HelpTab = "keys" | "gestures" | "sources" | "about";
export const openHelp = (tab: HelpTab = "keys") => window.dispatchEvent(new CustomEvent(HELP_OPEN, { detail: tab }));

declare const __BUILD_DATE__: string;
declare const __COMMIT__: string;

const KEYS: [string, string][] = [
  ["Ctrl K  ·  /", "Command bar"],
  ["?", "This help"],
  ["D", "Pen: draw anywhere (D or Esc to stop)"],
  ["Shift D", "Erase all pen drawings"],
  ["1 – 6", "Pen colour (while drawing)"],
  ["Ctrl Z", "Undo the last stroke (while drawing)"],
  ["Ctrl Shift S", "Snapshot: save the window as a PNG in Pictures\\Monitor"],
  ["Alt + drag", "Lasso countries on the globe (add Shift to add to the selection)"],
  ["Esc", "Close a popup, cancel a country drag"],
];

const GESTURES: [string, string][] = [
  ["Click a country", "Select it; Ctrl+click adds or removes it"],
  ["Click the ocean", "Clear the selection"],
  ["Hold a country, then drag", "Drop it on any panel to open its Country panel there"],
  ["Hover a trade line", "Fades the other lines; shows the value"],
  ["Click a trade line", "Products traded on that route"],
  ["Drag a box on a chart", "Zoom into it (a thin box zooms time only); double-click to reset"],
  ["Shift + drag on a stock chart", "Zoom (plain drag pans)"],
  ["Drag a tab", "Onto a tab bar to join, onto an edge to split, onto the window edge for a column"],
  ["⇱ in a tab bar", "Pop the panel out into its own window; close it to dock back"],
  ["+ after the layouts", "Save the current arrangement as your own view"],
];

const COMMANDS: [string, string][] = [
  ["GDP FRA DEU ITA 2000-", "Compare a metric across countries"],
  ["MAP INFL  ·  MAP NONE", "Colour the globe by a metric, or clear it"],
  ["NEWS JPN FINANCE", "Filtered news"],
  ["SEL G7  ·  CLEAR", "Selection"],
  ["NVDA  ·  GOLD  ·  $MAR", "Chart and quote"],
  ["TRADE CHN  ·  FLOWS OIL", "Flows on the globe"],
  ["OPEN RANKING  ·  POP", "Open or pop out a panel"],
  ["LAYOUT FLOWS  ·  LAYOUT <view>", "Switch layout or view"],
  ["REGIONS FRA", "A country by region"],
  ["VS FRA DEU", "Two countries head to head"],
  ["NIGHT  ·  DAY", "Theme"],
];

interface Source { name: string; what: string; licence: string; url: string }
const SOURCES: Source[] = [
  { name: "World Bank Open Data", what: "Country statistics", licence: "CC BY 4.0", url: "https://data.worldbank.org" },
  { name: "Wikipedia", what: "Country notes and history", licence: "CC BY-SA 4.0", url: "https://en.wikipedia.org" },
  { name: "Yahoo Finance", what: "Prices, candles, fundamentals, company news (about 15 min delayed)", licence: "Unofficial public endpoints, personal use", url: "https://finance.yahoo.com" },
  { name: "UN Comtrade", what: "Trade between countries, crude oil, LNG, products", licence: "Free public API, © United Nations", url: "https://comtradeplus.un.org" },
  { name: "OECD Regional Database", what: "Regional figures (about 50 countries)", licence: "CC BY 4.0", url: "https://www.oecd.org/en/data.html" },
  { name: "DOSE V2.18 (Wenz et al.)", what: "Regional figures for other countries", licence: "CC BY 4.0", url: "https://zenodo.org/records/13773040" },
  { name: "Natural Earth", what: "Country, region, city and river shapes", licence: "Public domain", url: "https://www.naturalearthdata.com" },
  { name: "Global Shipping Lanes (P. Benden)", what: "Shipping lanes", licence: "CC BY 4.0", url: "https://github.com/newzealandpaul/Shipping-Lanes" },
  { name: "TeleGeography", what: "Submarine cable map", licence: "CC BY-NC-SA 3.0", url: "https://www.submarinecablemap.com" },
  { name: "U.S. EIA", what: "Chokepoint oil volumes", licence: "Public domain (U.S. Government)", url: "https://www.eia.gov" },
  { name: "U.S. Treasury", what: "Daily yield curve", licence: "Public domain (U.S. Government)", url: "https://home.treasury.gov" },
  { name: "Federal Reserve, BEA, Census", what: "Economic calendar", licence: "Public domain (U.S. Government)", url: "https://www.federalreserve.gov" },
  { name: "GDELT Project", what: "Country-filtered news", licence: "Free, with credit to GDELT", url: "https://www.gdeltproject.org" },
  { name: "News outlets (RSS)", what: "Headlines, linking to each article", licence: "© each publisher", url: "" },
];

const TABS: [HelpTab, string][] = [["keys", "Shortcuts"], ["gestures", "Mouse"], ["sources", "Data sources"], ["about", "About"]];

function UpdateRow() {
  const { state } = useUpdate();
  const text =
    state.kind === "checking" ? "Checking…"
    : state.kind === "none" ? "This is the latest version."
    : state.kind === "available" ? `Version ${state.version} is available.`
    : state.kind === "installing" ? `Downloading${state.percent != null ? ` · ${state.percent}%` : "…"}`
    : state.kind === "error" ? `Could not check: ${state.message}`
    : "";
  return (
    <p className="help-update">
      {state.kind === "available" ? (
        <button onClick={() => void installUpdate()}>Install and restart</button>
      ) : (
        <button onClick={() => void checkForUpdate()} disabled={state.kind === "checking" || state.kind === "installing"}>
          Check for updates
        </button>
      )}{" "}
      <span className={state.kind === "error" ? "err" : "muted"}>{text}</span>
    </p>
  );
}

export function HelpSheet() {
  const [tab, setTab] = useState<HelpTab | null>(null);
  const [version, setVersion] = useState("");

  useEffect(() => {
    getVersion().then(setVersion, () => setVersion(""));
    const onOpen = (e: Event) => setTab((e as CustomEvent<HelpTab>).detail ?? "keys");
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.("input, textarea, select, [contenteditable]");
      if (e.key === "Escape") setTab(null);
      else if (e.key === "?" && !typing && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setTab((t) => (t ? null : "keys"));
      }
    };
    window.addEventListener(HELP_OPEN, onOpen);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(HELP_OPEN, onOpen);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!tab) return null;
  const rows = (list: [string, string][]) => (
    <table className="help-table">
      <tbody>
        {list.map(([k, v]) => (
          <tr key={k}>
            <th>{k}</th>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return createPortal(
    <div className="help-scrim" onMouseDown={(e) => e.target === e.currentTarget && setTab(null)}>
      <div className="help-sheet" role="dialog" aria-label="Help">
        <header>
          <span className="kicker">Monitor · The Atlas Desk</span>
          <button className="help-x" onClick={() => setTab(null)} title="Close (Esc)">
            ×
          </button>
          <nav>
            {TABS.map(([k, label]) => (
              <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </nav>
        </header>
        <div className="help-body">
          {tab === "keys" && (
            <>
              {rows(KEYS)}
              <h3>Command bar</h3>
              {rows(COMMANDS)}
            </>
          )}
          {tab === "gestures" && rows(GESTURES)}
          {tab === "sources" && (
            <>
              <p className="help-note">Everything is free, public data. Downloads are cached on disk (a day to a month, by source).</p>
              <table className="help-table help-sources">
                <tbody>
                  {SOURCES.map((s) => (
                    <tr key={s.name}>
                      <th>{s.url ? <a onClick={() => void openUrl(s.url)}>{s.name}</a> : s.name}</th>
                      <td>{s.what}</td>
                      <td className="lic">{s.licence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {tab === "about" && (
            <div className="help-about">
              <h2>Monitor</h2>
              <p className="sub">The Atlas Desk — a personal dashboard of the world: statistics, flows, markets and news.</p>
              {rows([
                ["Version", version || "—"],
                ["Build", `${__BUILD_DATE__}${__COMMIT__ ? ` · ${__COMMIT__}` : ""}`],
                ["Made with", "Tauri, React, globe.gl, ECharts, KLineChart, dockview"],
                ["Remembers", "Your views, the last arrangement, theme, metric, selection, instrument and watchlist, on this computer only"],
              ])}
              <UpdateRow />
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
