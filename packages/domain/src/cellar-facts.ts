import { guestsIn, peopleForIn } from "./sommelier-quantities";
import {
  normalizeText,
  type CellarItem,
  type RackView,
  type StorageUnitView,
  type WineType,
} from "./cellar";

/**
 * Questions about the cellar itself ("how many bottles", "where is my Musar", "how much room is left") are
 * answered from facts counted here, from the database, never by the model: it only words them. Wine advice
 * does not need any of this, so it is only worked out (and shown to the model) for a question that asks.
 */

const ASKS_ABOUT_CELLAR = new RegExp(
  [
    // Dutch
    "\\bhoeveel\\b",
    "\\bwaar (ligt|liggen|staat|staan|zit|zitten)\\b",
    "\\bop welke plek",
    "\\bwelke plek",
    "\\bplek(ken)? (vrij|over)\\b",
    "\\bvrij(e)? plek",
    "\\bruimte\\b",
    "\\bheb ik (nog )?(een|geen|wel|ook)?\\b",
    "\\bwelke .{0,30}\\bheb ik\\b",
    // English
    "\\bhow (many|much)\\b",
    "\\bwhere (is|are)\\b",
    "\\bwhich (spot|place|shelf|position)s?\\b",
    "\\b(free|empty) (spot|place|slot|space)s?\\b",
    "\\b(room|space) (left|in)\\b",
    "\\bdo i (still )?have\\b",
    "\\bwhich .{0,30}\\bdo i have\\b",
  ].join("|"),
  "i",
);

export function isCellarQuestion(question: string): boolean {
  return ASKS_ABOUT_CELLAR.test(question);
}

/**
 * What a question about the cellar wants to know, so a plain answer answers that and nothing more:
 * where bottles are ("Waar ligt…", "Where is…"), how many there are ("Hoeveel…", "How many…"), or which wines
 * there are ("Welke…", "Heb ik nog een…", "Do I have…").
 */
export type CellarQuestionKind = "location" | "quantity" | "selection";

const ASKS_WHERE =
  /\b(waar|where|plek|plekken|plaats|plank|positie|spot|spots|shelf|position|located|location)\b/i;
const ASKS_HOW_MANY = /\b(hoeveel|aantal|how many|how much|number of)\b/i;

export function cellarQuestionKind(question: string): CellarQuestionKind {
  if (ASKS_WHERE.test(question)) return "location";
  if (ASKS_HOW_MANY.test(question)) return "quantity";
  return "selection";
}

const TYPE_WORDS: Array<[RegExp, WineType]> = [
  [/\b(wit|witte|white|whites)\b/i, "white"],
  [/\b(rood|rode|red|reds)\b/i, "red"],
  [/\b(rose|rosé|roses|rosés)\b/i, "rose"],
  [/\b(mousserend|mousserende|bubbels|sparkling|bubbles)\b/i, "sparkling"],
  [/\b(dessert|zoet|zoete|sweet)\b/i, "dessert"],
  [/\b(versterkt|versterkte|fortified|port|porto|sherry)\b/i, "fortified"],
];

/** Words that say what is asked, not which wine: they never pick a wine out. */
const QUESTION_WORDS = new Set(
  normalizeText(
    // Dutch
    "hoeveel verschillende flessen fles wijnen wijn heb hebben hebt ik jij wij nog mijn mijne onze waar ligt " +
      "liggen staat staan zit zitten welke welk plek plekken plaats plaatsen vrij vrije ruimte opslagruimte " +
      "over in de het een uit van voor bij op wat met kast rek kelder wijnkelder wijnklimaatkast klimaatkast " +
      "koelkast wijnkast jaargang jaar beschikbaar totaal stuks meer minder alle allemaal geen wel ook nog er " +
      "daar hier zijn is die dat deze dit graag even nou eigenlijk precies " +
      // People and opening: never a wine's name ("voor 6 personen", "moet ik openen").
      "personen persoon mensen gasten gast open openen opentrekken moet moeten nodig genoeg " +
      // English
      "how many much bottles bottle wines wine different do does have has got still my our where is are " +
      "which spot spots place places free empty space storage room left available total the a an of from " +
      "in on at what any some all there here that this these those cellar fridge rack vintage year please " +
      "exactly kept stored people persons person guests guest open should need needed enough",
  ).split(" "),
);

