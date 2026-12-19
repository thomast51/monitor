// Keeps the globe's flow layers in step with the layer toggles.
import { useEffect, useMemo, useState } from "react";
import { useStore } from "../state/store";
import { useCommodity, useGeoLayer, useTrade } from "../lib/flowHooks";
import { centroid, COMMODITIES, FLOW_COLORS, productHistory, productLabel, productTrade, type Flow, type ProductTrade } from "../lib/flows";
import { countryName } from "../lib/countries";
import { fmtBig } from "../lib/markets";
import type { Arc, Engine, FlowRing, HotChoke, PathLine } from "./engine";
import { seaPicture } from "../lib/seaRoutes";
import { PIPELINES, PIPE_STATUS, type PipeKind } from "../lib/pipelines";
import { cells, conflictData, recent, type ConflictData } from "../lib/conflict";
import { CHOKEPOINTS } from "../lib/flows";

/** Arcs drawn per commodity: more becomes unreadable. */
const MAX_ARCS = 70;
const TRADE_PARTNERS = 12;

function toArc(f: Flow, kind: Arc["kind"], max: number, label: string): Arc | null {
  const color = FLOW_COLORS[kind];
  const a = centroid(f.from);
  const b = centroid(f.to);
  if (!a || !b) return null;
  return {
    from: f.from,
    to: f.to,
    startLng: a[0],
    startLat: a[1],
    endLng: b[0],
    endLat: b[1],
    kind,
    color,
    weight: Math.sqrt(f.value / max),
    label,
  };
}

/** Moves an arc sideways, to the right of its direction of travel, so the
 *  two directions of a trade pair run side by side like road traffic. */
function keepRight(a: Arc, deg: number): Arc {
  const k = Math.cos((((a.startLat + a.endLat) / 2) * Math.PI) / 180) || 1;
  let dx = (a.endLng - a.startLng) * k;
  const dy = a.endLat - a.startLat;
  if (Math.abs(a.endLng - a.startLng) > 180) dx = -Math.sign(dx) * (360 - Math.abs(a.endLng - a.startLng)) * k;
  const len = Math.hypot(dx, dy) || 1;
  // Right-hand normal of (dx, dy) is (dy, -dx).
  const off = Math.min(deg, len * 0.08);
  const nLat = (-dx / len) * off;
  const nLng = ((dy / len) * off) / k;
  return { ...a, startLat: a.startLat + nLat, endLat: a.endLat + nLat, startLng: a.startLng + nLng, endLng: a.endLng + nLng };
}

function commodityArcs(key: "oil" | "lng", flows: Flow[]): Arc[] {
  const c = COMMODITIES[key];
  const top = flows.slice(0, MAX_ARCS);
  const max = top[0]?.value ?? 1;
  return top
    .map((f) => {
      const vol = c.perDay && f.weight ? ` · ≈${Math.round(c.perDay(f.weight)).toLocaleString("en-US")} kb/d` : "";
      const label = `<div class="tip-metric">${c.label} · ${f.year}</div><div class="tip-name">${countryName(f.from)} → ${countryName(f.to)}</div><div class="tip-value">$${fmtBig(f.value)}${vol}</div>`;
      return toArc(f, key, max, label);
    })
    .filter((a): a is Arc => !!a);
}

export interface LayerStatus {
  loading: string[];
  errors: string[];
}

