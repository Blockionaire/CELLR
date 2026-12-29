import type { WineType } from "./cellar";
import { grapeNamed, likelyGrape, readGrapes, splitGrapes, WHITE_GRAPES } from "./grapes";
import { notAMaker, type NotAMaker } from "./maker-name";
import type { DraftFields } from "./scan-provenance";
import { placeIssue, type PlaceIssue } from "./wine-places";
import { kindOfAppellation } from "./wine-type-hint";

/**
 * WHAT TO LOOK AT IN A WINE'S FIELDS, one rule set for a label that was read and a wine typed by hand, on the website, in
 * the app and on the server. Pure, no AI, and it works without a connection.
 *
 * - Only what cannot be (`impossible`: a vintage in the future) stops a save. Everything else is a question the person may
 *   leave as it is: people own unusual wines, and our lists are not complete.
 * - Silence is the answer to doubt. A name we do not know is never called wrong; the screens say so with the field.
 * - `fix` is what one tap puts right. It is offered and never applied.
 */
export type FieldCheck = {
  level: "check" | "impossible";
  /** The fields as they are after one tap; null when only the person can say it. */
  fix: Partial<DraftFields> | null;
} & (
  | { field: "producer"; kind: "notAMaker"; what: NotAMaker; value: string }
  | { field: "countryCode" | "region"; kind: "place"; issue: PlaceIssue }
  | { field: "type"; kind: "type"; from: "appellation" | "grape"; because: string; use: WineType }
  | { field: "grapes"; kind: "slip"; written: string; use: string }
  | { field: "year"; kind: "future" | "old"; year: number }
);

/** The youngest vintage there can be today, wherever the person is: the year it is in the first time zone. */
export const latestVintage = (now: Date = new Date()): number =>
  new Date(now.getTime() + 14 * 60 * 60 * 1000).getUTCFullYear();

/** Older than this is asked about: such bottles exist, but a slip of the pen is likelier. */
const OLD = 1900;

/**
 * The kinds that do not go with an appellation that has one kind only. The others are left alone: a white from the
 * Sauternes grapes, a rosé Champagne, an orange wine under a white's name, a sparkling Barbera d'Asti.
 */
const NOT_BESIDE: Partial<Record<WineType, readonly WineType[]>> = {
  red: ["white", "rose", "orange"],
  white: ["red", "rose", "sparkling"],
  rose: ["red", "white", "sparkling", "orange"],
  sparkling: ["red", "white", "orange", "dessert", "fortified"],
  dessert: ["red", "rose", "sparkling", "fortified"],
};

const WHITE: ReadonlySet<string> = new Set(WHITE_GRAPES);

export type CheckedFields = DraftFields & { year?: number | null | undefined };

/** Everything to look at, in the order of the form. */
export function checkFields(fields: CheckedFields, now: Date = new Date()): FieldCheck[] {
  return [
    producerCheck(fields),
    typeCheck(fields),
    placeCheck(fields),
    ...grapeSlips(fields),
    vintageCheck(fields.year, now),
  ].filter((c): c is FieldCheck => c !== null);
}

function producerCheck(fields: DraftFields): FieldCheck | null {
  const value = fields.producer.trim();
  const what = notAMaker(value);
  if (!what) return null;
  // a grape or a place goes where it belongs, when nothing stands there yet
  const empty = (text: string | undefined) => (text ?? "").trim() === "";
  const fix =
    what === "grape" && empty(fields.grapes)
      ? { producer: "", grapes: value }
      : what === "place" && empty(fields.region) && empty(fields.appellation)
        ? { producer: "", region: value }
        : { producer: "" };
  return { field: "producer", kind: "notAMaker", level: "check", what, value, fix };
}

function typeCheck(fields: DraftFields): FieldCheck | null {
  const { type, appellation } = fields;
  if (!type) return null;
  const kind = kindOfAppellation({ ...fields, appellation: appellation ?? null });
  const check = (from: "appellation" | "grape", because: string, use: WineType): FieldCheck => ({
    field: "type",
    kind: "type",
    level: "check",
    from,
    because,
    use,
    fix: { type: use },
  });
  if (kind)
    return NOT_BESIDE[kind]?.includes(type)
      ? check("appellation", appellation!.trim(), kind)
      : null;
  // white grapes only make no red wine; red ones may make any other
  const { names, unknown } = readGrapes(fields.grapes ?? "");
  return type === "red" &&
    unknown.length === 0 &&
    names.length > 0 &&
    names.every((g) => WHITE.has(g))
    ? check("grape", names.join(", "), "white")
    : null;
}

function placeCheck(fields: DraftFields): FieldCheck | null {
  const issue = placeIssue(fields);
  return (
    issue && {
      field: issue.field,
      kind: "place",
      level: "check",
      issue,
      fix: issue.options.length === 1 ? { [issue.field]: issue.options[0]! } : null,
    }
  );
}

function grapeSlips(fields: DraftFields): FieldCheck[] {
  const written = splitGrapes(fields.grapes ?? "");
  return written.flatMap((slip): FieldCheck[] => {
    const use = grapeNamed(slip) === null ? likelyGrape(slip) : null;
    if (!use) return [];
    const grapes = written.map((g) => (g === slip ? use : g)).join(", ");
    return [{ field: "grapes", kind: "slip", level: "check", written: slip, use, fix: { grapes } }];
  });
}

/** Whether there can be such a vintage; null for one that can be, and for none. */
export function vintageCheck(
  year: number | null | undefined,
  now: Date = new Date(),
): Extract<FieldCheck, { field: "year" }> | null {
  if (year === null || year === undefined) return null;
  if (year > latestVintage(now))
    return { field: "year", kind: "future", level: "impossible", year, fix: null };
  return year < OLD ? { field: "year", kind: "old", level: "check", year, fix: null } : null;
}
