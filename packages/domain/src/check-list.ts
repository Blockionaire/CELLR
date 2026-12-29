import { normalizeText, type WineSummary, type WineType } from "./cellar";
import { checkFields, type CheckedFields, type FieldCheck } from "./field-checks";
import { grapeNotes, readGrapes } from "./grapes";
import type { NewWineField } from "./scan-provenance";
import { knownPlace, placeKey } from "./wine-places";
import { kindOfAppellation } from "./wine-type-hint";

/**
 * WHAT WAS CHECKED OF A BOTTLE BEFORE IT IS ADDED, line by line, for the short list the app and the website show. Each
 * line is the outcome of a check that was really done with these fields: what could not be checked says so ("we don't
 * know this region"), and is never ticked. Only `impossible` keeps a bottle from being added.
 */
export type CheckState = "ok" | "check" | "unknown" | "impossible";

export interface CheckLine {
  key: "label" | "maker" | "type" | "place" | "grapes" | "year" | "cellar";
  state: CheckState;
  /** The field to go to; null when there is nothing to change. */
  field: NewWineField | "year" | null;
  /** The sentence of a field's own check, or one of the list's (`addBottle.checkList.*`), with what it names. */
  says:
    | { check: FieldCheck }
    | { text: CheckText; values?: Record<string, string | number> }
    /** Grapes the list does not have: the same sentence as at the field. */
    | { unknownGrapes: readonly string[] };
}

export type CheckText =
  | "labelRead"
  | "labelHard"
  | "labelUnread"
  | "makerOk"
  | "makerMissing"
  | "nameMissing"
  | "typeOk"
  | "typeMissing"
  | "placeOk"
  | "placeNone"
  | "placeUnknown"
  | "grapesOk"
  | "grapesNone"
  | "yearOk"
  | "yearNone"
  | "yearMissing"
  | "yearHard"
  | "cellarNew"
  | "cellarHas"
  | "cellarNear"
  | "cellarUnknown";

/** Whether the household has this wine: `unknown` while its cellar is not loaded. */
export type InCellar = { kind: "unknown" | "new" | "near" } | { kind: "has"; bottles: number };

export interface CheckInput {
  /** The new wine as filled in; null when a wine that exists was chosen (its own fields are not judged here). */
  fields: CheckedFields | null;
  /** How the label was read; null without a photo. */
  label: "read" | "hard" | "unread" | null;
  /** The vintage: null for none (NV), undefined while there is no answer yet. */
  year: number | null | undefined;
  /** The vintage is asked on a later step (the website's new wine): no line for it yet. */
  yearLater?: boolean;
  /** The vintage was hard to read and nobody confirmed it yet. */
  yearUnsure?: boolean;
  /** Null when it cannot be said yet: a wine without a producer or a name. */
  inCellar: InCellar | null;
}

const LABEL = { read: "labelRead", hard: "labelHard", unread: "labelUnread" } as const;
const CELLAR = { new: "cellarNew", near: "cellarNear", unknown: "cellarUnknown" } as const;

