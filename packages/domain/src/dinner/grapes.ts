import { normalizeText, type WineType } from "../cellar";
import { placeStyleOf, type WineStyle } from "../drink-window";
import { phraseFinder } from "../phrases";

/**
 * GRAPES AND LABEL WORDS, for pairing with dinner. The grape table is the old Wijnkelder app's own (its
 * `catalog.js`), on the same 0–5 scales as `pairing.ts`; what was changed is said beside the entry. The
 * grape is read from the wine's name, else from the place it comes from where that place is known for one grape (a
 * Sancerre is Sauvignon Blanc). The grapes the cellar's list carries (`CellarItem.grapes`) are there to search by and
 * are not used here. Judgements, not measurements.
 */

interface Grape {
  /** How a person reads it; also what a dish names. */
  name: string;
  colour: "red" | "white";
  body: number;
  tannin: number;
  acidity: number;
  sweetness: number;
  /** Other spellings, as `normalizeText` writes them. The name itself always counts. */
  also?: readonly string[] | undefined;
}

const red = (
  name: string,
  body: number,
  tannin: number,
  acidity: number,
  also?: readonly string[],
): Grape => ({ name, colour: "red", body, tannin, acidity, sweetness: 0, also });
const white = (
  name: string,
  body: number,
  acidity: number,
  sweetness = 0,
  also?: readonly string[],
): Grape => ({ name, colour: "white", body, tannin: 0, acidity, sweetness, also });

