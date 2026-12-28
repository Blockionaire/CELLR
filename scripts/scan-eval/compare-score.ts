import { grapeNamed, knownPlace, normalizeText } from "@cellr/domain";
import { z } from "zod";
import { canonicalType, countryCode, matchName, type Got } from "./score";

/**
 * Scoring for the side-by-side (compare.ts). score.ts says right or not; here a value the label does not carry is told
 * apart from a value that is not true, and an empty field from a wrong one: an empty field costs the person a few taps,
 * a wrong one ends up in their cellar. The two are never added together. Pure functions only.
 */

// ---- The answer key ----------------------------------------------------------------------------------------------

const Value = z.union([z.string(), z.number(), z.array(z.string()), z.null()]);
const Printed = z.object({ value: Value, sure: z.boolean() });
const True = Printed.extend({
  /** Other ways to write the same true value. */
  accept: z.array(z.union([z.string(), z.number(), z.array(z.string())])).optional(),
  /** Answers agreed beforehand to be neither right nor wrong, for every reader. */
  unjudged: z.array(z.string()).optional(),
});
const Entry = z.object({ printed: Printed, true: True });
export type KeyEntry = z.infer<typeof Entry>;

export const COMPARED = [
  "producer",
  "name",
  "vintage",
  "type",
  "country",
  "region",
  "appellation",
  "grapes",
] as const;
export type Compared = (typeof COMPARED)[number];

const Key = z.object({
  photos: z.array(z.object({ photo: z.number().int(), fields: z.record(z.string(), Entry) })),
});
export type KeyPhoto = Record<Compared, KeyEntry>;

/** By photo number: for each field what is printed and what is true. */
export function parseKey(json: unknown): Map<number, KeyPhoto> {
  const key = new Map<number, KeyPhoto>();
  for (const { photo, fields } of Key.parse(json).photos) {
    const missing = COMPARED.filter((f) => !fields[f]);
    if (missing.length > 0)
      throw new Error(`Photo ${photo} has no ${missing.join(", ")} in the key.`);
    if (key.has(photo)) throw new Error(`Photo ${photo} is in the key twice.`);
    key.set(photo, fields as KeyPhoto);
  }
  return key;
}

// ---- One field ---------------------------------------------------------------------------------------------------

/**
 * - `right`: what the label says;
 * - `added`: true, but not printed (the model knew it, or our own table did);
 * - `missed`: printed, and nothing was given;
 * - `empty`: nothing printed, nothing given;
 * - `wrong`: neither printed nor true;
 * - `unjudged`: the key itself is not sure of the truth, and the label does not settle it.
 */
export const VERDICTS = ["right", "added", "missed", "empty", "wrong", "unjudged"] as const;
export type Verdict = (typeof VERDICTS)[number];

type One = string | number;

/** The words the law puts around an appellation's name. */
const LEGAL = new Set(
  "appellation controlee protegee aoc aop doc docg dop do doca doq igt igp pdo pgi ava dac denominazione denominacion denominacao di de origine origen origem controllata garantita protetta protegida calificada controlada".split(
    " ",
  ),
);
const nameOfPlace = (text: string) =>
  // (D.O. and D.O.C.G. as one word)
  normalizeText(
    text.replace(/\b(?:\p{L}{1,2}\.){2,}/gu, (short) => `${short.replaceAll(".", "")} `),
  )
    .split(" ")
    .filter((w) => !LEGAL.has(w))
    .join(" ");

/** The legal form of a company at the end of its name says nothing about which producer it is. */
const COMPANY =
  /(?: (?:gmbh|ag|kg|s ?a ?r ?l|s ?r ?l|s ?p ?a|s ?l ?u?|s ?a ?s?|s ?c ?e ?a|e ?a ?r ?l|gaec|b ?v|n ?v|lda|ltda?|inc|llc|co))+$/;
const withoutCompany = (text: string) => normalizeText(text).replace(COMPANY, "");

function same(field: Exclude<Compared, "grapes">, expected: One, got: One): boolean {
  if (field === "vintage") return Number(expected) === Number(got);
  const a = String(expected);
  const b = String(got);
  switch (field) {
    case "type":
      return canonicalType(a) === canonicalType(b);
    case "country":
      return (countryCode(a) ?? a) === (countryCode(b) ?? b);
    case "appellation":
      return nameOfPlace(a) === nameOfPlace(b);
    case "region": {
      // "Burgundy" for Bourgogne; and a place in the region says the region too
      const region = knownPlace(a)?.region;
      return matchName(a, b).ok || (!!region && region === knownPlace(b)?.region);
    }
    case "producer":
      return matchName(withoutCompany(a), withoutCompany(b)).ok;
    default:
      return matchName(a, b).ok;
  }
}

