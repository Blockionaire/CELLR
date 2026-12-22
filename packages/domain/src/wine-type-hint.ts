import { normalizeText, type WineType } from "./cellar";
import type { LabelFacts } from "./scan";

/**
 * THE KIND OF WINE, SUGGESTED FROM THE GRAPE. Many labels print a grape and no colour ("Chardonnay"). When the label
 * itself names no kind, the grapes printed on it may settle it, and the review starts with that kind, marked as a
 * suggestion to check. It never replaces what the label says, is never used to match a wine, and is never derived
 * from the producer or the place alone.
 *
 * Careful by design, so silence is the answer to doubt: every grape printed must be one of these and give the same
 * colour, and any other word for a colour or style ("White Zinfandel", "Pét-Nat", "Vintage Port") rules it out.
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

/** Also the name of a place ("Vino Nobile di Montepulciano"): a grape only where the label lists its grapes. */
const ALSO_A_PLACE: ReadonlySet<string> = new Set(["montepulciano"]);

/**
 * Words that leave the kind in doubt when they stand outside a grape's own name: "Tempranillo Blanco" is no red,
 * "Sauvignon Blanc" is only its name.
 */
const DOUBT: ReadonlySet<string> = new Set(
  // a colour
  (
    "white blanc blancs blanco blanca bianco bianca branco weiss weisser red rouge rosso rossa rojo tinto tinta rot " +
    "noir noirs nero rose roses rosado rosada rosato rosata blush gris grigio ramato orange amber anjou saignee " +
    "weissherbst schilcher macerated maceration skin amphora qvevri " +
    // sparkling
    "champagne cremant cava prosecco franciacorta trento sekt winzersekt spumante frizzante lambrusco petillant pet " +
    "petnat nat ancestrale ancestral methode metodo metode traditionnelle traditional classique mousseux mousserend " +
    "brut extra perlwein sparkling bubbles " +
    // sweet
    "sauternes barsac monbazillac tokaji tokaj auslese beerenauslese trockenbeerenauslese eiswein icewine ice " +
    "passito recioto santo vendanges vendange vendimia tardive tardives tardia late nobles noble botrytis moelleux " +
    "liquoreux doux demi dolce dulce sweet dessert lieblich suss suess " +
    // fortified
    "port porto sherry jerez madeira marsala banyuls maury rivesaltes fortified " +
    // grapes that do not settle it
    "muscat moscato moscatel muskateller muskat glera furmint malvasia brachetto palomino ximenez savagnin"
  ).split(" "),
);
const JOINERS: ReadonlySet<string> = new Set(["and", "et", "y", "e", "und", "en"]);

type Word = { kind: WineType } | string;

/** A text's words, with each grape's name taken together, the longest first: "Cabernet Sauvignon" is one, and red. */
function read(text: string, listed: boolean): Word[] {
  const words = normalizeText(text.replace(/[&+/]/g, " and ")).split(" ").filter(Boolean);
  const out: Word[] = [];
  for (let at = 0; at < words.length;) {
    let taken = 1;
    let kind: WineType | undefined;
    for (let n = Math.min(LONGEST, words.length - at); n > 0 && !kind; n--) {
      const name = words.slice(at, at + n).join(" ");
      kind = listed || !ALSO_A_PLACE.has(name) ? KIND_OF_GRAPE.get(name) : undefined;
      if (kind) taken = n;
    }
    out.push(kind ? { kind } : words[at]!);
    at += taken;
  }
  return out;
}

/** "Chardonnay & Something": a partner that is no grape we know leaves the blend open. */
const halfKnownBlend = (words: readonly Word[]) =>
  words.some((word, i) => {
    if (typeof word !== "string" || !JOINERS.has(word)) return false;
    const sides = [words[i - 1], words[i + 1]].map((side) => typeof side === "object");
    return sides[0] !== sides[1];
  });

/** The kind the printed grapes settle, or null: the label already says it, says another style, or leaves doubt. */
export function suggestedType(
  facts: Pick<LabelFacts, "type" | "name" | "region" | "appellation" | "grapes">,
): WineType | null {
  if (facts.type !== null) return null;
  const name = read(facts.name ?? "", false);
  // a grape's share ("Merlot 60%") is not part of its name
  const grapes = facts.grapes.map((g) => read(g.replace(/[\d.,]+\s*%?/g, " "), true));
  const place = [facts.region, facts.appellation].flatMap((text) => read(text ?? "", false));

  if ([...name, ...place, ...grapes.flat()].some((w) => typeof w === "string" && DOUBT.has(w)))
    return null;
  if (halfKnownBlend(name)) return null;
  // Every grape listed must be known, whole; the name only adds the grapes it mentions. The place never adds one.
  if (grapes.some((words) => words.some((w) => typeof w === "string" && !JOINERS.has(w))))
    return null;
  const kinds = [...name, ...grapes.flat()].flatMap((w) => (typeof w === "string" ? [] : [w.kind]));
  const [first] = kinds;
  return first !== undefined && kinds.every((kind) => kind === first) ? first : null;
}
