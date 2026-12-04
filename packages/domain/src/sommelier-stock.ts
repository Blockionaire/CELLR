import { z } from "zod";
import { normalizeText, WINE_TYPES, type CellarItem, type WineType } from "./cellar";
import {
  cellarQuestionKind,
  itemsWithWholeWord,
  itemsWithWords,
  wineWordsIn,
  yearAndTypeIn,
} from "./cellar-facts";
import { STANDARD_BOTTLE_ML } from "./buying/offers";
import {
  BOTTLES_PER_PERSON,
  GATHERINGS,
  standardBottlesFree,
  type Gathering,
} from "./experiences/quantity";
import {
  glassesEachIn,
  guestsIn,
  GUESTS_MAX,
  GUESTS_MIN,
  numbersIn,
  peopleForIn,
  peopleStatedIn,
} from "./sommelier-quantities";
import { detectIntent, type ChatMessage } from "./sommelier";

/**
 * ONE WINE'S BOTTLES, IN A CONVERSATION ABOUT IT. "Hoeveel heb ik hiervan?", "heb ik genoeg voor zes personen?",
 * "how many of these do I have?": a follow-up that does not name the wine means the wine the conversation is about.
 * Which wine that is comes from the cards the sommelier showed (their vintage ids, kept by the server or sent back by
 * the screen as a hint), never from a model's reading of a name, and every id is checked against the household's own
 * cellar before it is used. The numbers (bottles, reserved, free to open, the sizes, what N people need, short or
 * enough) are counted here, and the answer is the app's own lines: no model is called. When it is not clear which
 * wine is meant, the person is asked, naming the candidates; no number is given for a wine that was not made clear.
 *
 * What it reads, and what it cannot (known limits, on purpose):
 *  - A follow-up is one that points back ("hiervan", "daarvan", "ervan", "deze wijn", "of it", "of these", "this
 *    one") in a question about the cellar, or that asks what is needed or enough ("hoeveel … nodig", "genoeg voor
 *    zes", "do I have enough"). "How many bottles do I have?" without pointing back stays a question about the whole
 *    cellar, as before.
 *  - A wine named in the question leads; the conversation then only picks its vintage. A name the cellar does not
 *    have, without pointing back, is not this path's (V1 says it is not there).
 *  - The need is the app's rule for the gathering (quantity.ts: half a bottle each at dinner, six glasses per 75 cl
 *    bottle), shown as an assumption, unless the person says how many glasses each.
 */

// ---- The question ----------------------------------------------------------------------------------------------

/** Words that point back at a wine already discussed (normalized text). */
const POINTS_BACK = new RegExp(
  [
    // Dutch
    "\\b(?:hiervan|daarvan|ervan|hier van|daar van)\\b",
    "\\b(?:hier|daar) (?:\\w+ ){0,2}van\\b",
    "\\ber (?:genoeg|voldoende|nog|wel|ook|al) van\\b",
    "\\b(?:deze|die|dit|dat|zelfde) (?:wijn|wijnen|fles|flessen|jaargang|ene|exemplaar|exemplaren)\\b",
    "\\bvan (?:deze|die|dit|dat|hem)\\b",
    // "Hoeveel heb ik er nog?" (not "heb ik er een witte bij?": that asks for other wines).
    "\\bhoeveel (?:\\w+ ){0,2}(?:heb|hebben|hebt|heeft) (?:ik|we|wij|je|jij|u) (?:er|ze|hem)\\b",
    // English
    "\\bof (?:it|this|that|these|those|them)\\b",
    "\\b(?:this|that|these|those|same) (?:one|ones|wine|wines|bottle|bottles|vintage)\\b",
    // "Do I have it?", not "what do I have that goes with it" (a relative clause).
    "\\b(?:have|got) (?:it|these|those|them)\\b",
    "\\bhow many (?:of )?(?:these|those|them)\\b",
  ].join("|"),
);
/** A meal being eaten, in Dutch words the pairing's own dish words do not have ("we eten lamsvlees"). */
const MEAL =
  /\b(?:lams\w*|lam|vlees|vis|kip|stoof\w*|gourmet\w*|fondue|wild|eend|biefstuk|zalm|kreeft|oesters|mosselen|asperges|kaas\w*|pasta|risotto|eten|eet)\b/;
/** The plain ways of pointing back at the wine itself: then a word that looks like a name is not a wine meant. */
const EXPLICIT =
  /\b(?:hiervan|daarvan|hier van|daar van|ervan)\b|\b(?:deze|die|dit|dat) (?:wijn|fles|flessen|jaargang)\b|\b(?:this|that) (?:one|wine|bottle|vintage)\b|\bof (?:it|this|that|these|those|them)\b/;
/** "Heb ik deze wijn nog?", "do I still have this one?": whether (and so how many) there still are. */
const HAVE_QUESTION =
  /\b(?:heb ik|hebben we|hebben wij|heb je|is er|zijn er|do i|do we|have i|have we)\b(?: \w+){0,3} (?:nog|still|left|got)\b|\b(?:heb ik|hebben we|do i (?:still )?have|do we (?:still )?have)\b.{0,20}\b(?:nog|still|left)\b/;
