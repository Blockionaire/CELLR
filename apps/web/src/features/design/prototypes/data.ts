import type { WineType } from "@cellr/domain";

/**
 * FICTIONAL DATA for the Redesign 2.0 screen prototypes (/design/prototypes). Every producer, wine, price, rating,
 * note and date below is made up for the prototypes; none comes from a person's cellar, the catalogue or the
 * internet. Long Dutch, French and Italian names are here on purpose: a screen has to hold them.
 *
 * Nothing outside features/design may import this file.
 */
export type Phase = "young" | "ready" | "peak" | "fading";

export interface ProtoWine {
  id: string;
  producer: string;
  name: string;
  year: number;
  type: WineType;
  region: string;
  country: string;
  grapes: string;
  bottles: number;
  /** What was paid per bottle, in euros. */
  price: number;
  phase: Phase;
  /** Drinking window in years: young until `ready`, best from `peak` to `fade`, over after `end`. */
  window: { start: number; ready: number; peak: number; fade: number; end: number };
  place: { rack: string; row: number; col: number } | null;
  /** The person's own score, 1 to 10 (half stars), or null when not rated. */
  rating: number | null;
  favourite: boolean;
  pairs: string[];
  taste: {
    body: number;
    tannin: number;
    acidity: number;
    fruit: number;
    oak: number;
    sweetness: number;
  };
  note: string | null;
  added: string;
}

/** The year the prototypes pretend it is, so a picture of them is the same every day. */
export const NOW = 2026;

