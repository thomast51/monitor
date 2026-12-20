// The statistic of a tab's link group, chosen from inside the tab. A linked
// globe maps the same statistic, so either side can change it.
import { useStore, useStoreApi } from "../state/store";
import { METRICS } from "../lib/metrics";

const GROUPED = (() => {
  const out = new Map<string, typeof METRICS>();
  for (const m of METRICS) out.set(m.group, [...(out.get(m.group) ?? []), m]);
  return [...out.entries()];
})();

export function MetricSelect({ className }: { className?: string }) {
  const store = useStoreApi();
  const code = useStore((s) => s.metric);
  return (
    <select
      className={className}
      value={code}
      onChange={(e) => store.getState().setMetric(e.target.value)}
      onKeyDown={(e) => e.stopPropagation()}
      title="Choose the statistic (a linked globe maps it too)"
    >
      {GROUPED.map(([g, ms]) => (
        <optgroup key={g} label={g}>
          {ms.map((m) => (
            <option key={m.code} value={m.code}>
              {m.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
