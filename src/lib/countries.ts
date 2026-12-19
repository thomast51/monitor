// Country geometry, names and lookup. Geometry: Natural Earth 1:50m via world-atlas.
import { feature, neighbors } from "topojson-client";
import { geoArea, geoCentroid } from "d3-geo";
import isoCountries from "i18n-iso-countries";
import en from "i18n-iso-countries/langs/en.json";
import topo from "world-atlas/countries-50m.json";
import topoLight from "world-atlas/countries-110m.json";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import type { Topology, GeometryCollection } from "topojson-specification";

isoCountries.registerLocale(en);

export interface CountryProps {
  iso3: string | null;
  name: string;
  /** [lng, lat] of the main landmass. */
  centroid: [number, number];
}
export type CountryFeature = Feature<Polygon | MultiPolygon, CountryProps>;

const DISPLAY: Record<string, string> = {
  USA: "United States", GBR: "United Kingdom", RUS: "Russia", CHN: "China", NLD: "Netherlands", IRN: "Iran", SYR: "Syria",
  KOR: "South Korea", PRK: "North Korea", COD: "DR Congo", COG: "Congo", TZA: "Tanzania",
  BOL: "Bolivia", VEN: "Venezuela", LAO: "Laos", MDA: "Moldova", CZE: "Czechia", TWN: "Taiwan",
  CIV: "Côte d'Ivoire", MKD: "North Macedonia", PSE: "Palestine", FSM: "Micronesia",
  BRN: "Brunei", TUR: "Türkiye", VNM: "Vietnam", CPV: "Cape Verde", XKX: "Kosovo",
  SWZ: "Eswatini", BHS: "Bahamas", GMB: "Gambia", VAT: "Vatican City", MMR: "Myanmar",
  CAF: "Central African Rep.", DOM: "Dominican Rep.", BIH: "Bosnia & Herzegovina",
  GNQ: "Equatorial Guinea", ARE: "UAE", SSD: "South Sudan", TLS: "Timor-Leste",
  FLK: "Falkland Is.", ATF: "Fr. Southern Lands", SLB: "Solomon Is.", PNG: "Papua New Guinea",
  VCT: "St Vincent", KNA: "St Kitts & Nevis", LCA: "St Lucia", TTO: "Trinidad & Tobago",
  ATG: "Antigua & Barbuda", STP: "São Tomé & Príncipe", HMD: "Heard & McDonald Is.",
};

const WIKI: Record<string, string> = {
  COD: "Democratic Republic of the Congo", COG: "Republic of the Congo", CIV: "Ivory Coast",
  GEO: "Georgia (country)", PSE: "State of Palestine", IRL: "Republic of Ireland",
  TUR: "Turkey", CZE: "Czech Republic", GMB: "The Gambia", BHS: "The Bahamas",
  FSM: "Federated States of Micronesia", TLS: "East Timor", ARE: "United Arab Emirates",
  CAF: "Central African Republic", DOM: "Dominican Republic", BIH: "Bosnia and Herzegovina",
  STP: "São Tomé and Príncipe", TTO: "Trinidad and Tobago", ATG: "Antigua and Barbuda",
  KNA: "Saint Kitts and Nevis", LCA: "Saint Lucia", VCT: "Saint Vincent and the Grenadines",
  SLB: "Solomon Islands", FLK: "Falkland Islands",
};

