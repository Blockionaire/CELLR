import { normalizeText, type WineType } from "./cellar";
import type { LabelFacts } from "./scan";
import { knownPlace, placeKey } from "./wine-places";

/**
 * THE KIND OF WINE, WORKED OUT FROM THE GRAPE OR THE APPELLATION. Many labels print a grape or an appellation and no
 * colour ("Chardonnay", "Barolo"). When the label itself names no kind, these may settle it, and the review starts
 * with that kind, marked as a suggestion to check. It never replaces what the label says, is never used to match a
 * wine, and is never derived from the producer or from a region.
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

/**
 * Appellations whose own rules allow one kind only, as `placeKey` writes them. Not here, however well known for one
 * colour: every appellation that may also be another (Hermitage, Meursault, Rioja, Savennières), that gained one lately
 * or is about to (Médoc, Gigondas, Vinsobres, Chianti, Ribera del Duero), that may be still as well as sparkling
 * (Prosecco, Soave, Gavi), or dry as well as sweet (Vouvray, Maury). Rules change: that is one more reason why the
 * person is asked to check. (One with a colour in its name, "Rosso di Montalcino", needs no entry: the label says it.)
 */
const APPELLATIONS: Partial<Record<WineType, string>> = {
  red:
    "margaux,pauillac,saint julien,st julien,saint estephe,st estephe,moulis,moulis en medoc,saint emilion,st emilion," +
    "saint emilion grand cru,st emilion grand cru,lussac saint emilion,lussac st emilion,montagne saint emilion," +
    "montagne st emilion,puisseguin saint emilion,puisseguin st emilion,saint georges saint emilion,pomerol," +
    "lalande de pomerol,fronsac,canon fronsac,irancy,gevrey chambertin,chambertin,chambertin clos de beze," +
    "charmes chambertin,mazis chambertin,latricieres chambertin,griotte chambertin,chapelle chambertin," +
    "ruchottes chambertin,mazoyeres chambertin,clos de la roche,clos saint denis,clos de tart,clos des lambrays," +
    "bonnes mares,chambolle musigny,clos de vougeot,clos vougeot,vosne romanee,echezeaux,grands echezeaux,richebourg," +
    "romanee saint vivant,la tache,romanee conti,la grande rue,pommard,volnay,brouilly,cote de brouilly,chenas," +
    "chiroubles,fleurie,julienas,morgon,moulin a vent,regnie,saint amour,st amour,cote rotie,cornas," +
    "minervois la liviniere,corbieres boutenac,fitou,madiran,cahors,pecharmant,barolo,barbaresco,gattinara,ghemme," +
    "nizza,barbera d asti,barbera d asti superiore,barbera d alba,barbera d alba superiore,dolcetto d alba,dogliani," +
    "brunello di montalcino,vino nobile di montepulciano,nobile di montepulciano,chianti classico,chianti classico riserva,chianti classico gran selezione," +
    "morellino di scansano,bolgheri sassicaia,valpolicella,valpolicella classico,valpolicella superiore," +
    "valpolicella classico superiore,valpolicella ripasso,valpolicella superiore ripasso," +
    "valpolicella classico superiore ripasso,ripasso della valpolicella,amarone della valpolicella," +
    "amarone della valpolicella classico,valtellina superiore,sforzato di valtellina,montepulciano d abruzzo," +
    "montepulciano d abruzzo colline teramane,cerasuolo di vittoria,taurasi,primitivo di manduria,egri bikaver",
  white:
    "chablis,petit chablis,chablis premier cru,chablis 1er cru,chablis 1er,chablis grand cru,saint bris," +
    "corton charlemagne,charlemagne,montrachet,le montrachet,batard montrachet,chevalier montrachet," +
    "bienvenues batard montrachet,criots batard montrachet,bouzeron,montagny,pouilly fuisse,pouilly loche," +
    "pouilly vinzelles,saint veran,st veran,vire clesse,pouilly fume,quincy,muscadet," +
    "muscadet sur lie,muscadet sevre et maine,muscadet sevre maine,muscadet coteaux de la loire," +
    "muscadet cotes de grandlieu,picpoul de pinet,vernaccia di san gimignano",
  rose: "tavel,rose d anjou,cabernet d anjou,rose de loire,rose des riceys,cerasuolo d abruzzo",
  sparkling:
    "champagne,cremant d alsace,cremant de bordeaux,cremant de bourgogne,cremant de die,cremant de limoux," +
    "cremant de loire,cremant du jura,cremant de luxembourg,blanquette de limoux,franciacorta,franciacorta saten," +
    "alta langa,trentodoc,trento doc,asti spumante,cava,cava de paraje calificado,corpinnat",
  dessert:
    "sauternes,barsac,monbazillac,saussignac,loupiac,cadillac,sainte croix du mont,coteaux du layon," +
    "coteaux de l aubance,quarts de chaume,bonnezeaux,passito di pantelleria",
};
/** For the tests: each of these names a place we know, once. */
export const APPELLATION_KINDS: ReadonlyMap<string, WineType> = new Map(
  Object.entries(APPELLATIONS).flatMap(([kind, names]) =>
    names.split(",").map((name) => [name, kind as WineType] as const),
  ),
);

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
    // no longer the wine of its appellation ("Barolo Chinato")
    "chinato aromatizzato vermouth " +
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

