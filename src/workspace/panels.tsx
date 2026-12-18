import type { FunctionComponent } from "react";
import { GlobePanel } from "../panels/GlobePanel";
import { CountryPanel } from "../panels/CountryPanel";
import { ComparePanel } from "../panels/ComparePanel";
import { NewsPanel } from "../panels/NewsPanel";
import { RankingPanel } from "../panels/RankingPanel";
import { WatchlistPanel } from "../panels/WatchlistPanel";
import { ChartPanel } from "../panels/ChartPanel";
import { QuotePanel } from "../panels/QuotePanel";
import { FlowsPanel } from "../panels/FlowsPanel";
import { WorkbenchPanel } from "../panels/WorkbenchPanel";

export type PanelKind = "globe" | "country" | "compare" | "news" | "ranking" | "watchlist" | "chart" | "quote" | "flows" | "workbench";

export const PANELS: Record<PanelKind, { title: string; component: FunctionComponent }> = {
  globe: { title: "Globe", component: GlobePanel },
  country: { title: "Country", component: CountryPanel },
  compare: { title: "Compare", component: ComparePanel },
  news: { title: "Wire", component: NewsPanel },
  ranking: { title: "Ranking", component: RankingPanel },
  watchlist: { title: "Watchlist", component: WatchlistPanel },
  chart: { title: "Chart", component: ChartPanel },
  quote: { title: "Quote", component: QuotePanel },
  flows: { title: "Flows", component: FlowsPanel },
  workbench: { title: "Workbench", component: WorkbenchPanel },
};

export const isPanelKind = (s: string | null): s is PanelKind => !!s && s in PANELS;
