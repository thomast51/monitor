import { useStore } from "../state/store";
import { activeScope, applyLayout, hasInstance, inNewScope, openPanel, popOut, popOutActive } from "../workspace/dock";
import { applyView, markCurrent } from "../workspace/views";
import type { Parsed } from "./parse";
import { CHOKEPOINTS } from "../lib/flows";
import { openHelp } from "../components/HelpSheet";

export function run(p: Parsed) {
  // NEW …: the same command, in new tabs of their own.
  if (p.keywords.includes("NEW")) {
    const rest = { ...p, keywords: p.keywords.filter((k) => k !== "NEW") };
    return inNewScope(() => runIn(rest));
  }
  runIn(p);
}

function runIn(p: Parsed) {
  const s = useStore.getState();
  const k = new Set(p.keywords);
  const cs = p.countries;

  if (k.has("HELP")) return openHelp("keys");
  if (k.has("SETTINGS")) return openHelp("settings");
  if (k.has("ABOUT")) return openHelp("about");
  if (k.has("SOURCES")) return openHelp("sources");
  if (k.has("NIGHT")) return s.setTheme("night");
  if (k.has("DAY")) return s.setTheme("day");
  if (k.has("FLOWS")) {
    if (p.layer === "oil" || p.layer === "lng" || p.layer === "trade" || p.layer === "choke") s.setFlowsTab(p.layer);
    else if (p.layer) s.setLayer(p.layer, true);
    openPanel("globe");
    return openPanel("flows");
  }
  if (k.has("TRADE")) {
    const iso = cs[0] ?? s.focus;
    if (iso) {
      s.setSelection([iso]);
      s.setFocus(iso);
      s.flyTo(iso);
    }
    s.setFlowsTab("trade");
    openPanel("globe");
    return openPanel("flows");
  }
  if (k.has("CHOKE")) {
    s.setFlowsTab("choke");
    const c = CHOKEPOINTS.find((x) => x.id === p.chokepoint);
    if (c) {
      s.setChokepoint(c.id);
      s.flyToPoint(c.lat, c.lng);
      s.setSelection(c.shores);
    }
    openPanel("globe");
    return openPanel("flows");
  }
  if (k.has("CABLES")) return s.setLayer("cables", true), openPanel("globe");
  if (k.has("LANES")) return s.setLayer("lanes", true), openPanel("globe");

  if (k.has("FAV")) {
    if (!p.ticker) return;
    s.addFavourite(p.ticker);
    s.setSymbol(p.ticker);
    return openPanel("watchlist");
  }
  if (k.has("UNFAV")) return p.ticker && s.removeFavourite(p.ticker);
  if (p.ticker && !p.metric && !cs.length && !k.has("NEWS")) {
    s.setSymbol(p.ticker);
    openPanel("quote");
    return openPanel("chart");
  }
  if (k.has("CLEAR")) return s.clearSelection();
  if (k.has("LAYOUT")) {
    if (p.view) return void applyView(p.view);
    if (p.layout) {
      markCurrent(p.layout);
      applyLayout(p.layout);
    }
    return;
  }
  if (k.has("OPEN")) {
    const kind = p.panel;
    if (!kind) return;
    // Already one in this colour: OPEN adds another tab beside it, unlinked
    // (it keeps what it shows when the first one moves on).
    if (hasInstance(kind, activeScope())) return inNewScope(() => openPanel(kind));
    return openPanel(kind);
  }
  if (k.has("POP")) return p.panel ? void popOut(p.panel) : popOutActive();

  if (p.range) s.setRange(p.range);
  if (p.metric) s.setMetric(p.metric.code);
  if (k.has("LINE")) s.setCompareType("line");
  if (k.has("BAR")) s.setCompareType("bar");

  if (k.has("NEWS")) {
    s.setNewsCategory(k.has("FINANCE") ? "finance" : k.has("WORLD") ? "world" : "all");
    if (cs.length) {
      s.setSelection(cs);
      s.setNewsFollowSelection(true);
    }
    return openPanel("news");
  }
  if (k.has("VS")) {
    if (cs.length >= 2) s.setSelection(cs.slice(0, 2));
    return openPanel("versus");
  }
  if (k.has("REGIONS")) {
    if (cs[0]) {
      s.setSelection([cs[0]]);
      s.setFocus(cs[0]);
    }
    return openPanel("regions");
  }
  if (k.has("HIST") && cs[0]) {
    s.setSelection([cs[0]]);
    s.setFocus(cs[0]);
    s.flyTo(cs[0]);
    return openPanel("country");
  }
  if (k.has("SEL")) {
    s.setSelection(cs);
    if (cs.length === 1) s.flyTo(cs[0]);
    return;
  }
  if (k.has("MAP") && p.globeMode) {
    s.setGlobeMode(p.globeMode, { period: p.period });
    return openPanel("globe");
  }
  if (k.has("MAP")) return openPanel("globe");

  if (cs.length === 1) {
    s.setSelection(cs);
    s.setFocus(cs[0]);
    s.flyTo(cs[0]);
    openPanel("country");
  } else if (cs.length > 1) {
    s.setSelection(cs);
    openPanel("compare");
  } else if (k.has("LINE") || k.has("BAR") || p.range) {
    openPanel("compare");
  }
}
