// Country dossier: the focused country's stock market, currency, what it
// sells, who it trades with and how much it is in the news, in one place.
import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import { useStoreApi } from "../state/store";
import { api, type NewsItem } from "../lib/api";
import { countryName } from "../lib/countries";
import { chapterName, iso3ToCt, type Products } from "../lib/flows";
import { useTrade } from "../lib/flowHooks";
import { fmtBig, fmtPrice } from "../lib/markets";
import { fmtAgo } from "../lib/format";
import { COUNTRY_CURRENCY, COUNTRY_ETF, fxSymbol, worldApi, type Perf, type Period } from "../lib/worldMarkets";
import { mentions } from "../globe/modes";
import { openPanel } from "../workspace/dock";
import { Loader } from "../components/Loader";

const SHOWN: Period[] = ["1D", "1M", "YTD", "1Y"];


function usePromise<T>(key: string | null, load: () => Promise<T>) {
  const [s, set] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    set({ data: null, error: null });
    if (!key) return;
    let alive = true;
    load().then((data) => alive && set({ data, error: null }), (e) => alive && set({ data: null, error: String(e) }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return s;
}


export function CountryDossier({ iso3 }: { iso3: string }) {
  const store = useStoreApi();
  const etf = COUNTRY_ETF[iso3];
  const ccy = COUNTRY_CURRENCY[iso3];
  const syms = [etf, ccy && fxSymbol(ccy)].filter(Boolean) as string[];
  const perf = usePromise(syms.length ? syms.join(",") : null, () => worldApi.perf(syms));
  const ct = iso3ToCt(iso3);
  const products = usePromise(ct != null ? `p${ct}` : null, () => invoke<Products>("country_products", { reporter: ct }));
  const trade = useTrade(iso3);
  const news = usePromise("wire", () => api.news([], null));

  const bySym = new Map<string, Perf>((perf.data ?? []).map((p) => [p.symbol, p]));
  const fund = etf ? bySym.get(etf) : undefined;
  const fx = ccy ? bySym.get(fxSymbol(ccy)) : undefined;
  // USD per unit gains when units per USD fall.
  const fxStrength = (p: Period) => {
    const c = fx?.changes[p];
    return c == null ? undefined : 100 / (1 + c / 100) - 100;
  };
  const stories: NewsItem[] = (news.data?.items ?? []).filter((n) => mentions(iso3, `${n.title} ${n.summary}`));

  const chart = (sym: string) => {
    store.getState().setSymbol(sym);
    openPanel("chart");
  };

  return (
    <section className="dossier">
      <div className="section-title">Markets and trade</div>

      <table className="grid-table dense dossier-mkts">
        <thead>
          <tr>
            <th />
            <th className="num">Last</th>
            {SHOWN.map((p) => (
              <th key={p} className="num">{p}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className={etf ? "clickable" : ""} onClick={() => etf && chart(etf)} title={etf ? `Chart ${etf}` : undefined}>
            <td>Stocks <span className="muted">{etf ? `· ${etf}` : "· no US-listed fund"}</span></td>
            <td className="num">{fund?.price != null ? fmtPrice(fund.price) : etf && !perf.data ? "…" : "–"}</td>
            {SHOWN.map((p) => <PctCell key={p} v={fund?.changes[p]} />)}
          </tr>
          <tr className={ccy && ccy !== "USD" ? "clickable" : ""} onClick={() => ccy && chart(fxSymbol(ccy))} title={ccy ? `Chart USD/${ccy}` : undefined}>
            <td>
              Currency <span className="muted">· {iso3 === "USA" ? "US dollar (the base)" : ccy ? `${ccy} vs USD` : "unknown"}</span>
            </td>
            <td className="num">{fx?.price != null ? fmtPrice(fx.price) : ccy && !perf.data ? "…" : "–"}</td>
            {SHOWN.map((p) => <PctCell key={p} v={fxStrength(p)} />)}
          </tr>
        </tbody>
      </table>
      <p className="muted small-note">Stocks: country fund in dollars. Currency: + means it gained on the dollar; "Last" is units per dollar.</p>

      <div className="section-title sub">What it sells</div>
      {products.error && <p className="err">{products.error}</p>}
      {!products.data && !products.error && <Loader compact label="UN Comtrade: exports by product…" />}
      {products.data && (
        <>
          <table className="grid-table dense">
            <tbody>
              {products.data.rows.slice(0, 7).map((r) => {
                const share = r.value / products.data!.total;
                return (
                  <tr key={r.code} title={r.desc}>
                    <td>{chapterName(r.code, r.desc)}</td>
                    <td className="bar-col"><i style={{ width: `${(share / (products.data!.rows[0].value / products.data!.total)) * 100}%`, background: "var(--vermilion)" }} /></td>
                    <td className="num">{(share * 100).toFixed(1)}%</td>
                    <td className="num">${fmtBig(r.value)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted small-note">
            Goods exports ${fmtBig(products.data.total)} in {products.data.year} · UN Comtrade, HS chapters
          </p>
        </>
      )}

      <div className="section-title sub">Who it trades with</div>
      {trade.error && <p className="err">{trade.error}</p>}
      {trade.loading && <Loader compact label="UN Comtrade: partners…" />}
      {trade.data && (
        <div className="dossier-partners">
          {(["exports", "imports"] as const).map((k) => {
            const d = trade.data![k];
            return (
              <div key={k}>
                <div className="dp-head">
                  {k === "exports" ? "Sells to" : "Buys from"} <span className="muted">· ${fmtBig(d.total)}{d.year ? ` · ${d.year}` : ""}</span>
                </div>
                <ol>
                  {d.partners.slice(0, 5).map((p) => (
                    <li key={p.iso3} onClick={() => store.getState().select(p.iso3, "replace")} title="Select on the globe">
                      <span>{countryName(p.iso3)}</span>
                      <span className="num">{(p.share * 100).toFixed(1)}%</span>
                    </li>
                  ))}
                </ol>
              </div>
            );
          })}
        </div>
      )}

      <div className="section-title sub">
        In the news <span className="muted">· {news.data ? `${stories.length} of ${news.data.items.length} stories on the wire` : "…"}</span>
      </div>
      {!news.data && !news.error && <Loader compact label="Reading the wire…" />}
      {news.data && !stories.length && <p className="muted">Not in the current headlines.</p>}
      <ol className="news-list flush">
        {stories.slice(0, 4).map((n) => (
          <li key={n.id} onClick={() => openUrl(n.url)}>
            <div className="news-meta">
              <span className="news-source">{n.source}</span>
              <span className="news-ago">{fmtAgo(n.published)}</span>
            </div>
            <div className="news-title">{n.title}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function PctCell({ v }: { v: number | undefined }) {
  return (
    <td className={"num " + (v == null ? "muted" : v >= 0 ? "up" : "down")}>{v == null ? "–" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`}</td>
  );
}