/** "Is dat genoeg?", "is that enough for 8?": the wine just discussed, and an amount. */
const THAT_ENOUGH =
  /\b(?:is|zijn|ben|blijft) (?:dat|het|die|deze|dit) (?:dan |nog |wel |echt )?(?:genoeg|voldoende)\b|\b(?:is|will|would) (?:that|it|this|these|those) (?:be )?(?:\w+ )?enough\b|\b(?:that|it) s (?:\w+ )?enough\b/;
const HOW_MANY = /\b(?:hoeveel|how many|how much|aantal)\b/;
/**
 * Questions whose HEAD is about serving or keeping ("hoeveel graden", "hoeveel jaar kan hij nog liggen", "hoe lang
 * decanteren", "enough time to decant"): V1 and its serving facts answer those, as before. Tied to the head, not to
 * any word in the sentence: "we eten om 19 uur" or "hij wordt 60 jaar" next to a count does not end the count.
 */
const SERVING_HEAD =
  /\bhoeveel (?:graden|graad|jaar|jaren|uur|uren|minuten|tijd)\b|\bhow (?:many|much) (?:degrees|years|hours|minutes|time)\b|\bhoe lang\b|\bhow long\b|\b(?:genoeg|enough|voldoende) (?:tijd|time)\b|\b(?:tijd|time) (?:genoeg|enough)\b|\btime to decant\b|\b(?:decanteren|decanteer|decant|decanting)\b(?: \w+){0,4} (?:genoeg|enough|voldoende)\b|\b(?:op )?welke temperatuur\b|\bwhat temperature\b/;
/** A price or other wines like it: not about this wine's bottles, unless the question asks what is needed. */
const PRICE_OR_LIKE =
  /\b(?:kost|kosten|kostte|prijs|prijzen|waard|cost|costs|price|prices|priced|worth|lijkt|lijken|lijkend|vergelijkbaar|soortgelijk|similar|like this|like that|alike)\b/;
const NEEDED = /\b(?:nodig|need|needed|require|required)\b/;
/**
 * A need worded without "nodig"/"need": a count for a number of people ("hoeveel flessen heb ik voor 6 personen?"),
 * or a count to open ("how many bottles should I open", "hoeveel flessen moet ik openen").
 */
/**
 * The head of such a count: "hoeveel"/"how many" with bottles or wine as what is counted, or nothing ("hoeveel moet
 * ik openen"), followed by the verb. Another noun ("hoeveel dagen", "how many glasses", "hoeveel gasten", "hoeveel
 * gangen") is not wine: not a need.
 */
const COUNTED_WINE = new Set(
  "flessen fles wijnflessen bottles bottle wijn wine wijnen wines magnums magnum halve van of de het the".split(
    " ",
  ),
);
const COUNT_VERB = new Set(
  "heb hebben hebt heeft moet moeten zal zullen kan kunnen should shall do does will would can ik i we wij er hiervan daarvan ervan zijn liggen".split(
    " ",
  ),
);
const OPENING = /\b(?:openen|opentrekken|ontkurken|open|uncork)\b/;
/**
 * "Hoeveel / how many", then what is counted, then the verb: what is counted must be bottles, wine, a kind of wine
 * or a word of a wine in the cellar ("hoeveel flessen Tignanello moet ik", "hoeveel rode heb ik"), or nothing
 * ("hoeveel moet ik openen"). Another noun ("hoeveel dagen", "how many glasses", "hoeveel gasten") is not wine.
 */
function countHeadOfWine(question: string, said: string, items: readonly CellarItem[]): boolean {
  const tokens = said.split(" ");
  const named = capitalised(question);
  for (let i = 0; i < tokens.length; i++) {
    let j: number;
    if (tokens[i] === "hoeveel") j = i + 1;
    else if (tokens[i] === "how" && (tokens[i + 1] === "many" || tokens[i + 1] === "much"))
      j = i + 2;
    else continue;
    let skipped = 0;
    while (
      j < tokens.length &&
      skipped < 4 &&
      !COUNT_VERB.has(tokens[j]!) &&
      (COUNTED_WINE.has(tokens[j]!) ||
        yearAndTypeIn(tokens[j]!).type !== null ||
        itemsWithWholeWord(items, tokens[j]!).length > 0 ||
        // A name, even of a wine the cellar does not have ("hoeveel flessen Opus One"): said to be missing.
        (named.has(tokens[j]!) && !NOT_WINE.has(tokens[j]!)))
    ) {
      j++;
      skipped++;
    }
    if (j >= tokens.length || COUNT_VERB.has(tokens[j]!)) return true;
  }
  return false;
}
/** Words that may follow "hoeveel"/"genoeg"/"enough" when what is counted is wine (or left out). */
const WINE_OR_NOTHING = new Set(
  (
    "flessen fles wijnflessen bottles bottle wijn wine wijnen wines magnums magnum halve " +
    "heb hebben hebt heeft moet moeten zal zullen kan kunnen should shall do does did will would can ik i we wij " +
    "je jij u er hiervan daarvan ervan of van voor for om to is are zijn ben liggen ligt staan left over nog still " +
    "in te too dan than dat it this deze die there in totaal"
  ).split(" "),
);

