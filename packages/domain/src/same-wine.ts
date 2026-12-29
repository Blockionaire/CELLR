import {
  identityRelation,
  slippedLetter,
  wordsOnlyIn,
  type IdentityRelation,
} from "./catalog-identity";
import { normalizeText, type WineSummary } from "./cellar";
import { COLOUR_WORDS } from "./label-text";
import { notAMaker } from "./maker-name";
import { ESTATE_WORDS, type LabelFacts } from "./scan";

/**
 * WHICH WINES MAY BE SUGGESTED FOR A LABEL (owner, 29 December 2026): only a wine of the same producer AND the same name.
 * A label of a Barolo was offered other producers' Barolos, because an equal name and country were almost enough by
 * themselves. This is the gate before every suggestion after a scan, of the household's wines, the catalogue's and an
 * external source's; what is searched for by hand does not pass here and stays broad.
 *
 * - The producer: the same words, apart from case, accents, words for a kind of house ("Azienda Agricola", "Château") and
 *   one slipped letter. An extra word, a first name for instance, is another producer; only a wine with the same name of
 *   its own is then asked about ("Conterno, Francia" and "Giacomo Conterno, Barolo Francia"; never "Conterno, Barolo").
 *   An appellation, a region or a grape is never a producer: what stands beside it is then all there is to tell two houses
 *   apart.
 * - The name, in the same way. A label without a name of its own is called by its appellation, or after its producer.
 * - No producer read: nothing is suggested, and the producer is asked for.
 *
 * Another kind (red, white) or country is not decided here: such a wine is offered with that said (wine-resolver.ts).
 */
export type ReadWine = Pick<LabelFacts, "producer" | "name"> & {
  [K in "type" | "year" | "region" | "appellation"]?: LabelFacts[K] | undefined;
};

const MAX_TEXT = 240;

/** Little words between the words that tell. */
const LINKS: ReadonlySet<string> = new Set(
  (
    "de,du,des,di,del,dell,della,delle,dello,degli,dei,do,da,dos,das,van,von,vom,der,den,le,la,les,el,los,las,il,lo," +
    "the,of,et,and,und,y,e,en,i"
  ).split(","),
);

/** Beside `ESTATE_WORDS`: what kind of house or firm it is, or that it is a family's. */
const HOUSE_WORDS: ReadonlySet<string> = new Set(
  (
    "fratelli,figli,figlio,fils,pere,sons,gebruder,famille,famiglia,familie,familia,family,marchesi,marchese,conti,conte," +
    "societa,soc,sa,srl,spa,sas,snc,gmbh,kg,ltd,inc,cie,compagnie,company," +
    "vini,vins,vinos,vinicola,vitivinicola,viticola,viticoltori,vigneti,vignaioli,vigneron,vignerons,vignobles," +
    "viticulteur,viticulteurs,proprietaire,recoltant,champagne,winzer,winzerhof,weinhaus,weinkellerei,kellerei,schloss," +
    "podere,poderi,cascina,casa,tenute,masseria,finca,vina,vinas,vinedos,adega,herdade,casal,hacienda,celler,cellar"
  ).split(","),
);

/** Short forms, as they are printed. */
const SHORT: Readonly<Record<string, string>> = {
  ch: "chateau",
  dom: "domaine",
  az: "azienda",
  agr: "agricola",
  cant: "cantina",
  st: "saint",
  ste: "sainte",
};

/** What the law calls the origin, beside its name: "Barolo DOCG" is "Barolo". */
const ORIGIN_WORDS: ReadonlySet<string> = new Set(
  (
    "docg,doc,dop,doca,docq,igt,igp,aoc,aop,ava,dac," +
    "denominazione,origine,controllata,garantita,protetta,indicazione,geografica,tipica," +
    "appellation,controlee,protegee,denominacion,origen,calificada,protegida,denominacao,origem,controlada"
  ).split(","),
);