/** The kind of wine a word says ("witte" → white), or null. */
const typeOf = (word: string): WineType | null =>
  TYPE_WORDS.find(([pattern]) => pattern.test(word))?.[1] ?? null;

export interface CellarMatch {
  item: CellarItem;
  /** Where each bottle is: "Wine fridge, shelf 2, position 3"; bottles without a place are counted apart. */
  spots: Array<{ place: string; row: number; col: number }>;
  unplaced: number;
}

export interface CellarFacts {
  bottles: number;
  /** Different wines (a wine with two vintages is one wine). */
  wines: number;
  vintages: number;
  unplaced: number;
  byType: Array<{ type: WineType; bottles: number; wines: number }>;
  places: Array<Pick<StorageUnitView, "label" | "kind" | "capacity" | "used" | "free">>;
  free: number;
  /**
   * What the question named (words, a year, a kind of wine), or null when it named no wine. `unknown` are the
   * words that look like a wine's name but fit nothing in this cellar: then nothing matches ("not found"),
   * rather than the rest of the question picking out other wines.
   */
  asked: { words: string[]; unknown: string[]; year: number | null; type: WineType | null } | null;
  /** The wines that fit what was named, all of them (so an ambiguous question is answered with the choice). */
  matches: CellarMatch[];
  /** What the question wants to know about them. */
  kind: CellarQuestionKind;
  /**
   * Whether the model is shown the cellar's totals (bottles, wines, by kind, places): only for a question about the
   * cellar as a whole ("hoeveel flessen heb ik in totaal", "how many bottles are in my cellar", "hoeveel rode"), or
   * beside a wine the question named and found. Never for a question that names nothing and asks what is needed, and
   * never as the answer to a question about a wine that is not there. Absent: shown (facts made before it existed).
   */
  totals?: boolean;
  /** The question asks about room (free spots): the places are shown even without the totals. */
  room?: boolean;
}

/** Asks what is needed, or whether there is enough: never answered with the cellar's totals. */
const ASKS_NEED =
  /\b(?:nodig|need|needed|needs|require|required|genoeg|enough|voldoende|sufficient|open|openen|opentrekken|ontkurken|uncork)\b/;
/** Says it is about the cellar as a whole. */
const ASKS_WHOLE =
  /\b(?:in totaal|totaal|in total|total|altogether|all together|alles bij elkaar|bij elkaar|in (?:mijn|de|je|onze|m n|mn) (?:kelder|wijnkelder|collectie|verzameling|wijnkast|klimaatkast)|in my (?:cellar|collection|wine fridge)|all my wines?|al mijn wijnen?|alle wijnen|(?:mijn|de) hele kelder|whole cellar|entire cellar)\b/;
/** Asks about room: free spots, space left. */
const ASKS_ROOM =
  /\b(?:ruimte|plek(?:ken)?\b.{0,20}\b(?:vrij|over)|vrije? plek(?:ken)?|(?:free|empty) (?:spot|place|slot|space)s?|(?:room|space) (?:left|in))\b/;

/**
 * Every wine in the cellar that fits the words, year and kind of wine in the question. A word that names a
 * producer, wine or region in the cellar narrows it down (every such word must fit, so "Château Musar" is not
 * every château). A word that could be a wine's name but fits nothing (a wine that isn't there, a typo) is never
 * dropped: then nothing matches, so a question about a missing 2019 wine is not answered with other 2019s.
 * Words of the question itself, kinds of wine and the names of the household's places are not wine names.
 */
export function matchCellarItems(
  items: readonly CellarItem[],
  question: string,
  placeLabels: readonly string[] = [],
): { asked: CellarFacts["asked"]; matches: CellarItem[] } {
  const year = /\b(1[89]\d\d|20\d\d)\b/.exec(question);
  const type = TYPE_WORDS.find(([pattern]) => pattern.test(question))?.[1] ?? null;
  const { candidates, words, unknown } = wineWordsIn(items, question, placeLabels);
  if (candidates.length === 0 && !year && !type) return { asked: null, matches: [] };
  const asked = { words, unknown, year: year ? Number(year[1]) : null, type };
  if (unknown.length > 0) return { asked, matches: [] };
  const matches = items.filter(
    (i) =>
      (!year || i.year === Number(year[1])) &&
      (!type || i.type === type) &&
      words.every((w) => itemText(i).includes(` ${w}`)),
  );
  return { asked, matches };
}

/** A wine's searchable words, padded with spaces. */
const itemText = (i: CellarItem) =>
  ` ${normalizeText(`${i.producer} ${i.wineName} ${i.region ?? ""}`)} `;