/**
 * What a count or need is about is wine: every "hoeveel / how many / how much / genoeg / voldoende / enough" is
 * followed by bottles or wine, by a name (capitalised: "genoeg Musar"), or by no object at all ("hoeveel heb ik
 * hiervan nodig", "is de Tignanello genoeg voor 6"). "Hoeveel hapjes / karaffen / glazen heb ik nodig" counts
 * something else: V1's question, as before.
 */
function countsWine(question: string, said: string, items: readonly CellarItem[] = []): boolean {
  const raw = question
    .slice(0, 800)
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);
  const named = (token: string) =>
    raw.some((w, i) => i > 0 && /^\p{Lu}/u.test(w) && normalizeText(w) === token);
  for (const m of said.matchAll(
    /\b(?:hoeveel|how many|how much|genoeg|voldoende|enough|sufficient)(?: (\w+))?/g,
  )) {
    const next = m[1];
    // Snacks, glasses, chairs: never wine, however they are written ("Hoeveel Hapjes …").
    if (next !== undefined && NOT_WINE.has(next)) return false;
    if (
      next === undefined ||
      WINE_OR_NOTHING.has(next) ||
      /^\d+$/.test(next) ||
      named(next) ||
      // A kind of wine ("rode", "rood", "white"), or a word of a wine in the household's cellar ("tignanello").
      yearAndTypeIn(next).type !== null ||
      itemsWithWholeWord(items, next).length > 0
    )
      continue;
    // A number of people right after it ("genoeg voor zes" is read above; "enough six" is not English).
    if (numbersIn(next).length > 0) continue;
    return false;
  }
  return true;
}

/** The words a question writes with a capital, not at its start (names), normalised. */
function capitalised(question: string): Set<string> {
  const raw = question
    .slice(0, 800)
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);
  return new Set(raw.flatMap((w, i) => (i > 0 && /^\p{Lu}/u.test(w) ? [normalizeText(w)] : [])));
}

/** Things people count for a dinner that are not wine. */
const NOT_WINE = new Set(
  (
    "hapjes hapje glazen glas karaffen karaf stoelen stoel borden bord bestek servetten tafels gangen gerechten " +
    "snacks snack glasses glass carafes carafe decanters chairs chair plates plate cutlery napkins tables courses " +
    "dishes ijsblokjes ijs ice flessenopeners kurkentrekkers"
  ).split(" "),
);

/** A count with no object at all: "hoeveel heb ik nog?", "how many do I have left?". */
const BARE_COUNT =
  /^(?:en |and |ok |oke )?(?:hoeveel (?:heb|hebben|hebt) (?:ik|we|wij|je) (?:er )?(?:nog|over|nog over)|hoeveel (?:zijn|liggen) er nog|how many (?:do|have) (?:i|we) (?:still )?(?:have |got )?(?:left|still|got left)|how many are (?:still )?left|how many do i still have)$/;
/** "Enough" as an amount: "genoeg voor zes", "enough of it", "have enough", "genoeg flessen". */
const ENOUGH_AMOUNT =
  /\b(?:genoeg|voldoende|enough|sufficient)\b(?: \w+){0,2}? ?\b(?:of|for|voor|van|bottles?|flessen|fles|wine|wijn|glasses|glazen|to serve|to pour|om te schenken)\b|\b(?:have|heb|hebben|hebt|got|liggen|ligt)\b(?: \w+){0,4} (?:genoeg|voldoende|enough)\b/;
/** "Old enough", "koud genoeg": an adjective, not an amount. */
const ENOUGH_ADJECTIVE =
  /\b(?:oud|koud|warm|rijp|lang|klaar|goed|old|cold|warm|ripe|long|ready|good|mature|chilled|aged)(?: genoeg| enough)\b/;

export interface StockQuestion {
  /** The question points back at a wine already discussed. */
  pointsBack: boolean;
  /** It asks what is needed, or whether there is enough. */
  need: boolean;
  /** It asks for a number ("hoeveel", "how many") or what is needed. */
  counts: boolean;
  /**
   * "Hoeveel heb ik nog?", "how many do I have left?": a count with no object at all. After a discussed wine it may
   * mean that wine or the whole cellar, so the person is asked which; with nothing discussed it is V1's.
   */
  bare?: boolean;
}

/**
 * Whether a question is one for this path: it points back at a discussed wine and asks for a number of it, or it
 * asks what is needed / whether there is enough ("is dat genoeg?" included). Not a question of where (V1's own), of a
 * price, or for other wines like it. Null otherwise (the question is answered as before).
 */