export const WINES: ProtoWine[] = [
  {
    id: "hautes-pierres-2016",
    producer: "Château des Hautes Pierres",
    name: "Grand Vin",
    year: 2016,
    type: "red",
    region: "Haut-Médoc",
    country: "Frankrijk",
    grapes: "Cabernet sauvignon, merlot",
    bottles: 3,
    price: 34,
    phase: "peak",
    window: { start: 2019, ready: 2022, peak: 2025, fade: 2031, end: 2036 },
    place: { rack: "Rek A", row: 2, col: 4 },
    rating: 8.4,
    favourite: true,
    pairs: ["Stoofvlees", "Lamsbout", "Oude kaas"],
    taste: { body: 4, tannin: 4, acidity: 3, fruit: 4, oak: 3, sweetness: 1 },
    note: "Cederhout en zwarte bes; zachter dan de vorige fles.",
    added: "november 2022",
  },
  {
    id: "montelupo-2019",
    producer: "Castello di Montelupo",
    name: "Chianti Classico Riserva Vigna del Sorbo Antico",
    year: 2019,
    type: "red",
    region: "Toscane",
    country: "Italië",
    grapes: "Sangiovese",
    bottles: 6,
    price: 27,
    phase: "ready",
    window: { start: 2022, ready: 2024, peak: 2027, fade: 2032, end: 2035 },
    place: { rack: "Rek A", row: 3, col: 1 },
    rating: 7.8,
    favourite: false,
    pairs: ["Pasta met ragù", "Stoofvlees", "Paddenstoelen"],
    taste: { body: 3, tannin: 4, acidity: 4, fruit: 4, oak: 2, sweetness: 1 },
    note: null,
    added: "maart 2024",
  },
  {
    id: "sonnenhang-2022",
    producer: "Weingut Sonnenhang",
    name: "Riesling Kabinett Alte Reben",
    year: 2022,
    type: "white",
    region: "Mosel",
    country: "Duitsland",
    grapes: "Riesling",
    bottles: 4,
    price: 16,
    phase: "ready",
    window: { start: 2023, ready: 2024, peak: 2027, fade: 2031, end: 2034 },
    place: { rack: "Wijnklimaatkast", row: 1, col: 1 },
    rating: 8.0,
    favourite: true,
    pairs: ["Aziatisch", "Gerookte vis", "Geitenkaas"],
    taste: { body: 2, tannin: 1, acidity: 5, fruit: 4, oak: 1, sweetness: 3 },
    note: "Limoen en natte steen. Heerlijk bij Thaise curry.",
    added: "juni 2024",
  },
  {
    id: "belle-rive-2018",
    producer: "Champagne Belle Rive",
    name: "Blanc de Blancs Extra Brut",
    year: 2018,
    type: "sparkling",
    region: "Champagne",
    country: "Frankrijk",
    grapes: "Chardonnay",
    bottles: 2,
    price: 48,
    phase: "peak",
    window: { start: 2022, ready: 2023, peak: 2025, fade: 2029, end: 2032 },
    place: { rack: "Wijnklimaatkast", row: 2, col: 1 },
    rating: null,
    favourite: false,
    pairs: ["Oesters", "Aperitief", "Gefrituurd"],
    taste: { body: 2, tannin: 1, acidity: 5, fruit: 3, oak: 1, sweetness: 1 },
    note: null,
    added: "december 2025",
  },
  {
    id: "sierra-clara-2015",
    producer: "Bodegas Sierra Clara",
    name: "Gran Reserva",
    year: 2015,
    type: "red",
    region: "Rioja",
    country: "Spanje",
    grapes: "Tempranillo, graciano",
    bottles: 2,
    price: 29,
    phase: "peak",
    window: { start: 2020, ready: 2022, peak: 2024, fade: 2029, end: 2033 },
    place: { rack: "Rek B", row: 1, col: 3 },
    rating: 9.0,
    favourite: true,
    pairs: ["Lamsbout", "Chorizo", "Manchego"],
    taste: { body: 4, tannin: 3, acidity: 3, fruit: 3, oak: 5, sweetness: 1 },
    note: "Vanille, leer en gedroogde kers. Decanteren helpt.",
    added: "januari 2023",
  },
  {
    id: "lange-akker-2023",
    producer: "Wijngoed De Lange Akker",
    name: "Johanniter Barrique",
    year: 2023,
    type: "white",
    region: "Gelderland",
    country: "Nederland",
    grapes: "Johanniter",
    bottles: 5,
    price: 18,
    phase: "young",
    window: { start: 2024, ready: 2027, peak: 2028, fade: 2030, end: 2032 },
    place: { rack: "Rek B", row: 2, col: 1 },
    rating: null,
    favourite: false,
    pairs: ["Asperges", "Kip uit de oven", "Zachte kaas"],
    taste: { body: 3, tannin: 1, acidity: 4, fruit: 3, oak: 3, sweetness: 1 },
    note: null,
    added: "april 2025",
  },
  {
    id: "san-lorenzo-2020",
    producer: "Tenuta San Lorenzo al Colle",
    name: "Barolo del Comune di Serralunga d'Alba",
    year: 2020,
    type: "red",
    region: "Piemonte",
    country: "Italië",
    grapes: "Nebbiolo",
    bottles: 6,
    price: 52,
    phase: "young",
    window: { start: 2024, ready: 2028, peak: 2031, fade: 2040, end: 2045 },
    place: { rack: "Rek A", row: 1, col: 2 },
    rating: null,
    favourite: true,
    pairs: ["Truffel", "Wild", "Risotto"],
    taste: { body: 4, tannin: 5, acidity: 4, fruit: 3, oak: 3, sweetness: 1 },
    note: null,
    added: "oktober 2024",
  },
  {
    id: "vale-sereno-2011",
    producer: "Quinta do Vale Sereno",
    name: "Vintage Port",
    year: 2011,
    type: "fortified",
    region: "Douro",
    country: "Portugal",
    grapes: "Touriga nacional, touriga franca",
    bottles: 1,
    price: 64,
    phase: "ready",
    window: { start: 2018, ready: 2024, peak: 2030, fade: 2045, end: 2055 },
    place: { rack: "Rek B", row: 3, col: 4 },
    rating: null,
    favourite: false,
    pairs: ["Blauwe kaas", "Chocolade", "Noten"],
    taste: { body: 5, tannin: 4, acidity: 3, fruit: 5, oak: 2, sweetness: 5 },
    note: null,
    added: "december 2021",
  },
  {
    id: "mas-olivette-2024",
    producer: "Mas de l'Olivette",
    name: "Rosé Cuvée des Cigales",
    year: 2024,
    type: "rose",
    region: "Provence",
    country: "Frankrijk",
    grapes: "Grenache, cinsault",
    bottles: 3,
    price: 14,
    phase: "fading",
    window: { start: 2025, ready: 2025, peak: 2025, fade: 2025, end: 2027 },
    place: null,
    rating: 6.6,
    favourite: false,
    pairs: ["Salade", "Gegrilde vis", "Terras"],
    taste: { body: 2, tannin: 1, acidity: 4, fruit: 4, oak: 1, sweetness: 2 },
    note: "Fris, maar de frisheid loopt terug. Deze zomer opmaken.",
    added: "mei 2025",
  },
  {
    id: "clos-ardoise-2021",
    producer: "Domaine du Clos de l'Ardoise",
    name: "Chablis Premier Cru Vieilles Vignes",
    year: 2021,
    type: "white",
    region: "Bourgogne",
    country: "Frankrijk",
    grapes: "Chardonnay",
    bottles: 3,
    price: 36,
    phase: "ready",
    window: { start: 2023, ready: 2025, peak: 2027, fade: 2032, end: 2035 },
    place: { rack: "Wijnklimaatkast", row: 2, col: 3 },
    rating: 8.2,
    favourite: false,
    pairs: ["Schaal- en schelpdieren", "Kip uit de oven", "Risotto"],
    taste: { body: 3, tannin: 1, acidity: 5, fruit: 3, oak: 2, sweetness: 1 },
    note: null,
    added: "september 2024",
  },
  {
    id: "valle-sur-2021",
    producer: "Viña Valle del Sur",
    name: "Malbec Parcela Alta",
    year: 2021,
    type: "red",
    region: "Mendoza",
    country: "Argentinië",
    grapes: "Malbec",
    bottles: 4,
    price: 19,
    phase: "ready",
    window: { start: 2023, ready: 2024, peak: 2027, fade: 2030, end: 2033 },
    place: { rack: "Rek A", row: 4, col: 3 },
    rating: 7.4,
    favourite: false,
    pairs: ["Barbecue", "Biefstuk", "Stoofvlees"],
    taste: { body: 5, tannin: 3, acidity: 2, fruit: 5, oak: 3, sweetness: 2 },
    note: null,
    added: "februari 2025",
  },
  {
    id: "goudhoek-2017",
    producer: "Domaine de la Goudhoek",
    name: "Sauternes",
    year: 2017,
    type: "dessert",
    region: "Bordeaux",
    country: "Frankrijk",
    grapes: "Sémillon, sauvignon blanc",
    bottles: 2,
    price: 31,
    phase: "fading",
    window: { start: 2020, ready: 2021, peak: 2022, fade: 2025, end: 2028 },
    place: { rack: "Rek B", row: 4, col: 2 },
    rating: 7.0,
    favourite: false,
    pairs: ["Foie gras", "Blauwe kaas", "Tarte tatin"],
    taste: { body: 4, tannin: 1, acidity: 3, fruit: 5, oak: 2, sweetness: 5 },
    note: null,
    added: "augustus 2022",
  },
];

