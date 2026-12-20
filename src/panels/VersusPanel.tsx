// Head to head: two countries side by side — key figures, the trade between
// them and their markets. Uses the first two selected countries.
import { useEffect, useState } from "react";
import { useStore, useStoreApi } from "../state/store";
import { useIndicators } from "../lib/hooks";
import { latest, type IndicatorData } from "../lib/api";
import { BY_ISO, countryName } from "../lib/countries";
import { metricByCode } from "../lib/metrics";
import { fmtValue } from "../lib/format";
import { useTrade } from "../lib/flowHooks";
import { FLOW_COLORS, type Partners } from "../lib/flows";
import { fmtBig, fmtPrice } from "../lib/markets";
import { COUNTRY_CURRENCY, COUNTRY_ETF, fxSymbol, worldApi, type Perf, type Period } from "../lib/worldMarkets";
import { SERIES } from "../lib/color";
import { openPanel } from "../workspace/dock";
import { useCsv } from "../lib/csvExport";
import { Loader } from "../components/Loader";
import { CountrySearch } from "../components/CountrySearch";

const CODES = [
  "SP.POP.TOTL", "NY.GDP.MKTP.CD", "NY.GDP.PCAP.CD", "NY.GDP.MKTP.KD.ZG", "FP.CPI.TOTL.ZG", "SL.UEM.TOTL.ZS",
  "GC.DOD.TOTL.GD.ZS", "NE.TRD.GNFS.ZS", "BN.CAB.XOKA.GD.ZS", "MS.MIL.XPND.GD.ZS", "SP.DYN.LE00.IN",
  "SP.DYN.TFRT.IN", "SI.POV.GINI", "IT.NET.USER.ZS", "EG.FEC.RNEW.ZS", "EN.GHG.CO2.PC.CE.AR5",
];
const SHOWN: Period[] = ["1D", "1M", "YTD", "1Y"];

function rankOf(d: IndicatorData, iso: string): number | null {
  const vals: [string, number][] = [];
  for (const c of BY_ISO.keys()) {
    const l = latest(d.series[c]);
    if (l) vals.push([c, l[1]]);
  }
  vals.sort((a, b) => b[1] - a[1]);
  const i = vals.findIndex(([c]) => c === iso);
  return i < 0 ? null : i + 1;
}

/** Trade between a and b from a's own report: exports to and imports from b. */
function bilateral(t: { exports: Partners; imports: Partners } | null, b: string) {
  if (!t) return null;
  const find = (p: Partners) => {
    const i = p.partners.findIndex((x) => x.iso3 === b);
    return i < 0 ? null : { ...p.partners[i], rank: i + 1, year: p.year };
  };
  return { exp: find(t.exports), imp: find(t.imports) };
}