export const GRAPES: readonly Grape[] = [
  red("Cabernet Sauvignon", 5, 5, 4, ["cabernet"]),
  red("Merlot", 4, 3, 3),
  // The old table had 4 for its tannin: a Chinon is not that firm.
  red("Cabernet Franc", 3, 3, 4),
  red("Petit Verdot", 5, 5, 4),
  // The old table had 2 for its body, which made a Gevrey too thin for the game and duck it is known for.
  red("Pinot Noir", 3, 2, 4, ["spatburgunder", "pinot nero", "blauburgunder"]),
  red("Syrah", 5, 4, 3, ["shiraz"]),
  // The old table had 2 for its acidity: in practice it is blended with fresher grapes.
  red("Grenache", 4, 3, 3, ["garnacha", "cannonau"]),
  red("Mourvèdre", 5, 5, 3, ["monastrell"]),
  red("Carignan", 4, 4, 4, ["carinena", "carignano", "mazuelo"]),
  red("Cinsault", 2, 2, 3),
  red("Nebbiolo", 4, 5, 5),
  red("Sangiovese", 3, 4, 5),
  red("Barbera", 3, 2, 5),
  red("Dolcetto", 3, 3, 3),
  red("Corvina", 3, 3, 4),
  red("Aglianico", 4, 5, 5),
  red("Nero d'Avola", 4, 3, 3),
  red("Nerello Mascalese", 3, 4, 4),
  red("Frappato", 2, 2, 4),
  // The old table gave Primitivo and Zinfandel a sweetness of 1: ripe fruit, not sugar.
  red("Primitivo", 5, 3, 2),
  red("Zinfandel", 5, 3, 3),
  red("Negroamaro", 4, 4, 3),
  red("Nero di Troia", 4, 4, 3),
  red("Montepulciano", 4, 3, 3),
  red("Sagrantino", 5, 5, 4),
  red("Lagrein", 4, 4, 3),
  red("Schiava", 1, 1, 3, ["trollinger", "vernatsch"]),
  red("Refosco", 4, 4, 4),
  red("Tempranillo", 4, 4, 3, ["tinta roriz", "aragonez", "tinto fino"]),
  red("Graciano", 4, 4, 4),
  red("Mencía", 3, 3, 4),
  red("Bobal", 4, 3, 4),
  red("País", 2, 2, 4),
  red("Touriga Nacional", 5, 5, 4),
  red("Baga", 4, 5, 5),
  red("Malbec", 5, 4, 3),
  red("Tannat", 5, 5, 4),
  red("Carménère", 4, 3, 3),
  red("Pinotage", 4, 4, 3),
  red("Gamay", 2, 2, 4),
  red("Blaufränkisch", 3, 4, 4, ["lemberger", "kekfrankos"]),
  red("Zweigelt", 2, 2, 4),
  red("Sankt Laurent", 3, 3, 4, ["st laurent"]),
  red("Agiorgitiko", 4, 3, 3),
  red("Xinomavro", 3, 5, 5),
  red("Poulsard", 1, 1, 4, ["ploussard"]),
  red("Trousseau", 3, 3, 4, ["bastardo"]),
  red("Mondeuse", 3, 4, 4),
  red("Regent", 3, 3, 3),
  red("Bonarda", 3, 2, 3),

  white("Chardonnay", 4, 3),
  white("Sauvignon Blanc", 2, 5, 0, ["sauvignon", "fume blanc"]),
  white("Riesling", 2, 5, 2),
  white("Chenin Blanc", 3, 5, 1, ["chenin", "steen"]),
  white("Sémillon", 4, 3),
  // Dry wines that smell sweet: the old table's sweetness of 1 for Viognier and Torrontés is taken down.
  white("Viognier", 4, 2, 0.5),
  white("Marsanne", 4, 2),
  white("Roussanne", 4, 3),
  white("Grenache Blanc", 4, 2, 0, ["garnacha blanca"]),
  white("Clairette", 3, 2),
  white("Picpoul", 2, 5),
  white("Gewürztraminer", 4, 2, 2),
  white("Pinot Gris", 3, 3, 1),
  white("Pinot Grigio", 2, 4),
  white("Grauburgunder", 3, 3),
  white("Pinot Blanc", 3, 3, 0, ["pinot bianco", "weissburgunder", "weisser burgunder"]),
  // A grape of dry, sweet and fortified wines alike: the old table's 3 is kept for what is not called dry.
  white("Muscat", 3, 2, 3, ["moscatel", "muskateller"]),
  white("Moscato", 2, 3, 4),
  white("Zibibbo", 4, 2, 4),
  white("Sylvaner", 2, 3, 0, ["silvaner"]),
  white("Aligoté", 2, 4),
  white("Melon de Bourgogne", 2, 5),
  white("Cortese", 2, 4),
  white("Arneis", 3, 3),
  white("Garganega", 3, 4),
  white("Trebbiano", 2, 4, 0, ["ugni blanc"]),
  white("Glera", 2, 4, 1),
  white("Friulano", 3, 3),
  white("Ribolla Gialla", 3, 4, 0, ["rebula"]),
  white("Malvasia", 3, 3, 1, ["malvazija"]),
  white("Fiano", 3, 4),
  white("Greco", 3, 4),
  white("Falanghina", 3, 4),
  white("Catarratto", 3, 3),
  white("Grillo", 3, 3),
  white("Carricante", 3, 5),
  white("Verdicchio", 3, 4),
  white("Pecorino", 3, 4),
  white("Vernaccia", 3, 4),
  white("Vermentino", 3, 4, 0, ["rolle"]),
  white("Albariño", 2, 5, 0, ["alvarinho"]),
  white("Godello", 3, 4),
  white("Loureiro", 2, 5),
  white("Verdejo", 2, 4),
  white("Viura", 3, 3, 0, ["macabeo"]),
  white("Xarel·lo", 3, 4, 0, ["xarello"]),
  white("Palomino", 2, 3),
  white("Pedro Ximénez", 5, 2, 5),
  white("Verdelho", 3, 4, 1),
  white("Grüner Veltliner", 3, 4, 0, ["gruner", "gruener veltliner"]),
  white("Welschriesling", 2, 4, 1),
  white("Müller-Thurgau", 2, 3, 1, ["rivaner"]),
  white("Assyrtiko", 3, 5),
  white("Moschofilero", 2, 4),
  white("Malagousia", 3, 3),
  white("Furmint", 3, 5, 0.5),
  white("Savagnin", 4, 5),
  white("Jacquère", 2, 4),
  white("Altesse", 3, 4, 0, ["roussette"]),
  white("Chasselas", 2, 2, 0, ["fendant"]),
  white("Petite Arvine", 3, 4, 0.5),
  white("Petit Manseng", 3, 5, 3),
  white("Gros Manseng", 3, 5, 0.5),
  white("Bacchus", 2, 4, 1),
  white("Torrontés", 3, 3, 0.5),
];

