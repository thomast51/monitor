import type { FunctionComponent } from "react";
import { GlobePanel } from "../panels/GlobePanel";
import { CountryPanel } from "../panels/CountryPanel";
import { ComparePanel } from "../panels/ComparePanel";
import { NewsPanel } from "../panels/NewsPanel";
import { RankingPanel } from "../panels/RankingPanel";

export type PanelKind = "globe" | "country" | "compare" | "news" | "ranking";

export const PANELS: Record<PanelKind, { title: string; component: FunctionComponent }> = {
  globe: { title: "Globe", component: GlobePanel },
  country: { title: "Country", component: CountryPanel },
  compare: { title: "Compare", component: ComparePanel },
  news: { title: "Wire", component: NewsPanel },
  ranking: { title: "Ranking", component: RankingPanel },
};

export const isPanelKind = (s: string | null): s is PanelKind => !!s && s in PANELS;
