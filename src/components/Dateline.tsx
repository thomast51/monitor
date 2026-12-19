import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTick } from "../lib/hooks";
import { useStore } from "../state/store";
import { PEN_STATE, PEN_TOGGLE } from "./InkOverlay";
import { SNAP } from "./Snapshot";
import { openHelp } from "./HelpSheet";
import { countryName } from "../lib/countries";
import { metricByCode } from "../lib/metrics";
import { LAYOUTS, type LayoutName } from "../workspace/dock";
import { applyView, deleteView, findView, resetLayout, saveView, switchLayout, useViews } from "../workspace/views";

/** Preset layouts, the user's saved views, and + to save the current one. */
function Layouts() {
  const { views, current } = useViews();
  const [naming, setNaming] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const [name, setName] = useState("");
  const [resetFor, setResetFor] = useState<{ name: LayoutName; x: number; y: number } | null>(null);
  const close = () => {
    setNaming(false);
    setName("");
  };
  const save = () => {
    if (!name.trim()) return;
    saveView(name);
    close();
  };
  const replacing = name.trim() ? findView(name) : undefined;
  return (
    <div className="dl-layouts">
      {LAYOUTS.map((l) => (
        <button
          key={l}
          className={current === l ? "on" : ""}
          onClick={() => switchLayout(l)}
          onContextMenu={(e) => {
            e.preventDefault();
            setResetFor({ name: l, x: e.clientX, y: e.clientY });
          }}
          title={`${l[0].toUpperCase()}${l.slice(1)} layout: kept as you leave it. Right-click to reset.`}
        >
          {l}
        </button>
      ))}
      {resetFor &&
        createPortal(
          <>
            <div className="link-menu-scrim" onPointerDown={() => setResetFor(null)} onContextMenu={(e) => (e.preventDefault(), setResetFor(null))} />
            <div className="link-menu tab-menu" style={{ left: resetFor.x, top: resetFor.y + 6 }}>
              <button
                onClick={() => {
                  resetLayout(resetFor.name);
                  setResetFor(null);
                }}
              >
                Reset {resetFor.name[0].toUpperCase() + resetFor.name.slice(1)} to its default layout
              </button>
            </div>
          </>,
          document.body,
        )}
      {views.map((v) => (
        <span key={v.name} className={`dl-view${current === v.name ? " on" : ""}`}>
          <button onClick={() => applyView(v.name)} title={`Switch to your "${v.name}" view`}>
            {v.name}
          </button>
          <button className="dl-view-x" onClick={() => deleteView(v.name)} title={`Delete the "${v.name}" view`}>
            ×
          </button>
        </span>
      ))}
      <span className="dl-add">
        <button ref={addRef} className={naming ? "on" : ""} onClick={() => (naming ? close() : setNaming(true))} title="Save the current arrangement as a view">
          +
        </button>
        {naming && createPortal(
          // Outside the top bar, which clips (and would scroll to) its contents.
          <div
            className="dl-add-pop"
            style={{
              top: (addRef.current?.getBoundingClientRect().bottom ?? 30) + 8,
              right: window.innerWidth - (addRef.current?.getBoundingClientRect().right ?? 0),
            }}
          >
            <input
              autoFocus
              value={name}
              maxLength={24}
              placeholder="Name this view"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") save();
                if (e.key === "Escape") close();
              }}
            />
            <button onClick={save} disabled={!name.trim()}>
              {replacing ? "Replace" : "Save"}
            </button>
            <p>
              {replacing
                ? `Replaces "${replacing.name}" with the current arrangement.`
                : "Starts from the panels as they are now. Changes you make while on this view are saved into it. Kept on this computer."}
            </p>
          </div>,
          document.body,
        )}
      </span>
    </div>
  );
}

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
  const plain = useStore((s) => s.globeMode) === "none";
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
        <span className="muted">Mapping</span> {plain ? "nothing (plain map)" : metric?.label}
        {selection.length > 0 && (
          <>
            <span className="muted"> · Selected</span>{" "}
            {selection.length <= 3 ? selection.map((s) => countryName(s)).join(", ") : `${selection.length} countries`}
          </>
        )}
      </div>
      <Layouts />
      <PenButton />
      <button className="dl-theme" title="Save this window as a PNG in Pictures\\Monitor (Ctrl+Shift+S)" onClick={() => window.dispatchEvent(new Event(SNAP))}>
        Snap
      </button>
      <ThemeToggle />
      <button className="dl-theme" title="Shortcuts and mouse gestures (?)" onClick={() => openHelp("keys")}>
        Help <kbd>?</kbd>
      </button>
      <button className="dl-theme" title="Settings (UN Comtrade key), data sources and About" onClick={() => openHelp("settings")}>
        Settings
      </button>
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