export function readStockQuestion(
  question: string,
  /** The household's cellar: a word of one of its wines ("genoeg tignanello") is wine being counted. */
  items: readonly CellarItem[] = [],
): StockQuestion | null {
  const said = normalizeText(question.slice(0, 800));
  // A head about serving or keeping is V1's, whatever else the question says.
  if (SERVING_HEAD.test(said)) return null;
  const adjective = ENOUGH_ADJECTIVE.test(said);
  const thatEnough = THAT_ENOUGH.test(said) && !adjective;
  const pointsBack = POINTS_BACK.test(said) || thatEnough;
  const need =
    countsWine(question, said, items) &&
    ((countHeadOfWine(question, said, items) &&
      (NEEDED.test(said) ||
        OPENING.test(said) ||
        guestsIn([{ role: "user", text: question }]) !== null ||
        peopleForIn(question) !== null)) ||
      thatEnough ||
      (ENOUGH_AMOUNT.test(said) && !adjective));
  const counts = need || HOW_MANY.test(said) || (EXPLICIT.test(said) && HAVE_QUESTION.test(said));
  // Asked what is needed: this path's, whatever else is said ("… of moet ik nog wat kopen voor 20 euro?").
  if (need) return { pointsBack, need, counts };
  // Without a need: a price or "something like it" is not about its bottles, and "waar ligt deze wijn?" stays V1's
  // question of where, unless it also asks how many ("hoeveel heb ik hiervan en waar liggen ze?": the count).
  if (PRICE_OR_LIKE.test(said)) return null;
  if (BARE_COUNT.test(said)) return { pointsBack: false, need: false, counts: true, bare: true };
  if (cellarQuestionKind(question) === "location" && !(pointsBack && HOW_MANY.test(said)))
    return null;
  // Pointing back alone is not enough: it must ask for a number ("Heb ik er ook een witte bij?" does not).
  if (pointsBack && counts) return { pointsBack, need, counts };
  return null;
}

/** Words of a stock question that are never a wine's name (on top of cellar-facts' own question words). */
const STOCK_WORDS = new Set(
  normalizeText(
    // Dutch
    "nodig genoeg voldoende personen persoon mensen gasten gast eters man hiervan daarvan ervan hier daar deze " +
      "dit die dat ene zelfde liggen ligt staan staat al nog ook wel er zo ongeveer glazen glas glaasjes per " +
      "elk ieder iedereen tafel diner etentje feest borrel receptie avond vanavond morgen zaterdag zondag vrijdag " +
      "openen open schenken heeft hebben hebt moet moeten kan kunnen zou welke wijnflessen totaal nodig " +
      "zessen achten vieren tienen en of als dan want maar met zijn onze ons hem haar ze zij is ben blijft " +
      "kerst kerstmis kerstdiner pasen oudjaar oudejaarsavond nieuwjaar verjaardag jubileum bruiloft feestje " +
      "vrienden familie collega collegas schoonouders ouders rest echt dan heel helemaal zowat " +
      // English
      "need needed needs require required enough sufficient people persons person guests guest each per " +
      "glass glasses for and with them those these this that one ones same already left still serve pour " +
      "dinner party evening tonight tomorrow saturday sunday friday open should would could can will " +
      "bottle bottles enough are there got have has it its how many much need christmas easter birthday " +
      "anniversary wedding friends family party will would be really then",
  ).split(" "),
);

/** The question without its numbers ("voor zes personen"): a number of people is never a wine's name. */
function withoutNumbers(question: string): string {
  const said = normalizeText(question.slice(0, 800));
  let out = "";
  let from = 0;
  for (const n of numbersIn(said)) {
    out += `${said.slice(from, n.at)} `;
    from = n.end;
  }
  return out + said.slice(from);
}

/**
 * Whether the question names a wine the cellar does not have: an unknown word where a wine is the object of the
 * question ("van de Sassicaia", "of the Opus", "hoeveel flessen Opus", "genoeg Sassicaia"), and no plain pointing
 * back at the wine discussed ("hiervan", "deze wijn", "this one"). A dish, a person or an occasion ("bij de
 * lamsbout", "met Jan en Els", "voor het kerstdiner") is never a wine meant.
 */
function namesAbsentWine(question: string, unknown: readonly string[]): boolean {
  const said = normalizeText(question.slice(0, 800));
  if (EXPLICIT.test(said)) return false;
  const objects = [
    /\b(?:van|of) (?:de|het|the|die|that) (\w+)/g,
    /\b(?:hoeveel|how many|genoeg|enough|voldoende) (?:flessen |fles |bottles of |bottles |of )?(\w+)/g,
  ];
  return objects.some((pattern) =>
    [...said.matchAll(pattern)].some((m) => unknown.includes(m[1]!)),
  );
}

/** The reply "the whole cellar" ("mijn hele kelder", "alles", "everything", "all of them") to the question back. */
export function meansWholeCellar(reply: string): boolean {
  return /\b(?:hele|gehele|volledige) (?:kelder|collectie|voorraad)\b|\b(?:whole|entire) (?:cellar|collection)\b|^(?:alles|allemaal|everything|all of them|all|in totaal|in total|totaal|total)$|\b(?:alles|everything) (?:bij elkaar|samen|together|in total|in totaal)\b/.test(
    normalizeText(reply.slice(0, 200)),
  );
}

/** A reply to "that wine, or the whole cellar?" that does not choose ("ja", "beide", "both"): asked again. */
export function doesNotChoose(reply: string): boolean {
  return /^(?:ja|jawel|jep|yes|yep|yeah|ok|oke|okay|klopt|beide|allebei|both|both of them|allebei graag|beide graag)$/.test(
    normalizeText(reply.slice(0, 100)),
  );
}

// ---- Which wine ------------------------------------------------------------------------------------------------

/** Where the wines discussed come from: the server's kept conversation (trusted) and the screen's hint. */
export interface StockContext {
  /** The cards of the conversation's latest answer that had any, as the server kept them; null when unknown. */
  kept: readonly string[] | null;
  /** The same, as the screen sent them back: a hint, used only when the server has none. */
  hint: readonly string[] | null;
}

