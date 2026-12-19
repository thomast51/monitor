// "Who depends on it": the countries whose exports rest most on a commodity.
import { useEffect, useState } from "react";
import { useStoreApi } from "../state/store";
import { COMMODITY_HS, worldApi, type Exporter } from "../lib/worldMarkets";
import { countryName } from "../lib/countries";
import { fmtBig } from "../lib/markets";
import { openPanel } from "../workspace/dock";
import { Loader } from "../components/Loader";

export function CommodityExposure({ symbol }: { symbol: string }) {
  const store = useStoreApi();
  const def = COMMODITY_HS[symbol];
  const [rows, setRows] = useState<Exporter[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [by, setBy] = useState<"share" | "value">("share");
  const { setGlobeMode, setSelection } = store.getState();

  useEffect(() => {
    if (!def) return;
    let alive = true;
    setRows(null);
    setErr(null);
    worldApi.exporters(def.hs).then((r) => alive && setRows(r), (e) => alive && setErr(String(e)));
    return () => {
      alive = false;
    };
  }, [def]);

  if (!def) return null;
  const world = rows?.reduce((s, r) => s + r.value, 0) ?? 0;
  const sorted = [...(rows ?? [])]
    // Shares are meaningless for tiny exporters (re-exports, rounding).
    .filter((r) => by === "value" || (r.share != null && r.value > world * 0.001))
    .sort((a, b) => (by === "share" ? (b.share ?? 0) - (a.share ?? 0) : b.value - a.value))
    .slice(0, 12);
  const max = by === "share" ? sorted[0]?.share ?? 1 : sorted[0]?.value ?? 1;

  const showOnGlobe = () => {
    setGlobeMode("exposure", { exposure: symbol });
    setSelection(sorted.slice(0, 5).map((r) => r.iso3));
    openPanel("globe");
  };

  return (
    <section className="exposure">
      <div className="section-title">Who depends on it</div>
      <p className="flows-note">
        {by === "share"
          ? `Countries where ${def.label.toLowerCase()} is the biggest part of all goods exports: the most exposed when its price falls.`
          : `Largest exporters of ${def.label.toLowerCase()}, in dollars.`}
      </p>
      <div className="exposure-tools">
        <div className="seg small">
          <button className={by === "share" ? "on" : ""} onClick={() => setBy("share")}>Share of exports</button>
          <button className={by === "value" ? "on" : ""} onClick={() => setBy("value")}>Value</button>
        </div>
        <button className="small" onClick={showOnGlobe} disabled={!rows}>
          Show on globe
        </button>
      </div>
      {!rows && !err && <Loader compact label="Asking UN Comtrade (first time can take ~10 s)…" />}
      {err && <p className="err">{err}</p>}
      {rows && (
        <table className="grid-table dense">
          <tbody>
            {sorted.map((r) => {
              const v = by === "share" ? r.share ?? 0 : r.value;
              return (
                <tr key={r.iso3} onClick={() => (setSelection([r.iso3]), store.getState().flyTo(r.iso3))}>
                  <td>{countryName(r.iso3)}</td>
                  <td className="bar-col"><i style={{ width: `${(v / max) * 100}%`, background: "var(--vermilion)" }} /></td>
                  <td className="num">{r.share != null ? `${(r.share * 100).toFixed(1)}%` : "–"}</td>
                  <td className="num">${fmtBig(r.value)}</td>
                  <td className="num muted">{r.year}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {rows && <p className="muted small-note">UN Comtrade, HS {def.hs.replace(",", " + ")}, as reported by exporters.</p>}
    </section>
  );
}