export function VersusPanel() {
  const store = useStoreApi();
  const selection = useStore((s) => s.selection);
  const [a, b] = selection;
  const pair = a && b ? [a, b] : [];
  const ind = useIndicators(pair.length ? CODES : []);
  const tradeA = useTrade(a && b ? a : null);
  const tradeB = useTrade(a && b && !tradeA.loading ? b : null);

  const syms = pair.flatMap((c) => [COUNTRY_ETF[c], COUNTRY_CURRENCY[c] && COUNTRY_CURRENCY[c] !== "USD" ? fxSymbol(COUNTRY_CURRENCY[c]) : null]).filter(Boolean) as string[];
  const [perf, setPerf] = useState<Map<string, Perf>>(new Map());
  const symKey = syms.join(",");
  useEffect(() => {
    setPerf(new Map());
    if (!syms.length) return;
    let alive = true;
    worldApi.perf(syms).then((rows) => alive && setPerf(new Map(rows.map((r) => [r.symbol, r]))), () => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symKey]);

  const row = (code: string) => {
    const d = ind.data[code];
    const m = metricByCode(code);
    const va = d && a ? latest(d.series[a]) : undefined;
    const vb = d && b ? latest(d.series[b]) : undefined;
    return { code, m, d, va, vb, ra: d && a ? rankOf(d, a) : null, rb: d && b ? rankOf(d, b) : null };
  };
  const rows = pair.length ? CODES.map(row) : [];

  useCsv("versus", () =>
    a && b
      ? {
          name: `head-to-head-${countryName(a)}-${countryName(b)}`,
          columns: ["metric", `${countryName(a)} value`, `${countryName(a)} year`, `${countryName(a)} rank`, `${countryName(b)} value`, `${countryName(b)} year`, `${countryName(b)} rank`],
          rows: rows.map((r) => [r.m?.label ?? r.code, r.va?.[1], r.va?.[0], r.ra, r.vb?.[1], r.vb?.[0], r.rb]),
        }
      : null,
  );

  // Either side can be changed here; the pair is the first two of the selection.
  const setSide = (side: 0 | 1, iso: string) => {
    const cur: (string | null)[] = [a ?? null, b ?? null];
    cur[side] = iso;
    if (cur[1 - side] === iso) cur[1 - side] = null;
    store.getState().setSelection(cur.filter(Boolean) as string[]);
  };
  const pickers = (
    <div className="toolbar vs-pickers">
      <CountrySearch className="vs-pick" placeholder={a ? `${countryName(a)} · change…` : "First country…"} onPick={(iso) => setSide(0, iso)} />
      <span className="muted">vs</span>
      <CountrySearch className="vs-pick" placeholder={b ? `${countryName(b)} · change…` : "Second country…"} onPick={(iso) => setSide(a ? 1 : 0, iso)} />
    </div>
  );

  if (!a || !b)
    return (
      <div className="panel versus">
        {pickers}
        <p className="pad muted">
          Pick two countries above to compare them head to head. You can also Ctrl+click a second country on a linked globe, or type{" "}
          <code>VS FRA DEU</code> in the command bar.
        </p>
      </div>
    );

  const colA = SERIES[0], colB = SERIES[1];
  const ab = bilateral(tradeA.data, b);
  const ba = bilateral(tradeB.data, a);
  const route = (reporter: string, partner: string, flow: "X" | "M") => {
    const s = store.getState();
    s.setRoute({ reporter, partner, flow });
    s.setFocus(reporter);
    s.setFlowsTab("trade");
    openPanel("flows");
  };
  const pct = (v: number | undefined) =>
    v == null ? <td className="num muted">–</td> : <td className={`num ${v >= 0 ? "up" : "down"}`}>{`${v >= 0 ? "+" : ""}${v.toFixed(1)}%`}</td>;
  // Units per dollar fall when the currency gains.
  const fxGain = (c: number | undefined) => (c == null ? undefined : 100 / (1 + c / 100) - 100);
  const loadingFigures = Object.keys(ind.data).length < CODES.length && Object.keys(ind.errors).length + Object.keys(ind.data).length < CODES.length;

  return (
    <div className="panel versus scroll">
      {pickers}
      <header className="vs-head">
        <h2>
          <span style={{ borderColor: colA }}>{countryName(a)}</span>
          <i>vs</i>
          <span style={{ borderColor: colB }}>{countryName(b)}</span>
        </h2>
        {selection.length > 2 && <p className="muted small-note">The first two of the {selection.length} selected countries.</p>}
      </header>

      <div className="section-title">Key figures</div>
      {loadingFigures && <p className="muted small-note">Loading figures from the World Bank…</p>}
      <table className="grid-table dense vs-table">
        <thead>
          <tr>
            <th />
            <th className="num">{countryName(a)}</th>
            <th className="vs-bar-col" />
            <th className="num">{countryName(b)}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const x = r.va?.[1], y = r.vb?.[1];
            const max = Math.max(Math.abs(x ?? 0), Math.abs(y ?? 0)) || 1;
            return (
              <tr key={r.code} className="clickable" title="Map this metric" onClick={() => store.getState().setMetric(r.code)}>
                <td>{r.m?.label}</td>
                <td className="num">
                  {x != null ? fmtValue(x, r.m?.unit) : "–"}
                  <small>{r.va ? ` ${r.va[0]}${r.ra ? ` · #${r.ra}` : ""}` : ""}</small>
                </td>
                <td className="vs-bar-col">
                  <span className="vs-bars">
                    <i style={{ width: `${(Math.abs(x ?? 0) / max) * 50}%`, background: colA }} />
                    <b style={{ width: `${(Math.abs(y ?? 0) / max) * 50}%`, background: colB }} />
                  </span>
                </td>
                <td className="num">
                  {y != null ? fmtValue(y, r.m?.unit) : "–"}
                  <small>{r.vb ? ` ${r.vb[0]}${r.rb ? ` · #${r.rb}` : ""}` : ""}</small>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small-note">Latest year each, World Bank; # is the rank among all countries (highest first). Click a row to map it.</p>

      <div className="section-title">Trade between them</div>
      {tradeA.loading && <Loader label={`Asking UN Comtrade for ${countryName(a)}'s trade…`} />}
      {tradeA.error && <p className="err">{tradeA.error}</p>}
      {tradeA.data && (
        <table className="grid-table dense vs-trade">
          <tbody>
            {[
              { from: a, to: b, side: ab?.exp, reporter: a, flow: "X" as const, color: FLOW_COLORS.exports, of: `of ${countryName(a)}'s exports` },
              { from: b, to: a, side: ab?.imp, reporter: a, flow: "M" as const, color: FLOW_COLORS.imports, of: `of ${countryName(a)}'s imports` },
            ].map((t) => (
              <tr key={t.flow} className={t.side ? "clickable" : ""} title={t.side ? "What is traded on this route" : undefined} onClick={() => t.side && route(t.reporter, b, t.flow)}>
                <td>
                  <i className="vs-dot" style={{ background: t.color }} /> {countryName(t.from)} → {countryName(t.to)}
                </td>
                <td className="num">{t.side ? `$${fmtBig(t.side.value)}` : "–"}</td>
                <td className="muted">
                  {t.side ? `${(t.side.share * 100).toFixed(1)}% ${t.of} · partner #${t.side.rank} · ${t.side.year}` : `not among ${countryName(a)}'s reported partners`}
                </td>
                <td className="muted">{t.side ? "products →" : ""}</td>
              </tr>
            ))}
            {ab?.exp && ab?.imp && (
              <tr>
                <td>Balance for {countryName(a)}</td>
                <td className={`num ${ab.exp.value >= ab.imp.value ? "up" : "down"}`}>
                  {ab.exp.value >= ab.imp.value ? "+" : "−"}${fmtBig(Math.abs(ab.exp.value - ab.imp.value))}
                </td>
                <td className="muted" colSpan={2}>
                  {ab.exp.value >= ab.imp.value ? "surplus" : "deficit"} with {countryName(b)}
                </td>
              </tr>
            )}
            {ba?.exp && (
              <tr className="clickable" title="What is traded on this route" onClick={() => route(b, a, "X")}>
                <td className="muted">As {countryName(b)} reports it</td>
                <td className="num muted">${fmtBig(ba.exp.value)}</td>
                <td className="muted">
                  exports to {countryName(a)}: {(ba.exp.share * 100).toFixed(1)}% of {countryName(b)}'s exports · partner #{ba.exp.rank}
                </td>
                <td className="muted">products →</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      <p className="muted small-note">All goods, UN Comtrade. The two countries' own figures rarely match exactly (timing, valuation, re-exports).</p>

      <div className="section-title">Markets</div>
      <table className="grid-table dense">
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
          {pair.flatMap((c) => {
            const etf = COUNTRY_ETF[c];
            const ccy = COUNTRY_CURRENCY[c];
            const f = etf ? perf.get(etf) : undefined;
            const fx = ccy && ccy !== "USD" ? perf.get(fxSymbol(ccy)) : undefined;
            const chart = (sym: string) => (store.getState().setSymbol(sym), openPanel("chart"));
            return [
              <tr key={c + "s"} className={etf ? "clickable" : ""} onClick={() => etf && chart(etf)}>
                <td>
                  {countryName(c)} stocks <span className="muted">{etf ? `· ${etf}` : "· no US-listed fund"}</span>
                </td>
                <td className="num">{f?.price != null ? fmtPrice(f.price) : "–"}</td>
                {SHOWN.map((p) => <PctCell key={p} v={f?.changes[p]} render={pct} />)}
              </tr>,
              <tr key={c + "c"} className={fx ? "clickable" : ""} onClick={() => ccy && ccy !== "USD" && chart(fxSymbol(ccy))}>
                <td>
                  {countryName(c)} currency <span className="muted">· {ccy === "USD" ? "the dollar itself" : ccy ? `${ccy} vs USD` : "unknown"}</span>
                </td>
                <td className="num">{fx?.price != null ? fmtPrice(fx.price) : "–"}</td>
                {SHOWN.map((p) => <PctCell key={p} v={fxGain(fx?.changes[p])} render={pct} />)}
              </tr>,
            ];
          })}
        </tbody>
      </table>
      <p className="muted small-note">Stocks: country fund in dollars. Currency: + means it gained on the dollar. Click a row to chart it.</p>
    </div>
  );
}

function PctCell({ v, render }: { v: number | undefined; render: (v: number | undefined) => React.ReactElement }) {
  return render(v);
}
