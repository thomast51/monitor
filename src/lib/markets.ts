// Market vocabulary: default watchlist, commodity aliases, chart ranges.
import type { PeriodType } from "klinecharts";

export interface Instrument {
  symbol: string;
  label: string;
  group: "Indices & ETFs" | "Stocks" | "Commodities";
}

/** Seeded every launch (nothing is persisted). */
export const DEFAULT_WATCHLIST: Instrument[] = [
  { symbol: "SPY", label: "S&P 500 ETF", group: "Indices & ETFs" },
  { symbol: "QQQ", label: "Nasdaq 100 ETF", group: "Indices & ETFs" },
  { symbol: "DIA", label: "Dow Jones ETF", group: "Indices & ETFs" },
  { symbol: "IWM", label: "Russell 2000 ETF", group: "Indices & ETFs" },
  { symbol: "^VIX", label: "Volatility index", group: "Indices & ETFs" },
  { symbol: "TLT", label: "20y+ Treasuries ETF", group: "Indices & ETFs" },
  { symbol: "AAPL", label: "Apple", group: "Stocks" },
  { symbol: "MSFT", label: "Microsoft", group: "Stocks" },
  { symbol: "NVDA", label: "Nvidia", group: "Stocks" },
  { symbol: "AMZN", label: "Amazon", group: "Stocks" },
  { symbol: "GOOGL", label: "Alphabet", group: "Stocks" },
  { symbol: "JPM", label: "JPMorgan Chase", group: "Stocks" },
  { symbol: "XOM", label: "Exxon Mobil", group: "Stocks" },
  { symbol: "CL=F", label: "WTI crude", group: "Commodities" },
  { symbol: "BZ=F", label: "Brent crude", group: "Commodities" },
  { symbol: "NG=F", label: "Natural gas", group: "Commodities" },
  { symbol: "GC=F", label: "Gold", group: "Commodities" },
  { symbol: "SI=F", label: "Silver", group: "Commodities" },
  { symbol: "HG=F", label: "Copper", group: "Commodities" },
  { symbol: "ZW=F", label: "Wheat", group: "Commodities" },
];

/** Plain-word names for futures, usable in the command bar. */
export const COMMODITY_ALIASES: Record<string, string> = {
  WTI: "CL=F", CRUDE: "CL=F", BRENT: "BZ=F", NATGAS: "NG=F", GAS: "NG=F",
  GOLD: "GC=F", SILVER: "SI=F", COPPER: "HG=F", PLATINUM: "PL=F",
  WHEAT: "ZW=F", CORN: "ZC=F", SOY: "ZS=F", SOYBEANS: "ZS=F", COFFEE: "KC=F",
  COCOA: "CC=F", SUGAR: "SB=F", COTTON: "CT=F", CATTLE: "LE=F",
  SPX: "^GSPC", SP500: "^GSPC", NASDAQ: "^IXIC", DOW: "^DJI", VIX: "^VIX",
  TNX: "^TNX", DXY: "DX-Y.NYB", DOLLAR: "DX-Y.NYB", BITCOIN: "BTC-USD", BTC: "BTC-USD",
};

export interface RangeDef {
  key: string;
  range: string;
  interval: string;
  period: { type: PeriodType; span: number };
}

export const RANGES: RangeDef[] = [
  { key: "1D", range: "1d", interval: "5m", period: { type: "minute", span: 5 } },
  { key: "5D", range: "5d", interval: "15m", period: { type: "minute", span: 15 } },
  { key: "1M", range: "1mo", interval: "1h", period: { type: "hour", span: 1 } },
  { key: "6M", range: "6mo", interval: "1d", period: { type: "day", span: 1 } },
  { key: "1Y", range: "1y", interval: "1d", period: { type: "day", span: 1 } },
  { key: "5Y", range: "5y", interval: "1wk", period: { type: "week", span: 1 } },
  { key: "MAX", range: "max", interval: "1mo", period: { type: "month", span: 1 } },
];

/** Looks like a ticker: AAPL, BRK-B, CL=F, ^VIX, EURUSD=X, BTC-USD. */
export const TICKER_RE = /^\^?[A-Z0-9][A-Z0-9.\-]{0,9}(=[FX])?$/;

export function fmtPrice(v: number | null | undefined, currency = "USD"): string {
  if (v == null) return "—";
  const digits = Math.abs(v) < 10 ? 3 : 2;
  const s = v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: digits });
  return currency === "USD" ? s : `${s} ${currency}`;
}

export function fmtPct(v: number | null | undefined, signed = true): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${signed && v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}

export function fmtBig(v: number | null | undefined): string {
  if (v == null) return "—";
  const a = Math.abs(v);
  if (a >= 1e12) return (v / 1e12).toFixed(2) + "T";
  if (a >= 1e9) return (v / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (a >= 1e3) return (v / 1e3).toFixed(1) + "K";
  return v.toFixed(0);
}