const grape = (g: string) => grapeNamed(g) ?? normalizeText(g);
const list = (value: z.infer<typeof Value>): string[] =>
  value === null ? [] : Array.isArray(value) ? value : [String(value)];

function judgeGrapes(entry: KeyEntry, given: readonly string[]): Verdict {
  const printed = list(entry.printed.value).map(grape);
  const known = new Set([
    ...printed,
    ...[entry.true.value, ...(entry.true.accept ?? [])].flatMap((v) => list(v as never)).map(grape),
  ]);
  const got = given.map(grape);
  if (got.length === 0) return printed.length > 0 ? "missed" : "empty";
  if (got.some((g) => !known.has(g)))
    return !entry.true.sure && printed.length === 0 ? "unjudged" : "wrong";
  // some of the printed ones are not there
  if (printed.some((g) => !got.includes(g))) return "missed";
  return printed.length > 0 && got.every((g) => printed.includes(g)) ? "right" : "added";
}

export function judge(
  field: Compared,
  entry: KeyEntry,
  given: One | null | readonly string[],
): Verdict {
  if (field === "grapes") return judgeGrapes(entry, (given ?? []) as readonly string[]);
  const printed = entry.printed.value as One | null;
  if (given === null) return printed !== null ? "missed" : "empty";
  const got = given as One;
  const exact = normalizeText(String(got));
  if (entry.true.unjudged?.some((v) => normalizeText(v) === exact)) return "unjudged";
  if (printed !== null && same(field, printed, got)) return "right";
  const truths = [entry.true.value, ...(entry.true.accept ?? [])].filter(
    (v): v is One => v !== null && !Array.isArray(v),
  );
  // (printed another way than the key's own: "Bourgogne" for a label that says Burgundy)
  if (truths.some((t) => same(field, t, got))) return printed !== null ? "right" : "added";
  return !entry.true.sure && (printed === null || !entry.printed.sure) ? "unjudged" : "wrong";
}

export const givenFor = (got: Got | null, field: Compared): One | null | readonly string[] => {
  if (!got) return field === "grapes" ? [] : null;
  switch (field) {
    case "vintage":
      return got.year;
    case "country":
      return got.countryCode;
    default:
      return got[field];
  }
};

// ---- Many photos -------------------------------------------------------------------------------------------------

export interface Judged {
  photo: number;
  field: Compared;
  verdict: Verdict;
  given: string;
  /** Wrong, and the app points at it by itself: country, region and appellation contradict each other. */
  flagged: boolean;
}

export type Tally = Record<Compared, Record<Verdict, number>>;

export function tally(judged: readonly Judged[]): Tally {
  const counts = Object.fromEntries(
    COMPARED.map((f) => [f, Object.fromEntries(VERDICTS.map((v) => [v, 0]))]),
  ) as Tally;
  for (const j of judged) counts[j.field][j.verdict]++;
  return counts;
}

export const total = (t: Tally, verdict: Verdict) =>
  COMPARED.reduce((sum, f) => sum + t[f][verdict], 0);

/**
 * Whether a reader is better than today's, by the rule agreed before anything was measured: fewer wrong values, no
 * more wrong countries, and per field at most one printed value lost that today's reader did read. A difference of one
 * or two wrong values on this few photos can be chance, and is said to be.
 */
export function compareWithToday(today: Tally, other: Tally): { better: boolean; why: string[] } {
  const why: string[] = [];
  const fewer = total(today, "wrong") - total(other, "wrong");
  if (fewer <= 0) why.push(`not fewer wrong values (${total(other, "wrong")})`);
  if (other.country.wrong > today.country.wrong) why.push("more wrong countries");
  for (const f of COMPARED) {
    const lost = today[f].right - other[f].right;
    if (lost > 1) why.push(`${f}: ${lost} printed values lost`);
  }
  const better = why.length === 0;
  if (better && fewer <= 2) why.push(`only ${fewer} fewer wrong: can be chance`);
  return { better, why };
}
