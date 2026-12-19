// While a Regions panel is open, the focused country is drawn as its
// regions, coloured by the chosen metric, with its own legend.
import { useEffect, useMemo } from "react";
import { useStore } from "../state/store";
import { useRegionView } from "../lib/regionHooks";
import { levelLabel, regionMetric } from "../lib/regions";
import { makeScale, NO_DATA, scaleKind } from "../lib/color";
import { countryName } from "../lib/countries";
import { fmtAxis, fmtValue } from "../lib/format";
import type { Engine, RegionFeature } from "./engine";
import { Loader } from "../components/Loader";

export const REGION_PICK = "monitor:region-pick";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function RegionOverlay({ engine }: { engine: Engine }) {
  const { setRegionLayer } = engine;
  const active = useStore((s) => s.regionView.active);
  const focus = useStore((s) => s.focus);
  const metricKey = useStore((s) => s.regionView.metric);
  const iso3 = active ? focus : null;
  const v = useRegionView(iso3);
  const metric = regionMetric(metricKey);

  // Shapes become globe features once per country.
  const features = useMemo((): RegionFeature[] => {
    if (!iso3 || !v.shapes?.length) return [];
    return v.shapes.map((s, idx) => ({
      type: "Feature",
      geometry: { type: "MultiPolygon", coordinates: s.polygons },
      properties: { region: true, iso3, idx, name: s.name, code: null },
    }));
  }, [iso3, v.shapes]);

  const byCode = useMemo(() => new Map(v.regions.map((r) => [r.row.code, r])), [v.regions]);
  const scale = useMemo(
    () => makeScale(v.regions.map((r) => r.value).filter((x): x is number => x != null), scaleKind(metric)),
    [v.regions, metric],
  );

  useEffect(() => {
    if (!iso3 || !features.length || !v.data?.rows.length) {
      setRegionLayer(null);
      return;
    }
    features.forEach((f, i) => (f.properties.code = v.match[i] ?? null));
    const ranked = [...v.regions].filter((r) => r.value != null).sort((a, b) => b.value! - a.value!);
    const rank = new Map(ranked.map((r, i) => [r.row.code, i + 1]));
    setRegionLayer({
      iso3,
      features,
      color: (f) => {
        const r = f.properties.code ? byCode.get(f.properties.code) : undefined;
        return r?.value != null ? scale.color(r.value) : NO_DATA;
      },
      tip: (f) => {
        const r = f.properties.code ? byCode.get(f.properties.code) : undefined;
        if (!r) return `<div class="globe-tip"><div class="tip-name">${esc(f.properties.name)}</div><div class="tip-metric">No matching figures</div></div>`;
        const share = metric.additive && r.value != null && v.national ? ` · ${((r.value / v.national) * 100).toFixed(1)}% of ${countryName(iso3)}` : "";
        const sub = r.row.name !== f.properties.name ? `<div class="tip-note">${esc(f.properties.name)} is part of this region</div>` : "";
        return `<div class="globe-tip">
          <div class="tip-name">${esc(r.row.name)}</div>
          <div class="tip-metric">${metric.label}, ${v.year ?? ""}</div>
          <div class="tip-value">${r.value != null ? fmtValue(r.value, metric.unit) : "No data"}<span>${share}</span></div>
          ${rank.get(r.row.code) ? `<div class="tip-rank">Rank ${rank.get(r.row.code)} of ${ranked.length} regions</div>` : ""}
          ${sub}
        </div>`;
      },
      onClick: (f) => f.properties.code && window.dispatchEvent(new CustomEvent(REGION_PICK, { detail: f.properties.code })),
    });
  }, [iso3, features, v.match, v.regions, v.national, v.year, v.data, byCode, scale, metric]);

  // Leaving the view gives the country back.
  useEffect(() => () => setRegionLayer(null), [setRegionLayer]);

  if (!iso3) return null;
  const loading = v.loadingData || v.loadingShapes;
  const shown = v.match.filter(Boolean).length;
  return (
    <>
      {loading && (
        <Loader
          compact
          label={v.loadingShapes ? "Loading region borders (first time only, ~40 MB)…" : `Loading ${metric.label.toLowerCase()} by region…`}
        />
      )}
      {!loading && v.data && (
        <div className="legend region-legend">
          <div className="region-legend-title">
            {countryName(iso3)} · {metric.label} · {v.level ? levelLabel(v.level).toLowerCase() : ""} · {v.year ?? "–"}
          </div>
          {v.data.rows.length > 0 ? (
            <>
              <div className="legend-ramp">
                {scale.ramp.map((c, i) => (
                  <div key={c + i} className="legend-cell">
                    <i style={{ background: c }} />
                    <span>{i < scale.breaks.length ? fmtAxis(+scale.breaks[i].toPrecision(2), metric.unit) : ""}</span>
                  </div>
                ))}
                <div className="legend-cell nodata">
                  <i style={{ background: NO_DATA }} />
                  <span>n/a</span>
                </div>
              </div>
              <div className="legend-note">
                {shown} of {v.shapes?.length ?? 0} map areas matched · {v.data.source}
              </div>
            </>
          ) : (
            <div className="legend-note">No regional figures for this country.</div>
          )}
        </div>
      )}
    </>
  );
}