/**
 * The words of a question that could name a wine (`candidates`), split into those a cellar wine has (`words`) and
 * the rest (`unknown`). Words of the question itself, kinds of wine, numbers, the household's places and `skip` are
 * never candidates.
 */
export function wineWordsIn(
  items: readonly CellarItem[],
  question: string,
  placeLabels: readonly string[] = [],
  skip: ReadonlySet<string> = new Set(),
): { candidates: string[]; words: string[]; unknown: string[] } {
  const places = ` ${placeLabels.map((l) => normalizeText(l)).join(" ")} `;
  const candidates = [
    ...new Set(
      normalizeText(question)
        .split(" ")
        .filter(
          (w) =>
            w.length >= 3 &&
            !QUESTION_WORDS.has(w) &&
            !skip.has(w) &&
            !/^\d+$/.test(w) &&
            typeOf(w) === null &&
            !places.includes(` ${w} `),
        ),
    ),
  ];
  const known = (w: string) => items.some((i) => itemText(i).includes(` ${w}`));
  return {
    candidates,
    words: candidates.filter(known),
    unknown: candidates.filter((w) => !known(w)),
  };
}

/**
 * The cellar wines that have this exact word in their producer, name or region (a whole word, at least three letters:
 * "vis" is not "Visconti", "do" is nothing).
 */
export const itemsWithWholeWord = (items: readonly CellarItem[], word: string) =>
  word.length < 3 ? [] : items.filter((i) => itemText(i).includes(` ${word} `));

/** The cellar wines that have every one of these words (see `wineWordsIn`). */
export const itemsWithWords = (items: readonly CellarItem[], words: readonly string[]) =>
  items.filter((i) => words.every((w) => itemText(i).includes(` ${w}`)));

/** The vintage year and the kind of wine a question names, if any. */
export function yearAndTypeIn(question: string): { year: number | null; type: WineType | null } {
  const year = /\b(1[89]\d\d|20\d\d)\b/.exec(question);
  return {
    year: year ? Number(year[1]) : null,
    type: TYPE_WORDS.find(([pattern]) => pattern.test(question))?.[1] ?? null,
  };
}

/** The cellar in numbers and places, counted from what the database says now. */
export function cellarFacts(
  items: readonly CellarItem[],
  storage: readonly StorageUnitView[],
  racks: RackView,
  question: string,
): CellarFacts {
  const byType = new Map<WineType, { bottles: number; wines: Set<string> }>();
  for (const i of items) {
    const t = byType.get(i.type) ?? { bottles: 0, wines: new Set<string>() };
    t.bottles += i.count;
    t.wines.add(i.wineId);
    byType.set(i.type, t);
  }
  const { asked, matches } = matchCellarItems(
    items,
    question,
    storage.map((u) => u.label),
  );
  const spotsOf = new Map<string, CellarMatch["spots"]>();
  const wanted = new Set(matches.map((m) => m.vintageId));
  for (const unit of racks.units)
    for (const b of unit.bottles)
      if (wanted.has(b.vintageId) && b.row !== null && b.col !== null)
        spotsOf.set(b.vintageId, [
          ...(spotsOf.get(b.vintageId) ?? []),
          { place: unit.label, row: b.row, col: b.col },
        ]);
  const unplacedOf = new Map<string, number>();
  for (const b of racks.unplaced)
    unplacedOf.set(b.vintageId, (unplacedOf.get(b.vintageId) ?? 0) + 1);
  return {
    bottles: items.reduce((s, i) => s + i.count, 0),
    wines: new Set(items.map((i) => i.wineId)).size,
    vintages: items.length,
    unplaced: racks.unplaced.length,
    byType: [...byType.entries()].map(([type, t]) => ({
      type,
      bottles: t.bottles,
      wines: t.wines.size,
    })),
    places: storage.map(({ label, kind, capacity, used, free }) => ({
      label,
      kind,
      capacity,
      used,
      free,
    })),
    free: storage.reduce((s, u) => s + u.free, 0),
    asked,
    kind: cellarQuestionKind(question),
    ...wholeOrNot(question, asked, matches.length),
    matches: matches.map((item) => ({
      item,
      spots: (spotsOf.get(item.vintageId) ?? []).sort(
        (a, b) => a.place.localeCompare(b.place) || a.row - b.row || a.col - b.col,
      ),
      unplaced: unplacedOf.get(item.vintageId) ?? 0,
    })),
  };
}

