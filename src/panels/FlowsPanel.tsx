// Flows: the tables behind the globe's flow layers.
import { useCsv } from "../lib/csvExport";
import { useState } from "react";
import { useStore, type FlowsTab } from "../state/store";
import { useCommodity, useTrade } from "../lib/flowHooks";
import { CHOKEPOINTS, COMMODITIES, FLOW_COLORS, LAYERS, type Partners } from "../lib/flows";
import { countryName } from "../lib/countries";
import { fmtBig } from "../lib/markets";
import { Loader } from "../components/Loader";

const TABS: { key: FlowsTab; label: string }[] = [
  { key: "oil", label: "Crude oil" },
  { key: "lng", label: "LNG" },
  { key: "trade", label: "Trade" },
  { key: "choke", label: "Chokepoints" },
];

export function FlowsPanel() {
  const layers = useStore((s) => s.layers);
  const { setLayer } = useStore.getState();
  const tab = useStore((s) => s.flowsTab);
  const open = useStore.getState().setFlowsTab;

  return (
    <div className="panel flows">
      <div className="toolbar">
        <div className="seg">
          {TABS.map((t) => (
            <button key={t.key} className={tab === t.key ? "on" : ""} onClick={() => open(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="layer-chips">
          {LAYERS.map((l) => (
            <button
              key={l.key}
              className={"chip" + (layers[l.key] ? " on" : "")}
              title={`${layers[l.key] ? "Hide" : "Show"} on the globe: ${l.hint}`}
              onClick={() => setLayer(l.key)}
            >
              <span className={`swatch swatch-${l.key}`} />
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <div className="scroll">
        {tab === "oil" && <CommodityTable kind="oil" />}
        {tab === "lng" && <CommodityTable kind="lng" />}
        {tab === "trade" && <TradeView />}
        {tab === "choke" && <ChokepointList />}
      </div>
    </div>
  );
}

function CommodityTable({ kind }: { kind: "oil" | "lng" }) {
  const c = COMMODITIES[kind];
  const { data, error, loading } = useCommodity(kind, true);
  const selection = useStore((s) => s.selection);
  const { setSelection, flyTo } = useStore.getState();
  const [byExporter, setByExporter] = useState(false);
  useCsv("flows", () =>
    data
      ? {
          name: `${c.label}-imports`,
          columns: ["exporter", "exporter_iso3", "importer", "importer_iso3", "year", "value_usd", "net_weight_kg"],
          rows: data.flows.map((f) => [countryName(f.from), f.from, countryName(f.to), f.to, f.year, f.value, f.weight]),
        }
      : null,
  );

  if (loading) return <Loader label={`Asking UN Comtrade for ${c.label.toLowerCase()} imports of ${c.importers.length} countries…`} />;
  if (error) return <p className="err pad">{error}</p>;
  if (!data) return null;

  const flows = selection.length
    ? data.flows.filter((f) => selection.includes(f.from) || selection.includes(f.to))
    : data.flows;

  // Totals by supplier across the covered importers.
  const exporters = new Map<string, { value: number; weight: number }>();
  for (const f of flows) {
    const e = exporters.get(f.from) ?? { value: 0, weight: 0 };
    e.value += f.value;
    e.weight += f.weight ?? 0;
    exporters.set(f.from, e);
  }
  const exporterRows = [...exporters.entries()].sort((a, b) => b[1].value - a[1].value);
  const max = (byExporter ? exporterRows[0]?.[1].value : flows[0]?.value) ?? 1;
  const years = [...new Set(data.flows.map((f) => f.year))].sort();

  return (
    <div className="flows-body">
      <p className="flows-note">
        <b>{c.label}</b> imports reported by {c.importers.length - data.missing.length} of the largest buyers
        {years.length ? `, ${years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0]}` : ""}. UN Comtrade, HS {c.hs}.
        {selection.length > 0 && <> Filtered to the selection ({selection.map((i) => countryName(i)).join(", ")}).</>}
        {data.missing.length > 0 && <span className="muted"> No recent data for {data.missing.map((i) => countryName(i)).join(", ")}.</span>}
      </p>
      <div className="seg small">
        <button className={!byExporter ? "on" : ""} onClick={() => setByExporter(false)}>Routes</button>
        <button className={byExporter ? "on" : ""} onClick={() => setByExporter(true)}>Suppliers</button>
      </div>
      <table className="grid-table dense">
        <thead>
          <tr>
            <th className="num">#</th>
            <th>{byExporter ? "Supplier" : "From → to"}</th>
            <th className="bar-col" />
            <th className="num">Value</th>
            {c.perDay && <th className="num">kb/d</th>}
            {!byExporter && <th className="num">Year</th>}
          </tr>
        </thead>
        <tbody>
          {byExporter
            ? exporterRows.slice(0, 60).map(([iso, e], i) => (
                <tr key={iso} onClick={() => (setSelection([iso]), flyTo(iso))}>
                  <td className="num muted">{i + 1}</td>
                  <td>{countryName(iso)}</td>
                  <td className="bar-col"><i style={{ width: `${(e.value / max) * 100}%`, background: FLOW_COLORS[kind] }} /></td>
                  <td className="num">${fmtBig(e.value)}</td>
                  {c.perDay && <td className="num">{e.weight ? Math.round(c.perDay(e.weight)).toLocaleString("en-US") : "–"}</td>}
                </tr>
              ))
            : flows.slice(0, 120).map((f, i) => (
                <tr key={f.from + f.to} onClick={() => (setSelection([f.from, f.to]), flyTo(f.from))} title="Select both countries">
                  <td className="num muted">{i + 1}</td>
                  <td>
                    {countryName(f.from)} <span className="muted">→</span> {countryName(f.to)}
                  </td>
                  <td className="bar-col"><i style={{ width: `${(f.value / max) * 100}%`, background: FLOW_COLORS[kind] }} /></td>
                  <td className="num">${fmtBig(f.value)}</td>
                  {c.perDay && <td className="num">{f.weight ? Math.round(c.perDay(f.weight)).toLocaleString("en-US") : "–"}</td>}
                  <td className="num muted">{f.year}</td>
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}

function TradeView() {
  const focus = useStore((s) => s.focus);
  const { data, error, loading } = useTrade(focus);
  useCsv("flows", () =>
    data && focus
      ? {
          name: `trade-${countryName(focus)}`,
          columns: ["direction", "partner", "iso3", "year", "value_usd", "share"],
          rows: [
            ...data.exports.partners.map((x) => ["export", countryName(x.iso3), x.iso3, data.exports.year, x.value, x.share]),
            ...data.imports.partners.map((x) => ["import", countryName(x.iso3), x.iso3, data.imports.year, x.value, x.share]),
          ],
        }
      : null,
  );
  if (!focus) return <p className="pad muted">Select a country on the globe to see its main trade partners.</p>;
  if (loading) return <Loader label={`Asking UN Comtrade for ${countryName(focus)}'s trade…`} />;
  if (error) return <p className="err pad">{error}</p>;
  if (!data) return null;
  return (
    <div className="flows-body">
      <p className="flows-note">
        <b>{countryName(focus)}</b>: all goods, by partner, as reported by {countryName(focus)}. UN Comtrade.
      </p>
      <div className="trade-cols">
        <PartnerList title="Exports to" p={data.exports} color={FLOW_COLORS.exports} />
        <PartnerList title="Imports from" p={data.imports} color={FLOW_COLORS.imports} />
      </div>
    </div>
  );
}

function PartnerList({ title, p, color }: { title: string; p: Partners; color: string }) {
  const { setSelection, flyTo } = useStore.getState();
  const max = p.partners[0]?.value ?? 1;
  return (
    <div>
      <div className="kicker">
        {title} · {p.year ?? "n/a"} · total ${fmtBig(p.total)}
      </div>
      <table className="grid-table dense">
        <tbody>
          {p.partners.slice(0, 20).map((x) => (
            <tr key={x.iso3} onClick={() => (setSelection([p.iso3, x.iso3]), flyTo(x.iso3))}>
              <td>{countryName(x.iso3)}</td>
              <td className="bar-col"><i style={{ width: `${(x.value / max) * 100}%`, background: color }} /></td>
              <td className="num">${fmtBig(x.value)}</td>
              <td className="num muted">{(x.share * 100).toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChokepointList() {
  const active = useStore((s) => s.chokepoint);
  const { setChokepoint, flyToPoint, setSelection } = useStore.getState();
  return (
    <div className="flows-body">
      <p className="flows-note">
        Oil volumes are approximate U.S. EIA estimates of crude and products in transit (million barrels per day). Click to fly there; the shore countries become the selection, so the News panel follows.
      </p>
      <ul className="choke-list">
        {CHOKEPOINTS.map((c) => (
          <li
            key={c.id}
            className={active === c.id ? "on" : ""}
            onClick={() => {
              setChokepoint(c.id);
              flyToPoint(c.lat, c.lng);
              setSelection(c.shores);
            }}
          >
            <div className="choke-head">
              <span className="choke-name">{c.name}</span>
              {c.oil && <span className="choke-oil">{c.oil}</span>}
            </div>
            <p>{c.note}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