/** Places known for one grape, in one colour. Read only when the name says no grape. The longest name wins. */
const PLACE_GRAPES: ReadonlyArray<
  readonly [grape: string, type: WineType, places: readonly string[], country?: string]
> = [
  [
    "Pinot Noir",
    "red",
    [
      "gevrey chambertin",
      "chambolle musigny",
      "vosne romanee",
      "nuits saint georges",
      "nuits st georges",
      "morey saint denis",
      "pommard",
      "volnay",
      "beaune",
      "mercurey",
      "givry",
      "santenay",
      "sancerre",
      "menetou salon",
      "central otago",
      "martinborough",
      "willamette valley",
    ],
  ],
  ["Gamay", "red", ["beaujolais", "morgon", "fleurie", "moulin a vent", "brouilly", "julienas"]],
  [
    "Gamay",
    "red",
    ["chiroubles", "chenas", "regnie", "saint amour", "beaujolais villages", "beaujolais nouveau"],
  ],
  ["Syrah", "red", ["cote rotie", "hermitage", "crozes hermitage", "cornas", "saint joseph"]],
  [
    "Grenache",
    "red",
    [
      "chateauneuf du pape",
      "gigondas",
      "vacqueyras",
      "rasteau",
      "cairanne",
      "lirac",
      "cotes du rhone",
      "ventoux",
      "priorat",
      "campo de borja",
      "calatayud",
    ],
  ],
  [
    "Cabernet Sauvignon",
    "red",
    [
      "medoc",
      "haut medoc",
      "pauillac",
      "margaux",
      "saint julien",
      "st julien",
      "saint estephe",
      "st estephe",
      "pessac leognan",
      "coonawarra",
    ],
  ],
  [
    "Merlot",
    "red",
    ["saint emilion", "st emilion", "pomerol", "lalande de pomerol", "fronsac", "castillon"],
  ],
  [
    "Cabernet Franc",
    "red",
    ["chinon", "bourgueil", "saint nicolas de bourgueil", "saumur champigny"],
  ],
  ["Malbec", "red", ["cahors"]],
  ["Tannat", "red", ["madiran"]],
  ["Mourvèdre", "red", ["bandol", "jumilla", "yecla"]],
  ["Nebbiolo", "red", ["barolo", "barbaresco", "gattinara", "ghemme", "roero", "valtellina"]],
  [
    "Sangiovese",
    "red",
    [
      "chianti",
      "chianti classico",
      "brunello di montalcino",
      "rosso di montalcino",
      "montalcino",
      "vino nobile di montepulciano",
      "vino nobile",
      "rosso di montepulciano",
      "morellino di scansano",
      "carmignano",
    ],
  ],
  ["Corvina", "red", ["valpolicella", "amarone", "bardolino", "ripasso"]],
  ["Aglianico", "red", ["taurasi"]],
  ["Nerello Mascalese", "red", ["etna", "etna rosso"]],
  ["Montepulciano", "red", ["montepulciano d abruzzo"]],
  ["Primitivo", "red", ["manduria"]],
  ["Tempranillo", "red", ["rioja", "ribera del duero", "toro", "rueda"], "ES"],
  ["Mencía", "red", ["bierzo", "ribeira sacra"]],
  ["Touriga Nacional", "red", ["douro", "dao"]],
  ["Baga", "red", ["bairrada"]],
  ["Xinomavro", "red", ["naoussa", "amyndeon"]],
  ["Agiorgitiko", "red", ["nemea"]],

  [
    "Chardonnay",
    "white",
    [
      "chablis",
      "petit chablis",
      "meursault",
      "puligny montrachet",
      "chassagne montrachet",
      "saint aubin",
      "corton charlemagne",
      "macon",
      "macon villages",
      "saint veran",
      "pouilly fuisse",
      "rully",
      "bourgogne blanc",
    ],
  ],
  [
    "Sauvignon Blanc",
    "white",
    [
      "sancerre",
      "pouilly fume",
      "menetou salon",
      "quincy",
      "reuilly",
      "touraine",
      "entre deux mers",
      "marlborough",
    ],
  ],
  ["Chenin Blanc", "white", ["vouvray", "montlouis", "savennieres", "anjou", "saumur"]],
  ["Melon de Bourgogne", "white", ["muscadet"]],
  ["Viognier", "white", ["condrieu"]],
  ["Marsanne", "white", ["hermitage", "crozes hermitage", "saint joseph", "saint peray"]],
  ["Cortese", "white", ["gavi"]],
  ["Garganega", "white", ["soave"]],
  ["Carricante", "white", ["etna", "etna bianco"]],
  ["Verdejo", "white", ["rueda"], "ES"],
  ["Albariño", "white", ["rias baixas"]],
  ["Godello", "white", ["valdeorras"]],
  ["Loureiro", "white", ["vinho verde"]],
  ["Assyrtiko", "white", ["santorini"]],
  ["Vernaccia", "white", ["san gimignano"]],
  ["Gros Manseng", "white", ["jurancon sec"]],
  ["Petit Manseng", "white", ["jurancon", "pacherenc"]],
  ["Petit Manseng", "dessert", ["jurancon", "pacherenc"]],
  ["Savagnin", "white", ["vin jaune", "chateau chalon"]],
  ["Sémillon", "dessert", ["sauternes", "barsac", "monbazillac", "cadillac", "loupiac"]],
  ["Chenin Blanc", "dessert", ["coteaux du layon", "quarts de chaume", "bonnezeaux", "vouvray"]],
  ["Furmint", "dessert", ["tokaj", "tokaji"]],
  ["Glera", "sparkling", ["prosecco", "valdobbiadene", "conegliano"]],
  ["Moscato", "sparkling", ["asti"]],
  ["Moscato", "dessert", ["asti"]],
  ["Xarel·lo", "sparkling", ["cava", "corpinnat", "penedes"]],
  ["Palomino", "fortified", ["jerez", "sherry", "manzanilla", "fino", "amontillado", "oloroso"]],
  ["Touriga Nacional", "fortified", ["porto", "port", "douro"]],
];

