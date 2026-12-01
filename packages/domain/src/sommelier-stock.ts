import { z } from "zod";
import { normalizeText, type CellarItem } from "./cellar";
import { isCellarQuestion, itemsWithWords, wineWordsIn, yearAndTypeIn } from "./cellar-facts";
import { STANDARD_BOTTLE_ML } from "./buying/offers";
import {
  BOTTLES_PER_PERSON,
  bottlesFor,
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
} from "./sommelier-quantities";
import type { ChatMessage } from "./sommelier";

/**
 * ONE WINE'S BOTTLES, IN A CONVERSATION ABOUT IT. "Hoeveel heb ik hiervan?", "heb ik genoeg voor zes personen?",
 * "how many of these do I have?": a follow-up that does not name the wine means the wine the conversation is about.
 * Which wine that is comes from the cards the sommelier showed (their vintage ids, kept by the server or sent back by
 * the screen as a hint), never from a model's reading of a name, and every id is checked against the household's own
 * cellar before it is used. The numbers (bottles, reserved, free to open, the sizes, what N people need, short or
 * enough) are counted here; the model only words them. When it is not clear which wine is meant, the person is asked,
 * naming the candidates; no number is given for a wine that was not made clear.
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
    "\\b(?:heb|hebben|hebt|heeft) (?:ik|we|wij|je|jij|u) (?:er|die|deze|ze|hem|dat|dit)\\b",
    // English
    "\\bof (?:it|this|that|these|those|them)\\b",
    "\\b(?:this|that|these|those|same) (?:one|ones|wine|wines|bottle|bottles|vintage)\\b",
    // "Do I have it?", not "what do I have that goes with it" (a relative clause).
    "\\b(?:have|got) (?:it|these|those|them)\\b",
    "\\bhow many (?:of )?(?:these|those|them)\\b",
  ].join("|"),
);
const HOW_MANY = /\b(?:hoeveel|how many|how much|aantal)\b/;
const NEEDED = /\b(?:nodig|need|needed|require|required)\b/;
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
}

/**
 * Whether a question is one for this path: it points back at a discussed wine and asks about the cellar, or it asks
 * what is needed / whether there is enough. Null otherwise (the question is answered as before).
 */
