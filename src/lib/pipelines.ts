// Major cross-border pipelines and power interconnectors. Curated by hand
// from public sources (operators, Global Energy Monitor wiki, Wikipedia):
// routes are approximate, drawn through a few waypoints; capacities are
// design capacities. Status as of late 2026.

export type PipeKind = "oil" | "gas" | "power";
export type PipeStatus = "operating" | "offline" | "building";

export interface Pipeline {
  id: string;
  name: string;
  kind: PipeKind;
  status: PipeStatus;
  capacity: string;
  /** Countries it crosses or links (ISO3), from source to destination. */
  countries: string[];
  /** Waypoints, [lat, lng]. */
  points: [number, number][];
  note?: string;
}

export const PIPE_KINDS: { kind: PipeKind; label: string }[] = [
  { kind: "oil", label: "Oil" },
  { kind: "gas", label: "Gas" },
  { kind: "power", label: "Power" },
];

export const PIPE_STATUS: Record<PipeStatus, string> = {
  operating: "Operating",
  offline: "Offline",
  building: "Under construction",
};

export const PIPELINES: Pipeline[] = [
  // ---------- Gas ----------
  {
    id: "nordstream", name: "Nord Stream 1 & 2", kind: "gas", status: "offline", capacity: "110 bcm/y",
    countries: ["RUS", "DEU"], points: [[60.6, 28.6], [59.95, 26.2], [58.6, 21.5], [56.4, 17.2], [55.45, 15.3], [54.15, 13.65]],
    note: "Three of the four lines destroyed by explosions in September 2022",
  },
  {
    id: "yamal", name: "Yamal–Europe", kind: "gas", status: "offline", capacity: "33 bcm/y",
    countries: ["RUS", "BLR", "POL", "DEU"], points: [[57.0, 34.9], [55.2, 30.5], [53.9, 27.6], [52.1, 23.7], [52.65, 19.1], [52.35, 14.55]],
    note: "No Russian gas westward since 2022",
  },
  {
    id: "brotherhood", name: "Brotherhood (Urengoy–Uzhhorod)", kind: "gas", status: "offline", capacity: "≈ 100 bcm/y (transit)",
    countries: ["RUS", "UKR", "SVK", "AUT"], points: [[51.2, 35.27], [50.4, 30.5], [49.6, 25.6], [48.6, 22.3], [48.55, 22.08], [48.3, 16.9]],
    note: "Russian gas transit through Ukraine ended on 1 January 2025",
  },
  {
    id: "turkstream", name: "TurkStream", kind: "gas", status: "operating", capacity: "31.5 bcm/y",
    countries: ["RUS", "TUR", "BGR", "SRB", "HUN"], points: [[44.9, 37.3], [43.2, 33.5], [41.63, 28.1], [41.4, 27.35], [42.2, 26.0], [43.3, 23.0], [44.6, 21.0], [46.2, 20.1]],
    note: "The last route for Russian pipeline gas into the EU",
  },
  {
    id: "bluestream", name: "Blue Stream", kind: "gas", status: "operating", capacity: "16 bcm/y",
    countries: ["RUS", "TUR"], points: [[44.3, 38.7], [42.8, 37.6], [41.3, 36.3], [39.9, 32.85]],
  },
  {
    id: "sgc", name: "Southern Gas Corridor (SCP, TANAP, TAP)", kind: "gas", status: "operating", capacity: "16–31 bcm/y",
    countries: ["AZE", "GEO", "TUR", "GRC", "ALB", "ITA"], points: [[40.18, 49.47], [41.0, 46.4], [41.7, 44.8], [39.9, 41.3], [39.4, 36.0], [39.8, 30.5], [40.1, 26.4], [40.95, 26.3], [40.7, 22.9], [40.7, 19.5], [40.27, 18.4]],
    note: "Caspian gas to Europe, bypassing Russia",
  },
  {
    id: "pos", name: "Power of Siberia", kind: "gas", status: "operating", capacity: "38 bcm/y",
    countries: ["RUS", "CHN"], points: [[60.0, 110.9], [57.3, 117.5], [54.0, 123.9], [50.3, 127.5], [47.2, 126.8], [44.3, 123.9], [41.0, 121.0], [39.3, 117.5], [35.0, 118.5], [31.3, 121.3]],
  },
  {
    id: "cac", name: "Central Asia–China", kind: "gas", status: "operating", capacity: "55 bcm/y",
    countries: ["TKM", "UZB", "KAZ", "CHN"], points: [[37.9, 62.5], [39.1, 63.6], [40.5, 66.2], [42.3, 69.6], [43.3, 76.9], [44.2, 80.4]],
    note: "Most of Turkmenistan's gas exports",
  },
  {
    id: "transmed", name: "Trans-Mediterranean (Transmed)", kind: "gas", status: "operating", capacity: "33 bcm/y",
    countries: ["DZA", "TUN", "ITA"], points: [[32.9, 3.3], [34.6, 7.5], [36.0, 10.0], [37.0, 11.0], [37.65, 12.6], [38.2, 15.6], [40.6, 16.0], [42.5, 13.8], [44.6, 11.5]],
  },
  {
    id: "medgaz", name: "Medgaz", kind: "gas", status: "operating", capacity: "10.5 bcm/y",
    countries: ["DZA", "ESP"], points: [[32.9, 3.3], [34.6, 0.2], [35.3, -1.4], [36.8, -2.4]],
  },
  {
    id: "gme", name: "Maghreb–Europe", kind: "gas", status: "offline", capacity: "12 bcm/y",
    countries: ["DZA", "MAR", "ESP"], points: [[32.9, 3.3], [34.1, -1.5], [34.4, -4.5], [35.8, -5.8], [36.0, -5.6], [37.9, -4.8]],
    note: "Algeria stopped supplying it in 2021; Spain now sends small volumes to Morocco",
  },
  {
    id: "greenstream", name: "Greenstream", kind: "gas", status: "operating", capacity: "8 bcm/y",
    countries: ["LBY", "ITA"], points: [[32.8, 12.25], [35.0, 13.4], [37.07, 14.25]],
  },
  {
    id: "langeled", name: "Langeled", kind: "gas", status: "operating", capacity: "25 bcm/y",
    countries: ["NOR", "GBR"], points: [[62.85, 6.95], [60.5, 3.5], [58.4, 1.9], [55.5, 1.0], [53.65, 0.1]],
  },
  {
    id: "europipe", name: "Europipe I & II, Norpipe", kind: "gas", status: "operating", capacity: "≈ 60 bcm/y",
    countries: ["NOR", "DEU"], points: [[59.3, 5.5], [58.2, 2.47], [56.5, 4.5], [54.5, 6.5], [53.6, 7.2]],
    note: "Norway is Europe's largest gas supplier since 2022",
  },
  {
    id: "zeepipe", name: "Zeepipe, Franpipe", kind: "gas", status: "operating", capacity: "≈ 35 bcm/y",
    countries: ["NOR", "BEL", "FRA"], points: [[58.4, 1.9], [56.0, 2.5], [53.5, 2.8], [51.33, 3.2]],
  },
  {
    id: "balticpipe", name: "Baltic Pipe", kind: "gas", status: "operating", capacity: "10 bcm/y",
    countries: ["NOR", "DNK", "POL"], points: [[56.6, 6.3], [55.55, 8.2], [55.4, 10.4], [55.3, 12.3], [54.9, 13.6], [54.1, 15.07]],
  },
  {
    id: "arabgas", name: "Arab Gas Pipeline", kind: "gas", status: "operating", capacity: "10 bcm/y",
    countries: ["EGY", "JOR", "SYR", "LBN"], points: [[31.1, 33.8], [29.5, 35.0], [31.9, 35.9], [32.6, 36.1], [33.5, 36.3], [34.7, 36.7]],
    note: "Runs well below capacity; sections in Syria damaged",
  },
  {
    id: "emg", name: "East Mediterranean Gas (Ashkelon–Arish)", kind: "gas", status: "operating", capacity: "7 bcm/y",
    countries: ["ISR", "EGY"], points: [[31.67, 34.55], [31.4, 34.1], [31.13, 33.8]],
    note: "Israeli gas to Egypt",
  },
  {
    id: "dolphin", name: "Dolphin", kind: "gas", status: "operating", capacity: "20 bcm/y",
    countries: ["QAT", "ARE", "OMN"], points: [[25.9, 51.55], [25.2, 53.0], [24.7, 54.65], [25.1, 56.3]],
  },
  {
    id: "iranturkey", name: "Tabriz–Ankara", kind: "gas", status: "operating", capacity: "14 bcm/y",
    countries: ["IRN", "TUR"], points: [[38.1, 46.3], [39.55, 44.1], [39.9, 41.3], [39.9, 32.85]],
  },
  {
    id: "wagp", name: "West African Gas Pipeline", kind: "gas", status: "operating", capacity: "5 bcm/y",
    countries: ["NGA", "BEN", "TGO", "GHA"], points: [[6.6, 3.4], [6.3, 2.4], [6.1, 1.22], [5.5, -0.2], [4.9, -1.75]],
  },
  {
    id: "mcgas", name: "Myanmar–China gas", kind: "gas", status: "operating", capacity: "12 bcm/y",
    countries: ["MMR", "CHN"], points: [[19.4, 93.55], [20.5, 95.2], [21.95, 96.1], [23.0, 97.2], [24.0, 97.85], [25.05, 102.7]],
  },
  {
    id: "alliance", name: "Alliance", kind: "gas", status: "operating", capacity: "16 bcm/y",
    countries: ["CAN", "USA"], points: [[56.25, -120.85], [53.5, -113.5], [51.0, -105.0], [49.0, -101.0], [46.8, -96.8], [43.5, -91.5], [41.6, -88.0]],
  },
  {
    id: "sur-texas", name: "Sur de Texas–Tuxpan", kind: "gas", status: "operating", capacity: "27 bcm/y",
    countries: ["USA", "MEX"], points: [[25.9, -97.2], [24.0, -97.3], [22.2, -97.4], [20.95, -97.4]],
    note: "US shale gas is most of Mexico's supply",
  },
  {
    id: "gasbol", name: "Bolivia–Brazil (GASBOL)", kind: "gas", status: "operating", capacity: "11 bcm/y",
    countries: ["BOL", "BRA"], points: [[-17.8, -63.2], [-18.6, -60.0], [-19.0, -57.65], [-21.3, -52.0], [-22.9, -47.1], [-27.0, -49.5], [-30.0, -51.2]],
    note: "Bolivian supply is falling as its fields decline",
  },

  // ---------- Oil ----------
  {
    id: "druzhba-n", name: "Druzhba (northern branch)", kind: "oil", status: "operating", capacity: "≈ 1.2 mb/d",
    countries: ["RUS", "BLR", "POL", "DEU"], points: [[54.9, 52.3], [53.2, 50.1], [53.5, 42.0], [52.85, 32.7], [52.05, 29.25], [52.6, 23.6], [52.55, 19.7], [53.05, 14.28]],
    note: "Poland and Germany stopped Russian crude in 2023; Kazakh oil still flows to Germany",
  },
  {
    id: "druzhba-s", name: "Druzhba (southern branch)", kind: "oil", status: "operating", capacity: "≈ 0.6 mb/d",
    countries: ["RUS", "BLR", "UKR", "SVK", "HUN", "CZE"], points: [[52.05, 29.25], [51.3, 26.5], [50.1, 25.15], [48.6, 22.3], [48.4, 21.0], [48.15, 17.1], [47.3, 18.9]],
    note: "Russian crude to Hungary and Slovakia, exempt from the EU embargo",
  },
  {
    id: "bps", name: "Baltic Pipeline System", kind: "oil", status: "operating", capacity: "≈ 1.5 mb/d",
    countries: ["RUS"], points: [[57.6, 39.9], [58.5, 35.5], [59.45, 32.0], [60.0, 30.0], [60.35, 28.6]],
    note: "Russia's main crude export route to the Baltic ports",
  },
  {
    id: "espo", name: "ESPO (Eastern Siberia–Pacific)", kind: "oil", status: "operating", capacity: "1.6 mb/d",
    countries: ["RUS", "CHN"], points: [[55.95, 98.0], [57.0, 105.5], [58.0, 114.0], [56.5, 120.0], [54.0, 123.9], [50.5, 128.0], [48.5, 134.9], [45.0, 133.5], [42.75, 133.05]],
  },
  {
    id: "espo-cn", name: "ESPO spur to Daqing", kind: "oil", status: "operating", capacity: "0.6 mb/d",
    countries: ["RUS", "CHN"], points: [[54.0, 123.9], [53.5, 122.5], [50.0, 124.5], [46.6, 125.0]],
  },
  {
    id: "cpc", name: "Caspian Pipeline Consortium", kind: "oil", status: "operating", capacity: "1.5 mb/d",
    countries: ["KAZ", "RUS"], points: [[46.15, 53.4], [47.1, 51.9], [46.35, 48.05], [45.85, 40.1], [44.72, 37.77]],
    note: "About 80% of Kazakhstan's oil exports, through a Russian port",
  },
  {
    id: "btc", name: "Baku–Tbilisi–Ceyhan", kind: "oil", status: "operating", capacity: "1.2 mb/d",
    countries: ["AZE", "GEO", "TUR"], points: [[40.18, 49.47], [41.0, 46.4], [41.7, 44.8], [39.9, 41.3], [38.4, 38.3], [36.88, 35.93]],
  },
  {
    id: "kirkuk", name: "Kirkuk–Ceyhan", kind: "oil", status: "operating", capacity: "1.6 mb/d",
    countries: ["IRQ", "TUR"], points: [[35.47, 44.4], [36.3, 43.2], [37.1, 42.4], [37.1, 40.0], [36.88, 35.93]],
    note: "Shut from March 2023; Kurdish exports resumed in September 2025 well below capacity",
  },
  {
    id: "petroline", name: "East–West Pipeline (Petroline)", kind: "oil", status: "operating", capacity: "7 mb/d",
    countries: ["SAU"], points: [[25.94, 49.68], [25.0, 46.0], [24.6, 42.0], [24.09, 38.05]],
    note: "Saudi Arabia's way around the Strait of Hormuz",
  },
  {
    id: "adcop", name: "Habshan–Fujairah (ADCOP)", kind: "oil", status: "operating", capacity: "1.5 mb/d",
    countries: ["ARE"], points: [[23.85, 53.6], [24.3, 55.0], [25.12, 56.33]],
    note: "The UAE's way around the Strait of Hormuz",
  },
  {
    id: "sumed", name: "SUMED", kind: "oil", status: "operating", capacity: "2.5 mb/d",
    countries: ["EGY"], points: [[29.6, 32.35], [30.2, 31.3], [31.1, 29.65]],
    note: "Carries crude past the Suez Canal for tankers too large for it",
  },
  {
    id: "kzcn", name: "Kazakhstan–China", kind: "oil", status: "operating", capacity: "0.4 mb/d",
    countries: ["KAZ", "CHN"], points: [[47.1, 51.9], [48.6, 57.1], [46.4, 65.6], [48.7, 71.6], [46.9, 79.0], [45.17, 82.55]],
  },
  {
    id: "mcoil", name: "Myanmar–China oil", kind: "oil", status: "operating", capacity: "0.44 mb/d",
    countries: ["MMR", "CHN"], points: [[19.35, 93.65], [20.45, 95.3], [21.9, 96.2], [22.95, 97.3], [23.95, 97.95], [25.0, 102.8]],
    note: "Middle East crude to Yunnan, bypassing Malacca",
  },
  {
    id: "keystone", name: "Keystone", kind: "oil", status: "operating", capacity: "0.6 mb/d",
    countries: ["CAN", "USA"], points: [[52.67, -111.3], [50.5, -104.6], [49.9, -97.2], [46.9, -96.8], [40.0, -97.0], [35.98, -96.77], [29.9, -93.93]],
  },
  {
    id: "enbridge", name: "Enbridge Mainline", kind: "oil", status: "operating", capacity: "3 mb/d",
    countries: ["CAN", "USA"], points: [[53.55, -113.5], [50.5, -104.6], [49.9, -97.2], [46.7, -92.1], [44.5, -88.0], [42.0, -87.8], [42.97, -82.4]],
    note: "Most of Canada's oil exports to the US",
  },
  {
    id: "transmountain", name: "Trans Mountain", kind: "oil", status: "operating", capacity: "0.89 mb/d",
    countries: ["CAN"], points: [[53.55, -113.5], [52.9, -118.1], [50.67, -120.33], [49.28, -122.95]],
    note: "Expanded in 2024: Canadian crude to Asia from the Pacific coast",
  },
  {
    id: "taps", name: "Trans-Alaska", kind: "oil", status: "operating", capacity: "2 mb/d (≈ 0.5 used)",
    countries: ["USA"], points: [[70.25, -148.3], [67.0, -150.0], [64.84, -147.7], [62.4, -145.4], [61.13, -146.35]],
  },
  {
    id: "adria", name: "Adria (JANAF)", kind: "oil", status: "operating", capacity: "0.3 mb/d",
    countries: ["HRV", "HUN", "SRB"], points: [[45.2, 14.55], [45.47, 16.37], [46.1, 17.8], [47.3, 18.9]],
  },
  {
    id: "tal", name: "Transalpine (TAL)", kind: "oil", status: "operating", capacity: "0.85 mb/d",
    countries: ["ITA", "AUT", "DEU", "CZE"], points: [[45.65, 13.77], [46.6, 13.0], [47.4, 12.3], [48.77, 11.42]],
  },
  {
    id: "chadcam", name: "Chad–Cameroon", kind: "oil", status: "operating", capacity: "0.25 mb/d",
    countries: ["TCD", "CMR"], points: [[8.65, 16.85], [7.3, 13.6], [4.5, 11.5], [2.95, 9.9]],
  },
  {
    id: "sudan", name: "Greater Nile (Heglig–Port Sudan)", kind: "oil", status: "operating", capacity: "0.45 mb/d",
    countries: ["SSD", "SDN"], points: [[9.95, 29.4], [12.5, 30.5], [15.6, 32.5], [17.6, 34.0], [19.6, 37.2]],
    note: "South Sudan's only export route; repeatedly halted by Sudan's war",
  },
  {
    id: "eacop", name: "East African Crude Oil Pipeline", kind: "oil", status: "building", capacity: "0.22 mb/d",
    countries: ["UGA", "TZA"], points: [[1.43, 31.35], [-0.33, 31.73], [-2.5, 32.9], [-5.0, 32.8], [-6.2, 35.75], [-5.07, 39.1]],
  },

  // ---------- Power ----------
  {
    id: "nsl", name: "North Sea Link", kind: "power", status: "operating", capacity: "1.4 GW",
    countries: ["NOR", "GBR"], points: [[59.5, 6.6], [58.0, 3.0], [56.0, 0.5], [55.13, -1.5]],
  },
  {
    id: "norned", name: "NorNed", kind: "power", status: "operating", capacity: "0.7 GW",
    countries: ["NOR", "NLD"], points: [[58.27, 6.83], [56.0, 6.6], [53.43, 6.83]],
  },
  {
    id: "nordlink", name: "NordLink", kind: "power", status: "operating", capacity: "1.4 GW",
    countries: ["NOR", "DEU"], points: [[58.67, 6.72], [57.0, 7.6], [55.0, 8.3], [53.92, 9.37]],
  },
  {
    id: "viking", name: "Viking Link", kind: "power", status: "operating", capacity: "1.4 GW",
    countries: ["DNK", "GBR"], points: [[55.5, 9.1], [55.3, 5.0], [53.6, 1.5], [52.92, -0.2]],
  },
  {
    id: "ifa", name: "UK–France (IFA, IFA2, ElecLink)", kind: "power", status: "operating", capacity: "4 GW",
    countries: ["GBR", "FRA"], points: [[51.1, 1.0], [50.95, 1.4], [50.9, 1.75]],
  },
  {
    id: "britned", name: "BritNed", kind: "power", status: "operating", capacity: "1 GW",
    countries: ["GBR", "NLD"], points: [[51.45, 0.7], [51.7, 2.4], [51.95, 4.0]],
  },
  {
    id: "estlink", name: "Estlink 1 & 2", kind: "power", status: "operating", capacity: "1 GW",
    countries: ["FIN", "EST"], points: [[60.2, 24.6], [59.8, 24.6], [59.4, 24.6]],
  },
  {
    id: "nordbalt", name: "NordBalt", kind: "power", status: "operating", capacity: "0.7 GW",
    countries: ["SWE", "LTU"], points: [[56.75, 15.9], [56.2, 18.5], [55.7, 21.15]],
  },
  {
    id: "swepol", name: "SwePol", kind: "power", status: "operating", capacity: "0.6 GW",
    countries: ["SWE", "POL"], points: [[56.15, 14.85], [55.3, 16.0], [54.5, 17.0]],
  },
  {
    id: "celtic", name: "Celtic Interconnector", kind: "power", status: "building", capacity: "0.7 GW",
    countries: ["IRL", "FRA"], points: [[51.95, -8.4], [50.5, -6.5], [48.45, -4.15]],
  },
  {
    id: "monita", name: "Italy–Montenegro (MONITA)", kind: "power", status: "operating", capacity: "0.6 GW",
    countries: ["ITA", "MNE"], points: [[42.4, 14.1], [42.4, 16.5], [42.3, 18.8]],
  },
  {
    id: "grita", name: "Italy–Greece (GRITA)", kind: "power", status: "operating", capacity: "0.5 GW",
    countries: ["ITA", "GRC"], points: [[40.17, 18.17], [39.7, 19.6], [39.2, 21.0]],
  },
  {
    id: "morspain", name: "Morocco–Spain", kind: "power", status: "operating", capacity: "1.4 GW",
    countries: ["MAR", "ESP"], points: [[35.8, -5.65], [35.95, -5.6], [36.05, -5.6]],
  },
  {
    id: "gccia", name: "GCC Interconnection", kind: "power", status: "operating", capacity: "2.4 GW",
    countries: ["KWT", "SAU", "BHR", "QAT", "ARE", "OMN"], points: [[29.3, 47.9], [26.4, 49.9], [26.1, 50.5], [25.3, 51.3], [24.0, 53.9], [24.1, 56.2]],
  },
  {
    id: "basslink", name: "Basslink", kind: "power", status: "operating", capacity: "0.5 GW",
    countries: ["AUS"], points: [[-38.25, 146.6], [-39.7, 146.7], [-41.1, 146.85]],
  },
  {
    id: "chpe", name: "Champlain Hudson Power Express", kind: "power", status: "building", capacity: "1.25 GW",
    countries: ["CAN", "USA"], points: [[45.3, -73.6], [44.0, -73.4], [42.6, -73.8], [40.75, -73.95]],
    note: "Québec hydropower to New York City",
  },
];
