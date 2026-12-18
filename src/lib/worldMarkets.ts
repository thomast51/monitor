// Country-level market data for the globe, the commodity exposure section,
// the yield curve and the calendar.
import { invoke } from "@tauri-apps/api/core";
import { ctToIso3 } from "./flows";

export type Period = "1D" | "5D" | "1M" | "YTD" | "1Y";
export const PERIODS: Period[] = ["1D", "5D", "1M", "YTD", "1Y"];

/** US-listed fund tracking each country's stock market (returns in USD). */
export const COUNTRY_ETF: Record<string, string> = {
  USA: "SPY", CAN: "EWC", MEX: "EWW", BRA: "EWZ", CHL: "ECH", PER: "EPU", ARG: "ARGT", COL: "GXG",
  GBR: "EWU", DEU: "EWG", FRA: "EWQ", ITA: "EWI", ESP: "EWP", NLD: "EWN", CHE: "EWL", SWE: "EWD",
  NOR: "NORW", DNK: "EDEN", FIN: "EFNL", IRL: "EIRL", AUT: "EWO", BEL: "EWK", PRT: "PGAL", GRC: "GREK",
  POL: "EPOL", TUR: "TUR", ISR: "EIS",
  SAU: "KSA", ARE: "UAE", QAT: "QAT", EGY: "EGPT", ZAF: "EZA", NGA: "NGE",
  CHN: "MCHI", HKG: "EWH", TWN: "EWT", KOR: "EWY", JPN: "EWJ", IND: "INDA", IDN: "EIDO", MYS: "EWM",
  THA: "THD", PHL: "EPHE", SGP: "EWS", VNM: "VNM", PAK: "PAK",
  AUS: "EWA", NZL: "ENZL",
};

/** Currency of each country (euro area, CFA franc zones and dollarised
 *  economies included). The US dollar itself has no change against itself. */
const EURO = ["DEU", "FRA", "ITA", "ESP", "NLD", "BEL", "AUT", "IRL", "PRT", "GRC", "FIN", "SVK", "SVN", "EST", "LVA", "LTU", "LUX", "MLT", "CYP", "HRV", "MNE", "XKX", "AND", "MCO", "SMR"];
const XOF = ["BEN", "BFA", "CIV", "GNB", "MLI", "NER", "SEN", "TGO"];
const XAF = ["CMR", "CAF", "TCD", "COG", "GNQ", "GAB"];
export const COUNTRY_CURRENCY: Record<string, string> = {
  ...Object.fromEntries(EURO.map((c) => [c, "EUR"])),
  ...Object.fromEntries(XOF.map((c) => [c, "XOF"])),
  ...Object.fromEntries(XAF.map((c) => [c, "XAF"])),
  GBR: "GBP", CHE: "CHF", LIE: "CHF", SWE: "SEK", NOR: "NOK", DNK: "DKK", ISL: "ISK", POL: "PLN", CZE: "CZK",
  HUN: "HUF", ROU: "RON", BGR: "BGN", SRB: "RSD", UKR: "UAH", RUS: "RUB", BLR: "BYN", TUR: "TRY", GEO: "GEL",
  ARM: "AMD", AZE: "AZN", KAZ: "KZT", UZB: "UZS", ISR: "ILS", JOR: "JOD", LBN: "LBP", SAU: "SAR", ARE: "AED",
  QAT: "QAR", KWT: "KWD", BHR: "BHD", OMN: "OMR", IRQ: "IQD", IRN: "IRR", EGY: "EGP", MAR: "MAD", DZA: "DZD",
  TUN: "TND", LBY: "LYD", NGA: "NGN", GHA: "GHS", KEN: "KES", ETH: "ETB", TZA: "TZS", UGA: "UGX", ZAF: "ZAR",
  NAM: "NAD", BWA: "BWP", ZMB: "ZMW", MOZ: "MZN", AGO: "AOA", MDG: "MGA", MWI: "MWK", RWA: "RWF", SDN: "SDG",
  COD: "CDF", CHN: "CNY", HKG: "HKD", TWN: "TWD", KOR: "KRW", JPN: "JPY", MNG: "MNT", IND: "INR", PAK: "PKR",
  BGD: "BDT", LKA: "LKR", NPL: "NPR", IDN: "IDR", MYS: "MYR", THA: "THB", PHL: "PHP", SGP: "SGD", VNM: "VND",
  KHM: "KHR", MMR: "MMK", LAO: "LAK", AUS: "AUD", NZL: "NZD", PNG: "PGK", FJI: "FJD", CAN: "CAD", MEX: "MXN",
  GTM: "GTQ", HND: "HNL", NIC: "NIO", CRI: "CRC", DOM: "DOP", JAM: "JMD", TTO: "TTD", COL: "COP", VEN: "VES",
  PER: "PEN", BOL: "BOB", CHL: "CLP", ARG: "ARS", URY: "UYU", PRY: "PYG", BRA: "BRL",
};

