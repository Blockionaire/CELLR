import {
  CreateWineSchema,
  draftOrigins,
  existingWineOrigins,
  fieldsOfHit,
  fillFromRecord,
  grapesInput,
  MATCH,
  RESOLVE_REASONS,
  resolveWine,
  suggestWine,
  typeHint,
  vintageOrigin,
  WINE_FIELDS,
  WINE_TYPES,
  type CatalogSearchHit,
  type CreateWine,
  type DraftFields,
  type FieldOrigin,
  type FieldSource,
  type NewWineField,
  type RecordSuggestion,
  type ResolveReason,
  type ScanResult,
  type TypeHint,
  type WineField,
  type WineSummary,
  type WineType,
} from "@cellr/domain";
import { mayBeStrong } from "./wine-text";

/**
 * THE REVIEW OF A SCAN: what the label said, and how sure each part of it is, by the web's own rules
 * (apps/web/src/features/scan/scan-review.tsx, on the domain's `scan-provenance` and `wine-type-hint`). Plain
 * TypeScript, so every rule is unit-tested; the screen (features/add/scan-review.tsx) only shows it.
 *
 * - A wine found is chosen for the person only when the label does not contradict who it is (producer, name, kind):
 *   a label that names another cuvée is never added to that wine by default; it is offered, to tap.
 * - Several candidates: none is chosen; two cuvées of a producer look alike.
 * - Otherwise a NEW wine, from fields that start with what the label says. When the label names no kind but its
 *   grapes or its appellation settle it ("Chardonnay", "Barolo"), the kind starts as theirs (`typeHint`), marked
 *   "worked out from the label, check it". Without this, a label without the word "white" could not be added at all.
 * - Every field says where its value comes from: the label, the CELLR catalogue, the household's own wine, an
 *   earlier confirmation of this photo, the grape's suggestion, the person's own typing, or nothing.
 */

/** What the review says first. */
export type ReviewStatus =
  /** The household's (or the catalogue's) wine, and the label agrees: chosen. */
  | "found"
  /** A wine was found but the label differs in a detail: offered, not chosen. */
  | "check"
  /** Several of the household's wines look like it: the person picks. */
  | "choose"
  /** No wine known: a new one from the label. */
  | "new"
  /** The label was not read: the person fills it in (the photo is kept). */
  | "unread";

export type FieldsStart = "label" | "catalog" | "remembered" | "none";

export interface Review {
  status: ReviewStatus;
  /** The wine the server is sure of, if any (also when the label differs from it). */
  match: WineSummary | null;
  /** Whether `match` is chosen for the person: the label does not contradict it. */
  reliable: boolean;
  /** The wines to tap: the candidates, or a match the label differs from. */
  offered: WineSummary[];
  /** The kind worked out from the grapes or the appellation, when the label names none and they settle it. */
  hintedType: WineType | null;
  /** The country or region that follows from the appellation on the label: worked out, not read. */
  derived: readonly NewWineField[];
  /** The new wine's fields as they start. */
  start: DraftFields;
  /** What those fields were started from. */
  startedFrom: FieldsStart;
  /** Some part of the label was hard to read ("please check the details"). */
  hardToRead: boolean;
  /** The label names no kind: suggested from what it does name, or to be chosen. Null when the label names it. */
  typeNote: ({ kind: "suggested" } & TypeHint) | { kind: "unclear" } | null;
  /** What was read as the producer and is a grape or a kind of wine: not filled in, asked about. */
  producerDoubt: ReturnType<typeof suggestWine>["producerDoubt"];
  /** The new wine starts as the review's choice (rather than a wine that exists, or none). */
  startsNew: boolean;
}

export const EMPTY_FIELDS: DraftFields = {
  producer: "",
  name: "",
  type: null,
  countryCode: "",
  region: "",
  appellation: "",
  grapes: "",
};

/** Whether the label disagrees with who this wine is: another producer, name or kind. */
const contradicts = (wine: WineSummary, result: ScanResult) => {
  const origins = existingWineOrigins(wine, result.facts, pathOf(result));
  return (["producer", "name", "type"] as const).some((f) => origins[f].conflict !== undefined);
};

const pathOf = (result: ScanResult) => ({
  remembered: result.remembered,
  fromText: result.fromText,
});

