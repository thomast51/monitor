import { useEffect, useMemo, useState } from "react";
import { Command } from "cmdk";
import { complete, describe, parse } from "./parse";
import { run } from "./run";
import { markets, type SearchHit } from "../lib/api";
import { useStore } from "../state/store";
import { openPanel } from "../workspace/dock";

const EXAMPLES: [string, string][] = [
  ["GDP FRA DEU ITA 2000-", "Compare GDP since 2000"],
  ["MAP BIRTH", "Colour the globe by birth rate"],
  ["NEWS JPN", "News about Japan"],
  ["NEWS FINANCE", "Markets & business wire"],
  ["HIST EGY", "Egypt: notes & history"],
  ["SEL G7", "Select the G7"],
  ["INFL BRICS BAR", "Inflation across BRICS, bar chart"],
  ["LAYOUT WIRE", "News-first layout"],
  ["POP", "Pop the active panel into a window"],
  ["NVDA", "Nvidia: chart and quote"],
  ["GOLD", "Gold futures"],
  ["FAV TSM", "Add TSMC to the watchlist"],
  ["LAYOUT MARKETS", "Trading layout"],
];

export function CommandBar() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [history, setHistory] = useState<string[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.("input, textarea, select");
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (!typing && !open && (e.key === "/" || e.key === "`")) {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("monitor:command", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("monitor:command", onOpen);
    };
  }, [open]);

  const parsed = useMemo(() => parse(value), [value]);
  const action = useMemo(() => (value.trim() ? describe(parsed) : null), [parsed, value]);
  const completions = useMemo(() => complete(value), [value]);

  // Live security search on the word being typed (Yahoo), shown below completions.
  const [secHits, setSecHits] = useState<SearchHit[]>([]);
  useEffect(() => {
    const last = value.trimEnd().split(/\s+/).pop() ?? "";
    if (/\s$/.test(value) || last.replace("$", "").length < 2) return setSecHits([]);
    const id = window.setTimeout(() => {
      markets.search(last.replace("$", "")).then((r) => setSecHits(r.quotes.slice(0, 5)), () => setSecHits([]));
    }, 220);
    return () => window.clearTimeout(id);
  }, [value]);

  const openSecurity = (h: SearchHit) => {
    useStore.getState().setSymbol(h.symbol);
    openPanel("quote");
    openPanel("chart");
    setValue("");
    setOpen(false);
  };

  const applyCompletion = (insert: string) => {
    const parts = value.trimEnd().split(/\s+/);
    parts[parts.length - 1] = insert;
    setValue(parts.join(" ") + " ");
  };

  const execute = (text: string) => {
    const p = parse(text);
    if (!describe(p)) return;
    run(p);
    setHistory((h) => [text.trim().toUpperCase(), ...h.filter((x) => x !== text.trim().toUpperCase())].slice(0, 8));
    setValue("");
    setOpen(false);
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={setOpen}
      shouldFilter={false}
      label="Command bar"
      className="cmdk"
      overlayClassName="cmdk-overlay"
      contentClassName="cmdk-content"
    >
      <div className="cmdk-head">
        <span className="cmdk-prompt">›</span>
        <Command.Input
          value={value}
          onValueChange={setValue}
          placeholder="GDP FRA DEU 2000-  ·  NEWS JPN  ·  MAP BIRTH  ·  HIST EGY"
          onKeyDown={(e) => {
            if (e.key === "Tab" && completions[0]) {
              e.preventDefault();
              applyCompletion(completions[0].insert);
            }
          }}
        />
      </div>
      <Command.List>
        {value.trim() && !action && !completions.length && (
          <div className="cmdk-empty">
            Not understood{parsed.unknown.length ? <>: <b>{parsed.unknown.join(" ")}</b></> : null}
          </div>
        )}
        {action && (
          <Command.Group heading="Run">
            <Command.Item value="__run" onSelect={() => execute(value)}>
              <span className="cmdk-action">{action}</span>
              <kbd>Enter</kbd>
            </Command.Item>
          </Command.Group>
        )}
        {completions.length > 0 && (
          <Command.Group heading="Complete">
            {completions.map((c) => (
              <Command.Item key={c.insert} value={"c-" + c.insert} onSelect={() => applyCompletion(c.insert)}>
                <span className="cmdk-token">{c.label}</span>
                <span className="cmdk-hint">{c.hint}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {secHits.length > 0 && (
          <Command.Group heading="Securities">
            {secHits.map((h) => (
              <Command.Item key={h.symbol} value={"s-" + h.symbol} onSelect={() => openSecurity(h)}>
                <span className="cmdk-token">{h.symbol}</span>
                <span className="cmdk-hint">
                  {h.name} · {h.kind} · {h.exchange}
                </span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {!value.trim() && history.length > 0 && (
          <Command.Group heading="Recent">
            {history.map((h) => (
              <Command.Item key={h} value={"h-" + h} onSelect={() => execute(h)}>
                <span className="cmdk-token">{h}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {!value.trim() && (
          <Command.Group heading="Examples">
            {EXAMPLES.map(([cmd, hint]) => (
              <Command.Item key={cmd} value={"e-" + cmd} onSelect={() => setValue(cmd)}>
                <span className="cmdk-token">{cmd}</span>
                <span className="cmdk-hint">{hint}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
      </Command.List>
      <div className="cmdk-foot">
        <span><kbd>Tab</kbd> complete</span>
        <span><kbd>Enter</kbd> run</span>
        <span><kbd>Esc</kbd> close</span>
        <span className="muted">Order is free · countries by name or ISO code · groups: G7 G20 EU BRICS ASEAN OPEC NATO GCC</span>
      </div>
    </Command.Dialog>
  );
}
