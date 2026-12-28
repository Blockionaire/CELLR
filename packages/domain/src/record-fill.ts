import { normalizeText, WINE_COUNTRIES } from "./cellar";
import type { CatalogSearchHit } from "./catalog-search";
import type { LabelFacts } from "./scan";
import { sameName, type DraftFields, type WineField } from "./scan-provenance";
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
 * The fields with the record's values where the label said nothing: an empty field, or one that still holds a stand-in
 * the review started with (the only name on the label as its producer, the appellation as the wine's name or region).
 * `start`: the fields as the review started them from `facts`.
 */
export function fillFromRecord(
  fields: DraftFields,
  start: DraftFields,
  facts: LabelFacts | null,
  hit: CatalogSearchHit,
): DraftFields {
  const record = fieldsOfHit(hit);
  const text = (field: "producer" | "name" | "region", read: string | null | undefined) => {
    const standIn = blank(read) && fields[field] === start[field];
    return !blank(record[field]) && (blank(fields[field]) || standIn)
      ? record[field]
      : fields[field];
  };
  // a region that was worked out from the appellation is no stand-in: it is what our own table says
  const workedOut = start.region !== facts?.appellation ? start.region : null;
  return {
    ...fields,
    producer: text("producer", facts?.producer),
    name: text("name", facts?.name),
    type: fields.type ?? record.type,
    countryCode: blank(fields.countryCode) ? record.countryCode : fields.countryCode,
    region: text("region", facts?.region ?? workedOut),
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
