import "server-only";
import {
  DomainError,
  IMPORTED_BEFORE,
  backupOverLimit,
  firstPart,
  isDomainError,
  normalizeText,
  planOverLimit,
  planWijnkelderImport,
  type EarlierImport,
  type ImportOutcome,
  type ImportPlan,
  type OverLimit,
  type PlanOptions,
  type WijnkelderBackup,
} from "@cellr/domain";
import { chunks, mapLimit } from "./catalogue-groups";
import type { ImportOnce, OncePlan } from "./import-once";
import { catalogueVintages } from "./import-years";
import type { ActiveHousehold, CellarRepository, NewBottle } from "./types";

const BOTTLE_CHUNK = 500;
/** Ids travel in the address of a request, so they go in modest batches. */
const ID_CHUNK = 100;
const PARALLEL = 6;

const vintageKey = (wineKey: string, year: number | null) => `${wineKey}|${year ?? "nv"}`;
const producerKey = (producer: string, countryCode: string | null) =>
  `${normalizeText(producer)}|${countryCode ?? ""}`;

/**
 * Works out what a backup would become, or refuses one that holds more than an import takes: before anything is looked
 * up or written, so the review says so too, and also for a file with many wines and not one bottle.
 */
export function planWithinLimits(backup: WijnkelderBackup, options: PlanOptions): ImportPlan {
  const refuse = (over: OverLimit | null) => {
    if (over)
      throw new DomainError(
        "VALIDATION",
        `That is more than we can bring in at once (${over.count} ${over.what}, the limit is ${over.limit}).`,
      );
  };
  refuse(backupOverLimit(backup));
  const plan = planWijnkelderImport(backup, options);
  refuse(planOverLimit(plan));
  // An app from before the language was sent leaves the currency out of what it sends, whatever the file says, and has no
  // words for this warning.
  if (!options.language)
    plan.report.warnings = plan.report.warnings.filter((w) => w.code !== "currency-unknown");
  return plan;
}

interface PlannedIds {
  wineIds: ReadonlyMap<string, string>;
  vintageIds: ReadonlyMap<string, string>;
  /** Wines of the shared catalogue that became the household's own copy (import-years.ts). */
  ownCopies: number;
}

/**
 * Finds or makes the wines and vintages of a plan. Doing it again finds the same ones, so it is harmless when the
 * import itself does not follow.
 */
export async function findCatalogue(
  repo: CellarRepository,
  hid: string,
  plan: ImportPlan,
): Promise<PlannedIds> {
  const idsOf = (keys: Iterable<string>, ids: string[]) =>
    new Map([...keys].map((key, i) => [key, ids[i]!] as const));

  const producers = new Map(
    plan.wines.map((w) => [producerKey(w.producer, w.countryCode), w] as const),
  );
  const producerIds = idsOf(
    producers.keys(),
    await repo.findOrCreateProducers(
      hid,
      [...producers.values()].map((w) => ({ name: w.producer, countryCode: w.countryCode })),
    ),
  );

  const wines = plan.wines.map((w) => ({
    key: w.key,
    producerId: producerIds.get(producerKey(w.producer, w.countryCode))!,
    input: {
      producer: w.producer,
      name: w.name,
      type: w.type,
      ...(w.countryCode ? { countryCode: w.countryCode } : {}),
      ...(w.region ? { region: w.region } : {}),
      appellation: w.appellation,
    },
  }));
  const found = await repo.findOrCreateWines(hid, wines);
  const wineIds = new Map(wines.map((w, i) => [w.key, found[i]!.id]));
  const catalogue = new Set(found.flatMap((w) => (w.catalog ? [w.id] : [])));

  const wanted = new Map<string, { wineKey: string; year: number | null }>();
  for (const b of plan.bottles) wanted.set(vintageKey(b.wineKey, b.year), b);
  for (const t of plan.tastings) wanted.set(vintageKey(t.wineKey, t.year), t);
  const vintages = [...wanted].map(([key, v]) => ({
    ...{ key, wineKey: v.wineKey, year: v.year, wineId: wineIds.get(v.wineKey)! },
  }));

  // Wines of the shared catalogue: only the server adds a year to them. Where that fails, the wine is their own.
  const shared = await catalogueVintages(
    repo,
    vintages.filter((v) => catalogue.has(v.wineId)),
  );
  const vintageIds = new Map([...shared.ids].map(([v, id]) => [v.key, id]));
  const theirs = wines.filter((w) => shared.own.has(wineIds.get(w.key)!));
  const made = theirs.length ? await repo.findOrCreateWines(hid, theirs, true) : [];
  for (const [i, w] of theirs.entries()) wineIds.set(w.key, made[i]!.id);

  const rest = vintages
    .map((v) => ({ ...v, wineId: wineIds.get(v.wineKey)! }))
    .filter((v) => !catalogue.has(v.wineId));
  const restIds = await repo.findOrCreateVintages(rest);
  for (const [i, v] of rest.entries()) vintageIds.set(v.key, restIds[i]!);
  return { wineIds, vintageIds, ownCopies: theirs.length };
}

