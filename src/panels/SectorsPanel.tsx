// Sector heatmap: the 11 S&P 500 sectors (sized by their rough index weight)
// and a grid of industries, coloured by performance over the chosen period.
import { useCsv } from "../lib/csvExport";
import { useEffect, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { useStore, useStoreApi } from "../state/store";
import { PERIODS, worldApi, type Perf } from "../lib/worldMarkets";
import * as C from "../lib/color";
import { EChart } from "../charts/EChart";
import { Loader } from "../components/Loader";
import { openPanel } from "../workspace/dock";

/** SPDR sector funds with approximate S&P 500 weights (%), for tile area. */
const SECTORS: { symbol: string; name: string; weight: number }[] = [
  { symbol: "XLK", name: "Technology", weight: 32 },
  { symbol: "XLF", name: "Financials", weight: 13 },
  { symbol: "XLY", name: "Consumer discretionary", weight: 10.5 },
  { symbol: "XLV", name: "Health care", weight: 10 },
  { symbol: "XLC", name: "Communication", weight: 9.5 },
  { symbol: "XLI", name: "Industrials", weight: 8.5 },
  { symbol: "XLP", name: "Consumer staples", weight: 5.5 },
  { symbol: "XLE", name: "Energy", weight: 3.2 },
  { symbol: "XLU", name: "Utilities", weight: 2.4 },
  { symbol: "XLRE", name: "Real estate", weight: 2.1 },
  { symbol: "XLB", name: "Materials", weight: 1.9 },
];

const INDUSTRIES: { symbol: string; name: string }[] = [
  { symbol: "SMH", name: "Semiconductors" },
  { symbol: "IGV", name: "Software" },
  { symbol: "CIBR", name: "Cybersecurity" },
  { symbol: "BOTZ", name: "Robotics & AI" },
  { symbol: "KBE", name: "Banks" },
  { symbol: "KRE", name: "Regional banks" },
  { symbol: "KIE", name: "Insurance" },
  { symbol: "XBI", name: "Biotech" },
  { symbol: "IHI", name: "Medical devices" },
  { symbol: "ITA", name: "Aerospace & defence" },
  { symbol: "IYT", name: "Transport" },
  { symbol: "JETS", name: "Airlines" },
  { symbol: "XHB", name: "Homebuilders" },
  { symbol: "XRT", name: "Retail" },
  { symbol: "PEJ", name: "Leisure" },
  { symbol: "XOP", name: "Oil & gas producers" },
  { symbol: "OIH", name: "Oil services" },
  { symbol: "TAN", name: "Solar" },
  { symbol: "URA", name: "Uranium" },
  { symbol: "XME", name: "Metals & mining" },
  { symbol: "GDX", name: "Gold miners" },
  { symbol: "LIT", name: "Lithium & batteries" },
  { symbol: "PAVE", name: "Infrastructure" },
  { symbol: "MOO", name: "Agribusiness" },
];

/** Size, style and other assets, for context. */
const BENCH: { symbol: string; name: string }[] = [
  { symbol: "SPY", name: "S&P 500" },
  { symbol: "RSP", name: "S&P 500 equal weight" },
  { symbol: "QQQ", name: "Nasdaq 100" },
  { symbol: "IWM", name: "Small caps" },
  { symbol: "VUG", name: "Growth" },
  { symbol: "VTV", name: "Value" },
  { symbol: "TLT", name: "Long Treasuries" },
  { symbol: "HYG", name: "High-yield bonds" },
  { symbol: "GLD", name: "Gold" },
  { symbol: "UUP", name: "US dollar" },
];

const ALL = [...SECTORS, ...INDUSTRIES, ...BENCH].map((s) => s.symbol);

/** Diverging colour for a change, symmetric around zero. */
function divColor(v: number | undefined, maxAbs: number) {
  if (v == null) return C.NO_DATA;
  const n = C.DIV.length;
  const t = Math.max(-1, Math.min(1, v / (maxAbs || 1)));
  // DIV runs red (falls) → neutral → teal (gains).
  return C.DIV[Math.round(((t + 1) / 2) * (n - 1))];
}
/** Readable text on a tile. */
function inkOn(hex: string) {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#161513" : "#F7F2E8";
}
const pct = (v: number | undefined) => (v == null ? "–" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`);

export function SectorsPanel() {
  const store = useStoreApi();
  const period = useStore((s) => s.marketPeriod);
  const setPeriod = useStore((s) => s.setMarketPeriod);
  const [data, setData] = useState<Map<string, Perf> | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    worldApi.perf(ALL).then(
      (rows) => alive && setData(new Map(rows.map((r) => [r.symbol, r]))),
      (e) => alive && setErr(String(e)),
    );
    return () => {
      alive = false;
    };
  }, []);

  const ch = (sym: string) => data?.get(sym)?.changes[period];
  useCsv("sectors", () =>
    data
      ? {
          name: "sectors",
          columns: ["group", "symbol", "name", "price", ...PERIODS.map((p) => `change_${p}_pct`)],
          rows: (
            [["Sector", SECTORS], ["Industry", INDUSTRIES], ["Benchmark", BENCH]] as [string, { symbol: string; name: string }[]][]
          ).flatMap(([g, list]) => list.map((s) => [g, s.symbol, s.name, data.get(s.symbol)?.price, ...PERIODS.map((p) => data.get(s.symbol)?.changes[p])])),
        }
      : null,
  );
  // One colour scale for the whole panel: the 90th percentile of moves.
  const maxAbs = useMemo(() => {
    const vals = ALL.map(ch).filter((v): v is number => v != null).map(Math.abs).sort((a, b) => a - b);
    return vals[Math.floor(vals.length * 0.9)] ?? 1;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, period]);

  const open = (sym: string) => {
    store.getState().setSymbol(sym);
    openPanel("chart");
  };

  const treemap = useMemo((): EChartsOption | null => {
    if (!data) return null;
    return {
      tooltip: {
        formatter: (p) => {
          const d = (p as unknown as { data: { symbol: string; name: string; value: number } }).data;
          return `<b>${d.name}</b> · ${d.symbol}<br/>${pct(ch(d.symbol))} over ${period}<br/><span style="opacity:.7">≈${d.value}% of the S&P 500</span>`;
        },
      },
      series: [
        {
          type: "treemap",
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          width: "100%",
          height: "100%",
          top: 0,
          left: 0,
          itemStyle: { borderColor: C.PAPER, borderWidth: 2, gapWidth: 2 },
          label: {
            show: true,
            formatter: (p) => {
              const d = (p as unknown as { data: { symbol: string; name: string } }).data;
              return `{n|${d.name}}\n{v|${pct(ch(d.symbol))}}`;
            },
            rich: {
              n: { fontFamily: "IBM Plex Sans Condensed", fontSize: 12, fontWeight: 600, lineHeight: 16 },
              v: { fontFamily: "IBM Plex Mono", fontSize: 13, lineHeight: 18 },
            },
          },
          data: SECTORS.map((s) => {
            const bg = divColor(ch(s.symbol), maxAbs);
            return { name: s.name, symbol: s.symbol, value: s.weight, itemStyle: { color: bg }, label: { color: inkOn(bg) } };
          }),
        },
      ],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, period, maxAbs]);

  const tiles = (list: { symbol: string; name: string }[]) => (
    <div className="sector-tiles">
      {list.map((s) => {
        const v = ch(s.symbol);
        const bg = divColor(v, maxAbs);
        return (
          <button key={s.symbol} className="sector-tile" style={{ background: bg, color: inkOn(bg) }} onClick={() => open(s.symbol)} title={`Chart ${s.symbol}`}>
            <span className="st-name">{s.name}</span>
            <span className="st-sym">{s.symbol}</span>
            <span className="st-val">{pct(v)}</span>
          </button>
        );
      })}
    </div>
  );

  const ranked = SECTORS.map((s) => ({ ...s, v: ch(s.symbol) })).filter((s) => s.v != null).sort((a, b) => b.v! - a.v!);

  return (
    <div className="panel sectors">
      <div className="toolbar">
        <div className="seg">
          {PERIODS.map((p) => (
            <button key={p} className={period === p ? "on" : ""} onClick={() => setPeriod(p)}>
              {p}
            </button>
          ))}
        </div>
        {ranked.length > 1 && (
          <span className="muted sector-lead">
            Leading: <b>{ranked[0].name}</b> {pct(ranked[0].v)} · lagging: <b>{ranked[ranked.length - 1].name}</b> {pct(ranked[ranked.length - 1].v)}
          </span>
        )}
      </div>
      {!data && !err && <Loader label="Loading sector funds…" />}
      {err && <p className="err pad">{err}</p>}
      {data && treemap && (
        <div className="scroll sectors-body">
          <div className="section-title">S&amp;P 500 sectors <span className="muted">· area ≈ index weight</span></div>
          <EChart option={treemap} className="chart sector-map" />
          <div className="section-title">Industries</div>
          {tiles(INDUSTRIES)}
          <div className="section-title">Benchmarks</div>
          {tiles(BENCH)}
          <p className="muted small-note">
            US-listed funds, total change over {period} · Yahoo Finance, ~15 min delay · colour scale ±{maxAbs.toFixed(1)}% · click a tile to chart it
          </p>
        </div>
      )}
    </div>
  );
}
