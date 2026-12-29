import { identityRelation, nameMarks } from "./catalog-identity";
import { normalizeText, WINE_COUNTRIES, type WineSummary, type WineType } from "./cellar";
import {
  COLOUR_WORDS,
  FOUNDED,
  labelLines,
  styleTerms,
  textContradiction,
  vintageFromLabel,
} from "./label-text";
import { derivePlace, exactPlace, placeContradicts, placeIssue, placeKey } from "./wine-places";
import { APPELLATION_KINDS } from "./wine-type-hint";

/**
 * EXACTLY THE SAME WINE, for a profile that is made once and given to everyone who has that wine. A miss costs one more
 * look-up; a wrong match gives every next person the wrong wine. So nothing here scores or guesses: an identity only
 * exists when every part of it is known, and two are the same only when every part is equal.
 *
 * - A year that was not read is missing, never "non-vintage"; a size nobody read or chose is missing, never 750 ml.
 * - A wine of which no more is known than its country or a whole region ("Bordeaux") has no identity: one estate makes
 *   several of those.
 * - The name is the whole name, with its cuvée, edition and reserve words. A verified alias is not decided here: a
 *   caller that recognised a catalogue wine passes the catalogue's own producer and name.
 * - No household, bottle, scan or person is part of it.
 */

/** Raise it when a rule below changes what is equal: identities made by different rules are never called the same. */
export const IDENTITY_RULES = 1;

/** The colour, apart from the type: a champagne and a port have one too. */
export const WINE_COLOURS = ["red", "white", "rose", "orange"] as const;
export type WineColour = (typeof WINE_COLOURS)[number];

export const IDENTITY_LIMITS = {
  producer: 120,
  name: 160,
  region: 120,
  appellation: 160,
  release: 80,
  minMl: 100,
  maxMl: 30_000,
  firstYear: 1800,
} as const;

/** What is known of a wine once the person has confirmed it. Null is "not known", whatever a form shows by default. */
export interface ConfirmedWineFacts {
  producer: string | null;
  /** The full name: "Gran Reserva Cuvée Azul", not only "Azul". */
  name: string | null;
  type: WineType | null;
  /** Needed for sparkling, sweet and fortified wine; for the others it is the type itself. */
  colour: WineColour | null;
  countryCode: string | null;
  region: string | null;
  appellation: string | null;
  year: number | null;
  /** Said to be non-vintage, by the label or by the person. Never because no year was found. */
  nonVintage: boolean;
  volumeMl: number | null;
  /** The size was read or chosen. False for the default of a form or a table. */
  volumeStated: boolean;
  /** A named release or edition ("Release 12"), for a wine that differs by it. A lot code or a disgorgement is ignored. */
  release: string | null;
}

export interface CheckedWineIdentity {
  /** The `IDENTITY_RULES` it was made by. */
  rules: number;
  /** As written, tidied: what a profile shows. */
  producer: string;
  name: string;
  region: string | null;
  appellation: string | null;
  release: string | null;
  countryCode: string;
  type: WineType;
  colour: WineColour;
  vintage: number | "nv";
  volumeMl: number;
  /** What is compared: normalised, and with the country, type, colour, vintage and size the whole identity. */
  match: {
    producer: string;
    name: string;
    /** The appellation, or the region where there is none, with its words about quality ("barolo riserva"). */
    place: string;
    release: string | null;
  };
}

export const IDENTITY_FIELDS = [
  "producer",
  "name",
  "type",
  "colour",
  "country",
  "place",
  "vintage",
  "size",
  "release",
] as const;
export type IdentityField = (typeof IDENTITY_FIELDS)[number];

export type IdentityProblemReason =
  /** Not known. */
  | "missing"
  /** A default, nobody's reading or choice. */
  | "assumed"
  /** Only a country or a whole region: it does not say which of an estate's wines it is. */
  | "too_broad"
  /** Not a value a wine can have. */
  | "implausible"
  | "too_long"
  /** Two of the facts cannot both be true. */
  | "contradiction"
  /** The label's own text says something else. */
  | "label_contradicts"
  /** The label has a reserve or selection word, or an edition, that the identity lacks. */
  | "label_says_more"
  | "not_on_label"
  /** The label's text is missing: nothing says that this is the wine on it. */
  | "no_text";
export interface IdentityProblem {
  field: IdentityField;
  reason: IdentityProblemReason;
}