export type StockTarget =
  | { kind: "wine"; item: CellarItem; from: "named" | "conversation" }
  /**
   * Not clear which wine: ask, naming these (none: nothing was discussed). `missing`: the question named a wine the
   * cellar does not have, so that is said first.
   */
  | {
      kind: "which";
      candidates: CellarItem[];
      missing?: boolean;
      notOfKind?: WineType;
      /** "Hoeveel heb ik nog?": the discussed wine, or the whole cellar? */
      orWholeCellar?: boolean;
    }
  /**
   * Asks what is needed for a meal, with no wine discussed or named ("8 guests, roast lamb: do I have enough?"): V1's
   * advice (its wines, the guests counted by the `quantities` part), never the cellar's totals.
   */
  | { kind: "advice" }
  /** Not this path's after all: V1 answers it as before ("hoeveel heb ik nog?" with nothing discussed). */
  | { kind: "v1" };

/** At most this many wines are named in the question asked back. */
export const STOCK_CANDIDATES_MAX = 4;

/**
 * The wine a stock question is about: named in it, else the conversation's latest cards (the kept ones first, else
 * the screen's hint), every id checked against `items` (the household's own cellar, read under row-level security):
 * an id that is not one of its wines is ignored. A year or a kind of wine in the question, and the person's previous
 * question, narrow the choice. A question this path accepted is never answered with the cellar's totals: a wine
 * it cannot make clear is asked about (a wine the cellar does not have is said to be missing).
 */
export function resolveStockWine(
  question: string,
  read: StockQuestion,
  previousQuestion: string | null,
  items: readonly CellarItem[],
  context: StockContext,
): StockTarget {
  const byId = new Map(items.map((i) => [i.vintageId, i]));
  const valid = (ids: readonly string[] | null) =>
    [...new Set(ids ?? [])].flatMap((id) => byId.get(id) ?? []);
  const kept = valid(context.kept);
  const shown = kept.length > 0 ? kept : valid(context.hint);
  const { words, unknown } = wineWordsIn(items, withoutNumbers(question), [], STOCK_WORDS);
  const { year, type } = yearAndTypeIn(question);
  const which = (
    pool: readonly CellarItem[],
    missing = false,
    notOfKind: WineType | null = null,
  ): StockTarget => ({
    kind: "which",
    candidates: pool.slice(0, STOCK_CANDIDATES_MAX),
    ...(missing ? { missing: true } : {}),
    ...(notOfKind ? { notOfKind } : {}),
  });

  // "Hoeveel heb ik nog?" after a discussed wine: that wine, or the whole cellar? Asked, never guessed (a count of
  // the wine where the cellar was meant would be as wrong as the cellar's totals where the wine was). Nothing
  // discussed: the whole cellar, V1's question.
  if (read.bare)
    return shown.length === 0
      ? { kind: "v1" }
      : {
          kind: "which",
          candidates: shown.slice(0, STOCK_CANDIDATES_MAX),
          orWholeCellar: true,
        };
  // "Heb ik genoeg rode wijn voor 6?": a kind, not one wine (and not pointing back at the discussed one). One question
  // back, naming the wines of that kind; never a count of another wine, never the cellar's totals.
  if (words.length === 0 && type !== null && !read.pointsBack)
    return which(items.filter((i) => i.type === type));
  let pool: CellarItem[];
  let from: "named" | "conversation";
  if (words.length > 0) {
    const named = itemsWithWords(items, words);
    // Words of two different wines ("Musar Tignanello"): which one?
    if (named.length === 0) return which(shown);
    const discussed = named.filter((i) => shown.includes(i));
    pool = discussed.length > 0 ? discussed : named;
    from = "named";
  } else {
    // A wine the cellar does not have ("… van de Sassicaia?", "hoeveel flessen Opus One"): said to be missing, never
    // another wine counted in its place. Other unknown words are the meal, the people, the occasion.
    if (unknown.length > 0 && namesAbsentWine(question, unknown)) return which([], true);
    // Nothing discussed. A meal to pour for ("8 guests, roast lamb: enough?") is V1's advice; otherwise the person
    // is asked which wine (the need, if any, is still given). Never the whole cellar's count.
    if (shown.length === 0)
      return !read.pointsBack &&
        (detectIntent(question).dish !== null || MEAL.test(normalizeText(question)))
        ? { kind: "advice" }
        : which([]);
    pool = shown;
    from = "conversation";
    // "And the 2016?" about a wine shown in 2018: its other vintages in the cellar.
    if (year !== null && !pool.some((i) => i.year === year))
      pool = items.filter((i) => pool.some((p) => p.wineId === i.wineId));
  }
  if (year !== null) {
    const thatYear = pool.filter((i) => i.year === year);
    // A vintage the cellar does not have of it: ask, never count another vintage as that one.
    if (thatYear.length === 0) return which(pool);
    pool = thatYear;
  }
  if (type !== null) {
    const ofType = pool.filter((i) => i.type === type);
    // "How many whites of these?" about a red: not the discussed wine; asked which (never the cellar's totals).
    if (ofType.length === 0 && from === "conversation") return which(pool, false, type);
    if (ofType.length > 0) pool = ofType;
  }
  // Several discussed: the one the person's previous question named, if it named exactly some of them.
  if (pool.length > 1 && previousQuestion) {
    const before = wineWordsIn(pool, previousQuestion, [], STOCK_WORDS).words;
    const earlier = before.length > 0 ? itemsWithWords(pool, before) : [];
    const { year: yearBefore } = yearAndTypeIn(previousQuestion);
    const narrowed =
      yearBefore !== null && earlier.length > 1
        ? earlier.filter((i) => i.year === yearBefore)
        : earlier;
    if (narrowed.length > 0 && narrowed.length < pool.length) pool = narrowed;
  }
  if (pool.length === 1) return { kind: "wine", item: pool[0]!, from };
  return which(pool);
}