export function useFlowLayers(engine: Engine): LayerStatus {
  const { setFlows, refreshArcs } = engine;
  const layers = useStore((s) => s.layers);
  const focus = useStore((s) => s.focus);
  const hs = useStore((s) => s.product);
  const productYear = useStore((s) => s.productYear);
  const selection = useStore((s) => s.selection);

  const lanes = useGeoLayer("lanes", layers.lanes);
  const cables = useGeoLayer("cables", layers.cables);
  const oil = useCommodity("oil", layers.oil);
  const lng = useCommodity("lng", layers.lng);
  // Trade follows the focused country while it is selected: clearing the
  // selection removes its flows.
  const tradeIso = layers.trade && focus && selection.includes(focus) ? focus : null;
  const trade = useTrade(tradeIso);
  const product = useProduct(layers.product ? hs : null, productYear);
  const sea = useMemo(() => (layers.product && product.data ? seaPicture(product.data.routes) : null), [layers.product, product.data]);

  const paths = useMemo(() => {
    const out: PathLine[] = [];
    if (layers.lanes && lanes.data) {
      for (const l of lanes.data)
        for (const p of l.paths) out.push({ kind: `lane-${l.tag}` as PathLine["kind"], name: l.name, points: p });
    }
    if (layers.cables && cables.data) {
      for (const c of cables.data) for (const p of c.paths) out.push({ kind: "cable", name: c.name, points: p });
    }
    if (layers.pipes) {
      const color: Record<PipeKind, string> = { oil: FLOW_COLORS.oil, gas: FLOW_COLORS.lng, power: FLOW_COLORS.power };
      for (const p of PIPELINES)
        out.push({
          kind: "pipe",
          name: p.name,
          color: color[p.kind],
          dash: p.status === "operating" ? undefined : p.status,
          points: p.points.map(([lat, lng]) => [lng, lat] as [number, number]),
          tip:
            `<div class="tip-metric">${p.kind === "power" ? "Power link" : p.kind === "oil" ? "Oil pipeline" : "Gas pipeline"} · ${PIPE_STATUS[p.status]}</div>` +
            `<div class="tip-name">${p.name}</div><div class="tip-value">${p.capacity}<span> · ${p.countries.map((c) => countryName(c)).join(" → ")}</span></div>` +
            (p.note ? `<div class="tip-routes">${p.note}</div>` : ""),
        });
    }
    if (sea) {
      const max = Math.max(1, ...sea.lanes.map((l) => l.value));
      const name = productLabel(hs);
      for (const l of sea.lanes)
        out.push({
          kind: "sea",
          name,
          weight: l.value / max,
          points: l.points.map(([lat, lng]) => [lng, lat] as [number, number]),
          tip:
            `<div class="tip-metric">${name} by sea</div><div class="tip-value">$${fmtBig(l.value)}<span> · ${Math.round(l.share * 100)}% of the main routes</span></div>` +
            `<div class="tip-routes">${l.routes
              .slice(0, 5)
              .map((r) => `<div>${countryName(r.from)} → ${countryName(r.to)} <span>$${fmtBig(r.value)}</span></div>`)
              .join("")}${l.routes.length > 5 ? `<div class="muted">and ${l.routes.length - 5} more</div>` : ""}</div>`,
        });
    }
    if (sea) {
      const name = productLabel(hs);
      for (const f of sea.feeders)
        out.push({
          kind: "sea-feed",
          name: `${countryName(f.iso3)} · ${name} ${f.exporter ? "exports" : "imports"} by sea`,
          points: [[f.from[1], f.from[0]], [f.to[1], f.to[0]]],
        });
    }
    return out;
  }, [layers.lanes, layers.cables, layers.pipes, lanes.data, cables.data, sea, hs]);
  const hot = useMemo<HotChoke[]>(() => {
    if (!sea) return [];
    const name = productLabel(hs);
    return sea.chokes.map((c) => ({
      id: c.id,
      share: c.share,
      tip: `${CHOKEPOINTS.find((x) => x.id === c.id)?.name ?? c.id} · ${name}: about ${Math.round(c.share * 100)}% of the main routes by sea ($${fmtBig(c.value)})`,
    }));
  }, [sea, hs]);
  useEffect(() => setFlows({ hot }), [hot, setFlows]);

  const arcs = useMemo(() => {
    const out: Arc[] = [];
    if (layers.oil && oil.data) out.push(...commodityArcs("oil", oil.data.flows));
    if (layers.lng && lng.data) out.push(...commodityArcs("lng", lng.data.flows));
    if (layers.trade && trade.data && tradeIso) {
      const { exports, imports } = trade.data;
      const max = Math.max(exports.partners[0]?.value ?? 1, imports.partners[0]?.value ?? 1);
      const tip = (dir: string, from: string, to: string, v: number, share: number, year: number | null) =>
        `<div class="tip-metric">${dir} · ${year ?? ""}</div><div class="tip-name">${countryName(from)} → ${countryName(to)}</div><div class="tip-value">$${fmtBig(v)}<span> · ${(share * 100).toFixed(1)}% of total</span></div>`;
      for (const p of exports.partners.slice(0, TRADE_PARTNERS)) {
        const a = toArc({ from: tradeIso, to: p.iso3, value: p.value, weight: null, year: exports.year ?? 0 }, "exports", max,
          tip("Exports", tradeIso, p.iso3, p.value, p.share, exports.year));
        if (a) out.push(keepRight(a, 0.7));
      }
      for (const p of imports.partners.slice(0, TRADE_PARTNERS)) {
        const a = toArc({ from: p.iso3, to: tradeIso, value: p.value, weight: null, year: imports.year ?? 0 }, "imports", max,
          tip("Imports", p.iso3, tradeIso, p.value, p.share, imports.year));
        if (a) out.push(keepRight(a, 0.7));
      }
    }
    if (layers.product && product.data) {
      const routes = product.data.routes;
      const max = Math.max(1, ...routes.map((r) => r.value));
      const name = productLabel(product.data.hs);
      for (const r of routes.slice(0, 24)) {
        // Routes traced by sea are drawn as their lanes only: no arc on top.
        if (sea?.traced.has(`${r.from}>${r.to}`)) continue;
        const label = `<div class="tip-metric">${name} · ${r.year}</div><div class="tip-name">${countryName(r.from)} → ${countryName(r.to)}</div><div class="tip-value">$${fmtBig(r.value)}</div>`;
        const a = toArc({ from: r.from, to: r.to, value: r.value, weight: null, year: r.year }, "product", max, label);
        if (a) out.push(keepRight(a, 0.5));
      }
    }
    return out;
  }, [layers.oil, layers.lng, layers.trade, layers.product, oil.data, lng.data, trade.data, tradeIso, product.data, sea]);

  useEffect(() => setFlows({ paths }), [paths, setFlows]);
  useEffect(() => setFlows({ arcs }), [arcs, setFlows]);
  // While a country's trade loads, a ring pulses on it: the wait is visible
  // where the flows will appear.
  const tradeLoading = !!tradeIso && trade.loading;
  useEffect(() => {
    const c = tradeLoading && tradeIso ? centroid(tradeIso) : null;
    const rings: FlowRing[] = c ? [{ lat: c[1], lng: c[0], color: FLOW_COLORS.exports, size: 7 }] : [];
    setFlows({ rings });
  }, [tradeLoading, tradeIso]);
  useEffect(() => setFlows({ choke: layers.choke }), [layers.choke]);
  useEffect(() => setFlows({ ports: layers.ports }), [layers.ports]);
  const conflict = useConflict(layers.conflict);
  const conflictDays = useStore((s) => s.conflictDays);
  useEffect(() => setFlows({ points: layers.conflict && conflict.data ? cells(recent(conflict.data, conflictDays)) : [] }), [layers.conflict, conflict.data, conflictDays, setFlows]);
  useEffect(refreshArcs, [selection, refreshArcs]);

  const loading: string[] = [];
  const errors: string[] = [];
  const track = (name: string, l: { loading: boolean; error: string | null }) => {
    if (l.loading) loading.push(name);
    if (l.error) errors.push(`${name}: ${l.error}`);
  };
  track("shipping lanes", lanes);
  track("undersea cables", cables);
  track("crude oil flows", oil);
  track("LNG flows", lng);
  if (tradeIso) track(`${countryName(tradeIso)}'s trade from UN Comtrade`, trade);
  if (layers.conflict) track("conflict events from UCDP", conflict);
  if (layers.product) track(`${productLabel(hs)} trade from UN Comtrade`, product);
  return { loading, errors };
}

