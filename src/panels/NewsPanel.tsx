import { useCallback, useEffect, useMemo, useState } from "react";
import { useCsv } from "../lib/csvExport";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useStore, type NewsCategory, useStoreApi } from "../state/store";
import { CountrySearch } from "../components/CountrySearch";
import { api, type NewsFeed } from "../lib/api";
import { countryName, newsTerms } from "../lib/countries";
import { fmtAgo } from "../lib/format";
import { useTick } from "../lib/hooks";
import { Loader } from "../components/Loader";

const REFRESH_MS = 5 * 60 * 1000;

function clock(ms: number) {
  if (!ms) return "";
  const d = new Date(ms);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

export function NewsPanel() {
  const store = useStoreApi();
  const selection = useStore((s) => s.selection);
  const category = useStore((s) => s.newsCategory);
  const follow = useStore((s) => s.newsFollowSelection);
  const { setNewsCategory, setNewsFollowSelection } = store.getState();
  const now = useTick(30_000);

  const filterIsos = follow ? selection.slice(0, 6) : [];
  const terms = useMemo(() => filterIsos.flatMap(newsTerms), [filterIsos.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const [feed, setFeed] = useState<NewsFeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchedAt, setFetchedAt] = useState(0);

  useCsv("news", () =>
    feed
      ? {
          name: "news",
          columns: ["published_utc", "source", "category", "title", "url"],
          rows: feed.items.map((n) => [new Date(n.published).toISOString().slice(0, 16).replace("T", " "), n.source, n.category, n.title, n.url]),
        }
      : null,
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const f = await api.news(terms, category === "all" ? null : category);
      setFeed(f);
      setError(null);
      setFetchedAt(Date.now());
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [terms, category]);

  useEffect(() => {
    void load();
    const id = setInterval(load, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const tabs: [NewsCategory, string][] = [
    ["all", "All"],
    ["world", "World"],
    ["finance", "Markets & Business"],
  ];

  return (
    <div className="panel news">
      <div className="toolbar">
        <div className="seg">
          {tabs.map(([k, label]) => (
            <button key={k} className={category === k ? "on" : ""} onClick={() => setNewsCategory(k)}>
              {label}
            </button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={follow} onChange={(e) => setNewsFollowSelection(e.target.checked)} />
          Follow selection
        </label>
        <button onClick={load} disabled={loading}>{loading ? "Loading…" : "Refresh"}</button>
      </div>

      <div className="toolbar tab-countries">
        <CountrySearch
          placeholder="Follow a country…"
          onPick={(iso) => {
            const s = store.getState();
            s.select(iso, "add");
            s.setNewsFollowSelection(true);
          }}
        />
        {follow &&
          filterIsos.map((iso) => (
            <span key={iso} className="chip" title="Stop following" onClick={() => store.getState().select(iso, "toggle")}>
              {countryName(iso)} ×
            </span>
          ))}
        {follow && selection.length > 6 && <span className="muted"> (first 6 of {selection.length})</span>}
        {!follow && <span className="muted small-note">Showing every country</span>}
      </div>

      <div className="scroll">
        {error && <p className="err pad">{error}</p>}
        {!feed && !error && <Loader label={terms.length ? "Searching the wire…" : "Gathering the wire…"} />}
        {feed && feed.items.length === 0 && <p className="muted pad">No matching stories right now.</p>}
        <ol className="news-list">
          {feed?.items.map((it) => (
            <li key={it.id} onClick={() => openUrl(it.url)} title={it.url}>
              <div className="news-meta">
                <span className="news-time">{clock(it.published)}</span>
                <span className="news-source">{it.source}</span>
                {it.category === "finance" && <span className="news-tag">Markets</span>}
                <span className="news-ago">{fmtAgo(it.published, now)}</span>
              </div>
              <div className="news-title">{it.title}</div>
              {it.summary && <div className="news-summary">{it.summary}</div>}
            </li>
          ))}
        </ol>
      </div>

      <div className="panel-foot">
        {feed && (
          <>
            {feed.items.length} stories · {feed.feeds_ok}/{feed.feeds_ok + feed.feeds_failed.length} feeds
            {feed.gdelt && <> · GDELT {feed.gdelt === "ok" ? "ok" : <span className="err" title={feed.gdelt}>unavailable</span>}</>}
            {fetchedAt > 0 && <> · updated {fmtAgo(fetchedAt, now) === "now" ? "just now" : `${fmtAgo(fetchedAt, now)} ago`}</>}
          </>
        )}
      </div>
    </div>
  );
}