export type IdentityResult =
  { ok: true; identity: CheckedWineIdentity } | { ok: false; problems: IdentityProblem[] };

const tidy = (text: string | null): string | null => {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
};
/** Normalised, with the signs that tell bottlings apart ("Auslese **") kept behind it. */
const matchText = (text: string) =>
  [normalizeText(text), nameMarks(text)].filter(Boolean).join(" ");
const words = (text: string | null) =>
  normalizeText(text ?? "")
    .split(" ")
    .filter(Boolean);

/** A year on its own in a name. */
const YEARS = /(?<![\p{L}\p{N}])(?:19|20)\d\d(?![\p{L}\p{N}])/gu;
const NON_VINTAGE = /(?<![\p{L}\p{N}])(?:n\.?v\.?|non[ -]vintage)(?![\p{L}\p{N}])/giu;
/** "L 240117": a lot code. It traces a bottling day and tells no two wines apart. "Lot 21" and "Lot 2019" are names. */
const LOT_CODE = /^l(?:ot)?(?: ?\d){5,}$/;

/** What was done in the cellar and when, on a sparkling wine: no harvest, and no other wine. */
const CELLAR_WORDS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    disgorged:
      "degorge degorgee degorgement disgorged disgorgement degorgiert degorgierdatum gedegorgeerd deguelle sboccatura",
    tirage: "tirage tiraggio tiraje",
    base: "base",
  }).flatMap(([kind, list]) => list.split(" ").map((w) => [w, kind] as const)),
);
const DATE_WORDS = new Set("a am au de du den en in il le on op of the date datum".split(" "));
/**
 * Those dates ("Dégorgé en mars 2023", "Base 2018"), and the lines without their years. The date may stand on the line
 * below when it is written in figures; a "Millésime" in between begins something else.
 */
function cellarDates(lines: readonly (readonly string[])[]): {
  dates: Map<string, string>;
  rest: string[][];
} {
  const dates = new Map<string, string>();
  const words = lines.flatMap((line, at) => line.map((word) => ({ word, at, year: false })));
  words.forEach(({ word: marker, at }, i) => {
    const kind = CELLAR_WORDS.get(marker);
    if (!kind) return;
    const said: string[] = [];
    for (const next of words.slice(i + 1, i + 6)) {
      const { word } = next;
      if (next.at !== at && !/^\d+$/.test(word)) return;
      if (CELLAR_WORDS.has(word) || word.startsWith("millesim")) return;
      if (word === "vintage" && kind !== "base") return;
      if (!DATE_WORDS.has(word)) said.push(word);
      if (!/^(?:19|20)\d\d$/.test(word)) continue;
      next.year = true;
      if (!dates.has(kind)) dates.set(kind, said.join(" "));
      return;
    }
  });
  const rest = lines.map((_, at) => words.flatMap((w) => (w.at === at && !w.year ? [w.word] : [])));
  return { dates, rest };
}

/** The years of a name that may be its harvest: not "Solera 1927", "desde 1921" or "Base 2018". */
const harvests = (name: string) =>
  [...name.matchAll(YEARS)].filter(({ 0: year, index }) => {
    const before = words(name.slice(0, index)).slice(-2);
    const [after] = words(name.slice(index + year.length));
    return (
      after !== "solera" &&
      !before.some((w) => w === "solera" || FOUNDED.has(w) || CELLAR_WORDS.has(w))
    );
  });

/** The name without the wine's own vintage in it, unless that is all it says. */
export function nameWithoutVintage(name: string, vintage: number | "nv"): string {
  let cut = name;
  if (vintage === "nv") cut = name.replace(NON_VINTAGE, " ");
  else
    for (const { 0: year, index } of harvests(name).reverse())
      if (Number(year) === vintage)
        cut = `${cut.slice(0, index)} ${cut.slice(index + year.length)}`;
  return normalizeText(cut) === "" ? name : cut.replace(/\s+/g, " ").trim();
}

/** For the rules that read a label beside a wine. The colour it has is no news on its label. */
const asSummary = (
  wine: Pick<
    CheckedWineIdentity,
    "producer" | "name" | "type" | "colour" | "countryCode" | "region" | "appellation"
  >,
): WineSummary => ({
  id: "",
  producer: wine.producer,
  name: wine.name,
  type: wine.type,
  countryCode: wine.countryCode,
  region: [wine.region, wine.appellation].filter(Boolean).join(" "),
  aliases: Object.keys(COLOUR_WORDS).filter((w) => COLOUR_WORDS[w] === wine.colour),
});