/** The phase a drinking window puts a wine in, in a given year. Every wine's `phase` above is this, for NOW. */
export function phaseIn(window: ProtoWine["window"], year: number): Phase {
  if (year < window.ready) return "young";
  if (year < window.peak) return "ready";
  if (year <= window.fade) return "peak";
  return "fading";
}

/** A wine's place in its life, in one line of plain words. */
export function windowLine(wine: ProtoWine): string {
  if (wine.phase === "young") return `Nog jong: op dronk vanaf ${wine.window.ready}`;
  if (wine.phase === "fading")
    return `Over zijn hoogtepunt sinds ${wine.window.fade + 1}: drink voor ${wine.window.end}`;
  return wine.phase === "peak"
    ? `Op zijn best tot en met ${wine.window.fade}`
    : `Nu op dronk, op zijn best vanaf ${wine.window.peak}`;
}

export const wineById = (id: string | undefined) => WINES.find((w) => w.id === id) ?? WINES[0]!;

export const PHASE_LABEL: Record<Phase, string> = {
  young: "Nog jong",
  ready: "Nu op dronk",
  peak: "Op zijn best",
  fading: "Over hoogtepunt",
};

export const PHASE_FILL: Record<Phase, string> = {
  young: "bg-young",
  ready: "bg-ready",
  peak: "bg-peak",
  fading: "bg-fading",
};

export const TYPE_LABEL: Record<WineType, string> = {
  red: "Rood",
  white: "Wit",
  rose: "Rosé",
  sparkling: "Mousserend",
  orange: "Oranje",
  dessert: "Dessert",
  fortified: "Versterkt",
};

/** The racks of the made-up cellar: every wine with a place lies in one of these. */
export const RACKS = [
  { name: "Rek A", rows: 4, cols: 6 },
  { name: "Rek B", rows: 4, cols: 5 },
  { name: "Wijnklimaatkast", rows: 3, cols: 4 },
] as const;

export const euro = (value: number) =>
  new Intl.NumberFormat("nl-NL", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(value);

export const totalBottles = (wines: readonly ProtoWine[]) =>
  wines.reduce((n, w) => n + w.bottles, 0);

export const totalValue = (wines: readonly ProtoWine[]) =>
  wines.reduce((n, w) => n + w.bottles * w.price, 0);

/** What the made-up cellar was worth at the end of each month, ending at today's total. */
export const VALUE_HISTORY = [
  { key: "mei", label: "Mei", value: 1012 },
  { key: "jun", label: "Juni", value: 1048 },
  { key: "jul", label: "Juli", value: 1124 },
  { key: "aug", label: "Augustus", value: 1096 },
  { key: "sep", label: "September", value: 1168 },
  { key: "okt", label: "Oktober", value: 1203 },
  { key: "nov", label: "November", value: 1187 },
  { key: "dec", label: "December", value: totalValue(WINES) },
];

export interface RackSlot {
  row: number;
  col: number;
  wine: ProtoWine | null;
}

/**
 * Every place of a rack and what lies in it: a wine's bottles lie side by side from its first place on, running on
 * into the next row.
 */
export function slotsOf(
  rack: { name: string; rows: number; cols: number },
  wines: readonly ProtoWine[],
): RackSlot[] {
  const slots: RackSlot[] = Array.from({ length: rack.rows * rack.cols }, (_, i) => ({
    row: Math.floor(i / rack.cols) + 1,
    col: (i % rack.cols) + 1,
    wine: null,
  }));
  for (const wine of wines) {
    if (wine.place?.rack !== rack.name) continue;
    const first = (wine.place.row - 1) * rack.cols + (wine.place.col - 1);
    for (let i = first; i < first + wine.bottles && i < slots.length; i++) slots[i]!.wine = wine;
  }
  return slots;
}