/** Extra words that identify a country in headlines (demonyms, short forms). */
const NEWS_TERMS: Record<string, string[]> = {
  USA: ["U.S.", "US", "American", "Americans", "Washington", "White House"],
  GBR: ["UK", "Britain", "British", "London"], FRA: ["French", "Paris"], DEU: ["German", "Berlin"],
  ITA: ["Italian", "Rome"], ESP: ["Spanish", "Madrid"], PRT: ["Portuguese", "Lisbon"],
  NLD: ["Dutch", "Netherlands"], BEL: ["Belgian", "Brussels"], CHE: ["Swiss"], AUT: ["Austrian"],
  POL: ["Polish", "Warsaw"], UKR: ["Ukrainian", "Kyiv"], RUS: ["Russian", "Moscow", "Kremlin"],
  CHN: ["Chinese", "Beijing"], JPN: ["Japanese", "Tokyo"], KOR: ["South Korean", "Seoul"],
  PRK: ["North Korean", "Pyongyang"], IND: ["Indian", "New Delhi"], PAK: ["Pakistani", "Islamabad"],
  IRN: ["Iranian", "Tehran"], IRQ: ["Iraqi", "Baghdad"], ISR: ["Israeli", "Israel"], PSE: ["Palestinian", "Gaza", "West Bank"],
  SAU: ["Saudi", "Riyadh"], ARE: ["Emirati", "Dubai", "Abu Dhabi", "UAE"], TUR: ["Turkish", "Turkey", "Ankara"],
  EGY: ["Egyptian", "Cairo"], SYR: ["Syrian", "Damascus"], LBN: ["Lebanese", "Beirut"], YEM: ["Yemeni", "Houthi", "Houthis"],
  BRA: ["Brazilian", "Brasilia"], ARG: ["Argentine", "Argentinian", "Buenos Aires"], MEX: ["Mexican", "Mexico City"],
  CAN: ["Canadian", "Ottawa"], AUS: ["Australian", "Canberra"], NZL: ["New Zealander", "Wellington"],
  ZAF: ["South African", "Pretoria", "Johannesburg"], NGA: ["Nigerian", "Abuja", "Lagos"], KEN: ["Kenyan", "Nairobi"],
  ETH: ["Ethiopian", "Addis Ababa"], SDN: ["Sudanese", "Khartoum"], COD: ["Congolese", "Kinshasa", "DRC"],
  VEN: ["Venezuelan", "Caracas"], COL: ["Colombian", "Bogota"], CHL: ["Chilean", "Santiago"], PER: ["Peruvian", "Lima"],
  IDN: ["Indonesian", "Jakarta"], MYS: ["Malaysian", "Kuala Lumpur"], PHL: ["Philippine", "Filipino", "Manila"],
  THA: ["Thai", "Bangkok"], VNM: ["Vietnamese", "Hanoi"], TWN: ["Taiwanese", "Taipei"], SGP: ["Singaporean"],
  AFG: ["Afghan", "Kabul", "Taliban"], BGD: ["Bangladeshi", "Dhaka"], GRC: ["Greek", "Athens"],
  SWE: ["Swedish", "Stockholm"], NOR: ["Norwegian", "Oslo"], DNK: ["Danish", "Copenhagen"], FIN: ["Finnish", "Helsinki"],
  IRL: ["Irish", "Dublin"], HUN: ["Hungarian", "Budapest"], ROU: ["Romanian", "Bucharest"], SRB: ["Serbian", "Belgrade"],
  CZE: ["Czech", "Prague"], QAT: ["Qatari", "Doha"], KWT: ["Kuwaiti"], LBY: ["Libyan", "Tripoli"], DZA: ["Algerian", "Algiers"],
  MAR: ["Moroccan", "Rabat"], TUN: ["Tunisian"], CUB: ["Cuban", "Havana"], HTI: ["Haitian", "Port-au-Prince"],
  BLR: ["Belarusian", "Minsk"], GEO: ["Georgian", "Tbilisi"], ARM: ["Armenian", "Yerevan"], AZE: ["Azerbaijani", "Baku"],
  KAZ: ["Kazakh", "Astana"], MMR: ["Burmese", "Myanmar"], LKA: ["Sri Lankan", "Colombo"], NPL: ["Nepali", "Kathmandu"],
  SOM: ["Somali", "Mogadishu"], MLI: ["Malian", "Bamako"], NER: ["Nigerien", "Niamey"], GHA: ["Ghanaian", "Accra"],
};

const ALIASES: Record<string, string> = {
  US: "USA", AMERICA: "USA", "UNITED STATES": "USA", UK: "GBR", BRITAIN: "GBR", ENGLAND: "GBR",
  "GREAT BRITAIN": "GBR", HOLLAND: "NLD", KOREA: "KOR", "SOUTH KOREA": "KOR", "NORTH KOREA": "PRK",
  RUSSIA: "RUS", IRAN: "IRN", SYRIA: "SYR", TURKEY: "TUR", CZECH: "CZE", UAE: "ARE", EMIRATES: "ARE",
  CONGO: "COG", DRC: "COD", "IVORY COAST": "CIV", LAOS: "LAO", VIETNAM: "VNM", BURMA: "MMR",
  PALESTINE: "PSE", GAZA: "PSE", TAIWAN: "TWN", KOSOVO: "XKX",
};