/** The colours these words say, without the words that are already somebody's or some place's name. */
const coloursSaid = (said: readonly string[], names: readonly (string | null)[]): Set<string> => {
  const own = new Set(names.flatMap(words));
  return new Set(
    said
      .filter((w) => !own.has(w))
      .map((w) => COLOUR_WORDS[w])
      .filter((c): c is "red" | "white" | "rose" => c === "red" || c === "white" || c === "rose"),
  );
};
/** An orange wine is made of white grapes, and its label may say so. */
const colourFits = (said: ReadonlySet<string>, colour: WineColour) =>
  said.size === 0 || said.has(colour) || (colour === "orange" && said.has("white"));

/**
 * The identity of a confirmed wine, or everything that is missing or cannot be true. `now` bounds the vintage: a harvest
 * of next year does not exist yet.
 */
export function checkedWineIdentity(facts: ConfirmedWineFacts, now: Date): IdentityResult {
  const problems: IdentityProblem[] = [];
  const problem = (field: IdentityField, reason: IdentityProblemReason) => {
    if (!problems.some((p) => p.field === field)) problems.push({ field, reason });
    return null;
  };

  const text = (field: IdentityField, value: string | null, max: number, needed = false) => {
    const t = tidy(value);
    if (t === null) return needed ? problem(field, "missing") : null;
    if (t.length > max) return problem(field, "too_long");
    // without a letter or digit it names nothing
    return normalizeText(t) === "" ? (needed ? problem(field, "missing") : null) : t;
  };
  const producer = text("producer", facts.producer, IDENTITY_LIMITS.producer, true);
  const said = text("name", facts.name, IDENTITY_LIMITS.name, true);
  const appellation = text("place", facts.appellation, IDENTITY_LIMITS.appellation);
  const givenRegion = text("place", facts.region, IDENTITY_LIMITS.region);
  const releaseText = text("release", facts.release, IDENTITY_LIMITS.release);
  const release =
    releaseText &&
    (LOT_CODE.test(normalizeText(releaseText)) ||
      (facts.type === "sparkling" && onlyCellarDate(words(releaseText))))
      ? null
      : releaseText;

  // ---- the vintage
  let vintage: number | "nv" | null = null;
  if (facts.year !== null && facts.nonVintage) problem("vintage", "contradiction");
  else if (facts.nonVintage) vintage = "nv";
  else if (facts.year === null) problem("vintage", "missing");
  else if (
    !Number.isInteger(facts.year) ||
    facts.year < IDENTITY_LIMITS.firstYear ||
    facts.year > now.getUTCFullYear()
  )
    problem("vintage", "implausible");
  else vintage = facts.year;
  // "Reserva 2018" with 2019 beside it: one of the two was misread
  if (vintage !== null && said !== null) {
    const harvested = harvests(said).map(([y]) => Number(y));
    // the year a solera or a house began, given as the harvest
    const began = (said.match(YEARS) ?? []).map(Number).filter((y) => !harvested.includes(y));
    if (harvested.some((y) => y !== vintage) || began.some((y) => y === vintage))
      problem("vintage", "contradiction");
  }

  // ---- the size
  if (facts.volumeMl === null) problem("size", "missing");
  else if (!facts.volumeStated) problem("size", "assumed");
  else if (
    !Number.isInteger(facts.volumeMl) ||
    facts.volumeMl < IDENTITY_LIMITS.minMl ||
    facts.volumeMl > IDENTITY_LIMITS.maxMl
  )
    problem("size", "implausible");

  // ---- the place, as one
  const place = { countryCode: tidy(facts.countryCode), region: givenRegion, appellation };
  const derived = derivePlace(place);
  const country = (place.countryCode ?? derived.countryCode)?.toUpperCase() ?? null;
  if (country === null) problem("country", "missing");
  else if (!(WINE_COUNTRIES as readonly string[]).includes(country))
    problem("country", "implausible");
  const issue = placeIssue({ ...place, countryCode: country });
  if (issue?.kind === "differs")
    problem(issue.field === "region" ? "place" : "country", "contradiction");
  const at =
    [appellation, givenRegion].flatMap((t) => (t ? [exactPlace(t)] : [])).find((p) => !p.broad)
      ?.key ?? null;
  if (at === null) problem("place", appellation || givenRegion ? "too_broad" : "missing");

  // ---- the type and the colour
  const { type } = facts;
  let { colour } = facts;
  if (type === null) problem("type", "missing");
  else {
    // the appellation's own rules allow one type only
    const kind = appellation ? APPELLATION_KINDS.get(placeKey(appellation)) : undefined;
    if (kind && kind !== type) problem("type", "contradiction");
    const own = (WINE_COLOURS as readonly string[]).includes(type) ? (type as WineColour) : null;
    if (own && colour !== null && colour !== own) problem("colour", "contradiction");
    colour = own ?? colour;
  }
  if (colour === null) problem("colour", "missing");

  if (said !== null && producer !== null && type !== null && colour !== null) {
    const names = [producer, givenRegion, appellation];
    if (!colourFits(coloursSaid(words(said), names), colour)) problem("colour", "contradiction");
    // "Brut Nature" is no still wine: the label's rule, on the name alone
    const nameless = { producer, name: producer, region: givenRegion, appellation };
    const wine = asSummary({ ...nameless, type, colour, countryCode: country ?? "" });
    if (textContradiction([words(said)], wine, country) === "contradiction")
      problem("type", "contradiction");
  }

  if (
    problems.length > 0 ||
    producer === null ||
    said === null ||
    type === null ||
    colour === null ||
    vintage === null ||
    country === null ||
    at === null ||
    facts.volumeMl === null
  )
    return { ok: false, problems };

  const name = nameWithoutVintage(said, vintage);
  return {
    ok: true,
    identity: {
      rules: IDENTITY_RULES,
      producer,
      name,
      region: givenRegion ?? derived.region,
      appellation,
      release,
      countryCode: country,
      type,
      colour,
      vintage,
      volumeMl: facts.volumeMl,
      match: {
        producer: normalizeText(producer),
        name: matchText(name),
        place: at,
        release: release ? matchText(release) : null,
      },
    },
  };
}

