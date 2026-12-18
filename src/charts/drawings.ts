// Drawings on statistics charts, kept per chart key for the session.
// Points are stored in data space (category label or value per axis), so
// they follow resizes, and reappear when the same chart comes back.
import { useSyncExternalStore } from "react";

export type DrawTool = "trend" | "hline" | "vline" | "zone" | "note";

/** A position in data space. x is the category label (a year) on a
 *  category axis, otherwise a number. */
export interface DPoint {
  x: number | string;
  y: number;
}

export interface Drawing {
  id: string;
  tool: DrawTool;
  a: DPoint;
  b?: DPoint;
  text?: string;
}

const store = new Map<string, Drawing[]>();
const listeners = new Set<() => void>();
const EMPTY: Drawing[] = [];

const emit = () => listeners.forEach((l) => l());

export const drawingsStore = {
  get: (key: string) => store.get(key) ?? EMPTY,
  add(key: string, d: Drawing) {
    store.set(key, [...this.get(key), d]);
    emit();
  },
  remove(key: string, id: string) {
    store.set(key, this.get(key).filter((d) => d.id !== id));
    emit();
  },
  clear(key: string) {
    store.delete(key);
    emit();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export function useDrawings(key: string | undefined): Drawing[] {
  return useSyncExternalStore(drawingsStore.subscribe, () => (key ? drawingsStore.get(key) : EMPTY));
}

let n = 0;
export const newId = () => `d${Date.now().toString(36)}${(n++).toString(36)}`;
