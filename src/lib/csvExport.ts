// "Export to CSV" for any panel: a panel registers a function that returns
// its current table; the tab bar shows a CSV button while that panel is
// active. Files go to Downloads\Monitor.
import { useContext, useEffect, useRef, useSyncExternalStore } from "react";
import { PanelContext } from "../workspace/PanelShell";
import { invoke } from "@tauri-apps/api/core";
import type { PanelKind } from "../workspace/panels";
import { SAVED } from "../components/Snapshot";

export type Cell = string | number | null | undefined;
export interface Table {
  /** File name stem, e.g. "ranking-gdp-per-capita". */
  name: string;
  columns: string[];
  rows: Cell[][];
  /** Ready-made CSV instead of columns/rows. */
  csv?: string;
}
type Getter = () => Table | null;

/** By panel id ("globe", "globe~2"…). */
const getters = new Map<string, Getter>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version++;
  for (const f of listeners) f();
};

/** Registers the panel's table for the CSV button (latest closure wins). */
export function useCsv(kindArg: PanelKind, get: Getter) {
  const kind = useContext(PanelContext).id || kindArg;
  const ref = useRef(get);
  ref.current = get;
  useEffect(() => {
    const g: Getter = () => ref.current();
    getters.set(kind, g);
    changed();
    return () => {
      if (getters.get(kind) === g) {
        getters.delete(kind);
        changed();
      }
    };
  }, [kind]);
}

export function useHasCsv(kind: string | null): boolean {
  useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => version,
  );
  return !!kind && getters.has(kind);
}

const cell = (v: Cell) => {
  if (v == null || (typeof v === "number" && !Number.isFinite(v))) return "";
  const s = String(v);
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (t: Table) => t.csv ?? [t.columns, ...t.rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

const toast = (detail: object) => void window.dispatchEvent(new CustomEvent(SAVED, { detail }));

/** Saves the panel's table and shows where (or why not). */
export async function exportCsv(kind: string): Promise<void> {
  const where = "Downloads\\Monitor";
  try {
    const t = getters.get(kind)?.();
    if (!t || (!t.rows.length && !t.csv)) return toast({ where, error: "this panel has no rows to export right now" });
    const path = await invoke<string>("save_csv", { name: slug(t.name) || kind, content: toCsv(t) });
    toast({ path, where });
  } catch (e) {
    toast({ where, error: String(e) });
  }
}
