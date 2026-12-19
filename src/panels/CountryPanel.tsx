import { useEffect, useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { EChartsOption } from "echarts";
import { useStore, useStoreApi } from "../state/store";
import { useIndicator, useIndicators } from "../lib/hooks";
import { api, latest, type IndicatorData, type Notes } from "../lib/api";
import { BY_ISO, GROUPS, countryName, wikiTitle } from "../lib/countries";
import { PROFILE_CODES, metricByCode } from "../lib/metrics";
import { fmtAxis, fmtValue } from "../lib/format";
import { GRAPHITE, INK, VERMILION } from "../lib/color";
import { EChart } from "../charts/EChart";
import { Loader } from "../components/Loader";
import { CountryDossier } from "./CountryDossier";
import { hasInstance, openPanel } from "../workspace/dock";
import { CountrySearch } from "../components/CountrySearch";
import { useScopeId } from "../state/store";

/** Rank of a country among all countries for an indicator's latest values. */
function rankOf(d: IndicatorData, iso: string): [number, number] | null {
  const vals: [string, number][] = [];
  for (const c of BY_ISO.keys()) {
    const l = latest(d.series[c]);
    if (l) vals.push([c, l[1]]);
  }
  vals.sort((a, b) => b[1] - a[1]);
  const i = vals.findIndex(([c]) => c === iso);
  return i < 0 ? null : [i + 1, vals.length];
}

function medianByYear(d: IndicatorData): Map<number, number> {
  const byYear = new Map<number, number[]>();
  for (const iso of BY_ISO.keys()) {
    for (const [y, v] of d.series[iso] ?? []) {
      const arr = byYear.get(y);
      if (arr) arr.push(v);
      else byYear.set(y, [v]);
    }
  }
  const out = new Map<number, number>();
  for (const [y, arr] of byYear) {
    if (arr.length < 20) continue; // too few countries reporting to be meaningful
    arr.sort((a, b) => a - b);
    const m = arr.length >> 1;
    out.set(y, arr.length % 2 ? arr[m] : (arr[m - 1] + arr[m]) / 2);
  }
  return out;
}

export function CountryPanel() {
  const store = useStoreApi();
  const scope = useScopeId();
  const focus = useStore((s) => s.focus);
  const metricCode = useStore((s) => s.metric);
  const range = useStore((s) => s.range);
  const metric = metricByCode(metricCode);
  const profile = useIndicators(focus ? PROFILE_CODES : []);
  const { data: active } = useIndicator(focus ? metricCode : null);

  const [notes, setNotes] = useState<Notes | null>(null);
  const [notesErr, setNotesErr] = useState<string | null>(null);
  useEffect(() => {
    setNotes(null);
    setNotesErr(null);
    if (!focus) return;
    let alive = true;
    api.notes(wikiTitle(focus)).then(
      (n) => alive && setNotes(n),
      (e) => alive && setNotesErr(String(e)),
    );
    return () => {
      alive = false;
    };
  }, [focus]);

  const chart: EChartsOption | null = useMemo(() => {
    if (!focus || !active) return null;
    const own = active.series[focus] ?? [];
    const [from, to] = range;
    const inRange = (y: number) => (from == null || y >= from) && (to == null || y <= to);
    const med = medianByYear(active);
    const years = [...new Set([...own.map((p) => p[0]), ...med.keys()])].filter(inRange).sort((a, b) => a - b);
    const ownMap = new Map(own);
    return {
      grid: { left: 4, right: 12, top: 26, bottom: 4, containLabel: true },
      legend: { top: 0, left: 0, itemWidth: 14, itemHeight: 2, data: [countryName(focus), "World median"] },
      tooltip: {
        trigger: "axis",
        valueFormatter: (v) => fmtValue(v as number, metric?.unit),
      },
      xAxis: { type: "category", data: years, boundaryGap: false },
      yAxis: { type: "value", scale: true, axisLabel: { formatter: (v: number) => fmtAxis(v, metric?.unit) } },
      series: [
        { name: countryName(focus), type: "line", data: years.map((y) => ownMap.get(y) ?? null), lineStyle: { color: VERMILION, width: 2 }, itemStyle: { color: VERMILION } },
        { name: "World median", type: "line", data: years.map((y) => med.get(y) ?? null), lineStyle: { color: GRAPHITE, type: "dashed", width: 1 }, itemStyle: { color: GRAPHITE } },
      ],
    };
  }, [focus, active, range, metric?.unit]);

  if (!focus) {
    return (
      <div className="panel empty country-empty">
        <p className="empty-title">No country selected</p>
        <CountrySearch autoFocus />
        <p>Or click a country on a globe of the same colour, or type its name in the command bar (<kbd>Ctrl</kbd>+<kbd>K</kbd>).</p>
      </div>
    );
  }

  const memberOf = Object.entries(GROUPS)
    .filter(([, g]) => g.members.includes(focus))
    .map(([k]) => k);

  return (
    <div className="panel country">
      <header className="country-head">
        <CountrySearch />
        <div className="kicker">
          {focus}
          {memberOf.length > 0 && <> · {memberOf.join(" · ")}</>}
        </div>
        <h1 className="country-title">
          <span>{countryName(focus)}</span>
          {notes?.thumbnail && <img className="country-flag" src={notes.thumbnail} alt="" />}
        </h1>
        {/* Only with a globe in this tab's link group. */}
        {hasInstance("globe", scope) && (
          <button className="link" onClick={() => store.getState().flyTo(focus)}>
            Locate on globe
          </button>
        )}
        <button className="link by-region" onClick={() => openPanel("regions")}>
          By region →
        </button>
      </header>

      <section className="figures">
        {PROFILE_CODES.map((code) => {
          const m = metricByCode(code);
          const d = profile.data[code];
          const l = d ? latest(d.series[focus]) : null;
          const r = d ? rankOf(d, focus) : null;
          return (
            <div
              key={code}
              className={"figure" + (code === metricCode ? " active" : "")}
              onClick={() => store.getState().setMetric(code)}
              title="Show this metric on the globe"
            >
              <div className="fig-label">{m?.label}</div>
              <div className="fig-value">{d ? fmtValue(l?.[1], m?.unit) : profile.errors[code] ? "err" : "…"}</div>
              <div className="fig-meta">
                {l?.[0] ?? ""}
                {r && <span> · #{r[0]}/{r[1]}</span>}
              </div>
            </div>
          );
        })}
      </section>

      <section className="country-chart">
        <div className="section-title">
          {metric?.label} <span className="muted">· vs world median</span>
        </div>
        {chart ? <EChart option={chart} className="chart chart-md" /> : <div className="chart chart-md"><Loader label={`Loading ${metric?.label ?? "data"}…`} /></div>}
      </section>

      <CountryDossier iso3={focus} />

      <section className="notes">
        <div className="section-title">Notes</div>
        {notesErr && <p className="err">{notesErr}</p>}
        {!notes && !notesErr && <Loader compact label="Loading Wikipedia…" />}
        {notes && (
          <>
            {notes.summary.split("\n").filter(Boolean).slice(0, 3).map((p, i) => (
              <p key={i} className={i === 0 ? "lede" : ""}>{p}</p>
            ))}
            {notes.history && (
              <>
                <div className="section-title sub">{notes.history_title}</div>
                {notes.history.split("\n").filter(Boolean).map((p, i) => (
                  <p key={i} className={i === 0 ? "dropcap" : ""}>{p}</p>
                ))}
              </>
            )}
            <button className="link" onClick={() => openUrl(notes.url)} style={{ color: INK }}>
              Continue on Wikipedia ↗
            </button>
          </>
        )}
      </section>
    </div>
  );
}