/**
 * Whether a question about the cellar is about the cellar as a whole (its totals), and whether it asks about room.
 * A question that names nothing, or only a kind or a year ("hoeveel rode"), is about the whole cellar, unless it asks
 * what is needed. A question that named a wine the cellar has keeps the totals beside it (as V1 always did: the
 * golden record of "How many bottles of Tignanello do I have?"); one whose wine is not there does not.
 */
function wholeOrNot(
  question: string,
  asked: CellarFacts["asked"],
  matched: number,
): { totals: boolean; room: boolean } {
  const said = normalizeText(question.slice(0, 800));
  // Structural: a number of people, or a word of need, opening or enough, makes it a question for the evening, never
  // one about the whole cellar ("hoeveel flessen rode heb ik voor 6 personen?").
  const need =
    ASKS_NEED.test(said) ||
    guestsIn([{ role: "user", text: question }]) !== null ||
    peopleForIn(question) !== null;
  const namesNoWine = asked === null || (asked.words.length === 0 && asked.unknown.length === 0);
  // A choice among all the cellar's wines ("welke wijn heb ik daarvoor", "what wine do I have") is about the
  // whole cellar (as V1 always answered it), unless it names a wine.
  const choosing = cellarQuestionKind(question) === "selection" && (asked?.words.length ?? 0) === 0;
  const whole = !need && (ASKS_WHOLE.test(said) || namesNoWine || choosing);
  // A question that asks what is needed never gets the totals, whatever it named or matched.
  return {
    totals: !need && (whole || (asked !== null && matched > 0)),
    room: ASKS_ROOM.test(said),
  };
}

/** At most this many wines are listed with their spots; the rest are counted. */
export const FACTS_MAX_MATCHES = 12;

/** The facts as the model is shown them. `refOf` names a wine the way the cellar list does. */
export function cellarFactsText(facts: CellarFacts, refOf: (vintageId: string) => string | null) {
  const types = facts.byType
    .map((t) => `${t.type} ${t.bottles} bottles (${t.wines} wines)`)
    .join(", ");
  const places = facts.places
    .map(
      (p) =>
        `"${p.label.replace(/["\n]/g, " ")}" (${p.kind}): ${p.capacity} spots, ${p.used} taken, ${p.free} free`,
    )
    .join("; ");
  // The cellar's totals only for a question about the cellar as a whole (see `wholeOrNot`): never the answer to a
  // question about one wine, or about what is needed.
  const totals = facts.totals !== false;
  const lines = [
    "Cellar facts (counted from the database just now; these are the only numbers and places to state):",
    ...(totals
      ? [
          `- In the cellar: ${facts.bottles} bottles of ${facts.wines} different wines (${facts.vintages} wine-and-vintage combinations); ${facts.unplaced} bottles have no place yet.`,
          `- By kind: ${types || "none"}.`,
        ]
      : []),
    ...(totals || facts.room
      ? [`- Places: ${places || "none"}. Free spots in all: ${facts.free}.`]
      : []),
  ];
  if (facts.asked) {
    const named = [
      ...facts.asked.words,
      ...facts.asked.unknown,
      facts.asked.year ? String(facts.asked.year) : null,
      facts.asked.type,
    ]
      .filter(Boolean)
      .join(" ");
    const bottles = facts.matches.reduce((s, m) => s + m.item.count, 0);
    lines.push(
      facts.matches.length === 0
        ? `- Wines matching "${named}": none in the cellar.`
        : `- Wines matching "${named}": ${facts.matches.length} (${bottles} bottles)${facts.matches.length > FACTS_MAX_MATCHES ? `, the first ${FACTS_MAX_MATCHES} listed` : ""}:`,
    );
    for (const m of facts.matches.slice(0, FACTS_MAX_MATCHES)) {
      const ref = refOf(m.item.vintageId);
      const where = [
        ...m.spots.map((s) => `${s.place} shelf ${s.row} position ${s.col}`),
        ...(m.unplaced > 0 ? [`${m.unplaced} without a place`] : []),
      ].join("; ");
      lines.push(
        `  - ${ref ?? "(not in the list)"} | ${m.item.producer} — ${m.item.wineName} | ${m.item.year ?? "NV"} | ${m.item.type} | ×${m.item.count} | ${where || "no place recorded"}`,
      );
    }
  }
  return lines.join("\n");
}