/** What a wine tastes like on the four axes that matter for food (0–5), where something is known. */
export type Taste = { body: number; tannin: number; acidity: number; sweetness: number };

/**
 * Words on a label that say how a wine tastes, stronger than its grape or region: how dry, how sweet, and the few
 * kinds whose colour alone misleads (a fino and a cream sherry are both "fortified"). Every rule that applies is
 * used, in this order, so a later and more precise one wins.
 */
const LABEL_WORDS: ReadonlyArray<
  readonly [types: readonly WineType[], words: readonly string[], taste: Partial<Taste>]
> = [
  // Dry and sweet, as the label says it.
  [["white"], ["kabinett", "feinherb", "halbtrocken", "off dry"], { sweetness: 2 }],
  [["white", "dessert"], ["spatlese"], { sweetness: 2.8, body: 2.5 }],
  [["white", "dessert"], ["vendanges tardives", "vendange tardive"], { sweetness: 3.5 }],
  [["white", "dessert"], ["auslese", "moelleux"], { sweetness: 4 }],
  [
    ["white", "dessert"],
    ["beerenauslese", "trockenbeerenauslese", "eiswein", "ice wine", "icewine", "aszu"],
    { sweetness: 5, body: 4 },
  ],
  [
    ["white"],
    ["trocken", "sec", "dry", "secco", "grosses gewachs", "gg", "smaragd", "federspiel"],
    { sweetness: 0.3 },
  ],
  [["sparkling"], ["demi sec", "doux", "dolce"], { sweetness: 3 }],
  [["sparkling"], ["brut", "extra brut", "brut nature", "zero dosage"], { sweetness: 0.5 }],
  [["sparkling", "dessert"], ["moscato", "asti"], { sweetness: 4, body: 1.5, acidity: 3.5 }],
  // Places whose wines are not what their grape gives elsewhere.
  [["white"], ["chablis"], { body: 2.8, acidity: 4.5 }],
  [["red"], ["amarone"], { body: 5, tannin: 3.5, acidity: 3.5 }],
  [["red"], ["beaujolais nouveau"], { body: 1.5, tannin: 1 }],
  [["dessert"], ["sauternes", "barsac"], { body: 4.5 }],
  // Fortified: from bone dry to syrup.
  [["fortified"], ["sherry", "jerez"], { body: 3.5, tannin: 0, sweetness: 0.5 }],
  [["fortified"], ["fino", "manzanilla"], { body: 2.5, tannin: 0, acidity: 3.5, sweetness: 0 }],
  [["fortified"], ["amontillado", "palo cortado"], { body: 3.5, tannin: 0, sweetness: 0.3 }],
  [["fortified"], ["oloroso"], { body: 4, tannin: 0, sweetness: 0.5 }],
  [["fortified"], ["cream", "px", "pedro ximenez"], { body: 5, tannin: 0, sweetness: 4.5 }],
  [["fortified"], ["tawny", "colheita"], { body: 4, tannin: 1, sweetness: 3.8 }],
  [["fortified"], ["ruby", "vintage", "lbv", "late bottled"], { tannin: 3.5, sweetness: 3.8 }],
  [["fortified"], ["banyuls", "maury"], { tannin: 2.5, sweetness: 4 }],
  [["fortified"], ["madeira"], { body: 3.5, tannin: 0.5, acidity: 4.5, sweetness: 2 }],
  [["fortified"], ["sercial"], { sweetness: 0.5 }],
  [["fortified"], ["malmsey", "malvasia", "bual", "boal"], { sweetness: 4 }],
];

