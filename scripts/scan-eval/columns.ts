import {
  derivePlace,
  normalizeExtraction,
  placeContradicts,
  readGrapes,
  type RawExtraction,
} from "@cellr/domain";
import type { KeyPhoto, Judged } from "./compare-score";
import { COMPARED, givenFor, judge } from "./compare-score";
import { withEvidence, type LabelV3 } from "./label-v3";
import type { Got } from "./score";

/**
 * WHAT IS COMPARED. The readers (readers.ts) give one answer per photo; each column here is such an answer with some
 * of our own steps after it. So one paid answer is judged several times, and it shows what each step brings.
 */
export interface Column {
  name: string;
  what: string;
  /** Whose answers (a key of READERS). */
  reader: string;
  /** v3 only: values that are not in the copied words are left out. */
  evidence: boolean;
  /** The app's place rules and grape names (@cellr/domain). */
  rules: boolean;
}

const column = (
  name: string,
  reader: string,
  what: string,
  steps: Partial<Pick<Column, "evidence" | "rules">> = {},
): Column => ({ name, reader, what, evidence: true, rules: false, ...steps });

export const COLUMNS: readonly Column[] = [
  column("A", "A", "today: v2, gpt-6-luna"),
  column("A+", "A", "today with the place and grape rules", { rules: true }),
  column("B-", "B", "v3, gpt-6-luna, the bare answer", { evidence: false }),
  column("B", "B", "v3, gpt-6-luna"),
  column("C", "B", "v3, gpt-6-luna, with the rules", { rules: true }),
  column("D", "D", "v2, Claude Haiku 5.5"),
  column("D+", "D", "v2, Claude Haiku 5.5, with the rules", { rules: true }),
  column("E-", "E", "v3, Claude Haiku 5.5, the bare answer", { evidence: false }),
  column("E", "E", "v3, Claude Haiku 5.5"),
  column("F", "E", "v3, Claude Haiku 5.5, with the rules", { rules: true }),
  column("G", "G", "v3, gpt-6-luna thinking a little"),
  column("G+", "G", "v3, gpt-6-luna thinking a little, with the rules", { rules: true }),
];

/** What the person would find filled in, and whether the app points at the place by itself. */
export function filledIn(
  answer: unknown,
  prompt: "v2" | "v3",
  steps: Pick<Column, "evidence" | "rules">,
): { got: Got | null; flagged: boolean } {
  if (answer === null || answer === undefined) return { got: null, flagged: false };
  const raw =
    prompt === "v3"
      ? withEvidence(answer as LabelV3, steps.evidence).raw
      : (answer as RawExtraction);
  const facts = normalizeExtraction(raw);
  if (!facts) return { got: null, flagged: false };
  const read = facts.derived?.includes("countryCode") ? null : facts.countryCode;
  const got: Got = {
    producer: facts.producer,
    name: facts.name,
    year: facts.year,
    type: facts.type,
    countryCode: steps.rules ? facts.countryCode : read,
    region: facts.region,
    appellation: facts.appellation,
    grapes: facts.grapes,
  };
  if (!steps.rules) return { got, flagged: false };
  return {
    got: {
      ...got,
      region: got.region ?? derivePlace(got).region,
      // a grape we do not know is not saved
      grapes: readGrapes(got.grapes).names,
    },
    flagged: placeContradicts(got),
  };
}

const show = (value: ReturnType<typeof givenFor>) =>
  value === null || (Array.isArray(value) && value.length === 0)
    ? "(nothing)"
    : Array.isArray(value)
      ? value.join(", ")
      : String(value);

const PLACE = new Set(["country", "region", "appellation"]);

export function judgePhoto(
  photo: number,
  key: KeyPhoto,
  filled: ReturnType<typeof filledIn>,
): Judged[] {
  return COMPARED.map((field) => {
    const given = givenFor(filled.got, field);
    const verdict = judge(field, key[field], given);
    return {
      photo,
      field,
      verdict,
      given: show(given),
      flagged: verdict === "wrong" && filled.flagged && PLACE.has(field),
    };
  });
}
