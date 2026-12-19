import { useCallback, useEffect, useRef, useState } from "react";
import { useCsv } from "../lib/csvExport";
import { useStore, useStoreApi } from "../state/store";
import { changeOf, markets, type SearchHit, type WatchQuote } from "../lib/api";
import { fmtPct, fmtPrice } from "../lib/markets";
import { openPanel } from "../workspace/dock";
import { Loader } from "../components/Loader";

const REFRESH_MS = 60_000;

export function Sparkline({ values, base, w = 72, h = 20 }: { values: number[]; base?: number | null; w?: number; h?: number }) {
  if (values.length < 2) return <svg className="spark" width={w} height={h} />;
  const all = base != null ? [...values, base] : values;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const x = (i: number) => (i / (values.length - 1)) * w;
  const y = (v: number) => h - 1 - ((v - min) / span) * (h - 2);
  const up = values[values.length - 1] >= (base ?? values[0]);
  return (
    <svg className="spark" width={w} height={h}>
      {base != null && <line x1={0} x2={w} y1={y(base)} y2={y(base)} className="spark-base" />}
      <polyline points={values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} className={up ? "up" : "down"} />
    </svg>
  );
}

function AddBox() {
  const store = useStoreApi();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const timer = useRef<number>(0);
  const { addFavourite, setSymbol } = store.getState();

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (q.trim().length < 1) return setHits([]);
    timer.current = window.setTimeout(() => {
      markets.search(q.trim()).then((r) => setHits(r.quotes.slice(0, 8)), () => setHits([]));
    }, 250);
  }, [q]);

  const pick = (h: SearchHit) => {
    addFavourite(h.symbol, h.name || h.symbol);
    setSymbol(h.symbol);
    setQ("");
    setHits([]);
  };

  return (
    <div className="addbox">
      <input
        placeholder="Add a ticker or company…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hits[0]) pick(hits[0]);
          if (e.key === "Escape") setQ("");
        }}
      />
      {hits.length > 0 && (
        <ul className="addbox-hits">
          {hits.map((h) => (
            <li key={h.symbol} onMouseDown={() => pick(h)}>
              <b>{h.symbol}</b> <span>{h.name}</span> <i>{h.kind} · {h.exchange}</i>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function WatchlistPanel() {
  const store = useStoreApi();
  const watchlist = useStore((s) => s.watchlist);
  const active = useStore((s) => s.symbol);
  const { setSymbol, removeFavourite } = store.getState();
  const [quotes, setQuotes] = useState<Record<string, WatchQuote>>({});
  const [updated, setUpdated] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const symbols = watchlist.map((w) => w.symbol).join(",");
  useCsv("watchlist", () => ({
    name: "watchlist",
    columns: ["symbol", "name", "group", "price", "previous_close", "change_pct", "currency", "day_low", "day_high", "volume", "low_52w", "high_52w"],
    rows: watchlist.map((w) => {
      const m = quotes[w.symbol]?.meta;
      const chg = m?.price != null && m.previous_close ? ((m.price - m.previous_close) / m.previous_close) * 100 : null;
      return [w.symbol, m?.name ?? w.label, w.group, m?.price, m?.previous_close, chg, m?.currency, m?.day_low, m?.day_high, m?.volume, m?.low_52w, m?.high_52w];
    }),
  }));

  const load = useCallback(async () => {
    try {
      const qs = await markets.quotes(symbols.split(",").filter(Boolean));
      setQuotes(Object.fromEntries(qs.map((q) => [q.symbol, q])));
      setUpdated(Date.now());
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }, [symbols]);

  useEffect(() => {
    void load();
    const id = setInterval(load, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const groups = ["Indices & ETFs", "Stocks", "Commodities"] as const;

  return (
    <div className="panel watchlist">
      <div className="toolbar">
        <AddBox />
      </div>
      {!updated && !error && <Loader overlay label="Fetching quotes…" />}
      <div className="scroll">
        {groups.map((g) => {
          const items = watchlist.filter((w) => w.group === g);
          if (!items.length) return null;
          return (
            <section key={g}>
              <div className="wl-group">{g}</div>
              {items.map((w) => {
                const q = quotes[w.symbol];
                const ch = changeOf(q?.meta);
                const cls = ch ? (ch.abs >= 0 ? "up" : "down") : "";
                return (
                  <div
                    key={w.symbol}
                    className={"wl-row" + (w.symbol === active ? " active" : "")}
                    onClick={() => setSymbol(w.symbol)}
                    onDoubleClick={() => {
                      setSymbol(w.symbol);
                      openPanel("chart");
                    }}
                    title={q?.error ?? q?.meta?.name ?? w.label}
                  >
                    <div className="wl-id">
                      <b>{w.symbol}</b>
                      <span>{w.label}</span>
                    </div>
                    <Sparkline values={q?.spark ?? []} base={q?.meta?.previous_close} />
                    <div className="wl-num">
                      <b>{q?.meta ? fmtPrice(q.meta.price, q.meta.currency) : q?.error ? "err" : "…"}</b>
                      <span className={cls}>{ch ? fmtPct(ch.pct) : ""}</span>
                    </div>
                    <button
                      className="wl-x"
                      title="Remove from watchlist"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFavourite(w.symbol);
                      }}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
      <div className="panel-foot">
        {error ? <span className="err">{error}</span> : <>Yahoo Finance · delayed ~15 min{updated > 0 && <> · {new Date(updated).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</>}</>}
      </div>
    </div>
  );
}