/** Yahoo symbol for USD→currency ("JPY=X" = yen per dollar). */
export const fxSymbol = (ccy: string) => `${ccy}=X`;

export interface Perf {
  symbol: string;
  price: number | null;
  changes: Partial<Record<Period, number>>;
  error: string | null;
}

// ---------- Commodity exposure ----------

/** Futures → HS codes of what is physically exported. */
export const COMMODITY_HS: Record<string, { label: string; hs: string; note?: string }> = {
  "CL=F": { label: "Crude oil", hs: "2709" },
  "BZ=F": { label: "Crude oil", hs: "2709" },
  "NG=F": { label: "Natural gas (LNG and pipeline)", hs: "2711" },
  "HO=F": { label: "Refined oil products", hs: "2710" },
  "RB=F": { label: "Refined oil products", hs: "2710" },
  "GC=F": { label: "Gold", hs: "7108" },
  "SI=F": { label: "Silver", hs: "7106" },
  "PL=F": { label: "Platinum-group metals", hs: "7110" },
  "PA=F": { label: "Platinum-group metals", hs: "7110" },
  "HG=F": { label: "Copper (ores and refined)", hs: "2603,7403" },
  "ZW=F": { label: "Wheat", hs: "1001" },
  "ZC=F": { label: "Maize (corn)", hs: "1005" },
  "ZS=F": { label: "Soybeans", hs: "1201" },
  "KC=F": { label: "Coffee", hs: "0901" },
  "CC=F": { label: "Cocoa beans", hs: "1801" },
  "SB=F": { label: "Sugar", hs: "1701" },
  "CT=F": { label: "Cotton", hs: "5201" },
};

export interface Exporter {
  iso3: string;
  year: number;
  value: number;
  total: number | null;
  /** Share of the country's goods exports, 0..1. */
  share: number | null;
}

interface RawExporter { reporter: number; year: number; value: number; total: number | null }

// ---------- Yields and calendar ----------

export interface Yields {
  maturities: string[];
  rows: { date: string; values: (number | null)[] }[];
}

export interface CalEvent {
  date: string;
  time: string | null;
  title: string;
  kind: "fed" | "release" | "earnings";
  source: string;
  detail: string | null;
}

// ---------- API (one request per key per session) ----------

const memo = new Map<string, Promise<unknown>>();
function once<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = memo.get(key) as (Promise<T> & { at?: number }) | undefined;
  if (hit && Date.now() - (hit.at ?? 0) < ttlMs) return hit;
  const p = load() as Promise<T> & { at?: number };
  p.at = Date.now();
  memo.set(key, p);
  p.catch(() => memo.delete(key));
  return p;
}

export const worldApi = {
  perf: (symbols: string[]) =>
    once(`perf:${symbols.join(",")}`, 5 * 60_000, () => invoke<Perf[]>("market_perf", { symbols })),
  exporters: (hs: string) =>
    once(`exp:${hs}`, 24 * 3600_000, async () => {
      const rows = await invoke<RawExporter[]>("commodity_exporters", { hs });
      return rows
        .map((r) => {
          const iso3 = ctToIso3(r.reporter);
          return iso3
            ? { iso3, year: r.year, value: r.value, total: r.total, share: r.total ? Math.min(1, r.value / r.total) : null }
            : null;
        })
        .filter((e): e is Exporter => !!e);
    }),
  yields: () => once("yields", 3600_000, () => invoke<Yields>("treasury_yields")),
  calendar: () => once("calendar", 3600_000, () => invoke<{ events: CalEvent[]; errors: string[] }>("econ_calendar")),
};