export function readStockQuestion(question: string): StockQuestion | null {
  const said = normalizeText(question.slice(0, 800));
  const pointsBack = POINTS_BACK.test(said);
  const need =
    (HOW_MANY.test(said) && NEEDED.test(said)) ||
    (ENOUGH_AMOUNT.test(said) && !ENOUGH_ADJECTIVE.test(said));
  const counts = need || HOW_MANY.test(said);
  if (need || (pointsBack && isCellarQuestion(question))) return { pointsBack, need, counts };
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
      "zessen achten vieren tienen en of als dan want maar met zijn onze ons hem haar ze zij " +
      // English
      "need needed needs require required enough sufficient people persons person guests guest each per " +
      "glass glasses for and with them those these this that one ones same already left still serve pour " +
      "dinner party evening tonight tomorrow saturday sunday friday open should would could can will " +
      "bottle bottles enough are there got have has it its how many much need",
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
  /** Not clear which wine: ask, naming these (none: nothing was discussed). */
  | { kind: "which"; candidates: CellarItem[] };

/** At most this many wines are named in the question asked back. */
export const STOCK_CANDIDATES_MAX = 4;

/**
 * The wine a stock question is about: named in it, else the conversation's latest cards (the kept ones first, else
 * the screen's hint), every id checked against `items` (the household's own cellar, read under row-level security):
 * an id that is not one of its wines is ignored. A year or a kind of wine in the question, and the person's previous
 * question, narrow the choice. Null when the question is not this path's after all (it names a wine the cellar does
 * not have, without pointing back): it is then answered as before.
 */
export function resolveStockWine(
  question: string,
  read: StockQuestion,
  previousQuestion: string | null,
  items: readonly CellarItem[],
  context: StockContext,
): StockTarget | null {
  const byId = new Map(items.map((i) => [i.vintageId, i]));
  const valid = (ids: readonly string[] | null) =>
    [...new Set(ids ?? [])].flatMap((id) => byId.get(id) ?? []);
  const kept = valid(context.kept);
  const shown = kept.length > 0 ? kept : valid(context.hint);
  const { words, unknown } = wineWordsIn(items, withoutNumbers(question), [], STOCK_WORDS);
  const { year, type } = yearAndTypeIn(question);
  const which = (pool: readonly CellarItem[]): StockTarget => ({
    kind: "which",
    candidates: pool.slice(0, STOCK_CANDIDATES_MAX),
  });

  let pool: CellarItem[];
  let from: "named" | "conversation";
  if (words.length > 0) {
    const named = itemsWithWords(items, words);
    if (named.length === 0) return null;
    const discussed = named.filter((i) => shown.includes(i));
    pool = discussed.length > 0 ? discussed : named;
    from = "named";
  } else {
    // A name the cellar does not have, and nothing that points back: not about the discussed wine.
    if (unknown.length > 0 && !read.pointsBack) return null;
    // Nothing discussed: "how many of these?" is asked back (never the whole cellar's count for it); anything else
    // that only sounded like pointing back is answered as before.
    if (shown.length === 0) return read.pointsBack && read.counts ? which([]) : null;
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
  if (type !== null && pool.length > 1) {
    const ofType = pool.filter((i) => i.type === type);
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
}

export interface PourNeed {
  guests: number;
  gathering: Gathering;
  /** Glasses each: the person's own number, or the app's rule for the gathering. */
  glassesEach: number;
  basis: "stated" | "rule";
  glassesPerBottle: number;
  /** Standard 75 cl bottles needed, rounded up. */
  bottles: number;
}

export interface StockAdvice {
  v: 1;
  /** The wine it is about; null when it is not clear which (then `candidates` are asked about). */
  wine: WineStock | null;
  /** The wines the person is asked to choose between (cards of the answer); empty when the wine is clear. */
  candidates: string[];
  /** What the people named need; null when no number of people was said. */
  need: PourNeed | null;
  /** Need against what is free to open of the wine, in 75 cl bottles. */
  enough: { verdict: "short" | "exact" | "more"; short: number; spare: number } | null;
  /** What happened to the model's words: numbers that differ from these were left out. Absent for a plain answer. */
  words?: "kept" | "trimmed" | "replaced" | undefined;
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
  return {
    vintageId: item.vintageId,
    bottles,
    reserved,
    free: bottles - reserved,
    formats,
    standard: standardBottlesFree(bottles, 0, item.formats),
    standardFree: standardBottlesFree(bottles, reserved, item.formats),
  };
}

/** Rounding up that a float's last digit cannot tip over. */
const up = (n: number) => Math.ceil(n - 1e-9);

/**
 * What the people the person named need of one wine: the person's latest statement of how many (in this question
 * first, "for six" included, then earlier ones) and, when they said it, how many glasses each. Without glasses the
 * app's rule for the gathering holds (quantity.ts: a bottle each for two at dinner, six glasses a bottle). Null when
 * no number of people was said: never one bottle per person, never a guess.
 */
export function pourNeed(messages: readonly ChatMessage[]): PourNeed | null {
  const own = messages.filter((m) => m.role === "user");
  const last = own.at(-1);
  if (!last) return null;
  const here = guestsIn([last]);
  const forN = here ? null : peopleForIn(last.text);
  const before = guestsIn(own);
  const guests = here?.guests ?? forN ?? before?.guests ?? null;
  if (guests === null || guests < GUESTS_MIN || guests > GUESTS_MAX) return null;
  const gathering: Gathering = here?.gathering ?? before?.gathering ?? "dinner";
  let stated: number | null = null;
  for (let i = own.length - 1; i >= 0 && stated === null; i--) stated = glassesEachIn(own[i]!.text);
  if (stated !== null)
    return {
      guests,
      gathering,
      glassesEach: stated,
      basis: "stated",
      glassesPerBottle: GLASSES_PER_BOTTLE,
      bottles: Math.max(1, up((guests * stated) / GLASSES_PER_BOTTLE)),
    };
  return {
    guests,
    gathering,
    glassesEach: Math.round(BOTTLES_PER_PERSON[gathering] * GLASSES_PER_BOTTLE * 10) / 10,
    basis: "rule",
    glassesPerBottle: GLASSES_PER_BOTTLE,
    bottles: bottlesFor(guests, { gathering }).bottles,
  };
}

/** The whole advice: the wine's stock, what is needed, and whether it is enough. */
export function stockAdvice(target: StockTarget, need: PourNeed | null): StockAdvice {
  if (target.kind === "which")
    return {
      v: 1,
      wine: null,
      candidates: target.candidates.map((c) => c.vintageId),
      need,
      enough: null,
    };
  const wine = wineStock(target.item);
  const enough = need
    ? {
        verdict:
          wine.standardFree < need.bottles
            ? ("short" as const)
            : wine.standardFree === need.bottles
              ? ("exact" as const)
              : ("more" as const),
        short: Math.max(0, need.bottles - wine.standardFree),
        spare: Math.max(0, wine.standardFree - need.bottles),
      }
    : null;
  return { v: 1, wine, candidates: [], need, enough };
}

const count = z.number().int().min(0).max(100_000);
export const StockAdviceSchema: z.ZodType<StockAdvice> = z.object({
  v: z.literal(1),
  wine: z
    .object({
      vintageId: z.string().min(1).max(64),
      bottles: count,
      reserved: count,
      free: count,
      formats: z.array(z.object({ ml: z.number().int().min(1).max(30_000), count })).max(12),
      standard: count,
      standardFree: count,
    })
    .nullable(),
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
      short: count,
      spare: count,
    })
    .nullable(),
  words: z.enum(["kept", "trimmed", "replaced"]).optional(),
});

// ---- For the model ---------------------------------------------------------------------------------------------

const GATHERING_TEXT: Record<Gathering, string> = {
  dinner: "a dinner",
  reception: "a reception",
  "long-evening": "a long evening",
};
const label = (value: string) => value.replace(/["\n\r|]/g, " ").slice(0, 80);
const cl = (ml: number) => `${Math.round(ml / 10) === ml / 10 ? ml / 10 : (ml / 10).toFixed(1)} cl`;

/** The bottle sizes in words: "1 × 150 cl (magnum), 4 × 75 cl". */
export function formatsText(formats: WineStock["formats"]): string {
  const name = (ml: number) =>
    ml === 1500
      ? " (magnum)"
      : ml === 375
        ? " (half bottle)"
        : ml === 3000
          ? " (double magnum)"
          : "";
  return formats.map((f) => `${f.count} × ${cl(f.ml)}${name(f.ml)}`).join(", ");
}

/**
 * The "Cellar facts" block the model is shown for a stock question about one wine (the v6 prompt answers a
 * question about the cellar from it): that wine only, never the cellar's totals.
 */
export function stockFactsText(
  advice: StockAdvice,
  item: CellarItem,
  ref: string | null,
  from: "named" | "conversation",
): string {
  const w = advice.wine!;
  const lines = [
    "Cellar facts (counted from the database just now, for the one wine this question is about; these are the only numbers to state):",
    `- The wine: ${ref ?? "(not in the list)"} | ${label(item.producer)} — ${label(item.wineName)} | ${item.year ?? "NV"} | ${item.type}${from === "conversation" ? " (the person did not name it: it is the wine of the conversation, the one shown last)" : ""}.`,
    `- In the cellar: ${w.bottles} ${w.bottles === 1 ? "bottle" : "bottles"} of this wine and vintage; ${w.reserved} reserved for an occasion; ${w.free} free to open.`,
    `- Sizes: ${formatsText(w.formats) || "none"}; in standard 75 cl bottles: ${w.standard} in all, ${w.standardFree} free to open.`,
  ];
  const n = advice.need;
  if (n)
    lines.push(
      `- Needed for ${n.guests} ${n.guests === 1 ? "person" : "people"} at ${GATHERING_TEXT[n.gathering]}: ${n.bottles} standard 75 cl ${n.bottles === 1 ? "bottle" : "bottles"}, assuming ${n.basis === "stated" ? `${n.glassesEach} glasses each, as the person said` : `about ${n.glassesEach} glasses each (the app's rule for ${GATHERING_TEXT[n.gathering]})`}, ${n.glassesPerBottle} glasses per 75 cl bottle.`,
    );
  const e = advice.enough;
  if (e)
    lines.push(
      `- Compared: ${w.standardFree} free to open against ${n!.bottles} needed: ${e.verdict === "short" ? `${e.short} short` : e.verdict === "exact" ? "exactly enough" : `more than enough (${e.spare} to spare)`}.`,
    );
  lines.push(
    n
      ? "Say these numbers as they are and say the assumption (glasses each, glasses per bottle), so the person can change it. Do not give the cellar's total number of bottles or wines, and do not work out another number of bottles."
      : "Say these numbers as they are. Do not give the cellar's total number of bottles or wines. No number of people was said: do not assume one.",
  );
  return lines.join("\n");
}

// ---- The model's numbers ---------------------------------------------------------------------------------------

const UNIT_BOTTLE =
  /^(?:fles|flessen|flesjes|flesje|bottle|bottles|magnum|magnums|halve|halves|half|standaardflessen)$/;
const UNIT_GLASS = /^(?:glas|glazen|glass|glasses|glaasjes)$/;
const UNIT_PEOPLE = /^(?:personen|persoon|people|persons|person|guests|gasten|mensen)$/;
const UNIT_WINES = /^(?:wines|wijnen)$/;
/** A number followed by one of these is not a count of wine (a size, a year, a price, a temperature). */
const UNIT_OTHER =
  /^(?:cl|ml|l|liter|litre|liters|litres|euro|euros|eur|jaar|jaren|year|years|graden|degrees|c|minuten|minutes|uur|hours|procent|percent)$/;
const NEED_WORD = /^(?:need|needs|needed|require|required)$/;
/** Saying it is not enough; and saying it is (once those are taken out). */
const NOT_ENOUGH =
  /\b(?:niet genoeg|not enough|te weinig|tekort|short|onvoldoende|niet voldoende|isn t enough|isnt enough)\b/;
const ENOUGH_SAID = /\b(?:genoeg|enough|voldoende|plenty|sufficient)\b/;
/** A token that is a number on its own ("6", "zes", "six"), or null. */
const numberToken = (token: string | undefined) => {
  if (!token) return null;
  const found = numbersIn(token)[0];
  return found && found.at === 0 && found.end === token.length ? found.value : null;
};

/**
 * The app's numbers lead: a sentence of the model's that states a count of bottles, glasses, people or wines that
 * is not one of this advice's, or a number needed other than the app's, is left out. Deterministic, sentence by
 * sentence, English and Dutch; no second call to the model. Years and sizes (75 cl) are not counts; "a bottle" /
 * "een fles" is an article.
 */
export function reconcileStockClaims(
  text: string,
  advice: StockAdvice,
): { text: string | null; dropped: number } {
  const w = advice.wine;
  const n = advice.need;
  const bottles = new Set<number>(
    w
      ? [
          w.bottles,
          w.reserved,
          w.free,
          w.standard,
          w.standardFree,
          ...w.formats.map((f) => f.count),
          ...(n ? [n.bottles] : []),
          ...(advice.enough ? [advice.enough.short, advice.enough.spare] : []),
        ]
      : n
        ? [n.bottles]
        : [],
  );
  const glasses = new Set<number>(
    n
      ? [
          n.glassesPerBottle,
          Math.floor(n.glassesEach),
          Math.ceil(n.glassesEach),
          Math.round(n.guests * n.glassesEach),
          n.bottles * n.glassesPerBottle,
        ]
      : [GLASSES_PER_BOTTLE],
  );
  const neededOk = (value: number, unit: "bottle" | "glass" | null) =>
    n !== null &&
    (unit === "glass"
      ? glasses.has(value)
      : value === n.bottles || (advice.enough !== null && value === advice.enough.short));

  const sentences = text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim().length > 0);
  const kept: string[] = [];
  for (const sentence of sentences) {
    const said = normalizeText(sentence);
    const tokens = said.split(" ");
    let wrong = false;
    for (const number of numbersIn(said)) {
      const word = !/^\d+$/.test(said.slice(number.at, number.end).trim());
      // "a bottle", "een fles", "one of them": an article, not a count.
      if (word && number.value === 1) continue;
      if (number.value >= 1800 && number.value <= 2100) continue;
      const after = said.slice(number.end).trim().split(" ").slice(0, 3);
      let unit: "bottle" | "glass" | "people" | "wines" | null = null;
      for (const token of after) {
        if (UNIT_OTHER.test(token)) break;
        if (UNIT_BOTTLE.test(token)) unit = "bottle";
        else if (UNIT_GLASS.test(token)) unit = "glass";
        else if (UNIT_PEOPLE.test(token)) unit = "people";
        else if (UNIT_WINES.test(token)) unit = "wines";
        if (unit) break;
      }
      if (unit === "bottle" && !bottles.has(number.value)) wrong = true;
      if (unit === "glass" && !glasses.has(number.value)) wrong = true;
      if (unit === "people" && n !== null && number.value !== n.guests) wrong = true;
      if (unit === "wines" && number.value > 1) wrong = true;
    }
    // "You need 6 bottles", "je hebt 6 flessen nodig": the number needed is the app's. The nearest number after
    // "need" (or before "nodig"), within four words.
    tokens.forEach((token, i) => {
      const range = NEED_WORD.test(token)
        ? [i + 1, i + 2, i + 3, i + 4]
        : token === "nodig"
          ? [i - 1, i - 2, i - 3, i - 4]
          : [];
      for (const j of range) {
        const value = numberToken(tokens[j]);
        if (value === null) continue;
        const unitWord = tokens[j + 1] ?? "";
        if (UNIT_OTHER.test(unitWord) || (value === 1 && !/^\d+$/.test(tokens[j]!))) break;
        if (!neededOk(value, UNIT_GLASS.test(unitWord) ? "glass" : "bottle")) wrong = true;
        break;
      }
    });
    // "Ruim genoeg" when the app counts it short, "te weinig" when it is enough: the verdict is the app's.
    const e = advice.enough;
    if (e && !sentence.trim().endsWith("?")) {
      const negative = NOT_ENOUGH.test(said);
      const positive = ENOUGH_SAID.test(said.replace(new RegExp(NOT_ENOUGH, "g"), " "));
      if (e.verdict === "short" ? positive && !negative : negative) wrong = true;
    }
    if (!wrong) kept.push(sentence.trim());
  }
  const dropped = sentences.length - kept.length;
  return { text: kept.length > 0 ? kept.join(" ") : null, dropped };
}
