import { useMemo, useState } from "react";
import { useStore, useStoreApi } from "../state/store";
import { useIndicator } from "../lib/hooks";
import { latest } from "../lib/api";
import { BY_ISO, countryName } from "../lib/countries";
import { metricByCode } from "../lib/metrics";
import { fmtValue } from "../lib/format";
import { makeScale, scaleKind } from "../lib/color";
import { Loader } from "../components/Loader";
import { useCsv } from "../lib/csvExport";
import { MetricSelect } from "../components/MetricSelect";

export function RankingPanel() {
  const store = useStoreApi();
  const metricCode = useStore((s) => s.metric);
  const selection = useStore((s) => s.selection);
  const { select } = store.getState();
  const metric = metricByCode(metricCode);
  const { data, loading, error } = useIndicator(metricCode);
  const [filter, setFilter] = useState("");
  const [asc, setAsc] = useState(false);

  const rows = useMemo(() => {
    if (!data) return [];
    const out: { iso: string; year: number; value: number }[] = [];
    for (const iso of BY_ISO.keys()) {
      const l = latest(data.series[iso]);
      if (l) out.push({ iso, year: l[0], value: l[1] });
    }
    return out.sort((a, b) => b.value - a.value);
  }, [data]);

  useCsv("ranking", () => ({
    name: `ranking-${metric?.label ?? metricCode}`,
    columns: ["rank", "country", "iso3", "year", metric ? `${metric.label} (${metric.unit})` : metricCode],
    rows: rows.map((r, i) => [i + 1, countryName(r.iso), r.iso, r.year, r.value]),
  }));
  const scale = useMemo(() => makeScale(rows.map((r) => r.value), scaleKind(metric)), [rows, metric]);
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  const f = filter.trim().toLowerCase();
  const shown = rows
    .map((r, i) => ({ ...r, rank: i + 1 }))
    .filter((r) => !f || countryName(r.iso).toLowerCase().includes(f) || r.iso.toLowerCase().startsWith(f));
  if (asc) shown.reverse();

  return (
    <div className="panel ranking">
      <div className="toolbar">
        <MetricSelect className="toolbar-metric" />
        <input className="filter" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button onClick={() => setAsc(!asc)}>{asc ? "Lowest first" : "Highest first"}</button>
        {error && <span className="err">{error}</span>}
      </div>
      {loading && <Loader overlay label={`Loading ${metric?.label ?? "data"} from the World Bank…`} />}
      <div className="scroll">
        <table className="grid-table dense">
          <thead>
            <tr>
              <th className="num">#</th>
              <th>Country</th>
              <th className="num">Value</th>
              <th className="num">Year</th>
              <th className="bar-col" />
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr
                key={r.iso}
                className={selection.includes(r.iso) ? "selected" : ""}
                onClick={(e) => select(r.iso, e.ctrlKey || e.shiftKey ? "toggle" : "replace")}
              >
                <td className="num muted">{r.rank}</td>
                <td>{countryName(r.iso)}</td>
                <td className="num">{fmtValue(r.value, metric?.unit)}</td>
                <td className="num muted">{r.year}</td>
                <td className="bar-col">
                  <i style={{ width: `${(Math.abs(r.value) / max) * 100}%`, background: scale.color(r.value) }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