export function reviewOf(result: ScanResult): Review {
  const { outcome, facts, matches } = result;
  const match = outcome === "found" ? (matches[0]?.wine ?? null) : null;
  const reliable = match !== null && !contradicts(match, result);
  const offered =
    outcome === "choose" ? matches.map((m) => m.wine) : match && !reliable ? [match] : [];
  const read = facts && outcome !== "unread" ? suggestWine(facts) : null;
  const hint = facts && read ? typeHint({ ...facts, grapes: [...read.grapes] }) : null;
  const hintedType = hint?.type ?? null;
  const start: DraftFields = read
    ? {
        producer: read.producer,
        name: read.name,
        type: read.type ?? hintedType,
        countryCode: read.countryCode ?? "",
        region: read.region ?? "",
        appellation: read.appellation ?? "",
        grapes: read.grapes.join(", "),
      }
    : EMPTY_FIELDS;
  const startedFrom: FieldsStart =
    !facts || outcome === "unread"
      ? "none"
      : result.remembered
        ? "remembered"
        : result.fromText
          ? "catalog"
          : "label";
  const status: ReviewStatus =
    outcome === "unread"
      ? "unread"
      : match && reliable
        ? "found"
        : match
          ? "check"
          : outcome === "choose"
            ? "choose"
            : "new";
  return {
    status,
    match,
    reliable,
    offered,
    hintedType,
    derived: read?.derived ?? [],
    start,
    startedFrom,
    hardToRead:
      outcome !== "unread" && facts !== null && Object.values(facts.confidence).includes("low"),
    typeNote:
      facts && outcome !== "unread" && facts.type === null
        ? hint
          ? { kind: "suggested", ...hint }
          : { kind: "unclear" }
        : null,
    producerDoubt: read?.producerDoubt ?? null,
    startsNew: !(match && reliable) && offered.length === 0,
  };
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

/**
 * The new wine these fields make, as the server takes it; null while something it needs is missing or wrong.
 * `record`: the external source's record used, which the server credits when something of it is in the fields.
 */
export function newWineOf(
  fields: DraftFields,
  record: UsedRecord | null = null,
): CreateWine | null {
  const recordId = creditOf(record);
  if (fields.type === null) return null;
  const parsed = CreateWineSchema.safeParse({
    producer: fields.producer,
    name: fields.name,
    type: fields.type,
    ...(fields.countryCode.trim() ? { countryCode: fields.countryCode.trim() } : {}),
    ...(fields.region.trim() ? { region: fields.region.trim() } : {}),
    ...(fields.appellation?.trim() ? { appellation: fields.appellation.trim() } : {}),
    ...grapesInput(fields.grapes),
    ...(recordId ? { sourceRecordId: recordId } : {}),
  });
  return parsed.success ? parsed.data : null;
}

/** What is missing before these fields make a wine, in the order of the form; null when nothing is. */
export function fieldsProblem(fields: DraftFields): "producer" | "name" | "type" | "other" | null {
  if (!fields.producer.trim()) return "producer";
  if (!fields.name.trim()) return "name";
  if (fields.type === null) return "type";
  return newWineOf(fields) ? null : "other";
}

/**
 * The records of an external source that may be the wine on the label (at most three, the server's choice), offered
 * under a new wine: never when a wine was found, nor for a label that was not read. An older server sends none.
 */
export function recordsOf(result: ScanResult): RecordSuggestion[] {
  if (result.outcome === "found" || result.outcome === "unread") return [];
  const records: unknown = result.resolution?.records;
  return Array.isArray(records) ? records.filter(isSuggestion) : [];
}

const objectOf = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const textOrNull = (value: unknown) => value === null || typeof value === "string";

/** What the review shows of a suggestion is there and of the right kind; one that is not is left out, never shown half. */
function isSuggestion(value: unknown): value is RecordSuggestion {
  const suggestion = objectOf(value);
  const hit = objectOf(suggestion?.hit);
  const provider = objectOf(hit?.provider);
  return (
    hit !== null &&
    provider !== null &&
    Array.isArray(suggestion!.reasons) &&
    suggestion!.reasons.every(isText) &&
    hit.kind === "record" &&
    isText(hit.recordId) &&
    isText(hit.producer) &&
    isText(hit.name) &&
    (hit.type === null || (WINE_TYPES as readonly unknown[]).includes(hit.type)) &&
    textOrNull(hit.countryCode) &&
    textOrNull(hit.region) &&
    isText(provider.id) &&
    isText(provider.name) &&
    typeof provider.license === "string" &&
    textOrNull(provider.licenseUrl) &&
    textOrNull(provider.attribution)
  );
}

/** The record the person used, as the server gave it with this scan. */
export const recordOf = (result: ScanResult, record: UsedRecord | null): CatalogSearchHit | null =>
  (record && recordsOf(result).find(({ hit }) => hit.recordId === record.id)?.hit) ?? null;

/** The fields with this record used: only what the label did not say is filled in. */
export function withRecord(
  review: Review,
  result: ScanResult,
  fields: DraftFields,
  hit: CatalogSearchHit,
): { fields: DraftFields; record: UsedRecord } {
  const filled = fillFromRecord(fields, review.start, result.facts, hit);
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

/**
 * Where each field of the new wine comes from now: as started, unless the person changed it since; the fields the
 * external source's `record` filled in are said to be the source's.
 */
export function newWineOrigins(
  review: Review,
  fields: DraftFields,
  record: UsedRecord | null = null,
): Record<NewWineField, FieldOrigin> {
  const suggested: NewWineField[] =
    review.startedFrom === "label"
      ? [...(review.hintedType ? (["type"] as const) : []), ...review.derived]
      : [];
  const origins = draftOrigins(fields, review.start, review.startedFrom, suggested);
  for (const f of filledBy(record)) origins[f] = { source: "record" };
  return origins;
}

/** Where each part of a wine that exists comes from, and what the label says that differs from it. */
export function existingOrigins(
  wine: WineSummary,
  result: ScanResult,
): Record<WineField, FieldOrigin> {
  return existingWineOrigins(wine, result.facts, pathOf(result));
}

/** Why the server offers this wine: what tells the candidates apart. Empty when it does not say. */
export const whyOf = (result: ScanResult, wineId: string): ResolveReason[] =>
  (result.resolution?.reasons[wineId] ?? []).filter((r): r is ResolveReason =>
    (RESOLVE_REASONS as readonly string[]).includes(r),
  );

export interface NearWine {
  wine: WineSummary;
  /** What tells them apart; `own_identity` when nothing does. */
  reasons: ResolveReason[];
}

/** The wines the review offers already: known when the photo was read. */
export const offeredBy = (review: Review): WineSummary[] =>
  review.match ? [review.match, ...review.offered] : review.offered;

/**
 * The household's own wines this new wine nearly is, by the server's own rule for one certain answer (`MATCH.strong`):
 * a misreading put right, or a wine that came into the cellar after this photo was read (an earlier photo of the same
 * batch). The server keeps one wine for exactly the same producer, name and kind; for a spelling it cannot, so it is
 * asked here, before there are two. Only once producer and name are both there, and never a wine `shown` already. One
 * letter in a very short producer's name can be too much of it for this rule: the search is there for that.
 */
export function nearlyOwn(
  fields: DraftFields,
  own: readonly WineSummary[],
  shown: readonly WineSummary[],
): NearWine[] {
  const [producer, name] = [fields.producer.trim(), fields.name.trim()];
  if (producer.length < 2 || name.length < 2) return [];
  const known = new Set(shown.map((w) => w.id));
  const { candidates } = resolveWine(
    {
      producer,
      name,
      type: fields.type,
      countryCode: fields.countryCode.trim() || null,
      region: null, // says nothing here: a name is there
      year: null,
      nonVintage: false,
      appellation: null,
      grapes: [],
      abv: null,
      volumeMl: null,
      confidence: { producer: "high", name: "high", year: "high" },
    },
    mayBeStrong({ producer, name }, own).filter((w) => !known.has(w.id)),
  );
  return candidates
    .filter((c) => c.score >= MATCH.strong)
    .map(({ wine, reasons }) => ({ wine, reasons }));
}

/** A wine's parts grouped by where they come from ("From the label: producer, name"), in the fields' order. */
export function groupedSources(
  origins: Record<WineField, FieldOrigin>,
): { source: FieldSource; fields: WineField[] }[] {
  const groups = new Map<FieldSource, WineField[]>();
  for (const f of WINE_FIELDS) {
    const { source } = origins[f];
    groups.set(source, [...(groups.get(source) ?? []), f]);
  }
  return [...groups.entries()].map(([source, fields]) => ({ source, fields }));
}

/** What the label says that differs from the wine chosen, field by field. */
export const conflictsOf = (origins: Record<WineField, FieldOrigin>) =>
  WINE_FIELDS.filter((f) => origins[f].conflict !== undefined).map((f) => ({
    field: f,
    value: origins[f].conflict!,
  }));

/** Where the vintage the review starts with comes from: "labelCheck" when it was hard to read there. */
export function vintageSource(
  result: ScanResult,
): "label" | "labelCheck" | "remembered" | "unknown" {
  const origin = vintageOrigin(result.facts, pathOf(result));
  return origin.source === "label" && origin.check ? "labelCheck" : origin.source;
}
