// The world's largest container ports: throughput in 2024 (million TEU,
// twenty-foot containers), rounded, from port authorities and the yearly
// Lloyd's List / Alphaliner rankings as reported publicly. Approximate.

export interface Port {
  id: string;
  name: string;
  iso3: string;
  lat: number;
  lng: number;
  /** Million TEU, 2024. */
  teu: number;
  /** Most boxes change ships here rather than enter the country. */
  hub?: boolean;
  /** Countries whose trade it mostly handles (ISO3), its own first. */
  serves?: string[];
  note?: string;
}

export const PORTS: Port[] = [
  { id: "shanghai", name: "Shanghai", iso3: "CHN", lat: 30.63, lng: 122.07, teu: 51.5, note: "The world's busiest container port since 2010; Yangshan deep-water terminals offshore" },
  { id: "singapore", name: "Singapore", iso3: "SGP", lat: 1.26, lng: 103.82, teu: 41.1, hub: true, serves: ["SGP", "MYS", "IDN"], note: "The great hub of the Strait of Malacca: most boxes switch ships here" },
  { id: "ningbo", name: "Ningbo-Zhoushan", iso3: "CHN", lat: 29.93, lng: 121.85, teu: 39.3, note: "Also the world's largest port by tonnage (iron ore, oil, coal)" },
  { id: "shenzhen", name: "Shenzhen", iso3: "CHN", lat: 22.5, lng: 113.88, teu: 33.4, note: "Pearl River Delta factories: electronics, much of the world's consumer goods" },
  { id: "qingdao", name: "Qingdao", iso3: "CHN", lat: 36.07, lng: 120.3, teu: 30.9 },
  { id: "guangzhou", name: "Guangzhou", iso3: "CHN", lat: 22.65, lng: 113.68, teu: 26.1 },
  { id: "busan", name: "Busan", iso3: "KOR", lat: 35.08, lng: 128.83, teu: 24.4, hub: true, serves: ["KOR", "CHN", "JPN"], note: "Half its boxes are transhipped: a hub for northern China and Japan" },
  { id: "tianjin", name: "Tianjin", iso3: "CHN", lat: 38.97, lng: 117.8, teu: 23.3, serves: ["CHN", "MNG"], note: "Beijing's port" },
  { id: "jebelali", name: "Jebel Ali (Dubai)", iso3: "ARE", lat: 25.01, lng: 55.06, teu: 15.5, serves: ["ARE", "SAU", "OMN", "IRN", "IRQ"], note: "The Gulf's main box port, re-exporting across the Middle East and East Africa" },
  { id: "klang", name: "Port Klang", iso3: "MYS", lat: 3.0, lng: 101.38, teu: 14.6, hub: true, serves: ["MYS"] },
  { id: "rotterdam", name: "Rotterdam", iso3: "NLD", lat: 51.95, lng: 4.05, teu: 13.8, serves: ["NLD", "DEU", "BEL", "CHE", "AUT", "FRA"], note: "Europe's largest port, linked to the Rhine and its industry" },
  { id: "hongkong", name: "Hong Kong", iso3: "HKG", lat: 22.33, lng: 114.12, teu: 13.7, hub: true, serves: ["HKG", "CHN"], note: "Losing ground to Shenzhen next door" },
  { id: "antwerp", name: "Antwerp-Bruges", iso3: "BEL", lat: 51.28, lng: 4.3, teu: 13.5, serves: ["BEL", "DEU", "FRA", "NLD", "LUX"], note: "Also Europe's largest chemical cluster" },
  { id: "xiamen", name: "Xiamen", iso3: "CHN", lat: 24.45, lng: 118.07, teu: 12.3 },
  { id: "pelepas", name: "Tanjung Pelepas", iso3: "MYS", lat: 1.36, lng: 103.55, teu: 12.3, hub: true, serves: ["MYS"], note: "Singapore's rival hub across the strait" },
  { id: "losangeles", name: "Los Angeles", iso3: "USA", lat: 33.73, lng: -118.26, teu: 10.3, serves: ["USA"], note: "With Long Beach next door, the main US gateway for Asian imports" },
  { id: "tangermed", name: "Tanger Med", iso3: "MAR", lat: 35.88, lng: -5.5, teu: 10.2, hub: true, serves: ["MAR"], note: "Hub on the Strait of Gibraltar; also Morocco's car-export port" },
  { id: "kaohsiung", name: "Kaohsiung", iso3: "TWN", lat: 22.56, lng: 120.3, teu: 9.8, hub: true, serves: ["TWN"] },
  { id: "longbeach", name: "Long Beach", iso3: "USA", lat: 33.75, lng: -118.21, teu: 9.6, serves: ["USA"] },
  { id: "laemchabang", name: "Laem Chabang", iso3: "THA", lat: 13.08, lng: 100.88, teu: 9.5, serves: ["THA", "LAO", "KHM"] },
  { id: "hcmc", name: "Ho Chi Minh City", iso3: "VNM", lat: 10.65, lng: 106.98, teu: 9.0, serves: ["VNM", "KHM"], note: "With Cai Mep deep-water terminals" },
  { id: "nynj", name: "New York–New Jersey", iso3: "USA", lat: 40.67, lng: -74.15, teu: 8.7, serves: ["USA"] },
  { id: "hamburg", name: "Hamburg", iso3: "DEU", lat: 53.53, lng: 9.93, teu: 7.8, serves: ["DEU", "CZE", "AUT", "POL", "HUN"] },
  { id: "colombo", name: "Colombo", iso3: "LKA", lat: 6.95, lng: 79.85, teu: 7.8, hub: true, serves: ["LKA", "IND", "BGD"], note: "Most of its boxes are Indian cargo switching ships" },
  { id: "jakarta", name: "Tanjung Priok (Jakarta)", iso3: "IDN", lat: -6.1, lng: 106.88, teu: 7.6, serves: ["IDN"] },
  { id: "mundra", name: "Mundra", iso3: "IND", lat: 22.74, lng: 69.7, teu: 7.4, serves: ["IND"], note: "India's largest private port" },
  { id: "jnpt", name: "Jawaharlal Nehru (Mumbai)", iso3: "IND", lat: 18.95, lng: 72.95, teu: 6.4, serves: ["IND"] },
  { id: "savannah", name: "Savannah", iso3: "USA", lat: 32.08, lng: -81.1, teu: 5.7, serves: ["USA"] },
  { id: "valencia", name: "Valencia", iso3: "ESP", lat: 39.44, lng: -0.32, teu: 5.5, serves: ["ESP"] },
  { id: "manila", name: "Manila", iso3: "PHL", lat: 14.6, lng: 120.95, teu: 5.5, serves: ["PHL"] },
  { id: "khalifa", name: "Khalifa (Abu Dhabi)", iso3: "ARE", lat: 24.81, lng: 54.65, teu: 5.5, serves: ["ARE"] },
  { id: "jeddah", name: "Jeddah", iso3: "SAU", lat: 21.48, lng: 39.17, teu: 5.4, serves: ["SAU"], note: "Red Sea port: traffic fell when ships avoided the Red Sea from 2024" },
  { id: "santos", name: "Santos", iso3: "BRA", lat: -23.98, lng: -46.3, teu: 5.4, serves: ["BRA", "PRY"], note: "Latin America's busiest port: coffee, sugar, soy" },
  { id: "piraeus", name: "Piraeus", iso3: "GRC", lat: 37.95, lng: 23.6, teu: 5.1, hub: true, serves: ["GRC", "BGR", "SRB", "MKD", "HUN"], note: "Run by China's COSCO since 2016: a gateway to central Europe" },
  { id: "algeciras", name: "Algeciras", iso3: "ESP", lat: 36.13, lng: -5.43, teu: 4.7, hub: true, serves: ["ESP"] },
  { id: "salalah", name: "Salalah", iso3: "OMN", lat: 16.95, lng: 54.0, teu: 4.5, hub: true, serves: ["OMN"] },
  { id: "bremerhaven", name: "Bremerhaven", iso3: "DEU", lat: 53.58, lng: 8.55, teu: 4.3, serves: ["DEU"], note: "Also Europe's largest car-handling port" },
  { id: "tokyo", name: "Tokyo", iso3: "JPN", lat: 35.6, lng: 139.8, teu: 4.3, serves: ["JPN"] },
  { id: "gioiatauro", name: "Gioia Tauro", iso3: "ITA", lat: 38.45, lng: 15.9, teu: 4.0, hub: true, serves: ["ITA"] },
  { id: "portsaid", name: "East Port Said", iso3: "EGY", lat: 31.25, lng: 32.35, teu: 3.9, hub: true, serves: ["EGY"], note: "At the Suez Canal's northern end" },
  { id: "manzanillo", name: "Manzanillo", iso3: "MEX", lat: 19.06, lng: -104.3, teu: 3.7, serves: ["MEX"] },
  { id: "felixstowe", name: "Felixstowe", iso3: "GBR", lat: 51.95, lng: 1.32, teu: 3.6, serves: ["GBR"], note: "Handles about a third of Britain's container trade" },
  { id: "vancouver", name: "Vancouver", iso3: "CAN", lat: 49.29, lng: -123.1, teu: 3.5, serves: ["CAN"] },
  { id: "colon", name: "Colón", iso3: "PAN", lat: 9.36, lng: -79.88, teu: 3.3, hub: true, serves: ["PAN", "COL"], note: "Hub at the Panama Canal's Caribbean end" },
  { id: "chittagong", name: "Chittagong", iso3: "BGD", lat: 22.3, lng: 91.8, teu: 3.3, serves: ["BGD"], note: "Nearly all of Bangladesh's garment exports" },
  { id: "melbourne", name: "Melbourne", iso3: "AUS", lat: -37.83, lng: 144.92, teu: 3.2, serves: ["AUS"] },
  { id: "durban", name: "Durban", iso3: "ZAF", lat: -29.87, lng: 31.03, teu: 2.8, serves: ["ZAF", "ZWE", "ZMB", "BWA", "LSO"], note: "Southern Africa's main gateway" },
  { id: "lehavre", name: "Le Havre", iso3: "FRA", lat: 49.47, lng: 0.15, teu: 2.8, serves: ["FRA"] },
  { id: "karachi", name: "Karachi", iso3: "PAK", lat: 24.82, lng: 66.98, teu: 2.7, serves: ["PAK", "AFG"] },
  { id: "callao", name: "Callao", iso3: "PER", lat: -12.05, lng: -77.15, teu: 2.6, serves: ["PER"], note: "Rivalled since 2024 by China-built Chancay to the north" },
  { id: "mombasa", name: "Mombasa", iso3: "KEN", lat: -4.07, lng: 39.65, teu: 2.0, serves: ["KEN", "UGA", "RWA", "SSD", "COD", "BDI"], note: "East Africa's gateway, by road and rail to the Great Lakes" },
  { id: "lagos", name: "Lagos (Apapa, Lekki)", iso3: "NGA", lat: 6.43, lng: 3.38, teu: 1.6, serves: ["NGA", "NER"] },
  { id: "djibouti", name: "Djibouti", iso3: "DJI", lat: 11.6, lng: 43.12, teu: 1.0, serves: ["DJI", "ETH"], note: "Almost all of Ethiopia's sea trade, by the Chinese-built railway" },
];

/** World rank by 2024 throughput (1 = busiest). */
export const portRank = (id: string) => [...PORTS].sort((a, b) => b.teu - a.teu).findIndex((p) => p.id === id) + 1;