const wordsOf = (text: string): string[] =>
  // "d'Yquem" is "Yquem"; the D of "G.D. Vajra" is a letter of the name
  normalizeText(text.slice(0, MAX_TEXT).replace(/(^|[^\p{L}\p{N}])[dl]['’`´]/giu, "$1"))
    .replace(/\bf lli\b/g, "fratelli")
    .replace(/\bd o c g\b/g, "docg")
    .replace(/\b(d o c|a o c)\b/g, "doc")
    .split(" ")
    .filter(Boolean)
    .map((word) => (Object.hasOwn(SHORT, word) ? SHORT[word]! : word));

/** A word as a hasty reading may have it: letters that look alike are one letter, and a double letter is a single one. */
const folded = (word: string): string =>
  word
    .replace(/rn/g, "m")
    .replace(/[jl1]/g, "i")
    .replace(/0/g, "o")
    .replace(/5/g, "s")
    .replace(/v/g, "u")
    .replace(/(.)\1+/g, "$1");

/** The same words in any order, with at most one of them a slipped letter apart; or the same letters, spaced otherwise. */
function alike(a: readonly string[], b: readonly string[]): boolean {
  const [x, y] = [a.map(folded), b.map(folded)];
  if (x.join("") === y.join("")) return true;
  if (x.length !== y.length) return false;
  const [left, right] = [wordsOnlyIn(x, y), wordsOnlyIn(y, x)];
  return left.length === 0 || (left.length === 1 && slippedLetter(left[0]!, right[0]!));
}

const withoutLinks = (words: readonly string[]) => words.filter((w) => !LINKS.has(w));

/** The words of a producer's name; one made of little words only ("Dei") keeps them. */
const makerWords = (name: string): string[] => {
  const all = wordsOf(name);
  const kept = withoutLinks(all);
  return kept.length > 0 ? kept : all;
};

const isHouseWord = (word: string) => ESTATE_WORDS.has(word) || HOUSE_WORDS.has(word);
const telling = (words: readonly string[]) => words.filter((w) => !isHouseWord(w));

/** Whether two names are one producer's. */
export function sameMaker(a: string, b: string): boolean {
  const [x, y] = [makerWords(a), makerWords(b)];
  if (x.length === 0 || y.length === 0) return false;
  const [left, right] = [telling(x), telling(y)];
  if (left.length > 0 && right.length > 0) {
    if (!alike(left, right)) return false;
    // "Château de Pommard" and "Domaine de Pommard", "Marchesi di Barolo" and "Barolo": only a place is the same
    if (notAMaker(left.join(" ")) === null && notAMaker(right.join(" ")) === null) return true;
  }
  return alike(x, y);
}

/**
 * Whether one of two names is the other with words left out: "Conterno" and "Giacomo Conterno", "Jadot" and "Louis
 * Jadot". It may be the short form of one producer or another of that surname; the names alone do not tell.
 */
function shorterMaker(a: string, b: string): boolean {
  const within = (few: readonly string[], more: readonly string[]) =>
    few.length > 0 &&
    few.length < more.length &&
    wordsOnlyIn(few.map(folded), more.map(folded)).length === 0 &&
    notAMaker(few.join(" ")) === null;
  const [x, y] = [telling(makerWords(a)), telling(makerWords(b))];
  if (within(x, y) || within(y, x)) return true;
  // "Dei" and "Cantine Dei": beside a word for a house, a little word is what tells
  const [all, others] = [wordsOf(a), wordsOf(b)];
  const little = (words: readonly string[]) => withoutLinks(words).length === 0;
  return (little(all) && within(all, others)) || (little(others) && within(others, all));
}

const SAME_NAME: ReadonlySet<IdentityRelation> = new Set(["same", "variant", "uncertain"]);

/** Whether two names of one producer's wines are one name, by the rules of catalog-identity.ts: a reserve is another. */
function oneName(a: string, b: string, producer: string): boolean {
  const relation = (x: string, y: string) =>
    identityRelation({ producer, name: x }, { producer, name: y }).relation;
  const first = relation(a, b);
  if (SAME_NAME.has(first)) return true;
  const fold = (text: string) => text.split(" ").map(folded).join(" ");
  return first === "different_wine" && SAME_NAME.has(relation(fold(a), fold(b)));
}

/** A name without what says nothing of which wine it is: the origin's legal words, the year, the colour both have. */
function plainName(text: string, drop: (word: string) => boolean): string {
  const all = wordsOf(text);
  const kept = all.filter((w) => !ORIGIN_WORDS.has(w) && !drop(w));
  return (withoutLinks(kept).length > 0 ? kept : all).join(" ");
}

const without = (name: string, part: string) => ` ${name} `.replace(` ${part} `, " ").trim();

/** Whether what was read is called what this wine is called. Of the same producer: that is looked at first. */
function sameWineName(read: ReadWine, wine: SuggestedWine, producer: string): boolean {
  const drop = (word: string) =>
    word === String(read.year ?? "") ||
    // ("Brut" says more than that it sparkles: it is asked about, `askedBecause`)
    (Boolean(read.type) &&
      read.type === wine.type &&
      COLOUR_WORDS[word] === wine.type &&
      !STYLE_WORDS.has(word));
  const plain = (text: string) => plainName(text, drop);
  const said = read.name?.trim() ?? "";
  const place = read.appellation?.trim() || read.region?.trim() || "";
  // nothing but the producer's name: the label gives the wine none of its own
  const own = said !== "" && !oneName(plain(said), plain(producer), producer);
  const names = own ? [said] : [place, producer].filter(Boolean);
  const origin = read.appellation ? plain(read.appellation) : "";
  return names.some((name) =>
    [wine.name, ...(wine.aliases ?? [])].some((theirs) => {
      const [a, b] = [plain(name), plain(theirs)];
      if (a === "" || b === "") return false;
      if (oneName(a, b, producer)) return true;
      // "Cannubi" of the appellation Barolo, and "Barolo Cannubi"
      if (origin === "" || a === origin || b === origin) return false;
      const [x, y] = [without(a, origin), without(b, origin)];
      return (x !== a) !== (y !== b) && oneName(x, y, producer);
    }),
  );
}

type SuggestedWine = Pick<WineSummary, "producer" | "name"> & {
  type?: WineSummary["type"] | null | undefined;
  aliases?: readonly string[] | undefined;
};

/** The producer that was read, when it can be one: never an appellation, a region, a grape or a kind of wine. */
export const makerRead = (read: Pick<LabelFacts, "producer">): string | null => {
  const producer = read.producer?.trim() ?? "";
  return producer !== "" && notAMaker(producer) === null ? producer : null;
};

/** Words of quality and age that many wines of one place have: with nothing else they are no name of a wine's own. */
const QUALITY_WORDS: ReadonlySet<string> = new Set(
  (
    "reserve,reserva,riserva,gran,grand,grande,cru,crus,premier,1er,superiore,classico,classica,crianza,roble,joven," +
    "selection,selezione,seleccion,vieilles,vignes,old,vines,alte,reben,viejas,vinas,millesime,vintage,nv," +
    "kabinett,spatlese,auslese,beerenauslese,trockenbeerenauslese,eiswein,smaragd,federspiel,vendanges,tardives"
  ).split(","),
);

/** How sweet or dry it is. "Late harvest" is not among them: that is another wine. */
const STYLE_WORDS: ReadonlySet<string> = new Set(
  (
    "brut,extra,nature,zero,dosage,demi,demisec,sec,secco,seco,dry,trocken,halbtrocken,halb,feinherb,lieblich,suss,suess," +
    "doux,moelleux,amabile,dolce"
  ).split(","),
);

const plainWords = (text: string) =>
  normalizeText(text.slice(0, MAX_TEXT)).split(" ").filter(Boolean);
const MOST_WORDS = 16;

/**
 * Whether a name is the wine's own: something is left of it beside the appellation, the region, the grape, the producer
 * and words of colour and quality. "Francia" is, "Barolo", "Barbera d'Alba" and "Barolo Riserva" are not. A sparkling
 * wine is known by what others only add ("Brut", "Brut Premier"), so those words count there.
 */
function hasOwnName(
  name: string,
  read: ReadWine,
  wine: SuggestedWine,
  sparkling: boolean,
): boolean {
  let words = plainWords(name).slice(0, MOST_WORDS);
  // a known place or grape, also of more than one word: the longest first
  for (let length = words.length; length > 0; length--)
    for (let at = 0; at + length <= words.length; at++) {
      const what = notAMaker(words.slice(at, at + length).join(" "));
      if (what === null || (what === "type" && sparkling)) continue;
      words = [...words.slice(0, at), ...words.slice(at + length)];
      at--;
    }
  const said = new Set(
    [read.producer, wine.producer, read.appellation, read.region].flatMap((text) =>
      text ? [...plainWords(text), ...wordsOf(text)] : [],
    ),
  );
  return words.some(
    (w) =>
      !said.has(w) &&
      !LINKS.has(w) &&
      !ORIGIN_WORDS.has(w) &&
      !/^(\d+|[a-z])$/.test(w) &&
      (STYLE_WORDS.has(w)
        ? sparkling
        : !Object.hasOwn(COLOUR_WORDS, w) && (sparkling || !QUALITY_WORDS.has(w))),
  );
}

/** Why a wine is only asked about: the producer is written longer or shorter, or one name has a style word more. */
export type AskedBecause = "maker_written" | "style_word";

/** What there is to ask before this can be the wine: nothing for the same producer and name; null for another wine. */
export function askedBecause(read: ReadWine, wine: SuggestedWine): AskedBecause[] | null {
  const producer = makerRead(read);
  if (producer === null) return null;
  const same = sameMaker(producer, wine.producer);
  if (same && sameWineName(read, wine, producer)) return [];
  if (!same && !shorterMaker(producer, wine.producer)) return null;
  const said = read.name?.trim() ?? "";
  const sparkling = (read.type ?? wine.type) === "sparkling";
  // either form of the producer may stand in a wine's name
  const named = (of: ReadWine, theirs: SuggestedWine) =>
    sameWineName(of, theirs, producer) || sameWineName(of, theirs, wine.producer);
  const written: AskedBecause[] = same ? [] : ["maker_written"];
  if (!same && hasOwnName(said, read, wine, sparkling) && named(read, wine)) return written;

  const styled = (text: string) => plainWords(text).some((w) => STYLE_WORDS.has(w));
  const bare = (text: string) =>
    plainWords(text)
      .filter((w) => !STYLE_WORDS.has(w))
      .join(" ");
  const name = bare(said);
  const besides = [wine.name, ...(wine.aliases ?? [])].some(
    (theirs) =>
      styled(said) !== styled(theirs) &&
      hasOwnName(name, read, wine, sparkling) &&
      named({ ...read, name }, { ...wine, name: bare(theirs), aliases: [] }),
  );
  return besides ? [...written, "style_word"] : null;
}

/**
 * Whether this wine may be suggested for what was read. `same`: the same producer and the same name. `ask`: the wine's
 * own name fits, but the producer is written longer or shorter, or only one of the names has a style word. It is offered
 * as a question with that said, so that nobody gets a second of a wine they have; it is never the answer.
 */
export function mayBeThisWine(read: ReadWine, wine: SuggestedWine): "same" | "ask" | null {
  const because = askedBecause(read, wine);
  return because === null ? null : because.length === 0 ? "same" : "ask";
}
