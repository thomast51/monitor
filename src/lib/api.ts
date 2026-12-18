// Typed wrappers around the Rust commands in src-tauri/src.
import { invoke } from "@tauri-apps/api/core";

export interface IndicatorData {
  code: string;
  name: string;
  updated: string;
  /** ISO3 -> [year, value][] ascending */
  series: Record<string, [number, number][]>;
}

export interface Notes {
  title: string;
  summary: string;
  history_title: string | null;
  history: string | null;
  thumbnail: string | null;
  url: string;
}

export interface NewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  category: "world" | "finance";
  published: number;
  summary: string;
}

export interface NewsFeed {
  items: NewsItem[];
  feeds_ok: number;
  feeds_failed: string[];
  gdelt: string | null;
}

export const api = {
  indicator: (code: string) => invoke<IndicatorData>("wb_indicator", { code }),
  notes: (title: string) => invoke<Notes>("wiki_notes", { title }),
  news: (terms: string[], category: string | null) =>
    invoke<NewsFeed>("news_feed", { terms, category }),
};

// Indicator datasets are large (all countries × all years) and shared by many
// panels, so keep one promise per code for the window's lifetime.
//
// The World Bank is slow and blocks bursts, so downloads go one at a time
// through a priority queue: what's on screen ("high") before background
// figures ("low"). A queued low request is promoted if something needs it now.
type Priority = "high" | "low";
interface Job {
  code: string;
  priority: Priority;
  resolve: (d: IndicatorData) => void;
  reject: (e: unknown) => void;
}
const indicatorCache = new Map<string, Promise<IndicatorData>>();
const queue: Job[] = [];
let busy = false;

function pump() {
  if (busy) return;
  const i = queue.findIndex((j) => j.priority === "high");
  const job = queue.splice(i >= 0 ? i : 0, 1)[0];
  if (!job) return;
  busy = true;
  api
    .indicator(job.code)
    .then(job.resolve, job.reject)
    .finally(() => {
      busy = false;
      pump();
    });
}

export function loadIndicator(code: string, priority: Priority = "high"): Promise<IndicatorData> {
  const queued = queue.find((j) => j.code === code);
  if (queued && priority === "high") queued.priority = "high";
  let p = indicatorCache.get(code);
  if (!p) {
    p = new Promise<IndicatorData>((resolve, reject) => {
      queue.push({ code, priority, resolve, reject });
      pump();
    }).catch((e) => {
      indicatorCache.delete(code);
      throw e;
    });
    indicatorCache.set(code, p);
  }
  return p;
}

export function latest(series: [number, number][] | undefined): [number, number] | null {
  return series && series.length ? series[series.length - 1] : null;
}