/**
 * Where the label's own text says something else than the identity: another colour or country, a word for a reserve, the
 * sweetness or the age that the identity lacks, an edition, another year, or a release that is not printed. The text is
 * only read, never kept. Without a text nothing was compared, and that is a problem too.
 */
export function labelProblems(
  identity: CheckedWineIdentity,
  labelText: string,
  now: Date,
): IdentityProblem[] {
  const lines = printedLines(labelText);
  if (lines.length === 0) return [{ field: "name", reason: "no_text" }];
  const problems: IdentityProblem[] = [];
  const wine = asSummary(identity);
  const printed = lines.flat();
  const why = textContradiction(lines, wine, identity.countryCode);
  const said = coloursSaid(printed, [wine.producer, wine.name, wine.region]);
  if (!colourFits(said, identity.colour))
    problems.push({ field: "colour", reason: "label_contradicts" });
  else if (why === "contradiction") problems.push({ field: "type", reason: "label_contradicts" });
  else if (why === "qualifier" || otherStyle(printed, identity))
    problems.push({ field: "name", reason: "label_says_more" });
  const dated = identity.type === "sparkling" ? cellarDates(lines).rest : lines;
  const year = vintageFromLabel(dated, wine, now);
  if (year !== null && year !== identity.vintage)
    problems.push({ field: "vintage", reason: "label_contradicts" });
  if (
    identity.release &&
    !` ${printed.join(" ")} `.includes(` ${normalizeText(identity.release)} `)
  )
    problems.push({ field: "release", reason: "not_on_label" });
  else if (lines.some((line) => otherEdition(line, identity)))
    problems.push({ field: "release", reason: "label_says_more" });
  return problems;
}

