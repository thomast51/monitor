import { useEffect, useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Standing } from "../components/Standing";
import type { EChartsOption } from "echarts";
import { useStore, useStoreApi } from "../state/store";
import { useIndicator, useIndicators } from "../lib/hooks";
import { api, latest, type CountryEvent, type IndicatorData, type Notes } from "../lib/api";
import { BY_ISO, GROUPS, countryName, wikiTitle } from "../lib/countries";
import { METRICS, PROFILE_CODES, metricByCode } from "../lib/metrics";
import { fmtAxis, fmtValue } from "../lib/format";
import { GRAPHITE, INK, VERMILION } from "../lib/color";
import { EChart } from "../charts/EChart";
import { Loader } from "../components/Loader";
import { CountryDossier } from "./CountryDossier";
import { hasInstance, openPanel } from "../workspace/dock";
import { CountrySearch } from "../components/CountrySearch";
import { useScopeId } from "../state/store";

/** Statistics by group, for the chart's picker. */
const METRIC_GROUPS = (() => {
  const out = new Map<string, typeof METRICS>();
  for (const m of METRICS) out.set(m.group, [...(out.get(m.group) ?? []), m]);
  return [...out.entries()];
})();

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

// ---------- Timeline (Wikidata events) ----------

type Kind = CountryEvent["kind"];
export const EVENT_KINDS: { kind: Kind; label: string; color: string }[] = [
  { kind: "election", label: "Elections", color: "#7A7368" },
  { kind: "conflict", label: "Wars", color: "#C8442B" },
  { kind: "coup", label: "Coups", color: "#8A63C9" },
  { kind: "revolution", label: "Revolutions", color: "#B5651D" },
  { kind: "crisis", label: "Crises", color: "#C99A1E" },
];
const KIND = Object.fromEntries(EVENT_KINDS.map((k) => [k.kind, k])) as Record<Kind, (typeof EVENT_KINDS)[number]>;
const year = (d: string) => +d.slice(0, 4);

/** Bands and lines for the history chart, on its year axis. */
function eventMarks(events: CountryEvent[], years: number[], shown: Set<Kind>) {
  if (!years.length) return {};
  const lo = years[0], hi = years[years.length - 1];
  // A category axis reads numbers as positions, not years: give the index
  // of the nearest year shown.
  const snap = (y: number) => {
    let best = 0;
    years.forEach((x, i) => Math.abs(x - y) < Math.abs(years[best] - y) && (best = i));
    return best;
  };
  const areas: object[] = [];
  const lines: object[] = [];
  for (const e of events) {
    if (!shown.has(e.kind)) continue;
    const a = year(e.date), b = e.end ? year(e.end) : a;
    if (b < lo || a > hi) continue;
    const c = KIND[e.kind].color;
    if (e.kind === "election") {
      lines.push({ xAxis: snap(a), lineStyle: { color: c, type: "dashed", width: 1, opacity: 0.85 }, label: { show: false }, name: e.label });
    } else {
      const from = snap(Math.max(a, lo));
      // A one-day event still gets a year's width, so it shows.
      const to = Math.max(snap(Math.min(b, hi)), Math.min(from + 1, years.length - 1));
      areas.push([{ xAxis: from, itemStyle: { color: c, opacity: 0.22 }, name: e.label }, { xAxis: to }]);
    }
  }
  return {
    markArea: { silent: true, label: { show: false }, data: areas },
    markLine: { silent: true, symbol: "none", data: lines },
  };
}

/** The timeline list under the chart, with kind filters. */
function Timeline({ events, error, loading, shown, setShown }: { events: CountryEvent[] | null; error: string | null; loading: boolean; shown: Set<Kind>; setShown: (s: Set<Kind>) => void }) {
  const [all, setAll] = useState(false);
  const list = (events ?? []).filter((e) => shown.has(e.kind)).slice().reverse();
  const counts = new Map<Kind, number>();
  for (const e of events ?? []) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  return (
    <section className="timeline">
      <div className="section-title">
        Timeline <span className="muted">· since 1960, from Wikidata</span>
      </div>
      <div className="timeline-kinds">
        {EVENT_KINDS.map((k) => (
          <button
            key={k.kind}
            className={shown.has(k.kind) ? "on" : ""}
            disabled={!counts.get(k.kind)}
            onClick={() => {
              const next = new Set(shown);
              if (next.has(k.kind)) next.delete(k.kind);
              else next.add(k.kind);
              setShown(next);
            }}
          >
            <i style={{ background: k.color }} />
            {k.label} {counts.get(k.kind) ? <em>{counts.get(k.kind)}</em> : null}
          </button>
        ))}
      </div>
      {loading && <Loader compact label="Loading the timeline from Wikidata…" />}
      {error && <p className="err">Timeline unavailable: {error}</p>}
      {events && !events.length && <p className="muted">No dated events on Wikidata for this country.</p>}
      <ol className="timeline-list">
        {list.slice(0, all ? undefined : 12).map((e) => (
          <li key={e.url + e.date} onClick={() => void openUrl(e.url)} title="Open on Wikipedia">
            <span className="tl-date">{e.date}{e.end && e.end !== e.date ? `–${e.end.slice(0, 4)}` : ""}</span>
            <i style={{ background: KIND[e.kind].color }} />
            <span className="tl-label">{e.label}</span>
          </li>
        ))}
      </ol>
      {list.length > 12 && (
        <button className="link" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
    </section>
  );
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

  // Timeline events (Wikidata), on the chart and listed under it.
  const [events, setEvents] = useState<CountryEvent[] | null>(null);
  const [eventsErr, setEventsErr] = useState<string | null>(null);
  const [shown, setShown] = useState<Set<Kind>>(() => new Set(EVENT_KINDS.map((k) => k.kind)));
  useEffect(() => {
    setEvents(null);
    setEventsErr(null);
    if (!focus) return;
    let alive = true;
    api.events(focus).then(
      (e) => alive && setEvents(e),
      (e) => alive && setEventsErr(String(e)),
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
        {
          name: countryName(focus),
          type: "line",
          data: years.map((y) => ownMap.get(y) ?? null),
          lineStyle: { color: VERMILION, width: 2 },
          itemStyle: { color: VERMILION },
          ...eventMarks(events ?? [], years, shown),
        },
        { name: "World median", type: "line", data: years.map((y) => med.get(y) ?? null), lineStyle: { color: GRAPHITE, type: "dashed", width: 1 }, itemStyle: { color: GRAPHITE } },
      ],
    };
  }, [focus, active, range, metric?.unit, events, shown]);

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
        <div className="section-title chart-head">
          <select
            className="chart-metric-select"
            value={metricCode}
            onChange={(e) => store.getState().setMetric(e.target.value)}
            title="Choose the statistic (a linked globe maps it too)"
          >
            {METRIC_GROUPS.map(([g, ms]) => (
              <optgroup key={g} label={g}>
                {ms.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <span className="muted">· vs world median</span>
        </div>
        {chart ? <EChart option={chart} className="chart chart-md" /> : <div className="chart chart-md"><Loader label={`Loading ${metric?.label ?? "data"}…`} /></div>}
      </section>

      <Timeline events={events} error={eventsErr} loading={!events && !eventsErr} shown={shown} setShown={setShown} />

      <Standing iso3={focus} />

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