export const GROUPS: Record<string, { label: string; members: string[] }> = {
  G7: { label: "G7", members: ["USA", "JPN", "DEU", "GBR", "FRA", "ITA", "CAN"] },
  G20: { label: "G20 (countries)", members: ["ARG", "AUS", "BRA", "CAN", "CHN", "FRA", "DEU", "IND", "IDN", "ITA", "JPN", "KOR", "MEX", "RUS", "SAU", "ZAF", "TUR", "GBR", "USA"] },
  EU: { label: "European Union", members: ["AUT", "BEL", "BGR", "HRV", "CYP", "CZE", "DNK", "EST", "FIN", "FRA", "DEU", "GRC", "HUN", "IRL", "ITA", "LVA", "LTU", "LUX", "MLT", "NLD", "POL", "PRT", "ROU", "SVK", "SVN", "ESP", "SWE"] },
  BRICS: { label: "BRICS", members: ["BRA", "RUS", "IND", "CHN", "ZAF", "EGY", "ETH", "IRN", "ARE", "IDN"] },
  ASEAN: { label: "ASEAN", members: ["BRN", "KHM", "IDN", "LAO", "MYS", "MMR", "PHL", "SGP", "THA", "VNM"] },
  OPEC: { label: "OPEC", members: ["DZA", "COG", "GNQ", "GAB", "IRN", "IRQ", "KWT", "LBY", "NGA", "SAU", "ARE", "VEN"] },
  NATO: { label: "NATO", members: ["ALB", "BEL", "BGR", "CAN", "HRV", "CZE", "DNK", "EST", "FIN", "FRA", "DEU", "GRC", "HUN", "ISL", "ITA", "LVA", "LTU", "LUX", "MNE", "NLD", "MKD", "NOR", "POL", "PRT", "ROU", "SVK", "SVN", "ESP", "SWE", "TUR", "GBR", "USA"] },
  GCC: { label: "Gulf states", members: ["SAU", "ARE", "QAT", "KWT", "OMN", "BHR"] },
};

function mainCentroid(f: Feature<Polygon | MultiPolygon>): [number, number] {
  if (f.geometry.type === "Polygon") return geoCentroid(f) as [number, number];
  let best: Feature<Polygon> | null = null;
  let bestArea = -1;
  for (const coords of f.geometry.coordinates) {
    const part: Feature<Polygon> = { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: coords } };
    const a = geoArea(part);
    if (a > bestArea) {
      bestArea = a;
      best = part;
    }
  }
  return geoCentroid(best ?? f) as [number, number];
}

const SPECIAL_IDS: Record<string, string> = { Kosovo: "XKX", Somaliland: "SOM", "N. Cyprus": "CYP" };

type CountriesTopo = Topology<{ countries: GeometryCollection<{ name: string }> }>;

/** Outline points above which the 1:110m shape is used instead of 1:50m.
 *  Filling a shape on the globe costs roughly points × area, so the dozen
 *  giants (Canada, Russia, USA, Antarctica…) dominate; coarser outlines are
 *  invisible at their size but make building the globe ~10× cheaper. */
const HEAVY_POINTS = 1200;
const pointCount = (g: Polygon | MultiPolygon) =>
  g.type === "Polygon" ? g.coordinates.flat().length : g.coordinates.flat(2).length;

function build(): CountryFeature[] {
  const t = topo as unknown as CountriesTopo;
  const tl = topoLight as unknown as CountriesTopo;
  const fc = feature(t, t.objects.countries);
  const light = new Map(
    feature(tl, tl.objects.countries).features.map((f) => [f.properties.name, f as Feature<Polygon | MultiPolygon>]),
  );
  return fc.features.map((f) => {
    const rawName = (f.properties as { name: string }).name;
    const iso3 = f.id != null ? isoCountries.numericToAlpha3(String(f.id)) ?? null : SPECIAL_IDS[rawName] ?? null;
    const detailed = f as Feature<Polygon | MultiPolygon>;
    const coarse = light.get(rawName);
    const geom = coarse && pointCount(detailed.geometry) > HEAVY_POINTS ? coarse : detailed;
    return {
      type: "Feature",
      id: f.id,
      geometry: geom.geometry,
      properties: {
        iso3,
        name: iso3 ? countryName(iso3, rawName) : rawName,
        centroid: mainCentroid(geom),
      },
    };
  });
}