/** "100% Chardonnay" and "Limited release of 5000 bottles" hold a number, and name no edition. */
const PERCENTAGE = /\d+(?:[.,]\d+)?\s*%/g;
const PRINT_RUN = new RegExp(
  "\\b(?:(?:very|limited|limitierte|limitee?|limitada|limitata|beperkte|release|edition|edicion|edizione|editie" +
    "|production|produccion|produzione|bottling|series?|tirage|tiratura|auflage|oplage) ){0,4}" +
    "(?:(?:of|to|a|de|di|von|auf|van|only|just|nur) ){0,2}(?:\\d{1,3}(?: \\d{3})*|\\d{4,6})" +
    "(?: (?:individually )?numbered)? (?:bottles|magnums|bouteilles|botellas|bottiglie|garrafas|flaschen|flessen)\\b",
  "g",
);
const printedLines = (text: string): string[][] =>
  labelLines((text ?? "").replace(PERCENTAGE, " "))
    .map((line) => line.join(" ").replace(PRINT_RUN, " ").split(" ").filter(Boolean))
    .filter((line) => line.length > 0);

/** Whether the label has a sweetness or an age that the identity does not: a "Sec" whose label says "Demi-Sec". */
function otherStyle(printed: readonly string[], identity: CheckedWineIdentity): boolean {
  const fortified = identity.type === "fortified";
  const said = styleTerms(printed, fortified);
  const fields = [
    identity.producer,
    identity.name,
    identity.region,
    identity.appellation,
    identity.release,
  ].map(words);
  const own = new Set(fields.flatMap((field) => [...styleTerms(field, fortified)]));
  // "Tawny 10" and "10 years old"
  const numbers = new Set(fields.flat());
  const more = [...said].filter(
    (term) =>
      term !== "brut" &&
      !own.has(term) &&
      !(term.endsWith(" years") && numbers.has(term.split(" ")[0]!)),
  );
  // a plain "Brut" says something only beside a name with another sweetness that the label does not have
  const other = [...own].filter((term) => term !== "brut" && !term.endsWith(" years"));
  const plain =
    identity.type === "sparkling" &&
    said.has("brut") &&
    !own.has("brut") &&
    other.length > 0 &&
    !other.some((term) => said.has(term));
  return more.length > 0 || plain;
}

const EDITION = new Set(
  "edition editions edicion edicio edizione edicao editie ausgabe".split(" "),
);
/** With a number behind them these name one too; without one they say nothing. */
const NUMBERED = new Set("release batch lot lote lotto cuvee".split(" "));
const NUMBER_SIGN = new Set("n no nr num numero nummer number".split(" "));

/** Whether a line names an edition or a numbered release that the identity does not have: "Edición 172". */
function otherEdition(line: readonly string[], identity: CheckedWineIdentity): boolean {
  const own = new Set([identity.producer, identity.name, identity.release].flatMap(words));
  return line.some((word, i) => {
    const edition = EDITION.has(word);
    if (!edition && !NUMBERED.has(word)) return false;
    const rest = line.slice(i + (NUMBER_SIGN.has(line[i + 1] ?? "") ? 2 : 1));
    const end = rest.findIndex((t) => !/^\d+$/.test(t));
    const digits = rest.slice(0, end < 0 ? undefined : end);
    if (word.startsWith("lot") && digits.join("").length >= 5) return false; // a lot code
    // "172ème édition"
    const number = digits[0] ?? (edition ? /^\d+/.exec(line[i - 1] ?? "")?.[0] : undefined);
    if (number === String(identity.vintage)) return false;
    if (number !== undefined) return ![...own].some((w) => /^\d+/.exec(w)?.[0] === number);
    return edition && ![...own].some((w) => EDITION.has(w));
  });
}

/** A release that is no more than "Dégorgé en mars 2023". */
function onlyCellarDate(said: readonly string[]): boolean {
  if (!CELLAR_WORDS.has(said[0] ?? "") || said.some((w) => EDITION.has(w) || NUMBERED.has(w)))
    return false;
  const [left] = cellarDates([said]).rest;
  return left!.length < said.length && left!.at(-1) !== said.at(-1);
}

/** Whether both labels print a base year, a tirage or a disgorgement, and not the same one. */
function otherCellarDate(a: string, b: string): boolean {
  const [x, y] = [a, b].map((text) => cellarDates(labelLines(text)).dates);
  return [...x!].some(([kind, date]) => y!.has(kind) && y!.get(kind) !== date);
}

/**
 * One text for the whole identity, to look it up by. Two identities are `same` exactly when these are equal, unless the
 * labels were compared too: a printed disgorgement is no part of the identity.
 */
export const identityKey = (i: CheckedWineIdentity): string =>
  JSON.stringify([
    i.rules,
    i.match.producer,
    i.match.name,
    i.countryCode,
    i.match.place,
    i.type,
    i.colour,
    i.vintage,
    i.volumeMl,
    i.match.release,
  ]);

