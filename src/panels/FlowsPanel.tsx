// Flows: the tables behind the globe's flow layers.
import { useCsv } from "../lib/csvExport";
import { useEffect, useMemo, useState } from "react";
import { useStore, type FlowsTab, useStoreApi } from "../state/store";
import { CountrySearch } from "../components/CountrySearch";
import { useCommodity, useTrade } from "../lib/flowHooks";
import { CHAPTER, CHOKEPOINTS, COMMODITIES, FLOW_COLORS, LAYERS, PRODUCTS, chapterName, productHistory, productLabel, type ProductHistory, routeProducts, type Partners, type Products, type Route } from "../lib/flows";
import { useConflict, useProduct } from "../globe/layers";
import { CONFLICT_KINDS, kindColor, recent } from "../lib/conflict";
import { seaPicture } from "../lib/seaRoutes";
import { PIPELINES, PIPE_KINDS, PIPE_STATUS, type PipeKind } from "../lib/pipelines";
import { PORTS, portRank, type Port } from "../lib/ports";
import { countryName } from "../lib/countries";
import { fmtBig } from "../lib/markets";
import { Loader } from "../components/Loader";

const TABS: { key: FlowsTab; label: string }[] = [
  { key: "oil", label: "Crude oil" },
  { key: "lng", label: "LNG" },
  { key: "trade", label: "Trade" },
  { key: "choke", label: "Chokepoints" },
  { key: "product", label: "Product" },
  { key: "pipes", label: "Pipelines" },
  { key: "ports", label: "Ports" },
  { key: "conflict", label: "Conflict" },
];

export function FlowsPanel() {
  const store = useStoreApi();
  const layers = useStore((s) => s.layers);
  const { setLayer } = store.getState();
  const tab = useStore((s) => s.flowsTab);
  const open = store.getState().setFlowsTab;

  return (
    <div className="panel flows">
      {/* What this panel shows: one view at a time. */}
      <nav className="flows-tabs" aria-label="Flows views">
        {TABS.map((t) => (
          <button key={t.key} className={tab === t.key ? "on" : ""} onClick={() => open(t.key)} aria-current={tab === t.key ? "page" : undefined}>
            {t.label}
          </button>
        ))}
      </nav>
      {/* What the linked globes draw: any number, independent of the view. */}
      <div className="globe-layers" role="group" aria-label="Layers on the globe">
        <span className="globe-layers-title">
          On the globe
          {LAYERS.some((l) => layers[l.key]) && (
            <button
              className="link-button"
              title="Hide every flow layer on the linked globes"
              onClick={() => LAYERS.forEach((l) => layers[l.key] && setLayer(l.key))}
            >
              hide all
            </button>
          )}
        </span>
        {LAYERS.map((l) => (
          <button
            key={l.key}
            role="switch"
            aria-checked={!!layers[l.key]}
            className={"layer-toggle" + (layers[l.key] ? " on" : "")}
            title={`${layers[l.key] ? "Hide" : "Show"} on the globe: ${l.hint}`}
            onClick={() => setLayer(l.key)}
          >
            <span className="layer-box" aria-hidden />
            <span className={`swatch swatch-${l.key}`} />
            {l.label}
          </button>
        ))}
      </div>
      <div className="scroll">
        {tab === "oil" && <CommodityTable kind="oil" />}
        {tab === "lng" && <CommodityTable kind="lng" />}
        {tab === "trade" && <TradeView />}
        {tab === "choke" && <ChokepointList />}
        {tab === "product" && <ProductView />}
        {tab === "pipes" && <PipelineList />}
        {tab === "ports" && <PortsView />}
        {tab === "conflict" && <ConflictView />}
      </div>
    </div>
  );
}

