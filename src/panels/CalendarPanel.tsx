// Economic calendar: Fed decisions, US data releases (BEA, Census) and the
// next earnings of the stocks in the watchlist.
import { useCsv } from "../lib/csvExport";
import { useEffect, useMemo, useState } from "react";
import { useStore, useStoreApi } from "../state/store";
import { SymbolSearch } from "../components/SymbolSearch";
import { markets } from "../lib/api";
import { worldApi, type CalEvent } from "../lib/worldMarkets";
import { openPanel } from "../workspace/dock";
import { Loader } from "../components/Loader";

type Filter = "all" | "fed" | "release" | "earnings";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "fed", label: "Fed" },
  { key: "release", label: "Data" },
  { key: "earnings", label: "Earnings" },
];

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dayDiff = (iso: string, from: string) => Math.round((Date.parse(iso) - Date.parse(from)) / 864e5);
const dayLabel = (iso: string) =>
  new Date(iso + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** Next earnings date of every stock in the watchlist (fundamentals endpoint). */
function useEarnings(): { events: CalEvent[]; loading: boolean } {
  const watchlist = useStore((s) => s.watchlist);
  const stocks = watchlist.filter((w) => w.group === "Stocks").map((w) => w.symbol);
  const key = stocks.join(",");
  const [state, setState] = useState<{ events: CalEvent[]; loading: boolean }>({ events: [], loading: true });
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    // Two at a time: each is a large request.
    (async () => {
      const out: CalEvent[] = [];
      for (let i = 0; i < stocks.length; i += 2) {
        const batch = await Promise.allSettled(stocks.slice(i, i + 2).map((s) => markets.profile(s)));
        for (const r of batch) {
          if (r.status !== "fulfilled" || !r.value.earnings.length) continue;
          const p = r.value;
          const d = new Date(p.earnings[0]);
          out.push({
            date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
            time: null,
            title: `${p.symbol} earnings`,
            kind: "earnings",
            source: "Yahoo Finance",
            detail: p.name + (p.earnings.length > 1 ? " · date not yet confirmed" : ""),
          });
        }
        if (!alive) return;
        setState({ events: [...out], loading: i + 2 < stocks.length });
      }
      if (alive) setState({ events: out, loading: false });
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

export function CalendarPanel() {
  const store = useStoreApi();
  const [cal, setCal] = useState<{ events: CalEvent[]; errors: string[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [showPast, setShowPast] = useState(false);
  const earnings = useEarnings();

  useEffect(() => {
    let alive = true;
    worldApi.calendar().then((c) => alive && setCal(c), (e) => alive && setErr(String(e)));
    return () => {
      alive = false;
    };
  }, []);

  useCsv("calendar", () => {
    const all = [...(cal?.events ?? []), ...earnings.events].sort((a, b) => a.date.localeCompare(b.date));
    return {
      name: "calendar",
      columns: ["date", "time", "kind", "title", "source", "detail"],
      rows: all.map((e) => [e.date, e.time, e.kind, e.title, e.source, e.detail]),
    };
  });

  const today = todayIso();
  const days = useMemo(() => {
    const all = [...(cal?.events ?? []), ...earnings.events]
      .filter((e) => filter === "all" || e.kind === filter)
      .filter((e) => {
        const d = dayDiff(e.date, today);
        return d <= 90 && d >= (showPast ? -14 : 0);
      })
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""));
    const by = new Map<string, CalEvent[]>();
    for (const e of all) by.set(e.date, [...(by.get(e.date) ?? []), e]);
    return [...by.entries()];
  }, [cal, earnings.events, filter, showPast, today]);

  const openEarnings = (e: CalEvent) => {
    if (e.kind !== "earnings") return;
    store.getState().setSymbol(e.title.split(" ")[0]);
    openPanel("quote");
  };

  return (
    <div className="panel calendar">
      <div className="toolbar">
        <SymbolSearch className="toolbar-search" placeholder="Add a stock…" onPick={(h) => store.getState().addFavourite(h.symbol, h.name || h.symbol)} />
        <div className="seg">
          {FILTERS.map((f) => (
            <button key={f.key} className={filter === f.key ? "on" : ""} onClick={() => setFilter(f.key)}>
              {f.label}
            </button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} /> Past two weeks
        </label>
        {earnings.loading && <Loader compact label="Earnings dates…" />}
      </div>
      <div className="scroll">
        {!cal && !err && <Loader label="Loading the Fed, BEA and Census calendars…" />}
        {err && <p className="err pad">{err}</p>}
        {cal && !days.length && <p className="pad muted">Nothing scheduled in this view.</p>}
        {days.map(([date, events]) => {
          const d = dayDiff(date, today);
          return (
            <div key={date} className={"cal-day" + (d < 0 ? " past" : d === 0 ? " today" : "")}>
              <div className="cal-date">
                <b>{dayLabel(date)}</b>
                <span>{d === 0 ? "Today" : d === 1 ? "Tomorrow" : d > 0 ? `in ${d} days` : `${-d} days ago`}</span>
              </div>
              <ul>
                {events.map((e) => (
                  <li key={e.title + e.source} className={`cal-ev ${e.kind}`} onClick={() => openEarnings(e)}>
                    <span className="cal-kind">{e.kind === "fed" ? "Fed" : e.kind === "earnings" ? "Earnings" : e.source}</span>
                    <span className="cal-time">{e.time ?? ""}</span>
                    <span className="cal-title">
                      {e.title}
                      {e.detail && <em>{e.detail}</em>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {cal && (
          <p className="muted small-note pad">
            Times are US Eastern. Federal Reserve, BEA and Census calendars; earnings for the stocks in your watchlist (Yahoo Finance).
            CPI and jobs-report dates are missing: the Bureau of Labor Statistics refuses automated requests.
            {cal.errors.length > 0 && <span className="err"> Unavailable now: {cal.errors.join("; ")}.</span>}
          </p>
        )}
      </div>
    </div>
  );
}
