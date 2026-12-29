import { normalizeText, WINE_COUNTRIES } from "./cellar";
import type { CatalogSearchHit } from "./catalog-search";
import type { LabelFacts } from "./scan";
import { sameName, WINE_FIELDS, type DraftFields, type WineField } from "./scan-provenance";
import { knownPlace } from "./wine-places";

/**
 * USING AN EXTERNAL SOURCE'S RECORD FOR A NEW WINE, field by field. The person says which record it may be; it then
 * fills in only what the label did not say, and is compared with everything the label did say. A reading is never
 * overwritten: where the two differ, both are shown and the person decides. The vintage is never taken from a record.
 */

/** What the record says for each field of a wine; "" and null where it says nothing CELLR can use. */
export const fieldsOfHit = (
  hit: CatalogSearchHit,
): Pick<DraftFields, "producer" | "name" | "type" | "countryCode" | "region"> => ({
  producer: hit.producer,
  name: hit.name,
  type: hit.type,
  countryCode: (WINE_COUNTRIES as readonly string[]).includes(hit.countryCode ?? "")
    ? hit.countryCode!
    : "",
  region: hit.region ?? "",
});

const blank = (value: string | null | undefined) => (value ?? "").trim() === "";

/**
 * The fields with the record's values where the label said nothing: an empty field, or a producer or name that is still
 * the stand-in the review started with (the only name on the label as its producer, the appellation as the wine's
 * name). A region is only filled in when it is empty: the appellation standing there may well be the region ("Rioja").
 * `start`: the fields as the review started them from `facts`.
 */
export function fillFromRecord(
  fields: DraftFields,
  start: DraftFields,
  facts: LabelFacts | null,
  hit: CatalogSearchHit,
): DraftFields {
  const record = fieldsOfHit(hit);
  const text = (field: "producer" | "name", read: string | null | undefined) => {
    const standIn = blank(read) && fields[field] === start[field];
    return !blank(record[field]) && (blank(fields[field]) || standIn)
      ? record[field]
      : fields[field];
  };
  return {
    ...fields,
    producer: text("producer", facts?.producer),
    name: text("name", facts?.name),
    type: fields.type ?? record.type,
    countryCode: blank(fields.countryCode) ? record.countryCode : fields.countryCode,
    region: blank(fields.region) ? record.region : fields.region,
  };
}

export interface RecordDifference {
  field: WineField;
  /** What the record says. */
  value: string;
}

/**
 * Where the fields and the record say something else. A spelling, an estate word or the producer's name around a name is
 * no difference; a region is one only when both are known and lie in different regions.
 */
export function recordDifferences(fields: DraftFields, hit: CatalogSearchHit): RecordDifference[] {
  const record = fieldsOfHit(hit);
  const differs: Record<WineField, () => boolean> = {
    producer: () => !sameName(fields.producer, record.producer),
    name: () => !sameName(fields.name, record.name, [fields.producer, record.producer]),
    type: () => fields.type !== record.type,
    countryCode: () => fields.countryCode !== record.countryCode,
    region: () => {
      const [ours, theirs] = [knownPlace(fields.region), knownPlace(record.region)];
      if (!ours?.region || !theirs?.region || ours.word || theirs.word) return false;
      return normalizeText(ours.region) !== normalizeText(theirs.region);
    },
  };
  return (["producer", "name", "type", "countryCode", "region"] as const).flatMap((field) =>
    !blank(fields[field]) && !blank(record[field]) && differs[field]()
      ? [{ field, value: record[field]! }]
      : [],
  );
}

/**
 * An external source's record the person used for the new wine. `before`: the fields that hold its values now, with
 * what each held before, so that going on without it puts back exactly that. A field the person changed since is
 * theirs, also when they typed the same words.
 */
export interface UsedRecord {
  id: string;
  before: Partial<Pick<DraftFields, WineField>>;
}

/** The fields that hold the record's values now. */
export const filledBy = (record: UsedRecord | null): WineField[] =>
  record ? WINE_FIELDS.filter((f) => f in record.before) : [];

/** The record to credit: the one used, while something of it is in the fields. */
export const creditOf = (record: UsedRecord | null): string | null =>
  filledBy(record).length > 0 ? record!.id : null;

/** The record used after the fields changed: `given` says which from now on; left out, less what the person changed. */
export function recordAfter(
  now: UsedRecord | null,
  was: DraftFields,
  fields: DraftFields,
  given?: UsedRecord | null,
): UsedRecord | null {
  if (given !== undefined || !now) return given ?? null;
  const kept = filledBy(now).filter((f) => fields[f] === was[f]);
  return { id: now.id, before: Object.fromEntries(kept.map((f) => [f, now.before[f]])) };
}

/** The fields with this record used: only what the label did not say is filled in. */
export function fillRecord(
  fields: DraftFields,
  start: DraftFields,
  facts: LabelFacts | null,
  hit: CatalogSearchHit,
): { fields: DraftFields; record: UsedRecord } {
  const filled = fillFromRecord(fields, start, facts, hit);
  const changed = WINE_FIELDS.filter((f) => filled[f] !== fields[f]);
  return {
    fields: filled,
    record: { id: hit.recordId!, before: Object.fromEntries(changed.map((f) => [f, fields[f]])) },
  };
}

/** One value of the record taken over where it said something else than the fields. */
export function takeFromRecord(
  fields: DraftFields,
  record: UsedRecord,
  field: WineField,
  hit: CatalogSearchHit,
): { fields: DraftFields; record: UsedRecord } {
  return {
    fields: { ...fields, [field]: fieldsOfHit(hit)[field] },
    record: { id: record.id, before: { [field]: fields[field], ...record.before } },
  };
}

/** The fields without the record again: each that holds a value of it gets back what it held before. */
export const withoutRecord = (fields: DraftFields, record: UsedRecord): DraftFields => ({
  ...fields,
  ...record.before,
});