export function countryName(iso3: string, fallback?: string): string {
  if (DISPLAY[iso3]) return DISPLAY[iso3];
  const n = isoCountries.getName(iso3, "en", { select: "official" });
  return n ?? fallback ?? iso3;
}

export function wikiTitle(iso3: string): string {
  return WIKI[iso3] ?? countryName(iso3);
}

export function newsTerms(iso3: string): string[] {
  return [countryName(iso3), ...(NEWS_TERMS[iso3] ?? [])];
}

export const FEATURES: CountryFeature[] = build();

/** ISO3 → feature. Officially coded shapes win over ones mapped by name
 *  (Somalia over Somaliland, Cyprus over N. Cyprus). */
export const BY_ISO: Map<string, CountryFeature> = new Map();
for (const f of [...FEATURES].sort((a, b) => Number(a.id == null) - Number(b.id == null))) {
  if (f.properties.iso3 && !BY_ISO.has(f.properties.iso3)) BY_ISO.set(f.properties.iso3, f);
}

export const ALL_ISO = [...BY_ISO.keys()].sort((a, b) => countryName(a).localeCompare(countryName(b)));

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

/** Resolves one command-bar token to a country, if unambiguous. */
export function resolveCountry(token: string, allowIso2 = true): string | null {
  const t = norm(token.trim());
  if (!t) return null;
  if (t.length === 3 && BY_ISO.has(t)) return t;
  if (ALIASES[t]) return ALIASES[t];
  if (t.length === 2 && allowIso2) {
    const a3 = isoCountries.alpha2ToAlpha3(t);
    if (a3 && BY_ISO.has(a3)) return a3;
  }
  const exact = ALL_ISO.find((iso) => norm(countryName(iso)) === t);
  if (exact) return exact;
  const prefix = ALL_ISO.filter((iso) => norm(countryName(iso)).startsWith(t));
  return prefix.length === 1 && t.length >= 3 ? prefix[0] : null;
}

/** Countries whose name/code starts with the token, for suggestions. */
export function searchCountries(token: string, limit = 8): string[] {
  const t = norm(token.trim());
  if (!t) return [];
  const direct = resolveCountry(token);
  const hits = ALL_ISO.filter((iso) => iso.startsWith(t) || norm(countryName(iso)).startsWith(t));
  const out = direct ? [direct, ...hits.filter((h) => h !== direct)] : hits;
  return out.slice(0, limit);
}

/** Pairs joined by a bridge, causeway or tunnel that carries most of their trade. */
const LAND_LINKED: [string, string][] = [["HKG", "CHN"], ["MAC", "CHN"], ["SGP", "MYS"], ["DNK", "SWE"], ["GBR", "FRA"], ["BHR", "SAU"]];
let landMap: Map<string, Set<string>> | null = null;
/** Countries that share a land border (from the map's shapes). */
export function shareBorder(a: string, b: string): boolean {
  if (!landMap) {
    landMap = new Map();
    const add = (x: string, y: string) => {
      landMap!.set(x, (landMap!.get(x) ?? new Set()).add(y));
      landMap!.set(y, (landMap!.get(y) ?? new Set()).add(x));
    };
    const t = topo as unknown as CountriesTopo;
    const geoms = t.objects.countries.geometries;
    const isoOf = (g: (typeof geoms)[number]) =>
      g.id != null ? isoCountries.numericToAlpha3(String(g.id)) ?? null : SPECIAL_IDS[(g.properties as { name?: string } | undefined)?.name ?? ""] ?? null;
    neighbors(geoms as never).forEach((ns, i) => {
      const x = isoOf(geoms[i]);
      if (!x) return;
      for (const j of ns) {
        const y = isoOf(geoms[j]);
        if (y && y !== x) add(x, y);
      }
    });
    for (const [x, y] of LAND_LINKED) add(x, y);
  }
  return landMap.get(a)?.has(b) ?? false;
}
