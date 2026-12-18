// React hooks over the flow data (requests are shared, see flowsApi).
import { useEffect, useState } from "react";
import type { Loaded } from "./hooks";
import {
  COMMODITIES, commodityFlows, flowsApi, iso3ToCt, partnersOf,
  type Flow, type GeoLine, type Partners,
} from "./flows";

function useLoad<T>(key: string | null, load: () => Promise<T>): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({ data: null, error: null, loading: !!key });
  useEffect(() => {
    if (!key) return setState({ data: null, error: null, loading: false });
    let alive = true;
    setState({ data: null, error: null, loading: true });
    load().then(
      (data) => alive && setState({ data, error: null, loading: false }),
      (e) => alive && setState({ data: null, error: String(e), loading: false }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

export function useGeoLayer(layer: "cables" | "lanes", enabled: boolean): Loaded<GeoLine[]> {
  return useLoad(enabled ? layer : null, () => flowsApi.geo(layer));
}

export function useCommodity(key: "oil" | "lng", enabled: boolean): Loaded<{ flows: Flow[]; missing: string[] }> {
  const c = COMMODITIES[key];
  return useLoad(enabled ? key : null, async () => {
    const codes = c.importers.map(iso3ToCt).filter((n): n is number => n != null);
    const data = await flowsApi.trade(codes, c.hs, "M");
    const missing = c.importers.filter((iso) => data.missing.includes(iso3ToCt(iso) ?? -1));
    return { flows: commodityFlows(data), missing };
  });
}

export function useTrade(iso3: string | null): Loaded<{ exports: Partners; imports: Partners }> {
  return useLoad(iso3, async () => {
    const code = iso3 ? iso3ToCt(iso3) : null;
    if (!iso3 || code == null) throw new Error("No trade code for this country");
    // Sequential on purpose: Comtrade allows about one call per second.
    const x = await flowsApi.trade([code], "TOTAL", "X");
    const m = await flowsApi.trade([code], "TOTAL", "M");
    return { exports: partnersOf(iso3, x), imports: partnersOf(iso3, m) };
  });
}