/** The plan's places by names that are still free in the household, in the plan's order. */
async function freeLabels(
  repo: CellarRepository,
  hid: string,
  plan: ImportPlan,
): Promise<string[]> {
  if (plan.units.length === 0) return [];
  const taken = new Set((await repo.listStorage(hid)).map((u) => u.label.toLowerCase()));
  return plan.units.map((unit) => {
    let label = firstPart(unit.label, 40);
    for (let n = 2; taken.has(label.toLowerCase()); n++) {
      const suffix = ` (${n})`;
      label = `${firstPart(unit.label, 40 - suffix.length)}${suffix}`;
    }
    taken.add(label.toLowerCase());
    return label;
  });
}

/**
 * Whether a plan writes anything at all. Places alone count too: a file of bottles that are all gone still makes their
 * racks, and would make them again every time it is brought over without the claim.
 */
export const writesAnything = (plan: ImportPlan): boolean =>
  plan.units.length +
    plan.wines.length +
    plan.bottles.length +
    plan.tastings.length +
    plan.wishes.length >
  0;

/** How often names are worked out again when someone else takes one in the same moment. */
const LABEL_TRIES = 3;

/**
 * Writes an import plan once (import-once.ts): everything in one transaction, or nothing. The key's first answer is
 * the answer to every repeat, and a file that came over before is refused unless `seen` names that import. Null when
 * the database does not have the functions: the caller goes on with `runImport`.
 */
export async function runImportOnce(
  repo: CellarRepository,
  once: ImportOnce,
  household: ActiveHousehold,
  plan: ImportPlan,
  claim: { key: string; hash: string; seen: string | null },
): Promise<{
  replayed: boolean;
  import: EarlierImport;
  before: EarlierImport | null;
  /** Null for a repeat: it is not kept with the import. */
  ownCopies: number | null;
} | null> {
  const otherFile = () =>
    new DomainError(
      "CONFLICT",
      "This import was started for another file. Choose your file again.",
    );
  // Asked first, so that a repeat or a file already here neither looks up nor makes a single wine.
  const known = await once.lookup(household.id, claim);
  if (!known) return null;
  if (known.byKey) {
    if (known.byKey.hash !== claim.hash) throw otherFile();
    return { replayed: true, import: known.byKey.import, before: null, ownCopies: null };
  }
  if (known.byFile && known.byFile.key !== claim.seen)
    throw new DomainError("CONFLICT", IMPORTED_BEFORE);

  const { wineIds, vintageIds, ownCopies } = await findCatalogue(repo, household.id, plan);
  const unitOf = new Map(plan.units.map((u, i) => [u.key, i]));
  const bottleOf = new Map(plan.bottles.map((b, i) => [b.key, i]));
  const vintage = (of: { wineKey: string; year: number | null }) =>
    vintageIds.get(vintageKey(of.wineKey, of.year))!;
  const rows: Omit<OncePlan, "units"> = {
    wines: plan.report.counts.wines,
    bottles: plan.bottles.map((b) => ({
      vintage_id: vintage(b),
      format_ml: b.formatMl,
      unit: b.unitKey ? (unitOf.get(b.unitKey) ?? null) : null,
      loc_row: b.unitKey ? b.row : null,
      loc_col: b.unitKey ? b.col : null,
      purchase_price_cents: b.priceCents,
      currency: b.priceCents === null ? null : (b.currency ?? household.currency),
      purchased_at: b.purchasedAt,
      purchased_from: b.purchasedFrom,
      notes: b.notes,
      opened: b.status === "opened",
      opened_at: b.openedAt,
    })),
    tastings: plan.tastings.map((t) => ({
      vintage_id: vintage(t),
      bottle: t.bottleKey ? (bottleOf.get(t.bottleKey) ?? null) : null,
      score: t.score,
      note: t.note,
      tasted_at: t.tastedAt,
    })),
    favorites: plan.wines.filter((w) => w.favorite).map((w) => wineIds.get(w.key)!),
    wishes: plan.wishes.map((w) => ({
      wine_id: wineIds.get(w.wineKey)!,
      year: w.year,
      note: w.note,
      max_price_cents: w.maxPriceCents,
    })),
    values: plan.values.map((v) => ({ vintage_id: vintage(v), my_value_cents: v.cents })),
  };
  for (let attempt = 1; ; attempt += 1) {
    const labels = await freeLabels(repo, household.id, plan);
    const units = plan.units.map((u, i) => ({
      label: labels[i]!,
      kind: u.kind,
      rows: u.rows,
      cols: u.cols,
    }));
    try {
      const outcome = await once.write(household.id, claim, { ...rows, units });
      if (outcome.status === "mismatch") throw otherFile();
      if (outcome.status === "same_file") throw new DomainError("CONFLICT", IMPORTED_BEFORE);
      const replayed = outcome.status === "replayed";
      return {
        replayed,
        import: outcome.import,
        before: replayed ? null : known.byFile,
        ownCopies: replayed ? null : ownCopies,
      };
    } catch (error) {
      // Someone made a place with one of these names in between: the whole import was undone, key and all.
      const nameTaken =
        isDomainError(error) &&
        error.code === "CONFLICT" &&
        error.message === "That already exists.";
      if (!nameTaken || attempt >= LABEL_TRIES) throw error;
    }
  }
}

