// What a country sells (a treemap of its exports by product) and where it
// depends on one supplier for what it buys. UN Comtrade, HS 4 digits.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { EChartsOption } from "echarts";
import { useStoreApi } from "../state/store";
import { countryName } from "../lib/countries";
import { chapterName, ctToIso3, type Products } from "../lib/flows";
import { fmtBig } from "../lib/markets";
import { PAPER, SERIES } from "../lib/color";
import { openPanel } from "../workspace/dock";
import { EChart } from "../charts/EChart";
import { Loader } from "../components/Loader";

/** "Motor cars and other motor vehicles; principally designed…" → its first clause. */
export const shortDesc = (d: string) => {
  const s = d.split(/;|, (?:whether|including|n\.e\.c|other than|excluding)/)[0].trim();
  return s.length > 44 ? s.slice(0, 42).replace(/[ ,]+\S*$/, "") + "…" : s;
};

/** Opens a product in the Flows Product tab. */
function showProduct(store: ReturnType<typeof useStoreApi>, code: string) {
  store.getState().setProduct(code);
  openPanel("flows");
}

export function ExportsTreemap({ data }: { data: Products }) {
  const store = useStoreApi();
  const option: EChartsOption = useMemo(() => {
    const chapters = new Map<string, { name: string; value: number; children: { name: string; value: number; code: string }[] }>();
    for (const r of data.rows) {
      const ch = r.code.slice(0, 2);
      // Chapter 99: trade not specified (confidential, low-value parcels…).
      if (ch === "99") continue;
      const c = chapters.get(ch) ?? { name: chapterName(ch, ""), value: 0, children: [] };
      c.value += r.value;
      c.children.push({ name: shortDesc(r.desc), value: r.value, code: r.code });
      chapters.set(ch, c);
    }
    const list = [...chapters.values()].sort((a, b) => b.value - a.value);
    // Every chapter keeps its box; small ones simply go without a title.
    const shown = list;
    return {
      tooltip: {
        formatter: (p: unknown) => {
          const d = (p as { data: { name: string; value: number; code?: string } }).data;
          return `${d.code ? `HS ${d.code} · ` : ""}${d.name}<br/><b>$${fmtBig(d.value)}</b> · ${((d.value / data.total) * 100).toFixed(1)}% of exports${d.code ? "<br/><i>Click to see it worldwide</i>" : ""}`;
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
          data: shown.map((c, i) => ({ ...c, itemStyle: { color: SERIES[(i + 1) % SERIES.length] } })),
          levels: [
            // The invisible root, then chapters, then products.
            { itemStyle: { borderWidth: 0, gapWidth: 3 } },
            {
              itemStyle: { borderColor: PAPER, borderWidth: 2, gapWidth: 2 },
              upperLabel: { show: true, height: 15, color: "#fff", fontSize: 10, fontWeight: 600, textBorderColor: "rgba(0,0,0,.55)", textBorderWidth: 2, overflow: "truncate" },
            },
            {
              itemStyle: { borderColor: PAPER, borderWidth: 0.5, gapWidth: 0 },
              colorSaturation: [0.35, 0.6],
              // Only products big enough to read get a name; the rest show on hover.
              label: {
                fontSize: 10,
                color: "#fff",
                textBorderColor: "rgba(0,0,0,.55)",
                textBorderWidth: 2,
                overflow: "truncate",
                formatter: (p: unknown) => {
                  const d = p as { value: number; name: string };
                  return d.value / data.total >= 0.03 ? `${d.name}\n${((d.value / data.total) * 100).toFixed(1)}%` : "";
                },
              },
            },
          ],
        },
      ],
    } as EChartsOption;
  }, [data]);
  return (
    <>
      <EChart
        option={option}
        className="chart exports-treemap"
        onEvents={{ click: (p: unknown) => { const code = (p as { data?: { code?: string } }).data?.code; if (code) showProduct(store, code); } }}
      />
      <p className="muted small-note">
        Goods exports ${fmtBig(data.total)} in {data.year} · UN Comtrade, HS 4 digits · click a product to see who else sells it
      </p>
    </>
  );
}