export interface PairingWine {
  type: WineType;
  name: string | null;
  region: string | null;
  appellation?: string | null;
  countryCode: string | null;
}

/** A word or name as it stands inside a `textOf`: whole words only. */
const asWord = (words: string) => ` ${words} `;

/** What people write in a field for a place when they do not know it. */
const UNKNOWN_PLACE = new Set(
  ["Onbekend", "Unknown", "N/A", "NA", "N.v.t.", "Niet bekend", "Not known", "Geen", "None"].map(
    normalizeText,
  ),
);
/** A place as plain text; empty when the field only says that it is not known. */
function placeText(field: string | null | undefined): string {
  const plain = normalizeText(field ?? "");
  return UNKNOWN_PLACE.has(plain) ? "" : plain;
}

type PlaceField = "name" | "appellation" | "region";
const fields = new WeakMap<PairingWine, Record<PlaceField, string>>();
/** These fields of a record as one plain text, a space around every word. Each field is normalised once per wine. */
function textOf(wine: PairingWine, ...which: PlaceField[]): string {
  let plain = fields.get(wine);
  if (!plain) {
    plain = {
      name: normalizeText(wine.name ?? ""),
      appellation: placeText(wine.appellation),
      region: placeText(wine.region),
    };
    fields.set(wine, plain);
  }
  return asWord(which.map((field) => plain[field]).join(" "));
}

const placeGrapes = PLACE_GRAPES.flatMap(([grape, type, places, country]) =>
  places.map((words) => ({ grape, type, country, words })),
);
const placesIn = phraseFinder(placeGrapes.map((p) => p.words));
const labelWords = LABEL_WORDS.map(([types, words, says]) => ({
  types,
  words: words.map(asWord),
  says,
}));

const grapeWords = GRAPES.flatMap((grape) =>
  [normalizeText(grape.name), ...(grape.also ?? [])]
    .sort((a, b) => b.length - a.length)
    .map((words) => ({ grape, words })),
);
const grapesIn = phraseFinder(grapeWords.map((g) => g.words));
const grapeNamed = new Map(GRAPES.map((g) => [g.name, g]));

/** The colour of the grape a wine is usually made of; null where either will do (rosé, sparkling, fortified). */
const grapeColour = (type: WineType): "red" | "white" | null =>
  type === "red" ? "red" : type === "white" || type === "orange" ? "white" : null;

/**
 * The grapes a wine is made of, as far as its record tells: those its name mentions, else the grape its place is
 * known for. Empty when neither says anything. A longer name hides a shorter one inside it ("Cabernet Franc" is not
 * also "Cabernet", "Vino Nobile di Montepulciano" is not Montepulciano).
 */
export function grapesOf(wine: PairingWine): Grape[] {
  const colour = grapeColour(wine.type);
  const place = placeGrape(wine);
  let text = textOf(wine, "name", "appellation");
  if (place) text = text.replaceAll(asWord(place.words), " | ");
  const found: Array<{ grape: Grape; words: string }> = [];
  // the longest of a grape's spellings comes first
  for (const at of grapesIn(text.trim())) {
    const { grape, words } = grapeWords[at]!;
    if (colour !== null && grape.colour !== colour) continue;
    if (!found.some((f) => f.grape === grape)) found.push({ grape, words });
  }
  const named = found.filter(
    (f) => !found.some((o) => o !== f && asWord(o.words).includes(asWord(f.words))),
  );
  if (named.length > 0) return named.map((f) => f.grape);
  return place ? [place.grape] : [];
}