function CommodityTable({ kind }: { kind: "oil" | "lng" }) {
  const store = useStoreApi();
  const c = COMMODITIES[kind];
  const { data, error, loading } = useCommodity(kind, true);
  const selection = useStore((s) => s.selection);
  const { setSelection, flyTo } = store.getState();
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
  const route = useStore((s) => s.route);
  useCsv("flows", () =>
    route && route.reporter === focus && routeData.current
      ? {
          name: `route-${countryName(route.reporter)}-${route.flow === "X" ? "to" : "from"}-${countryName(route.partner)}`,
          columns: ["hs_chapter", "product", "year", "value_usd", "share"],
          rows: routeData.current.rows.map((r) => [r.code, chapterName(r.code, r.desc), routeData.current!.year, r.value, r.value / routeData.current!.total]),
        }
      : data && focus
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
  if (!focus)
    return (
      <div className="pad">
        <p className="muted">Find a country, or click one on a linked globe, to see its main trade partners.</p>
        <CountrySearch className="empty-search" />
      </div>
    );
  const search = <CountrySearch className="inline-search" placeholder="Another country…" />;
  if (loading)
    return (
      <div className="pad">
        {search}
        <Loader label={`Asking UN Comtrade for ${countryName(focus)}'s trade…`} />
      </div>
    );
  if (error)
    return (
      <div className="pad">
        {search}
        <p className="err">{error}</p>
      </div>
    );
  if (!data) return null;
  return (
    <div className="flows-body">
      <p className="flows-note">
        {search}
        <b>{countryName(focus)}</b>: all goods, by partner, as reported by {countryName(focus)}. UN Comtrade.
      </p>
      {route && route.reporter === focus && <RouteCard route={route} />}
      <div className="trade-cols">
        <PartnerList title="Exports to" p={data.exports} color={FLOW_COLORS.exports} flow="X" />
        <PartnerList title="Imports from" p={data.imports} color={FLOW_COLORS.imports} flow="M" />
      </div>
    </div>
  );
}

/** Latest products of the open route, for the CSV export. */
const routeData: { current: Products | null } = { current: null };

/** What is traded on one route, by HS chapter (UN Comtrade). */
function RouteCard({ route }: { route: Route }) {
  const store = useStoreApi();
  const [s, set] = useState<{ data: Products | null; error: string | null }>({ data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const key = `${route.reporter}-${route.partner}-${route.flow}-${attempt}`;
  useEffect(() => {
    let alive = true;
    set({ data: null, error: null });
    routeData.current = null;
    routeProducts(route).then(
      (data) => {
        if (!alive) return;
        routeData.current = data;
        set({ data, error: null });
      },
      (e) => alive && set({ data: null, error: String(e) }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const exp = route.flow === "X";
  const [from, to] = exp ? [route.reporter, route.partner] : [route.partner, route.reporter];
  const color = exp ? FLOW_COLORS.exports : FLOW_COLORS.imports;
  const d = s.data;
  const max = d?.rows[0]?.value ?? 1;
  return (
    <div className="route-card" style={{ borderLeftColor: color }}>
      <div className="route-head">
        <span className="kicker">{exp ? "Exports" : "Imports"} · what is traded{d ? ` · ${d.year}` : ""}</span>
        <button className="route-x" onClick={() => store.getState().setRoute(null)} title="Close">×</button>
      </div>
      <h3>
        {countryName(from)} → {countryName(to)}
        {d && <span className="route-total"> ${fmtBig(d.total)}</span>}
      </h3>
      {!d && !s.error && <Loader label={`Asking UN Comtrade what ${countryName(from)} sells to ${countryName(to)}…`} />}
      {s.error && (
        <p className="err">
          {s.error.replace(/^Error: /, "")}{" "}
          <button className="link" onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
      {d && (
        <table className="grid-table dense">
          <tbody>
            {d.rows.slice(0, 12).map((r) => (
              <tr key={r.code} title={`HS ${r.code} · ${r.desc}`}>
                <td>{chapterName(r.code, r.desc)}</td>
                <td className="bar-col"><i style={{ width: `${(r.value / max) * 100}%`, background: color }} /></td>
                <td className="num">${fmtBig(r.value)}</td>
                <td className="num muted">{((r.value / d.total) * 100).toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small-note">By HS chapter, as reported by {countryName(route.reporter)}. Click a partner below, or a line on the globe, for another route.</p>
    </div>
  );
}

function PartnerList({ title, p, color, flow }: { title: string; p: Partners; color: string; flow: "X" | "M" }) {
  const store = useStoreApi();
  const { setSelection, flyTo, setRoute } = store.getState();
  const route = useStore((s) => s.route);
  const max = p.partners[0]?.value ?? 1;
  return (
    <div>
      <div className="kicker">
        {title} · {p.year ?? "n/a"} · total ${fmtBig(p.total)}
      </div>
      <table className="grid-table dense">
        <tbody>
          {p.partners.slice(0, 20).map((x) => (
            <tr
              key={x.iso3}
              className={route?.reporter === p.iso3 && route.partner === x.iso3 && route.flow === flow ? "selected" : ""}
              title="Show what is traded on this route"
              onClick={() => (setSelection([p.iso3, x.iso3]), flyTo(x.iso3), setRoute({ reporter: p.iso3, partner: x.iso3, flow }))}
            >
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
  const store = useStoreApi();
  const active = useStore((s) => s.chokepoint);
  const { setChokepoint, flyToPoint, setSelection } = store.getState();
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

// ---------- One product, worldwide ----------

/** Finds a product by name, or takes an HS code of 2, 4 or 6 digits. */
function ProductPicker({ hs, onPick }: { hs: string; onPick: (hs: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const t = q.trim().toLowerCase();
  const chapters = Object.entries(CHAPTER).map(([code, label]) => ({ hs: code, label: `${label} (chapter)` }));
  const hits = !t
    ? PRODUCTS.slice(0, 10)
    : [
        ...(/^\d{2}(\d{2}){0,2}$/.test(t) ? [{ hs: t, label: `HS code ${t}` }] : []),
        ...[...PRODUCTS, ...chapters].filter((p) => p.label.toLowerCase().includes(t) || p.hs.startsWith(t)),
      ].slice(0, 12);
  const pick = (code: string) => {
    onPick(code);
    setQ("");
    setOpen(false);
  };
  return (
    <div className="product-picker country-search">
      <input
        type="search"
        placeholder={`${productLabel(hs)} · find another product or HS code…`}
        value={q}
        spellCheck={false}
        onChange={(e) => (setQ(e.target.value), setOpen(true), setI(0))}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "ArrowDown") (e.preventDefault(), setI((x) => Math.min(x + 1, hits.length - 1)));
          else if (e.key === "ArrowUp") (e.preventDefault(), setI((x) => Math.max(x - 1, 0)));
          else if (e.key === "Enter" && hits[i]) pick(hits[i].hs);
          else if (e.key === "Escape") (setQ(""), (e.target as HTMLInputElement).blur());
        }}
      />
      {open && hits.length > 0 && (
        <ul className="country-search-list">
          {hits.map((p, k) => (
            <li key={p.hs + p.label} className={k === i ? "on" : ""} onMouseDown={(e) => (e.preventDefault(), pick(p.hs))} onMouseEnter={() => setI(k)}>
              <span>{p.label}</span>
              <em>{p.hs}</em>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ProductView() {
  const store = useStoreApi();
  const hs = useStore((s) => s.product);
  const layerOn = useStore((s) => s.layers.product);
  const { setProduct, setSelection, flyTo, setLayer } = store.getState();
  const year = useStore((s) => s.productYear);
  const { data, error, loading } = useProduct(hs, year);
  const [side, setSide] = useState<"exporters" | "importers" | "routes">("exporters");
  const name = productLabel(hs);
  useCsv("flows", () =>
    data
      ? side === "routes"
        ? { name: `${name}-routes`, columns: ["exporter", "exporter_iso3", "buyer", "buyer_iso3", "year", "value_usd"], rows: data.routes.map((r) => [countryName(r.from), r.from, countryName(r.to), r.to, r.year, r.value]) }
        : side === "exporters"
          ? { name: `${name}-exporters`, columns: ["country", "iso3", "year", "exports_usd", "share_of_its_exports"], rows: data.exporters.map((e) => [countryName(e.iso3), e.iso3, e.year, e.value, e.share]) }
          : { name: `${name}-importers`, columns: ["country", "iso3", "year", "imports_usd"], rows: data.importers.map((e) => [countryName(e.iso3), e.iso3, e.year, e.value]) }
      : null,
  );

  const rows = side === "exporters" ? data?.exporters ?? [] : side === "importers" ? data?.importers ?? [] : [];
  const total = rows.reduce((a, r) => a + r.value, 0);
  const max = rows[0]?.value ?? 1;
  const color = side === "importers" ? FLOW_COLORS.imports : FLOW_COLORS.product;
  const sea = useMemo(() => (data ? seaPicture(data.routes) : null), [data]);
  return (
    <div className="flows-body">
      <ProductPicker hs={hs} onPick={setProduct} />
      <YearSlider hs={hs} year={year} onYear={store.getState().setProductYear} />
      <p className="flows-note">
        <b>{name}</b> (HS {hs}): who sells it and who buys it, worldwide.{" "}
        {year == null ? "UN Comtrade, newest of the last two years per country." : `UN Comtrade, ${year}.`}{" "}
        {!layerOn && (
          <button className="link" onClick={() => setLayer("product", true)}>
            Show on the globe
          </button>
        )}
        {layerOn && <span className="muted">On the globe: where the six largest exporters sell it.</span>}
      </p>
      {loading && <Loader label={`Asking UN Comtrade about ${name.toLowerCase()} (about ten requests the first time)…`} />}
      {error && <p className="err pad">{error}</p>}
      {sea && sea.chokes.length > 0 && (
        <div className="sea-passages">
          <span className="muted">By sea, the main routes pass through</span>
          {sea.chokes.slice(0, 6).map((c) => {
            const cp = CHOKEPOINTS.find((x) => x.id === c.id);
            return (
              <button
                key={c.id}
                className="chip"
                title={`About ${Math.round(c.share * 100)}% of the main routes' sea trade, $${fmtBig(c.value)}`}
                onClick={() => cp && store.getState().flyToPoint(cp.lat, cp.lng)}
              >
                {cp?.name ?? c.id} <b>{Math.round(c.share * 100)}%</b>
              </button>
            );
          })}
          {sea.overLand > 0 && <span className="muted">· {Math.round((sea.overLand / (sea.overLand + sea.bySea)) * 100)}% goes between neighbours or across one sea (not traced)</span>}
        </div>
      )}
      {data && (
        <>
          <div className="seg small">
            <button className={side === "exporters" ? "on" : ""} onClick={() => setSide("exporters")}>Exporters</button>
            <button className={side === "importers" ? "on" : ""} onClick={() => setSide("importers")}>Importers</button>
            <button className={side === "routes" ? "on" : ""} onClick={() => setSide("routes")}>Main routes</button>
          </div>
          {side === "routes" ? (
            <table className="grid-table dense">
              <thead>
                <tr><th>Exporter → buyer</th><th className="bar-col" /><th className="num">Value</th><th className="num">Year</th></tr>
              </thead>
              <tbody>
                {data.routes.map((r) => (
                  <tr key={r.from + r.to} onClick={() => (setSelection([r.from, r.to]), flyTo(r.from))} title="Select both countries">
                    <td>{countryName(r.from)} <span className="muted">→</span> {countryName(r.to)}</td>
                    <td className="bar-col"><i style={{ width: `${(r.value / (data.routes[0]?.value || 1)) * 100}%`, background: FLOW_COLORS.product }} /></td>
                    <td className="num">${fmtBig(r.value)}</td>
                    <td className="num muted">{r.year}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="grid-table dense">
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>{side === "exporters" ? "Exporter" : "Importer"}</th>
                  <th className="bar-col" />
                  <th className="num">Value</th>
                  <th className="num">World</th>
                  {side === "exporters" && <th className="num" title="Share of the country's own exports">Of its exports</th>}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 60).map((r, i) => (
                  <tr key={r.iso3} onClick={() => (setSelection([r.iso3]), flyTo(r.iso3))}>
                    <td className="num muted">{i + 1}</td>
                    <td>{countryName(r.iso3)}</td>
                    <td className="bar-col"><i style={{ width: `${(r.value / max) * 100}%`, background: color }} /></td>
                    <td className="num">${fmtBig(r.value)}</td>
                    <td className="num">{total ? `${((r.value / total) * 100).toFixed(1)}%` : "–"}</td>
                    {side === "exporters" && <td className="num muted">{"share" in r && typeof r.share === "number" ? `${(r.share * 100).toFixed(1)}%` : "–"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}

/** Ten years of the product: pick a year, or play them in turn. */
function YearSlider({ hs, year, onYear }: { hs: string; year: number | null; onYear: (y: number | null) => void }) {
  const [hist, setHist] = useState<ProductHistory | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    setHist(null);
    setErr(null);
    setPlaying(false);
    // Already asked for in this session (or a year is set): load at once.
    if (year != null) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hs]);
  function load() {
    setBusy(true);
    productHistory(hs).then(
      (h) => (setHist(h), setBusy(false)),
      (e) => (setErr(String(e)), setBusy(false)),
    );
  }
  useEffect(() => {
    if (!playing || !hist) return;
    const t = window.setTimeout(() => {
      const i = year == null ? -1 : hist.years.indexOf(year);
      if (i >= hist.years.length - 1) setPlaying(false);
      else onYear(hist.years[i + 1]);
    }, 1600);
    return () => window.clearTimeout(t);
  }, [playing, year, hist, onYear]);

  if (!hist)
    return (
      <div className="year-slider-wrap">
        <div className="year-slider">
          <button className="chip" disabled={busy} onClick={load} title="Loads ten years from UN Comtrade (three requests)">
            {busy ? "Loading ten years…" : "Look back ten years"}
          </button>
          {err && <span className="err">{err}</span>}
        </div>
      </div>
    );
  const most = Math.max(...Object.values(hist.reporting));
  // The year on screen ("Latest" is the newest year); its note sits on a line
  // of its own that keeps its height, so the slider never moves under the cursor.
  const shown = year ?? hist.years[hist.years.length - 1];
  const partial = (hist.reporting[shown] ?? 0) < most * 0.85;
  return (
    <div className="year-slider-wrap">
    <div className="year-slider">
      <button
        className={`chip play-button${playing ? " on" : ""}`}
        onClick={() => {
          if (playing) return setPlaying(false);
          if (year == null || year === hist.years[hist.years.length - 1]) onYear(hist.years[0]);
          setPlaying(true);
        }}
        title={playing ? "Pause" : "Play the years in turn"}
      >
        {playing ? "❚❚" : "▶"}
      </button>
      <input
        type="range"
        min={0}
        max={hist.years.length - 1}
        value={year == null ? hist.years.length - 1 : Math.max(0, hist.years.indexOf(year))}
        onChange={(e) => (setPlaying(false), onYear(hist.years[Number(e.target.value)]))}
      />
      <b className="year-now">{year ?? "Latest"}</b>
      <button className="link" style={{ visibility: year != null ? "visible" : "hidden" }} onClick={() => (setPlaying(false), onYear(null))}>
        Latest
      </button>
    </div>
    <p className="year-note muted" title={partial ? "Countries report late: recent years fill in over the following year" : undefined}>
      {partial ? `${shown}: partial, ${hist.reporting[shown]} of ~${most} countries reported so far` : `${shown}: ${hist.reporting[shown] ?? 0} countries reported`}
    </p>
    </div>
  );
}

/** Major pipelines and power links: filter by kind, narrowed to the selection. */
function PipelineList() {
  const store = useStoreApi();
  const selection = useStore((s) => s.selection);
  const [kinds, setKinds] = useState<Set<PipeKind>>(() => new Set(PIPE_KINDS.map((k) => k.kind)));
  const color: Record<PipeKind, string> = { oil: FLOW_COLORS.oil, gas: FLOW_COLORS.lng, power: FLOW_COLORS.power };
  const rows = PIPELINES.filter((p) => kinds.has(p.kind) && (!selection.length || p.countries.some((c) => selection.includes(c))));
  useCsv("flows", () => ({
    name: "pipelines",
    columns: ["name", "kind", "status", "capacity", "countries", "note"],
    rows: rows.map((p) => [p.name, p.kind, p.status, p.capacity, p.countries.join(" > "), p.note ?? ""]),
  }));
  const fly = (pts: [number, number][]) => {
    const m = pts[Math.floor(pts.length / 2)];
    store.getState().flyToPoint(m[0], m[1], 1.6);
  };
  return (
    <div className="flows-body">
      <p className="flows-note">
        Major cross-border oil and gas pipelines and power interconnectors. Routes are approximate; capacities are design capacities.
        {selection.length > 0 && <> Those touching the selection ({selection.map((i) => countryName(i)).join(", ")}).</>}
      </p>
      <div className="timeline-kinds">
        {PIPE_KINDS.map((k) => (
          <button
            key={k.kind}
            className={kinds.has(k.kind) ? "on" : ""}
            onClick={() => {
              const n = new Set(kinds);
              if (n.has(k.kind)) n.delete(k.kind);
              else n.add(k.kind);
              setKinds(n);
            }}
          >
            <i style={{ background: color[k.kind] }} />
            {k.label}
            <em>{PIPELINES.filter((p) => p.kind === k.kind && (!selection.length || p.countries.some((c) => selection.includes(c)))).length}</em>
          </button>
        ))}
      </div>
      {!rows.length && <p className="muted">None here.</p>}
      <table className="grid-table dense pipe-table">
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} onClick={() => fly(p.points)} title={p.note ?? "Show on the globe"}>
              <td><i className="pipe-dot" style={{ background: color[p.kind] }} /></td>
              <td>
                {p.name}
                <div className="muted pipe-route">{p.countries.map((c) => countryName(c)).join(" → ")}</div>
              </td>
              <td className="num">{p.capacity}</td>
              <td className={`pipe-status ${p.status}`}>{PIPE_STATUS[p.status]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The largest container ports, and the profile of the one picked. */
function PortsView() {
  const store = useStoreApi();
  const portId = useStore((s) => s.port);
  const selection = useStore((s) => s.selection);
  const port = PORTS.find((p) => p.id === portId) ?? null;
  const pick = (p: Port) => {
    store.getState().setPort(p.id);
    store.getState().flyToPoint(p.lat, p.lng, 0.9);
  };
  const ranked = [...PORTS].sort((a, b) => b.teu - a.teu);
  // Narrowed to the ports of the selection, if it has any.
  const mine = selection.length ? ranked.filter((p) => selection.includes(p.iso3) || p.serves?.some((c) => selection.includes(c))) : [];
  const rows = mine.length ? mine : ranked;
  useCsv("flows", () => ({
    name: "container-ports",
    columns: ["rank", "port", "country_iso3", "million_teu_2024", "hub", "serves"],
    rows: ranked.map((p, i) => [i + 1, p.name, p.iso3, p.teu, p.hub ? "yes" : "no", (p.serves ?? [p.iso3]).join(" ")]),
  }));
  const max = ranked[0].teu;
  return (
    <div className="flows-body">
      {port ? <PortProfile port={port} onClose={() => store.getState().setPort(null)} /> : (
        <p className="flows-note">The world's 50 largest container ports by boxes handled in 2024 (TEU: twenty-foot containers). Click one, here or on the globe, for its profile.</p>
      )}
      <table className="grid-table dense port-table">
        <thead>
          <tr>
            <th className="num">#</th>
            <th>Port</th>
            <th className="bar-col" />
            <th className="num">M TEU</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className={p.id === portId ? "on" : ""} onClick={() => pick(p)} title={p.note ?? "Show its profile"}>
              <td className="num muted">{portRank(p.id)}</td>
              <td>
                {p.name} <span className="muted">· {countryName(p.iso3)}{p.hub ? " · hub" : ""}</span>
              </td>
              <td className="bar-col"><i style={{ width: `${(p.teu / max) * 100}%`, background: "#1C6E8C" }} /></td>
              <td className="num">{p.teu.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small-note">Throughput from port authorities and published yearly rankings, rounded; approximate.</p>
    </div>
  );
}

function PortProfile({ port, onClose }: { port: Port; onClose: () => void }) {
  const store = useStoreApi();
  const trade = useTrade(port.iso3);
  // Where the host country's main trade goes by sea: the passages it leans on.
  const sea = useMemo(() => {
    if (!trade.data) return null;
    const { exports, imports } = trade.data;
    const routes = [
      ...exports.partners.slice(0, 15).map((p) => ({ from: port.iso3, to: p.iso3, value: p.value })),
      ...imports.partners.slice(0, 15).map((p) => ({ from: p.iso3, to: port.iso3, value: p.value })),
    ];
    return seaPicture(routes);
  }, [trade.data, port.iso3]);
  const serves = port.serves ?? [port.iso3];
  return (
    <div className="port-profile">
      <div className="port-head">
        <div>
          <div className="kicker">{port.hub ? "Transhipment hub" : "Gateway port"} · #{portRank(port.id)} in the world</div>
          <h3>{port.name}</h3>
          <div className="muted">{countryName(port.iso3)} · {port.teu.toFixed(1)} million TEU in 2024</div>
        </div>
        <button className="link" onClick={onClose} title="Back to the list">×</button>
      </div>
      {port.note && <p className="flows-note">{port.note}.</p>}
      <div className="port-row">
        <span className="muted">{port.hub ? "Mostly boxes changing ships; it also serves" : "Serves"}</span>
        {serves.map((c) => (
          <button key={c} className="chip" onClick={() => store.getState().select(c, "replace")} title="Select on the globe">
            {countryName(c)}
          </button>
        ))}
      </div>
      <div className="port-row">
        <span className="muted">{countryName(port.iso3)}&apos;s main trade by sea passes through</span>
        {trade.loading && <span className="muted">… (UN Comtrade)</span>}
        {trade.error && <span className="err">{trade.error}</span>}
        {sea && !sea.chokes.length && <span className="muted">no major strait or canal</span>}
        {sea?.chokes.slice(0, 6).map((c) => {
          const cp = CHOKEPOINTS.find((x) => x.id === c.id);
          return (
            <button key={c.id} className="chip" onClick={() => cp && store.getState().flyToPoint(cp.lat, cp.lng)} title={`About ${Math.round(c.share * 100)}% of its top-partner trade that goes by sea`}>
              {cp?.name ?? c.id} <b>{Math.round(c.share * 100)}%</b>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Recent organised violence: deaths by country, and the deadliest events. */
function ConflictView() {
  const store = useStoreApi();
  const days = useStore((s) => s.conflictDays);
  const { data, error, loading } = useConflict(true);
  const [kinds, setKinds] = useState<Set<number>>(() => new Set([1, 2, 3]));
  const events = data ? recent(data, days).filter((e) => kinds.has(e.kind)) : [];
  const byCountry = new Map<string, { deaths: number; events: number; lat: number; lng: number; top: Map<string, number> }>();
  for (const e of events) {
    const c = byCountry.get(e.country) ?? { deaths: 0, events: 0, lat: e.lat, lng: e.lng, top: new Map() };
    c.deaths += e.deaths;
    c.events++;
    c.top.set(e.conflict, (c.top.get(e.conflict) ?? 0) + e.deaths);
    byCountry.set(e.country, c);
  }
  const countries = [...byCountry.entries()].sort((a, b) => b[1].deaths - a[1].deaths);
  const max = countries[0]?.[1].deaths || 1;
  const worst = [...events].sort((a, b) => b.deaths - a.deaths).slice(0, 12);
  useCsv("flows", () => ({
    name: `conflict-events-${days}d`,
    columns: ["date", "country", "place", "lat", "lng", "kind", "deaths", "conflict", "headline"],
    rows: events.map((e) => [e.date, e.country, e.place, e.lat, e.lng, CONFLICT_KINDS.find((k) => k.kind === e.kind)?.label ?? "", e.deaths, e.conflict, e.headline]),
  }));
  return (
    <div className="flows-body">
      <p className="flows-note">
        Organised violence that killed at least one person, from the Uppsala Conflict Data Program&apos;s monthly candidate events
        {data ? `, up to ${data.latest} (released about six weeks after each month)` : ""}. Deaths are best estimates.
      </p>
      <div className="seg small">
        {[30, 90].map((d) => (
          <button key={d} className={days === d ? "on" : ""} onClick={() => store.getState().setConflictDays(d)}>
            {d === 30 ? "Last month" : "Three months"}
          </button>
        ))}
      </div>
      <div className="timeline-kinds">
        {CONFLICT_KINDS.map((k) => (
          <button
            key={k.kind}
            title={k.hint}
            className={kinds.has(k.kind) ? "on" : ""}
            onClick={() => {
              const n = new Set(kinds);
              if (n.has(k.kind)) n.delete(k.kind);
              else n.add(k.kind);
              setKinds(n);
            }}
          >
            <i style={{ background: k.color }} />
            {k.label}
          </button>
        ))}
      </div>
      {loading && <Loader label="Downloading UCDP's latest event files…" />}
      {error && <p className="err pad">{error}</p>}
      {data && (
        <>
          <p className="muted small-note">
            {events.length.toLocaleString("en-US")} events, {events.reduce((a, e) => a + e.deaths, 0).toLocaleString("en-US")} deaths in {countries.length} countries.
          </p>
          <table className="grid-table dense">
            <thead>
              <tr><th>Country</th><th className="bar-col" /><th className="num">Deaths</th><th className="num">Events</th></tr>
            </thead>
            <tbody>
              {countries.slice(0, 25).map(([name, c]) => {
                const main = [...c.top.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
                return (
                  <tr key={name} onClick={() => store.getState().flyToPoint(c.lat, c.lng, 1.2)} title={main ? `Mostly: ${main}` : undefined}>
                    <td>{name}</td>
                    <td className="bar-col"><i style={{ width: `${(c.deaths / max) * 100}%`, background: "var(--vermilion)" }} /></td>
                    <td className="num">{c.deaths.toLocaleString("en-US")}</td>
                    <td className="num muted">{c.events}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="section-title sub">Deadliest events</div>
          <ul className="timeline-list">
            {worst.map((e) => (
              <li key={e.id} onClick={() => store.getState().flyToPoint(e.lat, e.lng, 0.8)} title={e.conflict}>
                <span className="tl-date">{e.date}</span>
                <i style={{ background: kindColor(e.kind) }} />
                <span className="tl-label">
                  <b>{e.deaths}</b> · {e.place}, {e.country}
                  <span className="muted conflict-headline">{e.headline}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="muted small-note">UCDP Candidate Events Dataset, CC BY 4.0 · ucdp.uu.se</p>
        </>
      )}
    </div>
  );
}
