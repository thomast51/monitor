import { useEffect, useRef, useState } from "react";
import { loadIndicator, type IndicatorData } from "./api";

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

export function useIndicator(code: string | null): Loaded<IndicatorData> {
  const [state, setState] = useState<Loaded<IndicatorData>>({ data: null, error: null, loading: !!code });
  useEffect(() => {
    if (!code) return setState({ data: null, error: null, loading: false });
    let alive = true;
    setState((s) => ({ data: s.data?.code === code ? s.data : null, error: null, loading: true }));
    loadIndicator(code).then(
      (data) => alive && setState({ data, error: null, loading: false }),
      (e) => alive && setState({ data: null, error: String(e), loading: false }),
    );
    return () => {
      alive = false;
    };
  }, [code]);
  return state;
}

/** Loads several indicators in the background (low priority); returns
 *  whatever has arrived so far. */
export function useIndicators(codes: string[]): { data: Record<string, IndicatorData>; errors: Record<string, string> } {
  const key = codes.join("|");
  const [data, setData] = useState<Record<string, IndicatorData>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    setErrors({});
    for (const c of codes) {
      loadIndicator(c, "low").then(
        (d) => alive && setData((prev) => ({ ...prev, [c]: d })),
        (e) => alive && setErrors((prev) => ({ ...prev, [c]: String(e) })),
      );
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { data, errors };
}

/** Element size, for canvases that must be told their dimensions. */
export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      setSize({ w: Math.round(width), h: Math.round(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/** Re-renders every `ms` (clocks, "5m ago" labels). */
export function useTick(ms: number): number {
  const [t, setT] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setT(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return t;
}