function placeGrape(wine: PairingWine): { grape: Grape; words: string } | null {
  let best: { grape: Grape; words: string } | null = null;
  // The most precise field first: with "Pauillac" as the appellation, a region "Bordeaux" adds nothing.
  for (const field of ["appellation", "name", "region"] as const) {
    for (const at of placesIn(textOf(wine, field).trim())) {
      const { grape, type, country, words } = placeGrapes[at]!;
      if (type !== wine.type) continue;
      // "Toro" is a place in Spain and half of a Chilean house: without a country, only a field for places counts.
      if (country && (wine.countryCode ? wine.countryCode !== country : field === "name")) continue;
      if (words.length > (best?.words.length ?? 0)) best = { grape: grapeNamed.get(grape)!, words };
    }
    if (best) return best;
  }
  return null;
}

/** What the words on the label say about the taste; empty when they say nothing. */
export function labelTaste(wine: PairingWine): Partial<Taste> {
  const text = textOf(wine, "name", "appellation", "region");
  let taste: Partial<Taste> = {};
  for (const { types, words, says } of labelWords)
    if (types.includes(wine.type) && words.some((w) => text.includes(w)))
      taste = { ...taste, ...says };
  // "Demi-sec" holds the word "sec": half dry is not dry.
  if (wine.type === "white" && text.includes(" demi sec ")) taste.sweetness = 2;
  return taste;
}

/** Countries whose recorded regions count as one style: a Mendoza is Argentina's, a Barossa Australia's. */
const ONE_STYLE: Readonly<Record<string, WineStyle>> = {
  AT: "austria",
  GR: "greece",
  PT: "portugal",
  AR: "argentina",
  CL: "chile",
  AU: "australia",
  NZ: "new-zealand",
  ZA: "south-africa",
  LB: "lebanon",
};
/**
 * Their names in English, in Dutch and as they say it themselves. In the field for a region or an appellation such a
 * name says no more than the country does, and no region is concluded from it.
 */
const COUNTRY_NAMES = new Set(
  [
    ...["Austria", "Oostenrijk", "Österreich"],
    ...["Greece", "Griekenland", "Ελλάδα", "Hellas", "Ellada"],
    ...["Portugal"],
    ...["Argentina", "Argentinië"],
    ...["Chile", "Chili"],
    ...["Australia", "Australië"],
    ...["New Zealand", "Nieuw-Zeeland", "Aotearoa"],
    ...["South Africa", "Zuid-Afrika", "Suid-Afrika"],
    ...["Lebanon", "Libanon", "Liban", "لبنان"],
  ].map(normalizeText),
);
/** The region or appellation a record names; empty when it names none, or only the country. */
function regionText(wine: PairingWine, field: "region" | "appellation"): string {
  const plain = textOf(wine, field).trim();
  return COUNTRY_NAMES.has(plain) ? "" : plain;
}

/** Whether the field for the region says anything at all, be it only the country. */
export const hasRegion = (wine: PairingWine): boolean => textOf(wine, "region").trim() !== "";

/** Where in the United States is California; any other American region is no style we know. */
const CALIFORNIA = [
  "california",
  "napa",
  "sonoma",
  "carneros",
  "russian river",
  "alexander valley",
  "dry creek valley",
  "stags leap",
  "howell mountain",
  "mendocino",
  "lodi",
  "paso robles",
  "santa barbara",
  "santa ynez",
  "santa maria valley",
  "santa rita hills",
  "santa lucia highlands",
  "santa cruz mountains",
  "monterey",
  "central coast",
  "livermore",
  "amador",
  "sierra foothills",
];

/**
 * The style of the region a wine's record names; null when it names none. `styleOf` (drink-window.ts) always answers,
 * because a window needs an answer: any American wine is "california" there and any German one "riesling". Here the
 * region is given as a reason, so nothing is ever concluded from the country alone, and a German wine is only a
 * Riesling when nothing says it is something else.
 */