export type IdentityVerdict = "same" | "different" | "unresolved";
export interface IdentityComparisonResult {
  verdict: IdentityVerdict;
  /** The first field that decided it; null when they are the same, or made by different rules. */
  field: IdentityField | null;
  reason:
    | "equal"
    | "rules_differ"
    | "incomplete"
    | "other_value"
    | "other_wine"
    /** The same wine written another way, or a slipped letter: a person or a verified alias decides. */
    | "other_spelling"
    /** Known of the one and not of the other, or one place inside the other. */
    | "less_precise";
}

/**
 * Whether two wines are exactly the same. A field that is known on both sides and differs always decides, however alike
 * the names are; "unresolved" never counts as the same. With the text of both labels, a sparkling wine that prints
 * another base year or disgorgement on each is unresolved; one that only one of them prints says nothing.
 */
export function compareIdentities(
  a: IdentityResult,
  b: IdentityResult,
  labels?: { a: string; b: string },
): IdentityComparisonResult {
  const answer = (
    verdict: IdentityVerdict,
    field: IdentityField | null,
    reason: IdentityComparisonResult["reason"],
  ): IdentityComparisonResult => ({ verdict, field, reason });
  if (!a.ok) return answer("unresolved", a.problems[0]?.field ?? null, "incomplete");
  if (!b.ok) return answer("unresolved", b.problems[0]?.field ?? null, "incomplete");
  const x = a.identity;
  const y = b.identity;
  if (x.rules !== y.rules) return answer("unresolved", null, "rules_differ");

  const differing: Array<[IdentityField, boolean]> = [
    ["vintage", x.vintage !== y.vintage],
    ["size", x.volumeMl !== y.volumeMl],
    ["type", x.type !== y.type],
    ["colour", x.colour !== y.colour],
    ["country", x.countryCode !== y.countryCode],
  ];
  for (const [field, differs] of differing)
    if (differs) return answer("different", field, "other_value");

  const raw = identityRelation(x, y).relation;
  const written = raw === "same" ? raw : identityRelation(inFull(x), inFull(y)).relation;
  const relation = raw !== "same" && written === "same" ? "variant" : written;
  if (relation === "different_producer") return answer("different", "producer", "other_wine");
  if (relation.startsWith("different")) return answer("different", "name", "other_wine");
  const [p, q] = [x.match.place, y.match.place];
  if (p !== q && contradict(x.countryCode, p, q))
    return answer("different", "place", "other_value");
  const [r, s] = [x.match.release, y.match.release];
  if (r !== s && r && s && !sameNumbers(r, s)) return answer("different", "release", "other_value");

  if (relation !== "same")
    return answer(
      "unresolved",
      x.match.producer === y.match.producer ? "name" : "producer",
      "other_spelling",
    );
  if (p !== q) return answer("unresolved", "place", "less_precise");
  if (r !== s) return answer("unresolved", "release", r && s ? "other_spelling" : "less_precise");
  if (labels && x.type === "sparkling" && otherCellarDate(labels.a, labels.b))
    return answer("unresolved", "release", "other_value");
  return answer("same", null, "equal");
}

/** "Ch. Margaux" and "Château Margaux" may well be one wine: that is for a person, and never "another". */
const SHORT: Readonly<Record<string, string>> = {
  ch: "chateau",
  cht: "chateau",
  chat: "chateau",
  dom: "domaine",
  st: "saint",
  ste: "sainte",
  bod: "bodegas",
  wgt: "weingut",
};
const inFull = (wine: CheckedWineIdentity) => {
  const full = (text: string) =>
    text.replace(/\p{L}+\.?/gu, (w) => SHORT[normalizeText(w)] ?? w).trim();
  return { producer: full(wine.producer), name: full(wine.name) };
};

const contradict = (countryCode: string, p: string, q: string) =>
  placeContradicts({ countryCode, region: p, appellation: q }) ||
  placeContradicts({ countryCode, region: q, appellation: p });

/** "Edition 172" and "172ème édition": the same number said another way. */
function sameNumbers(a: string, b: string): boolean {
  const numbers = (text: string) => (text.match(/\d+/g) ?? []).join(" ");
  return numbers(a) !== "" && numbers(a) === numbers(b);
}