// ---- The numbers -----------------------------------------------------------------------------------------------

/** Glasses per standard 75 cl bottle at table (12.5 cl each; quantity.ts). */
export const GLASSES_PER_BOTTLE = 6;

export interface WineStock {
  vintageId: string;
  /** Bottles of this wine and vintage in the household's cellar, of every size. */
  bottles: number;
  /** Of them kept for an occasion. */
  reserved: number;
  /** Bottles free to open: all of them less the reserved ones. */
  free: number;
  /** How many of each size (ml), largest first; every bottle is 75 cl when the cellar records no sizes. */
  formats: Array<{ ml: number; count: number }>;
  /** All of it in standard 75 cl bottles (a magnum is two, a half bottle half), rounded down. */
  standard: number;
  /** Free to open in standard 75 cl bottles, reserved bottles taken from the largest, rounded down (quantity.ts). */
  standardFree: number;
  /**
   * The same two without rounding down (two decimals): three half bottles are 1.5, not 1. What is shown, and what the
   * need is compared with. Absent on advice kept before it was added.
   */
  standardExact?: number | undefined;
  standardFreeExact?: number | undefined;
  /** The sizes of the reserved bottles, when the cellar records them and the sizes differ: what is free is exact. */
  reservedFormats?: Array<{ ml: number; count: number }> | undefined;
  /**
   * When the cellar does not record which sizes are reserved: the most that may be free (reserved bottles taken
   * from the smallest). `standardFreeExact` is then the least (taken from the largest), and the advice counts with
   * it, saying so.
   */
  standardFreeMax?: number | undefined;
}

export interface PourNeed {
  guests: number;
  gathering: Gathering;
  /** Glasses each: the person's own number, or the app's rule for the gathering (as shown). */
  glassesEach: number;
  basis: "stated" | "rule";
  glassesPerBottle: number;
  /** Standard 75 cl bottles needed, rounded up: guests × glasses each ÷ glasses per bottle. */
  bottles: number;
}

export interface StockAdvice {
  v: 1;
  /** The wine it is about; null when it is not clear which (then `candidates` are asked about). */
  wine: WineStock | null;
  /** The wines the person is asked to choose between (cards of the answer); empty when the wine is clear. */
  candidates: string[];
  /** What the people named need; null when no number of people was said (or one out of range). */
  need: PourNeed | null;
  /** Need against what is free to open of the wine, in 75 cl bottles (short and spare may be halves). */
  enough: { verdict: "short" | "exact" | "more"; short: number; spare: number } | null;
  /**
   * The question asked for a kind of wine ("hoeveel witte hiervan?") the discussed wine (`candidates`) is not: said
   * so before asking which wine.
   */
  notOfKind?: WineType | undefined;
  /** A count with no object after a discussed wine: asked whether that wine or the whole cellar is meant. */
  orWholeCellar?: boolean | undefined;
  /** The question named a wine the cellar does not have: said so before asking which wine. */
  missing?: boolean | undefined;
  /** A number of people the person said that the app does not count for (outside 1–500): said so, no need given. */
  peopleOutOfRange?: number | undefined;
}

const two = (n: number) => Math.round(n * 100) / 100;

/** 75 cl bottles' worth, reserved bottles taken from the largest, not rounded down. */
function standardExact(formats: WineStock["formats"], reserved: number): number {
  let toSkip = reserved;
  let ml = 0;
  for (const f of formats) {
    const skipped = Math.min(f.count, toSkip);
    toSkip -= skipped;
    ml += (f.count - skipped) * f.ml;
  }
  return two(ml / STANDARD_BOTTLE_ML);
}