/**
 * Writes an import plan without the database step of import-once.ts, as before it (so without wishes and own values:
 * the domain's `withoutExtras` takes them out of the plan and says so in its report): as the signed-in person (so
 * row-level security applies to every row). Wines and vintages are found-or-created, so running it again never
 * duplicates the catalogue; the bottles themselves go in as one batch per 500, and if anything fails after the first
 * of them, the bottles and places this run made are taken away again, so a retry starts clean.
 */
export async function runImport(
  repo: CellarRepository,
  household: ActiveHousehold,
  userId: string,
  plan: ImportPlan,
): Promise<{ written: NonNullable<ImportOutcome["written"]>; ownCopies: number }> {
  const hid = household.id;
  const { wineIds, vintageIds, ownCopies } = await findCatalogue(repo, hid, plan);

  // ---- Places and bottles: undone again if anything goes wrong -------------------------------------------------
  const createdUnits: string[] = [];
  const createdBottles: string[] = [];
  try {
    const labels = await freeLabels(repo, hid, plan);
    const unitIds = new Map<string, string>();
    for (const [i, unit] of plan.units.entries()) {
      const created = await repo.createStorage(hid, {
        label: labels[i]!,
        kind: unit.kind,
        rows: unit.rows,
        cols: unit.cols,
      });
      createdUnits.push(created.id);
      unitIds.set(unit.key, created.id);
    }

    const rows: NewBottle[] = plan.bottles.map((b) => ({
      vintageId: vintageIds.get(vintageKey(b.wineKey, b.year))!,
      formatMl: b.formatMl,
      locationId: b.unitKey ? (unitIds.get(b.unitKey) ?? null) : null,
      row: b.unitKey ? b.row : null,
      col: b.unitKey ? b.col : null,
      priceCents: b.priceCents,
      currency: b.priceCents === null ? null : (b.currency ?? household.currency),
      purchasedAt: b.purchasedAt,
      purchasedFrom: b.purchasedFrom,
      notes: b.notes,
    }));
    const bottleIds: string[] = [];
    for (const batch of chunks(rows, BOTTLE_CHUNK)) {
      const ids = await repo.insertBottles(hid, batch);
      createdBottles.push(...ids);
      if (ids.length !== batch.length)
        throw new DomainError("INTERNAL", "The import came out uneven, so it was taken back.");
      bottleIds.push(...ids);
    }
    const idOf = new Map(plan.bottles.map((b, i) => [b.key, bottleIds[i]!] as const));

    // The ones that were drunk long ago: opened, on the day they were opened.
    const byDay = new Map<string | null, string[]>();
    for (const b of plan.bottles) {
      if (b.status !== "opened") continue;
      byDay.set(b.openedAt, [...(byDay.get(b.openedAt) ?? []), idOf.get(b.key)!]);
    }
    const opening = [...byDay.entries()].flatMap(([day, ids]) =>
      chunks(ids, ID_CHUNK).map((batch) => [day, batch] as const),
    );
    await mapLimit(opening, PARALLEL, async ([day, ids]) => {
      await repo.markOpened(hid, ids, day);
    });

    // ---- Stars and opinions: one statement each, so they are in completely or not at all -----------------------
    const tastingRows = plan.tastings.map((t) => ({
      householdId: hid,
      vintageId: vintageIds.get(vintageKey(t.wineKey, t.year))!,
      bottleId: t.bottleKey ? (idOf.get(t.bottleKey) ?? null) : null,
      score: t.score,
      note: t.note,
      tastedAt: t.tastedAt,
    }));
    const starred = plan.wines.filter((w) => w.favorite).map((w) => wineIds.get(w.key)!);
    await repo.addFavorites(userId, starred);
    const tastings = await repo.insertTastings(tastingRows);

    const written = {
      units: createdUnits.length,
      wines: plan.report.counts.wines,
      bottles: plan.bottles.filter((b) => b.status === "in_cellar").length,
      opened: plan.bottles.filter((b) => b.status === "opened").length,
      tastings: tastings ?? 0,
      favorites: starred.length,
      wishes: 0,
      values: 0,
      tastingsSkipped: tastings === null && tastingRows.length > 0,
    };
    return { written, ownCopies };
  } catch (error) {
    // Best effort: the original error is what the person needs to hear about.
    try {
      for (const batch of chunks(createdBottles, ID_CHUNK)) await repo.deleteBottles(hid, batch);
      for (const id of createdUnits) await repo.deleteStorage(hid, id);
    } catch {
      // Nothing more to be done here.
    }
    throw error;
  }
}