/** What a kind is worked out from, so that the person is told ("because of the grape"). */
export interface TypeHint {
  type: WineType;
  from: "grape" | "appellation";
}

type HintFacts = Pick<LabelFacts, "type" | "name" | "region" | "appellation" | "grapes"> & {
  countryCode?: string | null;
};

/**
 * The kind this appellation's own rules leave, or null. Not when the wine is from another country than the appellation
 * (a Greek "Cava" is an aged still red), and not for "Cadillac" where the rest says it is the red Côtes de Bordeaux.
 */
export function kindOfAppellation(
  wine: Pick<HintFacts, "name" | "region" | "appellation" | "countryCode">,
): WineType | null {
  if (!wine.appellation) return null;
  const key = placeKey(wine.appellation);
  const kind = APPELLATION_KINDS.get(key);
  if (!kind) return null;
  const country = (wine.countryCode ?? "").trim().toUpperCase();
  if (country && !knownPlace(wine.appellation)?.countries.includes(country)) return null;
  if (key === "cadillac" && [wine.name, wine.region].some((text) => COTES.test(text ?? "")))
    return null;
  return kind;
}
const COTES = /c[oô]tes\s+de\s+bordeaux/i;

/** The kind the printed grapes or the appellation settle; null when the label says it itself, or doubt is left. */
export function typeHint(facts: HintFacts): TypeHint | null {
  if (facts.type !== null) return null;
  const place = kindOfAppellation(facts) ?? undefined;
  // sparkling, sweet or rosé by its rules: then it is so whatever colour or grape stands beside it
  if (place && place !== "red" && place !== "white") return { type: place, from: "appellation" };
  const grape = kindOfGrapes(facts, place !== undefined);
  if (grape === "doubt") return null;
  if (place) return grape === null || grape === place ? { type: place, from: "appellation" } : null;
  return grape && { type: grape, from: "grape" };
}

export const suggestedType = (facts: HintFacts): WineType | null => typeHint(facts)?.type ?? null;

/**
 * The kind of the grapes that are printed; null when none are; "doubt" when a word or a grape says it may be another
 * kind. Beside an appellation that settles it, a grape we do not know is no doubt: its rules decide which may be in it.
 */
function kindOfGrapes(facts: HintFacts, settled: boolean): WineType | "doubt" | null {
  const name = read(facts.name ?? "", false);
  // a grape's share ("Merlot 60%") is not part of its name
  const grapes = facts.grapes.map((g) => read(g.replace(/[\d.,]+\s*%?/g, " "), true));
  const place = [facts.region, facts.appellation].flatMap((text) => read(text ?? "", false));

  if ([...name, ...place, ...grapes.flat()].some((w) => typeof w === "string" && DOUBT.has(w)))
    return "doubt";
  if (!settled && halfKnownBlend(name)) return "doubt";
  // Every grape listed must be known, whole; the name only adds the grapes it mentions. The place never adds one.
  if (
    !settled &&
    grapes.some((words) => words.some((w) => typeof w === "string" && !JOINERS.has(w)))
  )
    return "doubt";
  const kinds = [...name, ...grapes.flat()].flatMap((w) => (typeof w === "string" ? [] : [w.kind]));
  const [first] = kinds;
  if (first === undefined) return null;
  return kinds.every((kind) => kind === first) ? first : "doubt";
}