export function wineStock(item: CellarItem): WineStock {
  const whole = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
  const bottles = whole(item.count);
  const reserved = Math.min(bottles, whole(item.reserved?.count ?? 0));
  const sizes = new Map<number, number>();
  for (const f of item.formats && item.formats.length > 0
    ? item.formats
    : [{ ml: STANDARD_BOTTLE_ML, count: bottles }]) {
    const ml = Number.isFinite(f.ml) && f.ml > 0 ? Math.round(f.ml) : STANDARD_BOTTLE_ML;
    if (whole(f.count) > 0) sizes.set(ml, (sizes.get(ml) ?? 0) + whole(f.count));
  }
  const formats = [...sizes.entries()]
    .map(([ml, count]) => ({ ml, count }))
    .sort((a, b) => b.ml - a.ml);
  const all = standardExact(formats, 0);
  const base = {
    vintageId: item.vintageId,
    bottles,
    reserved,
    free: bottles - reserved,
    formats,
    standard: standardBottlesFree(bottles, 0, item.formats),
    standardExact: all,
  };
  // Which sizes are reserved, when the cellar records it (each reservation is of one bottle, and each bottle has its
  // size): exactly what is free. Checked against the sizes there are; anything that does not add up is not used.
  const kept = (item.reserved?.formats ?? []).map((f) => ({
    ml: Math.round(f.ml),
    count: whole(f.count),
  }));
  const keptKnown =
    reserved > 0 &&
    kept.reduce((s, f) => s + f.count, 0) === reserved &&
    kept.every((f) => (sizes.get(f.ml) ?? 0) >= f.count);
  if (reserved === 0 || formats.length === 1 || keptKnown) {
    const keptMl = keptKnown
      ? kept.reduce((s, f) => s + f.ml * f.count, 0)
      : reserved * (formats[0]?.ml ?? STANDARD_BOTTLE_ML);
    const freeExact = two(all - keptMl / STANDARD_BOTTLE_ML);
    return {
      ...base,
      standardFree: Math.floor(freeExact + 1e-9),
      standardFreeExact: freeExact,
      ...(keptKnown && formats.length > 1
        ? { reservedFormats: kept.filter((f) => f.count > 0) }
        : {}),
    };
  }
  // Not recorded which sizes are reserved: from the largest (the least that may be free, what is counted with) to the
  // smallest (the most). Said as such, never as one exact number.
  const least = standardExact(formats, reserved);
  const most = standardExact([...formats].reverse(), reserved);
  return {
    ...base,
    standardFree: Math.floor(least + 1e-9),
    standardFreeExact: least,
    ...(most !== least ? { standardFreeMax: most } : {}),
  };
}

/** Rounding up that a float's last digit cannot tip over. */
const up = (n: number) => Math.ceil(n - 1e-9);

/** A number of people the latest message states but the app does not count for (outside 1–500); null otherwise. */
export function peopleOutOfRange(messages: readonly ChatMessage[]): number | null {
  const last = messages.filter((m) => m.role === "user").at(-1);
  const stated = last ? peopleStatedIn(last.text) : null;
  return stated !== null && (stated < GUESTS_MIN || stated > GUESTS_MAX) ? stated : null;
}

/**
 * What the people the person named need of one wine: the person's latest statement of how many (in this question
 * first, "for six" included, then earlier ones) and, when they said it, how many glasses each. Without glasses the
 * app's rule for the gathering holds (quantity.ts: half a bottle each at dinner, six glasses a bottle), rounded to
 * the half glass it is shown as, and the bottles follow from the glasses shown. Null when no number of people was
 * said, or the latest message said one out of range (an older number does not take its place): never one bottle
 * per person, never a guess.
 */
export function pourNeed(messages: readonly ChatMessage[]): PourNeed | null {
  const own = messages.filter((m) => m.role === "user");
  const last = own.at(-1);
  if (!last || peopleOutOfRange(messages) !== null) return null;
  const here = guestsIn([last]);
  const forN = here ? null : peopleForIn(last.text);
  const before = guestsIn(own);
  const guests = here?.guests ?? forN ?? before?.guests ?? null;
  if (guests === null || guests < GUESTS_MIN || guests > GUESTS_MAX) return null;
  const gathering: Gathering = here?.gathering ?? before?.gathering ?? "dinner";
  let stated: number | null = null;
  for (let i = own.length - 1; i >= 0 && stated === null; i--) stated = glassesEachIn(own[i]!.text);
  return pourNeedFor({ guests, glassesEach: stated, gathering });
}

/**
 * The same need from numbers instead of words (the interactive planner's sliders): `glassesEach` null is the app's
 * rule for the gathering (basis "rule"), rounded to the half glass it is shown as; a number is the person's own
 * (basis "stated"). The bottles follow from the glasses shown, rounded up, never fewer than one. The one place this
 * is worked out: `pourNeed` reads the words and calls this.
 *
 * Always a need, whatever it is handed: `guests` is held to 1–500 and to a whole number, `glassesEach` to ½–12 (the
 * range the words are read in, so the text path is unchanged); a `guests` that is no number counts as one person,
 * and a `glassesEach` that is no number as not stated (the rule).
 */
export function pourNeedFor(input: {
  guests: number;
  glassesEach: number | null;
  gathering: Gathering;
}): PourNeed {
  const guests = Number.isFinite(input.guests)
    ? Math.min(GUESTS_MAX, Math.max(GUESTS_MIN, Math.round(input.guests)))
    : GUESTS_MIN;
  const stated =
    input.glassesEach !== null && Number.isFinite(input.glassesEach)
      ? Math.min(GLASSES_EACH_MAX, Math.max(GLASSES_EACH_MIN, input.glassesEach))
      : null;
  const glassesEach =
    stated ?? Math.round(BOTTLES_PER_PERSON[input.gathering] * GLASSES_PER_BOTTLE * 2) / 2;
  return {
    guests,
    gathering: input.gathering,
    glassesEach,
    basis: stated !== null ? "stated" : "rule",
    glassesPerBottle: GLASSES_PER_BOTTLE,
    bottles: Math.max(1, up((guests * glassesEach) / GLASSES_PER_BOTTLE)),
  };
}
/** Glasses per person a need is counted with: the range the words are read in (`glassesEachIn`). */
export const GLASSES_EACH_MIN = 0.5;
export const GLASSES_EACH_MAX = 12;

