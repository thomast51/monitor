import { useStore } from "../state/store";
import { applyLayout, openPanel, popOut, popOutActive } from "../workspace/dock";
import type { Parsed } from "./parse";

export function run(p: Parsed) {
  const s = useStore.getState();
  const k = new Set(p.keywords);
  const cs = p.countries;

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
  if (k.has("LAYOUT")) return p.layout && applyLayout(p.layout);
  if (k.has("OPEN")) return p.panel && openPanel(p.panel);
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
