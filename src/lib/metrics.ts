// Curated World Bank indicators. `short` is the command-bar keyword.

export type Unit = "usd" | "pct" | "count" | "per1000" | "years" | "births" | "tonnes" | "index";

export interface Metric {
  code: string;
  short: string;
  label: string;
  unit: Unit;
  /** Diverging metrics are coloured around zero (growth, balances). */
  diverging?: boolean;
  /** "high": more is worse (inflation, debt…), coloured pale to deep red. */
  worse?: "high";
  group: "Economy" | "Trade & Finance" | "People" | "Society" | "Energy & Environment";
  aliases?: string[];
}

export const METRICS: Metric[] = [
  { code: "NY.GDP.MKTP.CD", short: "GDP", label: "GDP", unit: "usd", group: "Economy" },
  { code: "NY.GDP.PCAP.CD", short: "GDPPC", label: "GDP per capita", unit: "usd", group: "Economy", aliases: ["PERCAPITA", "INCOME"] },
  { code: "NY.GDP.MKTP.KD.ZG", short: "GROWTH", label: "GDP growth", unit: "pct", diverging: true, group: "Economy" },
  { code: "FP.CPI.TOTL.ZG", short: "INFL", label: "Inflation (CPI)", unit: "pct", worse: "high", group: "Economy", aliases: ["INFLATION", "CPI"] },
  { code: "SL.UEM.TOTL.ZS", short: "UNEMP", label: "Unemployment", unit: "pct", worse: "high", group: "Economy", aliases: ["UNEMPLOYMENT", "JOBLESS"] },
  { code: "GC.DOD.TOTL.GD.ZS", short: "DEBT", label: "Central gov. debt, % GDP", unit: "pct", worse: "high", group: "Trade & Finance" },
  { code: "NE.EXP.GNFS.ZS", short: "EXPORTS", label: "Exports, % GDP", unit: "pct", group: "Trade & Finance", aliases: ["EXP"] },
  { code: "NE.TRD.GNFS.ZS", short: "TRADE", label: "Trade, % GDP", unit: "pct", group: "Trade & Finance", aliases: ["OPENNESS"] },
  { code: "BN.CAB.XOKA.GD.ZS", short: "CA", label: "Current account, % GDP", unit: "pct", diverging: true, group: "Trade & Finance", aliases: ["CURRENTACCOUNT"] },
  { code: "BX.KLT.DINV.WD.GD.ZS", short: "FDI", label: "FDI net inflows, % GDP", unit: "pct", diverging: true, group: "Trade & Finance" },
  { code: "MS.MIL.XPND.GD.ZS", short: "MIL", label: "Military spending, % GDP", unit: "pct", group: "Trade & Finance", aliases: ["MILITARY", "DEFENCE", "DEFENSE"] },
  { code: "SP.POP.TOTL", short: "POP", label: "Population", unit: "count", group: "People", aliases: ["POPULATION"] },
  { code: "SP.POP.GROW", short: "POPGROW", label: "Population growth", unit: "pct", diverging: true, group: "People" },
  { code: "SP.DYN.CBRT.IN", short: "BIRTH", label: "Birth rate", unit: "per1000", group: "People", aliases: ["BIRTHRATE", "BIRTHS"] },
  { code: "SP.DYN.TFRT.IN", short: "FERT", label: "Fertility rate", unit: "births", group: "People", aliases: ["FERTILITY"] },
  { code: "SP.DYN.LE00.IN", short: "LIFE", label: "Life expectancy", unit: "years", group: "People", aliases: ["LIFEEXP"] },
  { code: "SP.URB.TOTL.IN.ZS", short: "URBAN", label: "Urban population", unit: "pct", group: "People" },
  { code: "SI.POV.GINI", short: "GINI", label: "Gini index", unit: "index", worse: "high", group: "Society", aliases: ["INEQUALITY"] },
  { code: "IT.NET.USER.ZS", short: "NET", label: "Internet users", unit: "pct", group: "Society", aliases: ["INTERNET"] },
  { code: "NY.GDP.PETR.RT.ZS", short: "OIL", label: "Oil rents, % GDP", unit: "pct", group: "Energy & Environment", aliases: ["PETROL", "OILRENTS"] },
  { code: "EG.FEC.RNEW.ZS", short: "RENEW", label: "Renewables, % of energy use", unit: "pct", group: "Energy & Environment", aliases: ["RENEWABLES"] },
  { code: "EN.GHG.CO2.PC.CE.AR5", short: "CO2", label: "CO₂ per capita", unit: "tonnes", worse: "high", group: "Energy & Environment", aliases: ["EMISSIONS"] },
];

export const DEFAULT_METRIC = "NY.GDP.PCAP.CD";

export const PROFILE_CODES = [
  "SP.POP.TOTL",
  "NY.GDP.MKTP.CD",
  "NY.GDP.PCAP.CD",
  "NY.GDP.MKTP.KD.ZG",
  "FP.CPI.TOTL.ZG",
  "SL.UEM.TOTL.ZS",
  "SP.DYN.LE00.IN",
  "SP.DYN.CBRT.IN",
];

export const metricByCode = (code: string) => METRICS.find((m) => m.code === code);

export function findMetric(token: string): Metric | undefined {
  const t = token.toUpperCase();
  return METRICS.find((m) => m.short === t || m.aliases?.includes(t));
}