export function checkListOf(input: CheckInput, now: Date = new Date()): CheckLine[] {
  const { fields, label, year, inCellar } = input;
  const checks = checkFields(
    { ...(fields ?? { producer: "", name: "", type: null, countryCode: "", region: "" }), year },
    now,
  );
  const flagged = (...of: FieldCheck["field"][]) => checks.find((c) => of.includes(c.field));
  const line = (
    key: CheckLine["key"],
    state: CheckState,
    text: CheckText,
    field: CheckLine["field"] = null,
    values?: Record<string, string | number>,
  ): CheckLine => ({ key, state, field, says: values ? { text, values } : { text } });
  const asked = (key: CheckLine["key"], check: FieldCheck): CheckLine => ({
    key,
    state: check.level,
    field: check.field,
    says: { check },
  });
  const lines: CheckLine[] = [];
  if (label)
    lines.push(
      line("label", label === "read" ? "ok" : label === "hard" ? "check" : "unknown", LABEL[label]),
    );

  if (fields) {
    const maker = flagged("producer");
    lines.push(
      !fields.producer.trim()
        ? line("maker", "check", "makerMissing", "producer")
        : maker
          ? asked("maker", maker)
          : !fields.name.trim()
            ? line("maker", "check", "nameMissing", "name")
            : line("maker", "ok", "makerOk"),
    );
    const type = flagged("type");
    if (!fields.type) lines.push(line("type", "check", "typeMissing", "type"));
    else if (type) lines.push(asked("type", type));
    else if (typeCompared(fields, fields.type)) lines.push(line("type", "ok", "typeOk"));
    lines.push(placeLineOf(fields, flagged("countryCode", "region"), line, asked));
    const slip = flagged("grapes");
    const { names } = readGrapes(fields.grapes ?? "");
    const { unknown } = grapeNotes(fields.grapes ?? "", false);
    lines.push(
      slip
        ? asked("grapes", slip)
        : unknown.length > 0
          ? {
              key: "grapes",
              state: "unknown",
              field: "grapes",
              says: { unknownGrapes: unknown },
            }
          : names.length > 0
            ? line("grapes", "ok", "grapesOk", null, { count: names.length })
            : line("grapes", "unknown", "grapesNone"),
    );
  }

  const vintage = flagged("year");
  if (!input.yearLater)
    lines.push(
      year === undefined
        ? line("year", "check", "yearMissing", "year")
        : vintage
          ? asked("year", vintage)
          : year === null
            ? line("year", "ok", "yearNone")
            : input.yearUnsure
              ? line("year", "check", "yearHard", "year", { year: String(year) })
              : line("year", "ok", "yearOk", null, { year: String(year) }),
    );
  if (inCellar)
    lines.push(
      inCellar.kind === "has"
        ? line("cellar", "ok", "cellarHas", null, { count: inCellar.bottles })
        : line(
            "cellar",
            inCellar.kind === "new" ? "ok" : inCellar.kind === "near" ? "check" : "unknown",
            CELLAR[inCellar.kind],
          ),
    );
  return lines;
}

/** Whether there was anything to hold the kind against: an appellation with one kind, or a known grape beside a red. */
function typeCompared(fields: CheckedFields, type: WineType): boolean {
  if (kindOfAppellation({ ...fields, appellation: fields.appellation ?? null })) return true;
  return type === "red" && readGrapes(fields.grapes ?? "").names.length > 0;
}

function placeLineOf(
  fields: CheckedFields,
  check: FieldCheck | undefined,
  line: (
    key: CheckLine["key"],
    state: CheckState,
    text: CheckText,
    field?: CheckLine["field"],
  ) => CheckLine,
  asked: (key: CheckLine["key"], check: FieldCheck) => CheckLine,
): CheckLine {
  if (check) return asked("place", check);
  const names = [fields.region, fields.appellation ?? ""].filter((name) => placeKey(name) !== "");
  if (!fields.countryCode.trim() || names.length === 0)
    return line("place", "unknown", "placeNone");
  // each name was held against the country, or it was not checked
  return names.every((name) => knownPlace(name)?.countries.includes(fields.countryCode.trim()))
    ? line("place", "ok", "placeOk")
    : line("place", "unknown", "placeUnknown");
}

/** How many lines ask for a look: what the list says first, and what stands on a photo's card in a batch. */
export const toLookAt = (lines: readonly CheckLine[]): number =>
  lines.filter((l) => l.state === "check" || l.state === "impossible").length;

/**
 * Whether the household has this wine, for the check list. Null when there is no answer to give yet: a new wine
 * without a producer or a name. `near`: how many of theirs it nearly is (near-wine.ts, `nearlyOwn`).
 */
export function inCellarOf(
  wine: Pick<WineSummary, "producer" | "name"> & { id?: string; type: WineSummary["type"] | null },
  own: {
    wines: readonly WineSummary[];
    bottles: ReadonlyMap<string, number>;
    loaded: boolean;
  },
  near = 0,
): InCellar | null {
  if (!wine.producer.trim() || !wine.name.trim()) return null;
  const key = (w: Pick<WineSummary, "producer" | "name">) =>
    `${normalizeText(w.producer)}|${normalizeText(w.name)}`;
  const same = own.wines.filter((w) =>
    wine.id ? w.id === wine.id : w.type === wine.type && key(w) === key(wine),
  );
  const bottles = same.reduce((n, w) => n + (own.bottles.get(w.id) ?? 0), 0);
  if (bottles > 0) return { kind: "has", bottles };
  if (near > 0) return { kind: "near" };
  return { kind: own.loaded ? "new" : "unknown" };
}
