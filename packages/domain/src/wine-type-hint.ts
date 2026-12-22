import { normalizeText, type WineType } from "./cellar";
import type { LabelFacts } from "./scan";

/**
 * THE KIND OF WINE, SUGGESTED FROM THE GRAPE. Many labels print a grape and no colour ("Chardonnay"). When the label
 * itself names no kind, the grapes printed on it may settle it, and the review starts with that kind, marked as a
 * suggestion to check. It never replaces what the label says, is never used to match a wine, and is never derived
 * from the producer or the place alone.
 *
 * Careful by design, so silence is the usual answer to doubt: every grape printed must be one of these and give the
 * same colour, and any word for another style (sparkling, sweet, rosé, orange, fortified) rules the suggestion out.
 * Left out on purpose: grapes that are as often sparkling or sweet as dry (glera, muscat, furmint) or often orange.
 */
const WHITE = [
  "chardonnay",
  "sauvignon blanc",
  "sauvignon",
  "fume blanc",
  "riesling",
  "rheinriesling",
  "chenin blanc",
  "chenin",
  "pinot gris",
  "pinot grigio",
  "grauburgunder",
  "pinot blanc",
  "pinot bianco",
  "weissburgunder",
  "gewurztraminer",
  "gewuerztraminer",
  "viognier",
  "gruner veltliner",
  "gruener veltliner",
  "albarino",
  "alvarinho",
  "melon de bourgogne",
  "semillon",
  "marsanne",
  "roussanne",
  "verdejo",
  "godello",
  "viura",
  "macabeo",
  "assyrtiko",
  "torrontes",
  "vermentino",
  "garganega",
  "trebbiano",
  "cortese",
  "arneis",
  "fiano",
  "silvaner",
  "sylvaner",
  "aligote",
  "picpoul",
  "grenache blanc",
  "garnacha blanca",
] as const;

const RED = [
  "cabernet sauvignon",
  "cabernet franc",
  "cabernet",
  "merlot",
  "pinot noir",
  "pinot nero",
  "spatburgunder",
  "spaetburgunder",
  "blauburgunder",
  "syrah",
  "shiraz",
  "grenache",
  "grenache noir",
  "garnacha",
  "garnacha tinta",
  "cannonau",
  "mourvedre",
  "monastrell",
  "tempranillo",
  "tinta roriz",
  "sangiovese",
  "nebbiolo",
  "barbera",
  "dolcetto",
  "gamay",
  "malbec",
  "zinfandel",
  "primitivo",
  "carmenere",
  "pinotage",
  "corvina",
  "montepulciano",
  "nero d avola",
  "aglianico",
  "negroamaro",
  "touriga nacional",
  "blaufrankisch",
  "blaufraenkisch",
  "lemberger",
  "zweigelt",
  "carignan",
  "cinsault",
  "mencia",
  "petit verdot",
  "petite sirah",
  "tannat",
  "xinomavro",
  "agiorgitiko",
  "lagrein",
  "nerello mascalese",
  "sagrantino",
] as const;

const KIND_OF_GRAPE: ReadonlyMap<string, WineType> = new Map<string, WineType>([
  ...WHITE.map((g) => [g, "white"] as const),
  ...RED.map((g) => [g, "red"] as const),
]);
const LONGEST = Math.max(...[...KIND_OF_GRAPE.keys()].map((g) => g.split(" ").length));

/** Words that make the grape's usual colour the wrong answer, wherever the label shows them. */
const OTHER_STYLE = new Set(
  // rosé, orange, and a colour the grape alone would get wrong
  (
    "rose rosado rosato blush gris ramato orange weissherbst saignee macerated skin amphora noirs " +
    // sparkling
    "champagne cremant cava prosecco franciacorta sekt spumante frizzante petillant mousseux brut sparkling " +
    // sweet
    "sauternes barsac tokaji auslese beerenauslese trockenbeerenauslese eiswein icewine passito recioto vendanges " +
    "vendange tardive tardives late moelleux liquoreux dolce sweet dessert " +
    // fortified
    "port porto sherry jerez madeira marsala banyuls maury rivesaltes fortified"
  ).split(" "),
);
/** The grape's own name holds one of those words, and says nothing about the style. */
const OWN_NAME = /\bpinot gris\b/g;

const tokens = (text: string | null) =>
  normalizeText(text ?? "")
    .split(" ")
    .filter(Boolean);

/** The grapes a wine's name mentions, the longest name first: "Cabernet Sauvignon" is never read as "Sauvignon". */
function kindsInName(name: string | null): WineType[] {
  const words = tokens(name);
  const found: WineType[] = [];
  for (let at = 0; at < words.length;) {
    let taken = 1;
    for (let n = Math.min(LONGEST, words.length - at); n > 0; n--) {
      const kind = KIND_OF_GRAPE.get(words.slice(at, at + n).join(" "));
      if (!kind) continue;
      found.push(kind);
      taken = n;
      break;
    }
    at += taken;
  }
  return found;
}

/** The kind the printed grapes settle, or null: the label already says it, says another style, or leaves doubt. */
export function suggestedType(
  facts: Pick<LabelFacts, "type" | "name" | "region" | "appellation" | "grapes">,
): WineType | null {
  if (facts.type !== null) return null;
  const printed = [facts.name, facts.region, facts.appellation, ...facts.grapes]
    .map((text) => normalizeText(text ?? ""))
    .join(" | ")
    .replace(OWN_NAME, "");
  if (tokens(printed).some((word) => OTHER_STYLE.has(word))) return null;

  const kinds: (WineType | undefined)[] = kindsInName(facts.name);
  for (const grape of facts.grapes) {
    // "Merlot 60%": the share is not part of the name
    const plain = tokens(grape)
      .filter((word) => !/^\d+$/.test(word))
      .join(" ");
    if (plain) kinds.push(KIND_OF_GRAPE.get(plain));
  }
  const [first] = kinds;
  return first !== undefined && kinds.every((kind) => kind === first) ? first : null;
}