/**
 * Need against what is free to open of one wine, in 75 cl bottles (short and spare may be halves). With a reserved
 * bottle of unknown size it counts with the least that may be free (`standardFreeExact`), as the stock says.
 */
export function stockVerdict(wine: WineStock, need: PourNeed): NonNullable<StockAdvice["enough"]> {
  const free = wine.standardFreeExact ?? wine.standardFree;
  return {
    verdict:
      free < need.bottles - 1e-9
        ? ("short" as const)
        : Math.abs(free - need.bottles) < 1e-9
          ? ("exact" as const)
          : ("more" as const),
    short: two(Math.max(0, need.bottles - free)),
    spare: two(Math.max(0, free - need.bottles)),
  };
}

/**
 * Short by the cautious count, but perhaps not short at all: which size is reserved is not recorded, and with the
 * most that may be free (`standardFreeMax`) the need would be met. The screen then says "possibly short", never a
 * plain "short" it cannot know. False whenever what is free is exact.
 */
export function mayStillSuffice(wine: WineStock, need: PourNeed): boolean {
  return (
    stockVerdict(wine, need).verdict === "short" &&
    wine.standardFreeMax !== undefined &&
    wine.standardFreeMax >= need.bottles - 1e-9
  );
}

/** What a need against a wine's free bottles comes to, as the screen words it. */
export type StockOutcome = "short" | "possiblyShort" | "exact" | "more";

/**
 * THE ONE CHOICE of how a need against a wine's stock is worded, for every place that says it (the stock answer's
 * lines and the interactive planner): short, possibly short (short by the cautious count, but the size of a reserved
 * bottle is not recorded and with the most that may be free it would do), exactly enough, or more than enough; with
 * the cautious numbers (`short`, `spare`, in 75 cl bottles) that `stockVerdict` counts.
 */
export function stockOutcome(
  wine: WineStock,
  need: PourNeed,
): { outcome: StockOutcome; short: number; spare: number } {
  const { verdict, short, spare } = stockVerdict(wine, need);
  return {
    outcome: verdict === "short" && mayStillSuffice(wine, need) ? "possiblyShort" : verdict,
    short,
    spare,
  };
}

/** The whole advice: the wine's stock, what is needed, and whether it is enough. */
export function stockAdvice(
  target: Exclude<StockTarget, { kind: "advice" } | { kind: "v1" }>,
  need: PourNeed | null,
  outOfRange: number | null = null,
): StockAdvice {
  const extra = outOfRange !== null ? { peopleOutOfRange: outOfRange } : {};
  if (target.kind === "which")
    return {
      v: 1,
      wine: null,
      candidates: target.candidates.map((c) => c.vintageId),
      need,
      enough: null,
      ...(target.missing ? { missing: true } : {}),
      ...(target.notOfKind ? { notOfKind: target.notOfKind } : {}),
      ...(target.orWholeCellar ? { orWholeCellar: true } : {}),
      ...extra,
    };
  const wine = wineStock(target.item);
  const enough = need ? stockVerdict(wine, need) : null;
  return { v: 1, wine, candidates: [], need, enough, ...extra };
}

const count = z.number().int().min(0).max(100_000);
const amount = z.number().min(0).max(100_000);
/** One wine's counted bottles as kept with an answer (a stock answer's `wine`, an interactive answer's `stock`). */
export const WineStockSchema: z.ZodType<WineStock> = z.object({
  vintageId: z.string().min(1).max(64),
  bottles: count,
  reserved: count,
  free: count,
  formats: z.array(z.object({ ml: z.number().int().min(1).max(30_000), count })).max(12),
  standard: count,
  standardFree: count,
  standardExact: amount.optional(),
  standardFreeExact: amount.optional(),
  reservedFormats: z
    .array(z.object({ ml: z.number().int().min(1).max(30_000), count }))
    .max(12)
    .optional(),
  standardFreeMax: amount.optional(),
});
export const StockAdviceSchema: z.ZodType<StockAdvice> = z.object({
  v: z.literal(1),
  wine: WineStockSchema.nullable(),
  candidates: z.array(z.string().min(1).max(64)).max(STOCK_CANDIDATES_MAX),
  need: z
    .object({
      guests: z.number().int().min(GUESTS_MIN).max(GUESTS_MAX),
      gathering: z.enum(GATHERINGS),
      glassesEach: z.number().min(0).max(12),
      basis: z.enum(["stated", "rule"]),
      glassesPerBottle: z.number().int().min(1).max(12),
      bottles: z.number().int().min(0).max(2_000),
    })
    .nullable(),
  enough: z
    .object({
      verdict: z.enum(["short", "exact", "more"]),
      short: amount,
      spare: amount,
    })
    .nullable(),
  missing: z.boolean().optional(),
  notOfKind: z.enum(WINE_TYPES).optional(),
  orWholeCellar: z.boolean().optional(),
  peopleOutOfRange: z.number().int().min(0).max(100_000).optional(),
});