export function placeOf(wine: PairingWine, grapes: readonly Grape[]): WineStyle | null {
  const region = regionText(wine, "region");
  const appellation = regionText(wine, "appellation");
  const style = placeStyleOf({ name: wine.name ?? "", region, appellation });
  if (style === "riesling") {
    const riesling = grapes.length === 0 || grapes.some((g) => g.name === "Riesling");
    return (wine.type === "white" || wine.type === "dessert") && riesling ? style : null;
  }
  // "Port" is read from the Douro too: its dry wines are Portuguese wines like others.
  if (style === "port" && wine.type !== "fortified") return "portugal";
  if (style) return style;
  const country = wine.countryCode?.toUpperCase() ?? "";
  if (country === "US") {
    const text = textOf(wine, "region", "appellation", "name");
    return CALIFORNIA.some((w) => text.includes(asWord(w))) ? "california" : null;
  }
  return region || appellation ? (ONE_STYLE[country] ?? null) : null;
}

/** Whether a country's white wine is dry unless its label says otherwise, whatever the grape does in Germany. */
export const driesItsWhites = (countryCode: string | null): boolean =>
  (countryCode?.toUpperCase() ?? "") in ONE_STYLE;

/**
 * The grapes a region made its name with. A region is only a classic with a dish in the wine it is known for: Mendoza
 * with steak is Malbec, not a Pinot Noir from Patagonia. A region not listed here is taken at its word.
 */
const HOME_GRAPES: Partial<Readonly<Record<WineStyle, readonly string[]>>> = {
  bordeaux: ["Cabernet Sauvignon", "Merlot", "Cabernet Franc", "Petit Verdot", "Sémillon"],
  burgundy: ["Pinot Noir", "Chardonnay"],
  beaujolais: ["Gamay"],
  loire: ["Sauvignon Blanc", "Chenin Blanc", "Melon de Bourgogne", "Cabernet Franc"],
  alsace: ["Riesling", "Gewürztraminer", "Pinot Gris", "Pinot Blanc", "Sylvaner", "Muscat"],
  "rhone-north": ["Syrah", "Viognier", "Marsanne", "Roussanne"],
  "rhone-south": ["Grenache", "Syrah", "Mourvèdre", "Grenache Blanc", "Clairette", "Roussanne"],
  provence: ["Mourvèdre", "Grenache", "Cinsault", "Vermentino"],
  languedoc: ["Grenache", "Syrah", "Carignan", "Mourvèdre", "Picpoul", "Muscat"],
  southwest: ["Malbec", "Tannat", "Sémillon", "Petit Manseng", "Gros Manseng"],
  jura: ["Savagnin", "Chardonnay", "Poulsard", "Trousseau"],
  piedmont: ["Nebbiolo", "Barbera", "Dolcetto", "Arneis", "Cortese", "Moscato"],
  tuscany: ["Sangiovese"],
  "italy-south": [
    "Primitivo",
    "Negroamaro",
    "Aglianico",
    "Nero d'Avola",
    "Nero di Troia",
    "Nerello Mascalese",
    "Frappato",
    "Montepulciano",
    "Zibibbo",
  ],
  rioja: ["Tempranillo", "Graciano", "Grenache"],
  ribera: ["Tempranillo"],
  priorat: ["Grenache", "Carignan"],
  "spain-white": ["Albariño", "Godello", "Verdejo", "Loureiro"],
  riesling: ["Riesling"],
  austria: ["Grüner Veltliner", "Riesling", "Blaufränkisch", "Zweigelt"],
  greece: ["Assyrtiko", "Agiorgitiko", "Xinomavro", "Moschofilero", "Malagousia"],
  california: ["Cabernet Sauvignon", "Zinfandel"],
  argentina: ["Malbec", "Torrontés"],
  australia: ["Syrah", "Cabernet Sauvignon", "Riesling"],
  "south-africa": ["Pinotage", "Chenin Blanc", "Syrah"],
  "new-zealand": ["Sauvignon Blanc", "Pinot Noir"],
};

/** Whether a wine of these grapes is what its region is known for; also when the record names no grape. */
export const isHomeWine = (place: WineStyle, grapes: readonly Grape[]): boolean =>
  grapes.length === 0 || grapes.some((g) => HOME_GRAPES[place]?.includes(g.name) ?? true);

export type { Grape };