interface Dependencies {
  year: number;
  total: number;
  rows: { code: string; desc: string; value: number; suppliers: { partner: number; value: number }[]; count: number }[];
}
const depMemo = new Map<number, Promise<Dependencies>>();
const loadDeps = (ct: number) => {
  let p = depMemo.get(ct);
  if (!p) {
    p = invoke<Dependencies>("country_dependencies", { reporter: ct });
    depMemo.set(ct, p);
    p.catch(() => depMemo.delete(ct));
  }
  return p;
};

/** Imports where one supplier provides more than half. */
export function Dependencies({ ct, iso3 }: { ct: number; iso3: string }) {
  const store = useStoreApi();
  const [st, setSt] = useState<{ ct: number; data: Dependencies | null; error: string | null; busy: boolean } | null>(null);
  const [min, setMin] = useState(0.5);
  const mine = st?.ct === ct ? st : null;
  const load = () => {
    setSt({ ct, data: null, error: null, busy: true });
    loadDeps(ct).then(
      (data) => setSt((s) => (s?.ct === ct ? { ct, data, error: null, busy: false } : s)),
      (e) => setSt((s) => (s?.ct === ct ? { ct, data: null, error: String(e), busy: false } : s)),
    );
  };
  // Already loaded this session: show at once.
  useEffect(() => {
    if (depMemo.has(ct)) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ct]);

  if (!mine)
    return (
      <p className="muted">
        <button className="chip" onClick={load} title="About four UN Comtrade requests, then kept for a week">
          Check import dependencies
        </button>{" "}
        Products where one supplier provides most of what {countryName(iso3)} buys.
      </p>
    );
  if (mine.busy) return <Loader compact label="UN Comtrade: who supplies its 150 largest imports…" />;
  if (mine.error) return <p className="err">{mine.error}</p>;
  const d = mine.data!;
  const rows = d.rows
    .map((r) => ({ ...r, top: r.suppliers[0], share: r.suppliers[0] ? r.suppliers[0].value / r.value : 0 }))
    .filter((r) => r.top && r.share >= min)
    .sort((a, b) => b.value - a.value);
  const bySupplier = new Map<number, { n: number; value: number }>();
  for (const r of rows) {
    const e = bySupplier.get(r.top.partner) ?? { n: 0, value: 0 };
    e.n++;
    e.value += r.top.value;
    bySupplier.set(r.top.partner, e);
  }
  const suppliers = [...bySupplier.entries()].sort((a, b) => b[1].value - a[1].value);
  return (
    <>
      <div className="dep-controls">
        <span className="muted">One supplier provides at least</span>
        {[0.5, 0.7, 0.9].map((v) => (
          <button key={v} className={`chip${min === v ? " on" : ""}`} onClick={() => setMin(v)}>
            {v * 100}%
          </button>
        ))}
      </div>
      {suppliers.length > 0 && (
        <p className="dep-summary">
          {rows.length} of its 150 largest imports.{" "}
          {suppliers.slice(0, 5).map(([ct2, e]) => {
            const iso = ctToIso3(ct2);
            return (
              <button key={ct2} className="chip" onClick={() => iso && (store.getState().select(iso, "replace"), store.getState().flyTo(iso))} title="Show this country (and fly the linked globe to it)">
                {iso ? countryName(iso) : ct2} <b>{e.n}</b>
              </button>
            );
          })}
        </p>
      )}
      {!rows.length && <p className="muted">No product among its 150 largest imports comes {min * 100}% from one country.</p>}
      <table className="grid-table dense dep-table">
        <tbody>
          {rows.slice(0, 25).map((r) => {
            const iso = ctToIso3(r.top.partner);
            return (
              <tr key={r.code} onClick={() => showProduct(store, r.code)} title={`HS ${r.code} · ${r.desc}\nBought from ${r.count} countries. Click to see it worldwide.`}>
                <td>
                  {shortDesc(r.desc)}
                  <div className="muted dep-from">from {iso ? countryName(iso) : r.top.partner}</div>
                </td>
                <td className="bar-col"><i style={{ width: `${r.share * 100}%`, background: "var(--vermilion)" }} /></td>
                <td className="num">{Math.round(r.share * 100)}%</td>
                <td className="num">${fmtBig(r.value)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small-note">
        Imports in {d.year}, as reported by {countryName(iso3)} · UN Comtrade, HS 4 digits. Goods routed through a third country count for that country.
      </p>
    </>
  );
}
