import { useEffect, useState } from "react";
import { useTick } from "../lib/hooks";
import { useStore } from "../state/store";
import { PEN_STATE, PEN_TOGGLE } from "./InkOverlay";
import { SNAP } from "./Snapshot";
import { countryName } from "../lib/countries";
import { metricByCode } from "../lib/metrics";
import { applyLayout, LAYOUTS } from "../workspace/dock";

const CLOCKS: [string, string][] = [
  ["NYC", "America/New_York"],
  ["LDN", "Europe/London"],
  ["PAR", "Europe/Paris"],
  ["DXB", "Asia/Dubai"],
  ["HKG", "Asia/Hong_Kong"],
  ["TYO", "Asia/Tokyo"],
];

function parts(now: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  return { weekday: p.weekday as string, hh: parseInt(p.hour, 10) % 24, mm: parseInt(p.minute, 10), text: `${p.hour}:${p.minute}` };
}

/** NYSE session from New York local time (exchange holidays ignored). */
function nyse(now: Date): { label: string; cls: string } {
  const { weekday, hh, mm } = parts(now, "America/New_York");
  if (weekday === "Sat" || weekday === "Sun") return { label: "Closed", cls: "closed" };
  const t = hh * 60 + mm;
  if (t >= 570 && t < 960) return { label: "Open", cls: "open" };
  if (t >= 240 && t < 570) return { label: "Pre-market", cls: "pre" };
  if (t >= 960 && t < 1200) return { label: "After hours", cls: "pre" };
  return { label: "Closed", cls: "closed" };
}

export function Dateline() {
  const now = new Date(useTick(15_000));
  const metric = metricByCode(useStore((s) => s.metric));
  const selection = useStore((s) => s.selection);
  const market = nyse(now);

  return (
    <header className="dateline">
      <div className="brand">
        <span className="brand-name">Monitor</span>
        <span className="brand-sub">The Atlas Desk</span>
      </div>
      <div className="dl-date">
        {now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
      </div>
      <div className="dl-clocks">
        {CLOCKS.map(([k, tz]) => (
          <span key={k}>
            <b>{k}</b> {parts(now, tz).text}
          </span>
        ))}
        <span>
          <b>UTC</b> {now.toISOString().slice(11, 16)}
        </span>
      </div>
      <div className={"dl-market " + market.cls}>
        <i /> NYSE {market.label}
      </div>
      <div className="dl-context">
        <span className="muted">Mapping</span> {metric?.label}
        {selection.length > 0 && (
          <>
            <span className="muted"> · Selected</span>{" "}
            {selection.length <= 3 ? selection.map((s) => countryName(s)).join(", ") : `${selection.length} countries`}
          </>
        )}
      </div>
      <div className="dl-layouts">
        {LAYOUTS.map((l) => (
          <button key={l} onClick={() => applyLayout(l)}>
            {l}
          </button>
        ))}
      </div>
      <PenButton />
      <button className="dl-theme" title="Save this window as a PNG in Pictures\\Monitor (Ctrl+Shift+S)" onClick={() => window.dispatchEvent(new Event(SNAP))}>
        Snap
      </button>
      <ThemeToggle />
      <button className="dl-command" onClick={() => window.dispatchEvent(new Event("monitor:command"))}>
        Command <kbd>Ctrl K</kbd>
      </button>
    </header>
  );
}

function ThemeToggle() {
  const theme = useStore((s) => s.theme);
  const night = theme === "night";
  return (
    <button
      className="dl-theme"
      title={night ? "Day edition (paper)" : "Night edition (dark)"}
      onClick={() => useStore.getState().setTheme(night ? "day" : "night")}
    >
      {night ? "Day" : "Night"}
    </button>
  );
}

function PenButton() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const f = (e: Event) => setOn((e as CustomEvent<boolean>).detail);
    window.addEventListener(PEN_STATE, f);
    return () => window.removeEventListener(PEN_STATE, f);
  }, []);
  return (
    <button
      className={"dl-theme dl-pen" + (on ? " on" : "")}
      title="Pen: draw anywhere (D). Shift+D erases everything."
      onClick={() => window.dispatchEvent(new Event(PEN_TOGGLE))}
    >
      Pen <kbd>D</kbd>
    </button>
  );
}
