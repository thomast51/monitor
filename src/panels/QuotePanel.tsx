import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useStore, useStoreApi } from "../state/store";
import { SymbolSearch } from "../components/SymbolSearch";
import { changeOf, markets, type MarketNews, type Profile, type QuoteMeta } from "../lib/api";
import { fmtBig, fmtPct, fmtPrice } from "../lib/markets";
import { countryName, resolveCountry } from "../lib/countries";
import { fmtAgo } from "../lib/format";
import { openPanel } from "../workspace/dock";
import { Loader } from "../components/Loader";
import { CommodityExposure } from "./CommodityExposure";

function RangeBar({ label, lo, hi, v }: { label: string; lo: number | null; hi: number | null; v: number | null }) {
  const pos = lo != null && hi != null && v != null && hi > lo ? ((v - lo) / (hi - lo)) * 100 : null;
  return (
    <div className="rangebar">
      <span className="rb-label">{label}</span>
      <span className="rb-lo">{fmtPrice(lo)}</span>
      <span className="rb-track">{pos != null && <i style={{ left: `${Math.min(100, Math.max(0, pos))}%` }} />}</span>
      <span className="rb-hi">{fmtPrice(hi)}</span>
    </div>
  );
}

const date = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";

export function QuotePanel() {
  const store = useStoreApi();
  const symbol = useStore((s) => s.symbol);
  const watchlist = useStore((s) => s.watchlist);
  const { addFavourite, removeFavourite, setSelection, setFocus, flyTo } = store.getState();
  const [meta, setMeta] = useState<QuoteMeta | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [news, setNews] = useState<MarketNews[]>([]);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let alive = true;
    setMeta(null);
    setProfile(null);
    setProfileErr(null);
    setNews([]);
    setExpanded(false);
    const loadQuote = () =>
      markets.quotes([symbol]).then((q) => alive && q[0]?.meta && setMeta(q[0].meta), () => {});
    void loadQuote();
    markets.profile(symbol).then((p) => alive && setProfile(p), (e) => alive && setProfileErr(String(e)));
    markets.search(symbol, 12).then((r) => alive && setNews(r.news), () => {});
    const id = setInterval(loadQuote, 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [symbol]);

  const ch = changeOf(meta);
  const fav = watchlist.some((w) => w.symbol === symbol);
  const iso = profile?.country ? resolveCountry(profile.country) : null;
  const isFund = profile?.kind === "ETF" || profile?.kind === "MUTUALFUND";
  const upside = profile?.target_mean && meta?.price ? ((profile.target_mean - meta.price) / meta.price) * 100 : null;

  const stats: [string, string][] = isFund
    ? [
        ["Total assets", fmtBig(profile?.total_assets)],
        ["Expense ratio", profile?.expense_ratio != null ? fmtPct(profile.expense_ratio * (profile.expense_ratio < 0.05 ? 100 : 1), false) : "—"],
        ["Yield", profile?.dividend_yield != null ? fmtPct(profile.dividend_yield * 100, false) : "—"],
        ["Beta", profile?.beta?.toFixed(2) ?? "—"],
        ["Volume", fmtBig(meta?.volume)],
        ["Avg volume", fmtBig(profile?.avg_volume)],
      ]
    : [
        ["Market cap", fmtBig(profile?.market_cap)],
        ["P/E (ttm)", profile?.trailing_pe?.toFixed(1) ?? "—"],
        ["Fwd P/E", profile?.forward_pe?.toFixed(1) ?? "—"],
        ["EPS (ttm)", profile?.eps?.toFixed(2) ?? "—"],
        ["Div. yield", profile?.dividend_yield != null ? fmtPct(profile.dividend_yield * 100, false) : "—"],
        ["Beta", profile?.beta?.toFixed(2) ?? "—"],
        ["Revenue", fmtBig(profile?.revenue)],
        ["Rev. growth", profile?.revenue_growth != null ? fmtPct(profile.revenue_growth * 100) : "—"],
        ["Profit margin", profile?.profit_margin != null ? fmtPct(profile.profit_margin * 100, false) : "—"],
        ["Volume", fmtBig(meta?.volume)],
        ["Avg volume", fmtBig(profile?.avg_volume)],
        ["Next earnings", date(profile?.earnings[0])],
      ];

  return (
    <div className="panel quote">
      <header className="quote-head">
        <SymbolSearch className="corner-search" placeholder="Another ticker…" onPick={(h) => store.getState().setSymbol(h.symbol)} />
        <div className="kicker">
          {symbol}
          {meta && <> · {meta.exchange}</>}
          {profile?.kind && <> · {profile.kind}</>}
        </div>
        <h1>{profile?.name || meta?.name || symbol}</h1>
        <div className="quote-price">
          <b>{fmtPrice(meta?.price, meta?.currency)}</b>
          {ch && (
            <span className={ch.abs >= 0 ? "up" : "down"}>
              {ch.abs >= 0 ? "+" : ""}
              {ch.abs.toFixed(2)} · {fmtPct(ch.pct)}
            </span>
          )}
        </div>
        <div className="quote-actions">
          <button onClick={() => (fav ? removeFavourite(symbol) : addFavourite(symbol, profile?.name || meta?.name))}>
            {fav ? "★ In watchlist" : "☆ Add to watchlist"}
          </button>
          <button onClick={() => openPanel("chart")}>Chart</button>
          {meta && (
            <span className="muted quote-time">
              Last trade {new Date(meta.time).toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })} · delayed
            </span>
          )}
        </div>
      </header>

      <section>
        <RangeBar label="Day" lo={meta?.day_low ?? null} hi={meta?.day_high ?? null} v={meta?.price ?? null} />
        <RangeBar label="52 wk" lo={meta?.low_52w ?? null} hi={meta?.high_52w ?? null} v={meta?.price ?? null} />
      </section>

      <section className="figures quote-stats">
        {stats.map(([k, v]) => (
          <div key={k} className="figure">
            <div className="fig-label">{k}</div>
            <div className="fig-value small">{v}</div>
          </div>
        ))}
      </section>

      {profile?.target_mean && (
        <p className="analyst">
          Analysts' mean target <b>{fmtPrice(profile.target_mean)}</b>
          {upside != null && <span className={upside >= 0 ? "up" : "down"}> ({fmtPct(upside)})</span>}
          {profile.recommendation && <> · consensus “{profile.recommendation.replace("_", " ")}”</>}
          {profile.analysts && <> · {profile.analysts} analysts</>}
        </p>
      )}

      {!profile && !profileErr && <Loader compact label="Loading fundamentals…" />}
      {profileErr && <p className="err">Fundamentals unavailable: {profileErr}</p>}

      {profile && (profile.sector || profile.summary) && (
        <section className="profile">
          <div className="section-title">Profile</div>
          <p className="profile-line">
            {[profile.sector, profile.industry].filter(Boolean).join(" · ")}
            {profile.employees && <> · {fmtBig(profile.employees)} employees</>}
          </p>
          {profile.country && (
            <p className="profile-line">
              Headquarters: {profile.city && <>{profile.city}, </>}
              {iso ? (
                <button
                  className="link"
                  onClick={() => {
                    setSelection([iso]);
                    setFocus(iso);
                    flyTo(iso);
                    openPanel("globe");
                  }}
                >
                  {countryName(iso)} — show on globe
                </button>
              ) : (
                profile.country
              )}
            </p>
          )}
          {profile.summary && (
            <p className={"summary" + (expanded ? "" : " clamp")} onClick={() => setExpanded(!expanded)}>
              {profile.summary}
            </p>
          )}
          {profile.website && (
            <button className="link" onClick={() => openUrl(profile.website)}>
              {profile.website.replace(/^https?:\/\/(www\.)?/, "")} ↗
            </button>
          )}
        </section>
      )}

      <CommodityExposure symbol={symbol} />

      <section>
        <div className="section-title">Related news</div>
        {!news.length && <p className="muted">No recent stories.</p>}
        <ol className="news-list flush">
          {news.map((n) => (
            <li key={n.url} onClick={() => openUrl(n.url)}>
              <div className="news-meta">
                <span className="news-source">{n.publisher}</span>
                <span className="news-ago">{fmtAgo(n.published)}</span>
              </div>
              <div className="news-title">{n.title}</div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