/** One product's worldwide trade (null: off). */
export function useProduct(hs: string | null, year: number | null = null): { data: ProductTrade | null; loading: boolean; error: string | null } {
  const want = hs ? `${hs}@${year ?? "latest"}` : null;
  const [st, setSt] = useState<{ hs: string | null; data: ProductTrade | null; error: string | null }>({ hs: null, data: null, error: null });
  useEffect(() => {
    if (!hs || !want) return;
    let alive = true;
    // A year already loaded switches at once (no flash while playing).
    setSt((s) => (s.hs?.split("@")[0] === hs && year != null ? s : { hs: null, data: null, error: null }));
    const job = year == null ? productTrade(hs) : productHistory(hs).then((h) => h.byYear[year] ?? { hs, exporters: [], importers: [], routes: [] });
    job.then(
      (data) => alive && setSt({ hs: want, data, error: null }),
      (e) => alive && setSt({ hs: want, data: null, error: String(e) }),
    );
    return () => {
      alive = false;
    };
  }, [hs, year, want]);
  if (!hs) return { data: null, loading: false, error: null };
  const mine = st.hs === want;
  const sameProduct = st.hs?.split("@")[0] === hs;
  return {
    data: mine || (sameProduct && year != null) ? st.data : null,
    loading: !mine || (!st.data && !st.error),
    error: mine ? st.error : null,
  };
}

/** UCDP conflict events (null data while off or loading). */
export function useConflict(on: boolean): { data: ConflictData | null; loading: boolean; error: string | null } {
  const [st, setSt] = useState<{ data: ConflictData | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    if (!on || st.data) return;
    let alive = true;
    conflictData().then(
      (data) => alive && setSt({ data, error: null }),
      (e) => alive && setSt({ data: null, error: String(e) }),
    );
    return () => {
      alive = false;
    };
  }, [on, st.data]);
  return { data: on ? st.data : null, loading: on && !st.data && !st.error, error: on ? st.error : null };
}
