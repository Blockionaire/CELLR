import "server-only";
import {
  DomainError,
  grapeKey,
  legacyEditProblem,
  mergeFactsLost,
  normalizeText,
  textureRevision,
  type LegacyEditProblem,
  type BottleStatus,
  type CreateStorage,
  type Descriptor,
  type ImageRef,
  type ImageSide,
  type Slot,
  type StorageKind,
  type UpdateStorage,
  type UpdateWine,
  type WineSummary,
  type WineType,
} from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import type { Database } from "@/server/db/database.types";
import { isMissingTable, mapDbError, missingColumn } from "@/server/db/errors";
import { allRows } from "@/server/db/paging";
import type { ServerCalls } from "@/server/privileged/server-calls";
import {
  createCatalogueGroups,
  newProducerRow,
  newWineRow,
  pickProducer,
  SAME_NAME,
  visibleTo,
} from "./catalogue-groups";
import type {
  ActiveHousehold,
  BottleRow,
  CellarRepository,
  InventoryRow,
  NewBottle,
  NewWine,
  StorageRow,
  TastingRow,
  VintageRows,
} from "./types";

type Tables = Database["public"]["Tables"];

const WINE_COLUMNS =
  "id, name, wine_type, country_code, region, status, producers!inner(name), wine_aliases(alias)";
export const BOTTLE_COLUMNS =
  "id, status, location_id, loc_row, loc_col, purchase_price_cents, currency, purchased_at, created_at, opened_at, format_ml, cellar_locations(label)";
/** A vintage with its wine, as its page needs it. */
export const VINTAGE_COLUMNS =
  "id, year, wines!inner(id, name, wine_type, region, country_code, appellation, status, producers!inner(name), wine_grapes(pct, grapes(name)))";
/** Of one vintage a page reads this many bottles (the first added) and tastings (the newest). */
export const VINTAGE_BOTTLES = 500;
export const VINTAGE_TASTINGS = 200;
const STORAGE_COLUMNS = "id, label, kind, grid_rows, grid_cols";

// ---- Pure row mappers (unit-tested) ---------------------------------------------------------------
export const toWine = (r: {
  id: string;
  name: string;
  wine_type: string;
  country_code: string | null;
  region: string | null;
  status?: string;
  producers: { name: string };
  wine_aliases?: Array<{ alias: string }> | null;
}): WineSummary => ({
  id: r.id,
  producer: r.producers.name,
  name: r.name,
  type: r.wine_type as WineType,
  countryCode: r.country_code,
  region: r.region,
  // Only catalogue wines are marked, and only they carry (verified) aliases.
  ...(r.status === "canonical"
    ? { catalog: true, aliases: (r.wine_aliases ?? []).map((a) => a.alias) }
    : {}),
});

export const toStorage = (
  r: {
    id: string;
    label: string;
    kind: string;
    grid_rows: number;
    grid_cols: number;
  },
  used: number,
): StorageRow => ({
  id: r.id,
  label: r.label,
  kind: r.kind as StorageKind,
  rows: r.grid_rows,
  cols: r.grid_cols,
  used,
});

// `normalized_name` is filled by a database trigger (and is not a grantable column), but the generated
// Insert types still list it as required, hence the two `as …["Insert"]` casts below.
export const toBottle = (r: {
  id: string;
  status: string;
  location_id: string | null;
  loc_row: number | null;
  loc_col: number | null;
  purchase_price_cents: number | null;
  currency: string | null;
  purchased_at: string | null;
  created_at: string;
  opened_at: string | null;
  format_ml: number;
  cellar_locations: { label: string } | null;
}): BottleRow => ({
  id: r.id,
  status: r.status as BottleStatus,
  locationId: r.location_id,
  locationLabel: r.cellar_locations?.label ?? null,
  row: r.loc_row,
  col: r.loc_col,
  priceCents: r.purchase_price_cents,
  currency: r.currency,
  purchasedAt: r.purchased_at,
  addedAt: r.created_at,
  openedAt: r.opened_at,
  formatMl: r.format_ml,
});

export const IMAGE_REF_COLUMNS = "id, blur_color, width, height, texture_path, created_by";
export const toImageRef = (r: {
  id: string;
  blur_color: string | null;
  width: number | null;
  height: number | null;
  texture_path: string | null;
  created_by?: string | null;
}): ImageRef => ({
  id: r.id,
  blurColor: r.blur_color,
  width: r.width,
  height: r.height,
  texture: r.texture_path !== null,
  // a label straightened again keeps its id: the revision tells the two apart (the app's 3D label)
  ...(r.texture_path !== null ? { textureRev: textureRevision(r.texture_path) } : {}),
  addedBy: r.created_by ?? null,
});

export const TASTING_COLUMNS =
  "id, vintage_id, bottle_id, user_id, score, descriptors, note, tasted_at, updated_at, profiles(display_name)";

export const toTasting = (r: {
  id: string;
  vintage_id: string;
  bottle_id: string | null;
  user_id: string;
  score: number | null;
  descriptors: string[];
  note: string | null;
  tasted_at: string;
  updated_at: string;
  profiles: { display_name: string | null } | null;
}): TastingRow => ({
  id: r.id,
  vintageId: r.vintage_id,
  bottleId: r.bottle_id,
  userId: r.user_id,
  userName: r.profiles?.display_name ?? null,
  score: r.score,
  descriptors: r.descriptors as Descriptor[],
  note: r.note,
  tastedAt: r.tasted_at,
  updatedAt: r.updated_at,
});

type GrapeRow = { pct: number | null; grapes: { name: string } | null };

/** A wine's grapes, the largest share first. */
export const grapesOf = (rows: readonly GrapeRow[] | null | undefined): string[] =>
  (rows ?? [])
    .flatMap((g) => (g.grapes ? [{ name: g.grapes.name, pct: g.pct ?? -1 }] : []))
    // the rows come in any order: without shares by name, so the same wine always reads the same
    .sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name))
    .map((g) => g.name);

export const toVintage = (r: {
  id: string;
  year: number | null;
  wines: Parameters<typeof toWine>[0] & {
    appellation: string | null;
    wine_grapes?: GrapeRow[] | null;
  };
}): Pick<VintageRows, "vintageId" | "year" | "wine" | "shared"> => {
  const { status, ...wine } = r.wines;
  return {
    vintageId: r.id,
    year: r.year,
    wine: {
      ...toWine(wine),
      appellation: wine.appellation,
      grapes: grapesOf(wine.wine_grapes),
    },
    shared: status === "canonical",
  };
};

// Ratings arrive with database step 0008. Until it has been run, the app must not break: reading says
// "nothing yet", and writing says plainly what is missing.
export { isMissingTable };

const ratingsNotReady = () =>
  new DomainError(
    "INTERNAL",
    "Ratings need one more database step before they work. Everything else is fine. See docs/SETUP.md, “Updating the database”.",
  );

const isUniqueViolation = (error: { code?: string }) => error.code === "23505";

/**
 * Why the old API may not reshape a place that has a template (sprint 1C), in words. Its kind follows from its
 * template, and its size must stay inside what the template allows: otherwise the two would quietly disagree.
 */
export function legacyEditRefusal(problem: LegacyEditProblem): DomainError {
  switch (problem) {
    case "unknown_template":
      return new DomainError(
        "CONFLICT",
        "This place was set up in a newer version of CELLR. Update the app to change its size or kind.",
      );
    case "kind_mismatch":
      return new DomainError(
        "CONFLICT",
        "This place is set up as a particular kind of storage, and its kind comes with that.",
      );
    case "size_outside_template":
      return new DomainError("VALIDATION", "That size doesn't fit how this place is set up.");
  }
}

/**
 * `calls`: the server's own calls, as the person (0078), for a year of a catalogue wine, a catalogue confirmation
 * and a merge. Without them (a repository on another client) those three refuse.
 */
export function createCellarRepository(
  db: Db,
  calls: Pick<
    ServerCalls,
    "catalogVintage" | "recordCatalogConfirmation" | "mergeWines" | "publishedReviewsOn"
  > | null = null,
): CellarRepository {
  const server = () => {
    if (!calls) throw new DomainError("INTERNAL");
    return calls;
  };
  async function addGrapes(wineId: string, ids: readonly number[]) {
    if (ids.length === 0) return;
    const { error } = await db.from("wine_grapes").upsert(
      ids.map((grape_id) => ({ wine_id: wineId, grape_id })),
      { onConflict: "wine_id,grape_id", ignoreDuplicates: true },
    );
    if (error) throw mapDbError(error);
  }

  async function usedByLocation(householdId: string): Promise<Map<string, number>> {
    const { data, error } = await allRows((from, to) =>
      db
        .from("bottles")
        .select("location_id")
        .eq("household_id", householdId)
        .eq("status", "in_cellar")
        .not("location_id", "is", null)
        .order("id")
        .range(from, to),
    );
    if (error) throw mapDbError(error);
    const used = new Map<string, number>();
    for (const row of data) {
      if (row.location_id) used.set(row.location_id, (used.get(row.location_id) ?? 0) + 1);
    }
    return used;
  }

  /** Every household has one cellar; people only ever see its storage units. */
  /** The newest photo among a vintage's bottles. */
  async function latestImage(
    householdId: string,
    vintageId: string,
    side: ImageSide = "front",
  ): Promise<ImageRef | null> {
    const column = side === "front" ? "front_image_id" : "back_image_id";
    const newest = await db
      .from("bottles")
      .select(column)
      .eq("household_id", householdId)
      .eq("vintage_id", vintageId)
      .not(column, "is", null)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(1)
      .maybeSingle();
    if (newest.error) throw mapDbError(newest.error);
    const imageId = (newest.data as Record<string, string | null> | null)?.[column];
    if (!imageId) return null;
    const image = await db
      .from("bottle_images")
      .select(IMAGE_REF_COLUMNS)
      .eq("household_id", householdId)
      .eq("id", imageId)
      .maybeSingle();
    if (image.error) throw mapDbError(image.error);
    return image.data ? toImageRef(image.data) : null;
  }

  async function ensureCellar(householdId: string): Promise<string> {
    const { data, error } = await db
      .from("cellars")
      .select("id")
      .eq("household_id", householdId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) throw mapDbError(error);
    if (data) return data.id;
    const created = await db
      .from("cellars")
      .insert({ household_id: householdId, name: "Cellar" })
      .select("id")
      .single();
    if (created.error) throw mapDbError(created.error);
    return created.data.id;
  }

  /** The vintage of a wine and year that the person can see, if there is one. Reads only. */
  async function findVintage(wineId: string, year: number | null): Promise<string | null> {
    const base = db.from("wine_vintages").select("id").eq("wine_id", wineId);
    const { data, error } = await (year === null ? base.is("year", null) : base.eq("year", year))
      .limit(1)
      .maybeSingle();
    if (error) throw mapDbError(error);
    return data?.id ?? null;
  }

  const groups = createCatalogueGroups(db, {
    producer: (household, name, country) =>
      repository.findOrCreateProducer(household, name, country),
    wine: async (household, producer, input, own) => {
      const wine = await repository.findOrCreateWine(household, producer, input, own);
      return { id: wine.id, catalog: wine.catalog === true };
    },
    vintage: (wine, year) => repository.findOrCreateVintage(wine, year),
    listed: findVintage,
  });

  const repository: CellarRepository = {
    findOrCreateProducers: groups.producers,
    findOrCreateWines: groups.wines,
    findOrCreateVintages: groups.vintages,
    findVintages: groups.listed,

    async getActiveHousehold(userId): Promise<ActiveHousehold | null> {
      // The profile and its active household in one round trip (every signed-in route asks this first). RLS only
      // shows households the caller belongs to, so a stale profile pointer embeds nothing and falls through below.
      const profile = await db
        .from("profiles")
        .select(
          "active_household_id, active:households!profiles_active_household_id_fkey(id, currency)",
        )
        .eq("id", userId)
        .maybeSingle();
      if (profile.error) throw mapDbError(profile.error);
      const active = profile.data?.active ?? null;
      if (active) return { id: active.id, currency: active.currency };
      const first = await db
        .from("households")
        .select("id, currency")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (first.error) throw mapDbError(first.error);
      return first.data;
    },

    async listWines(householdId) {
      const { data, error } = await allRows((from, to) =>
        db
          .from("wines")
          .select(WINE_COLUMNS)
          .or(visibleTo(householdId))
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
      if (error) throw mapDbError(error);
      return data.map(toWine);
    },

    async listOwnWines(householdId) {
      const { data, error } = await allRows((from, to) =>
        db
          .from("wines")
          .select(WINE_COLUMNS)
          .eq("owner_household_id", householdId)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
      if (error) throw mapDbError(error);
      return data.map(toWine);
    },

    async getWine(wineId) {
      const { data, error } = await db
        .from("wines")
        .select(WINE_COLUMNS)
        .eq("id", wineId)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return data ? toWine(data) : null;
    },

    async findOrCreateProducer(householdId, name, countryCode, exactCountry = false) {
      const normalized = normalizeText(name);
      const find = async (): Promise<string | null> => {
        const { data, error } = await db
          .from("producers")
          .select("id, country_code, owner_household_id")
          .eq("normalized_name", normalized)
          .or(visibleTo(householdId))
          .order("id")
          .limit(SAME_NAME);
        if (error) throw mapDbError(error);
        return pickProducer(data ?? [], householdId, countryCode, exactCountry)?.id ?? null;
      };
      const existing = await find();
      if (existing) return existing;
      const { data, error } = await db
        .from("producers")
        .insert(newProducerRow(householdId, name, countryCode))
        .select("id")
        .single();
      if (error) {
        if (isUniqueViolation(error)) {
          const raced = await find();
          if (raced) return raced;
        }
        throw mapDbError(error);
      }
      return data.id;
    },

    async findOrCreateWine(householdId, producerId, input: NewWine, own = false) {
      const find = async (): Promise<WineSummary | null> => {
        const { data, error } = await db
          .from("wines")
          .select(WINE_COLUMNS)
          .eq("producer_id", producerId)
          .eq("normalized_name", normalizeText(input.name))
          .eq("wine_type", input.type)
          .or(own ? `owner_household_id.eq.${householdId}` : visibleTo(householdId))
          // the household's own before the catalogue's, as for producers
          .order("owner_household_id", { nullsFirst: false })
          .limit(1)
          .maybeSingle();
        if (error) throw mapDbError(error);
        return data ? toWine(data) : null;
      };
      const existing = await find();
      if (existing) return { ...existing, created: false };
      const { data, error } = await db
        .from("wines")
        .insert(newWineRow(householdId, producerId, input))
        .select(WINE_COLUMNS)
        .single();
      if (error) {
        if (isUniqueViolation(error)) {
          const raced = await find();
          if (raced) return { ...raced, created: false };
        }
        throw mapDbError(error);
      }
      return { ...toWine(data), created: true };
    },

    async recordWineOrigin(householdId, wineId, recordId) {
      const { data, error } = await db.rpc("record_wine_origin", {
        p_household_id: householdId,
        p_wine_id: wineId,
        p_record_id: recordId,
      });
      // Before 20261128000050 the function does not exist.
      if (error && (error.code === "PGRST202" || error.code === "42883")) return null;
      if (error) throw mapDbError(error);
      return data;
    },

    async catalogVintage(wineId, year) {
      const { data, error } = await server().catalogVintage({
        p_wine_id: wineId,
        p_year: year as number,
      });
      // Before 20261227000077 the function does not exist: PostgREST says so (PGRST202). Postgres's own 42883 comes from
      // inside a function that is there: something is broken, and going on without it would quietly change the outcome.
      if (error?.code === "PGRST202") return null;
      if (error) throw mapDbError(error);
      return data;
    },

    async recordScanOutcome(wineId, year, imageId) {
      const { data, error } = await db.rpc("catalog_record_scan_outcome", {
        p_wine_id: wineId,
        p_year: year as number,
        p_image_id: imageId,
      });
      // Before 20261106000029 the function does not exist.
      if (error && (error.code === "PGRST202" || error.code === "42883")) return null;
      if (error) throw mapDbError(error);
      return data;
    },

    async recordCatalogConfirmation(wineId, year, imageId) {
      const { data, error } = await server().recordCatalogConfirmation({
        p_wine_id: wineId,
        p_year: year as number,
        p_image_id: imageId as string,
      });
      // Before 20261227000077 the function does not exist.
      if (error && (error.code === "PGRST202" || error.code === "42883")) return null;
      if (error) throw mapDbError(error);
      return data;
    },

    async findWinesByIdentity(householdId, producer, name, type) {
      const producerName = normalizeText(producer);
      const wineName = normalizeText(name);
      const [byName, byAlias] = await Promise.all([
        db
          .from("wines")
          .select(`${WINE_COLUMNS}, producers_n:producers!inner(normalized_name)`)
          .eq("normalized_name", wineName)
          .eq("wine_type", type)
          .eq("producers_n.normalized_name", producerName)
          .or(visibleTo(householdId))
          .limit(10),
        db.from("wine_aliases").select("wine_id").eq("normalized_alias", wineName).limit(10),
      ]);
      if (byName.error) throw mapDbError(byName.error);
      if (byAlias.error) throw mapDbError(byAlias.error);
      const found = byName.data.map(toWine);
      const aliased = (byAlias.data ?? [])
        .map((a) => a.wine_id)
        .filter((id) => !found.some((w) => w.id === id));
      if (aliased.length > 0) {
        const { data, error } = await db
          .from("wines")
          .select(`${WINE_COLUMNS}, producers_n:producers!inner(normalized_name)`)
          .in("id", aliased)
          .eq("wine_type", type)
          .eq("status", "canonical")
          .eq("producers_n.normalized_name", producerName);
        if (error) throw mapDbError(error);
        found.push(...data.map(toWine));
      }
      return found;
    },

    findVintage: (wineId, year) => findVintage(wineId, year),

    async findOrCreateVintage(wineId, year) {
      const find = () => findVintage(wineId, year);
      const existing = await find();
      if (existing) return existing;
      const { data, error } = await db
        .from("wine_vintages")
        .insert({ wine_id: wineId, year })
        .select("id")
        .single();
      if (error) {
        if (isUniqueViolation(error)) {
          const raced = await find();
          if (raced) return raced;
        }
        throw mapDbError(error);
      }
      return data.id;
    },

    async listStorage(householdId) {
      const [locations, used] = await Promise.all([
        db
          .from("cellar_locations")
          .select(STORAGE_COLUMNS)
          .eq("household_id", householdId)
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true }),
        usedByLocation(householdId),
      ]);
      if (locations.error) throw mapDbError(locations.error);
      return (locations.data ?? []).map((r) => toStorage(r, used.get(r.id) ?? 0));
    },

    async getStorage(householdId, id) {
      const { data, error } = await db
        .from("cellar_locations")
        .select(STORAGE_COLUMNS)
        .eq("household_id", householdId)
        .eq("id", id)
        .maybeSingle();
      if (error) throw mapDbError(error);
      if (!data) return null;
      const count = await db
        .from("bottles")
        .select("id", { count: "exact", head: true })
        .eq("location_id", id)
        .eq("status", "in_cellar");
      if (count.error) throw mapDbError(count.error);
      return toStorage(data, count.count ?? 0);
    },

    async occupiedSlots(locationId): Promise<Slot[]> {
      const { data, error } = await db
        .from("bottles")
        .select("loc_row, loc_col")
        .eq("location_id", locationId)
        .eq("status", "in_cellar");
      if (error) throw mapDbError(error);
      return (data ?? []).flatMap((r) =>
        r.loc_row !== null && r.loc_col !== null ? [{ row: r.loc_row, col: r.loc_col }] : [],
      );
    },

    async createStorage(householdId, input: CreateStorage) {
      const cellarId = await ensureCellar(householdId);
      const { data, error } = await db
        .from("cellar_locations")
        .insert({
          cellar_id: cellarId,
          household_id: householdId,
          label: input.label,
          kind: input.kind,
          grid_rows: input.rows,
          grid_cols: input.cols,
        })
        .select(STORAGE_COLUMNS)
        .single();
      if (error) {
        if (isUniqueViolation(error))
          throw new DomainError("CONFLICT", "You already have a place with that name.");
        throw mapDbError(error);
      }
      return toStorage(data, 0);
    },

    async updateStorage(householdId, id, patch: UpdateStorage) {
      const update: Tables["cellar_locations"]["Update"] = {};
      if (patch.label !== undefined) update.label = patch.label;
      if (patch.kind !== undefined) update.kind = patch.kind;
      if (patch.rows !== undefined) update.grid_rows = patch.rows;
      if (patch.cols !== undefined) update.grid_cols = patch.cols;

      // A place with a template (Smart Cellar, sprint 1C) keeps its kind and a size its template allows: the old API
      // must not make the two disagree. A rename is never checked, and a place without a template is edited exactly
      // as it always was. The check and the write are tied together: the write only applies while the template is
      // still the one that was checked, so a layout saved in between is never overwritten by a stale check.
      let sameTemplate: { template: string | null } | null = null;
      if (patch.kind !== undefined || patch.rows !== undefined || patch.cols !== undefined) {
        const shape = await db
          .from("cellar_locations")
          .select("template, kind, grid_rows, grid_cols, cell_capacity")
          .eq("household_id", householdId)
          .eq("id", id)
          .maybeSingle();
        if (shape.error) {
          // A database without the Smart Cellar step (no such column): no place there has a template. Only that
          // answer means so; anything else is the error it is.
          if (!missingColumn(shape.error)) throw mapDbError(shape.error);
        } else if (!shape.data) {
          return null;
        } else {
          sameTemplate = { template: shape.data.template };
          if (shape.data.template !== null) {
            const problem = legacyEditProblem(
              {
                template: shape.data.template,
                kind: shape.data.kind as StorageKind,
                rows: shape.data.grid_rows,
                cols: shape.data.grid_cols,
                cellCapacity: shape.data.cell_capacity,
              },
              patch,
            );
            if (problem) throw legacyEditRefusal(problem);
          }
        }
      }

      let write = db
        .from("cellar_locations")
        .update(update)
        .eq("household_id", householdId)
        .eq("id", id);
      if (sameTemplate)
        write =
          sameTemplate.template === null
            ? write.is("template", null)
            : write.eq("template", sameTemplate.template);
      const { data, error } = await write.select(STORAGE_COLUMNS).maybeSingle();
      if (error) {
        if (isUniqueViolation(error))
          throw new DomainError("CONFLICT", "You already have a place with that name.");
        throw mapDbError(error);
      }
      if (!data) {
        if (!sameTemplate) return null;
        // Nothing matched: the place is gone, or its template changed after it was checked.
        const still = await db
          .from("cellar_locations")
          .select("id")
          .eq("household_id", householdId)
          .eq("id", id)
          .maybeSingle();
        if (still.error) throw mapDbError(still.error);
        if (!still.data) return null;
        throw new DomainError(
          "CONFLICT",
          "This place was just changed by someone else. Try again.",
          {
            retryable: true,
          },
        );
      }
      const used = await usedByLocation(householdId);
      return toStorage(data, used.get(id) ?? 0);
    },

    async renameIfCurrent(householdId, id, label, expectedRevision) {
      // One statement: Postgres takes the row lock and evaluates `updated_at = expected` again after any write that
      // got there first, so a rename never lands on a version the caller did not see. A rename touches no template,
      // size or kind (legacyEditProblem allows it on every place); row-level security keeps it in the household.
      const { data, error } = await db
        .from("cellar_locations")
        .update({ label })
        .eq("household_id", householdId)
        .eq("id", id)
        .eq("updated_at", expectedRevision)
        .select(`${STORAGE_COLUMNS}, updated_at`)
        .maybeSingle();
      if (error) {
        if (isUniqueViolation(error))
          throw new DomainError("CONFLICT", "You already have a place with that name.");
        // a revision that is not a timestamp at all names no version of this place
        if (error.code === "22007" || error.code === "22008") return "stale";
        throw mapDbError(error);
      }
      if (!data) {
        const still = await db
          .from("cellar_locations")
          .select("id")
          .eq("household_id", householdId)
          .eq("id", id)
          .maybeSingle();
        if (still.error) throw mapDbError(still.error);
        return still.data ? "stale" : null;
      }
      const used = await usedByLocation(householdId);
      return { row: toStorage(data, used.get(id) ?? 0), revision: data.updated_at };
    },

    async deleteStorage(householdId, id) {
      const { data, error } = await db
        .from("cellar_locations")
        .delete()
        .eq("household_id", householdId)
        .eq("id", id)
        .select("id");
      if (error) throw mapDbError(error);
      return (data?.length ?? 0) > 0;
    },

    async insertBottles(householdId, rows: NewBottle[]) {
      const inserts: Tables["bottles"]["Insert"][] = rows.map((r) => ({
        household_id: householdId,
        vintage_id: r.vintageId,
        format_ml: r.formatMl,
        status: "in_cellar",
        location_id: r.locationId,
        loc_row: r.row,
        loc_col: r.col,
        purchase_price_cents: r.priceCents,
        currency: r.currency,
        purchased_at: r.purchasedAt,
        purchased_from: r.purchasedFrom ?? null,
        notes: r.notes ?? null,
        front_image_id: r.frontImageId ?? null,
      }));
      const { data, error } = await db.from("bottles").insert(inserts).select("id");
      if (error) throw mapDbError(error);
      return (data ?? []).map((r) => r.id);
    },

    async listInventory(householdId): Promise<InventoryRow[]> {
      const { data, error } = await allRows((from, to) =>
        db
          .from("bottles")
          .select(
            "id, created_at, front_image_id, format_ml, location_id, loc_row, loc_col, purchase_price_cents, currency, wine_vintages!inner(id, year, wines!inner(id, name, wine_type, region, appellation, country_code, producers!inner(name))), cellar_locations(label)",
          )
          .eq("household_id", householdId)
          .eq("status", "in_cellar")
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
      if (error) throw mapDbError(error);
      // Photos are looked up once for the whole list, and only when some bottle has one.
      const withPhoto = data.some((b) => b.front_image_id !== null);
      const images = new Map<string, ImageRef>();
      if (withPhoto) {
        const found = await allRows((from, to) =>
          db
            .from("bottle_images")
            .select(IMAGE_REF_COLUMNS)
            .eq("household_id", householdId)
            .order("id")
            .range(from, to),
        );
        if (found.error) throw mapDbError(found.error);
        for (const i of found.data) images.set(i.id, toImageRef(i));
      }
      return data.map((b) => ({
        image: b.front_image_id ? (images.get(b.front_image_id) ?? null) : null,
        bottleId: b.id,
        vintageId: b.wine_vintages.id,
        wineId: b.wine_vintages.wines.id,
        producer: b.wine_vintages.wines.producers.name,
        wineName: b.wine_vintages.wines.name,
        type: b.wine_vintages.wines.wine_type as WineType,
        year: b.wine_vintages.year,
        region: b.wine_vintages.wines.region,
        appellation: b.wine_vintages.wines.appellation,
        countryCode: b.wine_vintages.wines.country_code,
        locationId: b.location_id,
        locationLabel: b.cellar_locations?.label ?? null,
        row: b.loc_row,
        col: b.loc_col,
        priceCents: b.purchase_price_cents,
        currency: b.currency,
        addedAt: b.created_at,
        formatMl: b.format_ml,
      }));
    },
    async mergeWines(sourceWineId, targetWineId) {
      const { data, error } = await server().mergeWines({
        p_source: sourceWineId,
        p_target: targetWineId,
      });
      if (error) throw mergeWinesError(error);
      return Number(data ?? 0);
    },

    async mergeLosses(sourceWineId, targetWineId) {
      const { data, error } = await db
        .from("wines")
        .select(
          "id, status, owner_household_id, wine_vintages(year, abv), wine_grapes(grape_id, pct)",
        )
        .in("id", [sourceWineId, targetWineId]);
      if (error) throw mapDbError(error);
      const [source, target] = [sourceWineId, targetWineId].map((id) => {
        const wine = data.find((w) => w.id === id);
        return wine
          ? {
              householdId: wine.owner_household_id,
              shared: wine.status === "canonical",
              grapes: wine.wine_grapes.map((g) => ({ id: g.grape_id, pct: g.pct })),
              years: wine.wine_vintages.map((v) => ({ year: v.year, abv: v.abv })),
            }
          : null;
      });
      if (!source || !target) return null;
      // only a household's own wine is ever merged away (merge_wines refuses it too)
      if (!source.householdId) throw new DomainError("FORBIDDEN");
      const reviews = await server().publishedReviewsOn(source.householdId, sourceWineId);
      return { ...mergeFactsLost(source, target), reviews };
    },

    async listGone(householdId, limit) {
      const { data, error } = await db
        .from("bottles")
        .select(
          "id, status, opened_at, updated_at, wine_vintages!inner(id, year, wines!inner(name, wine_type, producers!inner(name)))",
        )
        .eq("household_id", householdId)
        .in("status", ["opened", "gifted", "removed"])
        .order("updated_at", { ascending: false })
        .limit(limit);
      if (error) throw mapDbError(error);
      return (data ?? []).map((b) => ({
        bottleId: b.id,
        vintageId: b.wine_vintages.id,
        producer: b.wine_vintages.wines.producers.name,
        wineName: b.wine_vintages.wines.name,
        type: b.wine_vintages.wines.wine_type as WineType,
        year: b.wine_vintages.year,
        status: b.status as "opened" | "gifted" | "removed",
        openedAt: b.opened_at ?? "",
        at: b.opened_at ?? b.updated_at,
      }));
    },
    async listBottleSpans(householdId) {
      const { data, error } = await allRows((from, to) =>
        db
          .from("bottles")
          .select(
            "id, vintage_id, status, format_ml, created_at, opened_at, updated_at, purchased_at, purchase_price_cents, currency",
          )
          .eq("household_id", householdId)
          .order("id")
          .range(from, to),
      );
      if (error) throw mapDbError(error);
      return data.map((b) => ({
        vintageId: b.vintage_id,
        from: b.created_at,
        until: b.status === "in_cellar" ? null : (b.opened_at ?? b.updated_at),
        formatMl: b.format_ml,
        life:
          b.status === "removed"
            ? null
            : {
                purchasedAt: b.purchased_at,
                priceCents: b.purchase_price_cents,
                currency: b.currency,
                formatMl: b.format_ml,
                addedAt: b.created_at,
                openedAt: b.status === "opened" ? b.opened_at : null,
              },
      }));
    },

    async listRecentlyOpened(householdId, limit) {
      const { data, error } = await db
        .from("bottles")
        .select(
          "id, opened_at, wine_vintages!inner(id, year, wines!inner(name, wine_type, producers!inner(name)))",
        )
        .eq("household_id", householdId)
        .eq("status", "opened")
        .not("opened_at", "is", null)
        .order("opened_at", { ascending: false })
        .limit(limit);
      if (error) throw mapDbError(error);
      return (data ?? []).map((b) => ({
        bottleId: b.id,
        vintageId: b.wine_vintages.id,
        producer: b.wine_vintages.wines.producers.name,
        wineName: b.wine_vintages.wines.name,
        type: b.wine_vintages.wines.wine_type as WineType,
        year: b.wine_vintages.year,
        openedAt: b.opened_at ?? "",
      }));
    },
    async getVintage(householdId, vintageId) {
      const vintage = await db
        .from("wine_vintages")
        .select(VINTAGE_COLUMNS)
        .eq("id", vintageId)
        .maybeSingle();
      if (vintage.error) throw mapDbError(vintage.error);
      if (!vintage.data) return null;
      const bottles = await db
        .from("bottles")
        .select(BOTTLE_COLUMNS)
        .eq("household_id", householdId)
        .eq("vintage_id", vintageId)
        .in("status", ["in_cellar", "opened"])
        .order("created_at", { ascending: true })
        // bottles added together have one time: without a last key their order is anyone's guess
        .order("id")
        .limit(VINTAGE_BOTTLES);
      if (bottles.error) throw mapDbError(bottles.error);
      return {
        ...toVintage(vintage.data),
        bottles: (bottles.data ?? []).map(toBottle),
        image: await latestImage(householdId, vintageId),
      };
    },

    async getImageRef(householdId, imageId) {
      const { data, error } = await db
        .from("bottle_images")
        .select(IMAGE_REF_COLUMNS)
        .eq("household_id", householdId)
        .eq("id", imageId)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return data ? toImageRef(data) : null;
    },

    async latestImageId(householdId, vintageId) {
      return (await latestImage(householdId, vintageId))?.id ?? null;
    },

    async latestImageRef(householdId, vintageId, side) {
      return latestImage(householdId, vintageId, side);
    },

    async attachImage(householdId, vintageId, imageId, side = "front") {
      const { data, error } = await db
        .from("bottles")
        .update(side === "front" ? { front_image_id: imageId } : { back_image_id: imageId })
        .eq("household_id", householdId)
        .eq("vintage_id", vintageId)
        .in("status", ["in_cellar", "opened"])
        .select("id");
      if (error) throw mapDbError(error);
      return data?.length ?? 0;
    },

    async attachBackIfEmpty(_householdId, vintageId, imageId) {
      const { data, error } = await db.rpc("attach_back_label_if_empty", {
        p_vintage_id: vintageId,
        p_image_id: imageId,
      });
      // No fallback: until migration 20261103000026 has run, nothing is attached (a check-then-write here would
      // bring back the very race the function closes). The caller says it failed and offers to try again.
      if (error) throw mapDbError(error);
      return data === "attached" || data === "exists" ? data : "not_found";
    },

    async swapBottles(householdId, a, b) {
      const { data, error } = await db.rpc("swap_bottles", {
        p_household: householdId,
        p_a: a.bottleId,
        p_a_location: a.locationId,
        p_a_row: a.row,
        p_a_col: a.col,
        p_b: b.bottleId,
        p_b_location: b.locationId,
        p_b_row: b.row,
        p_b_col: b.col,
      });
      // No fallback: two separate moves are exactly what the function exists to avoid (one bottle per spot would
      // refuse the first, or leave a bottle without its place). Until migration 20261104000027 has run, it fails.
      if (error) throw mapDbError(error);
      return data === "swapped" || data === "stale" || data === "gone" ? data : "not_found";
    },

    async getBottle(householdId, bottleId) {
      const { data, error } = await db
        .from("bottles")
        .select(BOTTLE_COLUMNS)
        .eq("household_id", householdId)
        .eq("id", bottleId)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return data ? toBottle(data) : null;
    },

    async updateBottle(householdId, bottleId, patch, fromStatuses, only) {
      const update: Tables["bottles"]["Update"] = {};
      if (patch.status !== undefined) update.status = patch.status;
      if (patch.locationId !== undefined) update.location_id = patch.locationId;
      if (patch.row !== undefined) update.loc_row = patch.row;
      if (patch.col !== undefined) update.loc_col = patch.col;
      if (patch.openedAt !== undefined) update.opened_at = patch.openedAt;
      if (patch.vintageId !== undefined) update.vintage_id = patch.vintageId;
      let write = db
        .from("bottles")
        .update(update)
        .eq("id", bottleId)
        .eq("household_id", householdId)
        .in("status", [...fromStatuses]);
      if (only?.unplaced) write = write.is("location_id", null);
      const { data, error } = await write.select(BOTTLE_COLUMNS).maybeSingle();
      if (error) throw mapDbError(error);
      return data ? toBottle(data) : null;
    },

    async deleteBottles(householdId, bottleIds) {
      if (bottleIds.length === 0) return;
      const { error } = await db
        .from("bottles")
        .delete()
        .eq("household_id", householdId)
        .in("id", bottleIds);
      if (error) throw mapDbError(error);
    },

    async markOpened(householdId, bottleIds, openedAt) {
      if (bottleIds.length === 0) return 0;
      const { data, error } = await db
        .from("bottles")
        .update({ status: "opened", opened_at: openedAt })
        .eq("household_id", householdId)
        .eq("status", "in_cellar")
        .in("id", bottleIds)
        .select("id");
      if (error) throw mapDbError(error);
      return data?.length ?? 0;
    },

    async updatePurchase(householdId, vintageId, patch) {
      const update: Tables["bottles"]["Update"] = {};
      if (patch.priceCents !== undefined) update.purchase_price_cents = patch.priceCents;
      if (patch.currency !== undefined) update.currency = patch.currency;
      if (patch.purchasedAt !== undefined) update.purchased_at = patch.purchasedAt;
      if (patch.purchasedFrom !== undefined) update.purchased_from = patch.purchasedFrom;
      const { data, error } = await db
        .from("bottles")
        .update(update)
        .eq("household_id", householdId)
        .eq("vintage_id", vintageId)
        .eq("status", "in_cellar")
        .select("id");
      if (error) throw mapDbError(error);
      return data?.length ?? 0;
    },

    async findGrapes(names) {
      if (names.length === 0) return { ids: [], missing: [] };
      // A row that has exactly this name comes first (the names a wine has are the table's own), then the grape the
      // name is another word for.
      const keys = names.map((name) => [normalizeText(name), grapeKey(name)] as const);
      const { data, error } = await db
        .from("grapes")
        .select("id, normalized_name")
        .in("normalized_name", [...new Set(keys.flat())]);
      if (error) throw mapDbError(error);
      const rows = new Map(data.map((g) => [g.normalized_name, g.id]));
      const found = keys.map(([own, known]) => rows.get(own) ?? rows.get(known));
      return {
        ids: [...new Set(found.filter((id) => id !== undefined))],
        missing: names.filter((_, i) => found[i] === undefined),
      };
    },

    async fillWineGrapes(wineId, ids) {
      const { data, error } = await db
        .from("wine_grapes")
        .select("grape_id")
        .eq("wine_id", wineId)
        .limit(1);
      if (error) throw mapDbError(error);
      if (data.length === 0) await addGrapes(wineId, ids);
    },

    async changeWineGrapes(wineId, add, remove) {
      // first what is new, then what is gone: cut off halfway, the wine has a grape too many and never none
      await addGrapes(wineId, add);
      const gone = remove.filter((id) => !add.includes(id));
      if (gone.length === 0) return;
      const { error } = await db
        .from("wine_grapes")
        .delete()
        .eq("wine_id", wineId)
        .in("grape_id", gone);
      if (error) throw mapDbError(error);
    },

    async updateWine(wineId, patch: UpdateWine) {
      const update: Tables["wines"]["Update"] = {};
      if (patch.name !== undefined) update.name = patch.name;
      if (patch.region !== undefined) update.region = patch.region;
      if (patch.countryCode !== undefined) update.country_code = patch.countryCode;
      if (patch.appellation !== undefined) update.appellation = patch.appellation;
      const { data, error } = await db
        .from("wines")
        .update(update)
        .eq("id", wineId)
        .select(WINE_COLUMNS)
        .maybeSingle();
      if (error) {
        if (isUniqueViolation(error))
          throw new DomainError(
            "CONFLICT",
            "You already have a wine with that name from this producer.",
          );
        throw mapDbError(error);
      }
      return data ? toWine(data) : null;
    },

    async getBottleVintage(householdId, bottleId) {
      const { data, error } = await db
        .from("bottles")
        .select("vintage_id")
        .eq("household_id", householdId)
        .eq("id", bottleId)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return data?.vintage_id ?? null;
    },

    async listTastings(householdId, vintageId) {
      const { data, error } = await db
        .from("tastings")
        .select(TASTING_COLUMNS)
        .eq("household_id", householdId)
        .eq("vintage_id", vintageId)
        .order("tasted_at", { ascending: false })
        .order("id")
        .limit(VINTAGE_TASTINGS);
      if (error && isMissingTable(error)) return [];
      if (error) throw mapDbError(error);
      return (data ?? []).map(toTasting);
    },

    async listScores(householdId) {
      const { data, error } = await allRows((from, to) =>
        db
          .from("tastings")
          .select("vintage_id, score")
          .eq("household_id", householdId)
          .not("score", "is", null)
          .order("id")
          .range(from, to),
      );
      if (error && isMissingTable(error)) return [];
      if (error) throw mapDbError(error);
      return data.flatMap((r) =>
        r.score === null ? [] : [{ vintageId: r.vintage_id, score: r.score }],
      );
    },

    async listMyJournal(householdId, userId, limit) {
      // Only the person's own tastings in this household (RLS lets members read the household's; this narrows
      // it to the author). Uses tastings_user_idx (user_id, tasted_at desc).
      const { data, error } = await db
        .from("tastings")
        .select(
          "id, vintage_id, bottle_id, score, descriptors, note, tasted_at, bottles(front_image_id, status), wine_vintages!inner(id, year, wines!inner(id, name, wine_type, producers!inner(name)))",
        )
        .eq("household_id", householdId)
        .eq("user_id", userId)
        .order("tasted_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit + 1);
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      const imageIds = [
        ...new Set(
          data.flatMap((r) => (r.bottles?.front_image_id ? [r.bottles.front_image_id] : [])),
        ),
      ];
      const images = new Map<string, ImageRef>();
      if (imageIds.length > 0) {
        const found = await db
          .from("bottle_images")
          .select(IMAGE_REF_COLUMNS)
          .eq("household_id", householdId)
          .in("id", imageIds);
        if (found.error) throw mapDbError(found.error);
        for (const i of found.data) images.set(i.id, toImageRef(i));
      }
      // A tasting whose bottle is still opened can be edited, and its wine's page opens. For the others (bottle
      // deleted, or no longer opened) ask once, for just those vintages, whether the household still has the wine
      // in the cellar or opened: only then does its page open.
      const opened = (r: (typeof data)[number]) =>
        r.bottle_id !== null && r.bottles?.status === "opened";
      const unsure = [...new Set(data.filter((r) => !opened(r)).map((r) => r.vintage_id))];
      const available = new Set<string>();
      for (let i = 0; i < unsure.length; i += 100) {
        const found = await db
          .from("bottles")
          .select("vintage_id")
          .eq("household_id", householdId)
          .in("vintage_id", unsure.slice(i, i + 100))
          .in("status", ["in_cellar", "opened"]);
        if (found.error) throw mapDbError(found.error);
        for (const b of found.data) available.add(b.vintage_id);
      }
      return data.map((r) => ({
        tastingId: r.id,
        vintageId: r.vintage_id,
        wineId: r.wine_vintages.wines.id,
        bottleId: r.bottle_id,
        editable: opened(r),
        wineAvailable: opened(r) || available.has(r.vintage_id),
        producer: r.wine_vintages.wines.producers.name,
        wineName: r.wine_vintages.wines.name,
        year: r.wine_vintages.year,
        type: r.wine_vintages.wines.wine_type as WineType,
        image: r.bottles?.front_image_id ? (images.get(r.bottles.front_image_id) ?? null) : null,
        score: r.score,
        descriptors: r.descriptors as Descriptor[],
        note: r.note,
        tastedAt: r.tasted_at,
      }));
    },

    async listMyJournalScores(householdId, userId) {
      const { data, error } = await allRows((from, to) =>
        db
          .from("tastings")
          .select("id, score, wine_vintages!inner(wine_id)")
          .eq("household_id", householdId)
          .eq("user_id", userId)
          .order("id")
          .range(from, to),
      );
      if (error && isMissingTable(error)) return [];
      if (error) throw mapDbError(error);
      return data.map((r) => ({ wineId: r.wine_vintages.wine_id, score: r.score }));
    },

    async getMyTasting(userId, bottleId) {
      const { data, error } = await db
        .from("tastings")
        .select(TASTING_COLUMNS)
        .eq("user_id", userId)
        .eq("bottle_id", bottleId)
        .maybeSingle();
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return data ? toTasting(data) : null;
    },

    async insertTasting(input) {
      const { data, error } = await db
        .from("tastings")
        .insert({
          household_id: input.householdId,
          vintage_id: input.vintageId,
          bottle_id: input.bottleId,
          score: input.score,
          descriptors: input.descriptors,
          note: input.note,
        })
        .select(TASTING_COLUMNS)
        .single();
      if (error) {
        if (isMissingTable(error)) throw ratingsNotReady();
        if (isUniqueViolation(error))
          throw new DomainError("CONFLICT", "You have already rated this bottle.");
        throw mapDbError(error);
      }
      return toTasting(data);
    },

    async updateTasting(id, patch) {
      const { data, error } = await db
        .from("tastings")
        .update({ score: patch.score, descriptors: patch.descriptors, note: patch.note })
        .eq("id", id)
        .select(TASTING_COLUMNS)
        .maybeSingle();
      if (error && isMissingTable(error)) throw ratingsNotReady();
      if (error) throw mapDbError(error);
      return data ? toTasting(data) : null;
    },

    async deleteMyTasting(userId, bottleId, only) {
      let query = db.from("tastings").delete().eq("user_id", userId).eq("bottle_id", bottleId);
      // only exactly this answer: not when it was changed (or taken back and given again) since
      if (only) query = query.eq("id", only.id).eq("updated_at", only.updatedAt);
      const { data, error } = await query.select("id");
      if (error && isMissingTable(error)) return false;
      if (error) throw mapDbError(error);
      return (data ?? []).length > 0;
    },

    async listMyTastingScores(userId, bottleIds) {
      if (bottleIds.length === 0) return [];
      const { data, error } = await db
        .from("tastings")
        .select("bottle_id, score")
        .eq("user_id", userId)
        .in("bottle_id", bottleIds);
      if (error && isMissingTable(error)) return [];
      if (error) throw mapDbError(error);
      return (data ?? []).flatMap((r) =>
        r.bottle_id === null ? [] : [{ bottleId: r.bottle_id, score: r.score }],
      );
    },

    async insertTastings(rows) {
      if (rows.length === 0) return 0;
      const { data, error } = await db
        .from("tastings")
        .insert(
          rows.map((r) => ({
            household_id: r.householdId,
            vintage_id: r.vintageId,
            bottle_id: r.bottleId,
            score: r.score,
            note: r.note,
            tasted_at: r.tastedAt,
          })),
        )
        .select("id");
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return data?.length ?? 0;
    },

    async listFavoriteWineIds(userId) {
      const { data, error } = await allRows((from, to) =>
        db
          .from("favorites")
          .select("wine_id")
          .eq("user_id", userId)
          .order("wine_id")
          .range(from, to),
      );
      if (error) throw mapDbError(error);
      return data.map((r) => r.wine_id);
    },

    async addFavorites(userId, wineIds) {
      if (wineIds.length === 0) return;
      const { error } = await db.from("favorites").upsert(
        wineIds.map((wine_id) => ({ user_id: userId, wine_id })),
        { onConflict: "user_id,wine_id", ignoreDuplicates: true },
      );
      if (error) throw mapDbError(error);
    },

    async setFavorite(userId, wineId, favorite) {
      if (favorite) {
        // "Already starred" is fine: ignore the duplicate instead of failing.
        const { error } = await db
          .from("favorites")
          .upsert(
            { user_id: userId, wine_id: wineId },
            { onConflict: "user_id,wine_id", ignoreDuplicates: true },
          );
        if (error) throw mapDbError(error);
      } else {
        const { error } = await db
          .from("favorites")
          .delete()
          .eq("user_id", userId)
          .eq("wine_id", wineId);
        if (error) throw mapDbError(error);
      }
    },
  };
  return repository;
}

// ---- Adding bottles exactly once (Scanner 2.0, migration 20261210000060) ------------------------------------

/** What is kept with a key: which bottles the first request added and how many of them got a spot. Numbers and ids. */
export interface BottleAddAnswer {
  bottleIds: string[];
  placed: number;
  unplaced: number;
  /** The spot the first bottle took, when an exact spot was asked for and given. */
  firstSlot: { row: number; col: number } | null;
}

export type BottleAddOutcome =
  /**
   * `replayed`: the key was used before for this same request. `mismatch`: it was used before for another request.
   * Either way nothing was added now, and `answer` is what the first request added.
   */
  { status: "added" | "replayed" | "mismatch"; answer: BottleAddAnswer };

/**
 * Adds bottles once per key. Both calls answer NULL when the database step has not been taken (the function does not
 * exist): the service then adds the plain way, as before.
 */
export interface BottleAddOnce {
  /** What an earlier request with this key was answered, with the hash of what it asked; null when not known. */
  lookup(
    householdId: string,
    key: string,
  ): Promise<{ hash: string; answer: BottleAddAnswer } | null>;
  /**
   * Claims the key, inserts the rows and keeps the answer, in one transaction, as the signed-in person. A spot
   * that was just taken throws CONFLICT exactly as `insertBottles` does, and leaves the key free.
   */
  insert(
    householdId: string,
    key: string,
    requestHash: string,
    rows: NewBottle[],
    placement: Omit<BottleAddAnswer, "bottleIds">,
  ): Promise<BottleAddOutcome | null>;
}

/** What a failed merge_wines says, for the person merging. */
export function mergeWinesError(error: { code?: string; message?: string }): DomainError {
  // PGRST202: the function isn't there, because the database step hasn't been taken.
  if (error.code === "PGRST202" || error.code === "42883")
    return new DomainError(
      "INTERNAL",
      "Merging wines needs one more database step before it works. Everything else is fine. See docs/SETUP.md, “Updating the database”.",
    );
  // A wish added to one of the two wines at that very moment (0089): the whole merge was undone, and trying again
  // gives the right answer. Only that one: any other 40001 is not a wishlist changed under the merge.
  if (error.code === "40001" && error.message === "merge_wishes_changed")
    return new DomainError(
      "CONFLICT",
      "Someone changed the wishlist at the same moment, so nothing was merged. Try again.",
      { cause: error, retryable: true },
    );
  // The person's membership of the household was being changed at that very moment (0089): the merge was undone.
  if (error.code === "40001" && error.message === "membership_changing")
    return new DomainError(
      "CONFLICT",
      "The members of this household changed at the same moment, so nothing was merged. Try again.",
      { cause: error, retryable: true },
    );
  // Someone else wrote to one of the two wines at that very moment, and the database undid the merge as a whole to let
  // that go first (a deadlock; 0096 names when that can still happen), or the wine that stays was linked to another one
  // meanwhile (0096: merge_photos_changed).
  if (
    error.code === "40P01" ||
    (error.code === "40001" && error.message === "merge_photos_changed")
  )
    return new DomainError(
      "CONFLICT",
      "Someone else was changing this wine at the same moment, so nothing was merged. Try again.",
      { cause: error, retryable: true },
    );
  return mapDbError(error);
}

const missingFunction = (error: { code?: string }) =>
  error.code === "PGRST202" || error.code === "42883";

const whole = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;

/** Reads a stored answer; one that is not shaped as expected is treated as unknown, never guessed at. */
function answerOf(raw: unknown): BottleAddAnswer | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const placed = whole(r.placed);
  const unplaced = whole(r.unplaced);
  if (!Array.isArray(r.bottleIds) || !r.bottleIds.every((id) => typeof id === "string"))
    return null;
  if (placed === null || unplaced === null) return null;
  const row = whole(r.firstRow);
  const col = whole(r.firstCol);
  return {
    bottleIds: r.bottleIds as string[],
    placed,
    unplaced,
    firstSlot: row !== null && col !== null && row >= 1 && col >= 1 ? { row, col } : null,
  };
}

/** Run as the signed-in person: the database function inserts under their own row-level security. */
export function createBottleAddOnce(db: Db): BottleAddOnce {
  return {
    async lookup(householdId, key) {
      const { data, error } = await db.rpc("bottle_add_lookup", {
        p_household: householdId,
        p_key: key,
      });
      if (error) {
        if (missingFunction(error)) return null;
        throw mapDbError(error);
      }
      const row = data as { hash?: unknown; result?: unknown } | null;
      const answer = answerOf(row?.result);
      return row && typeof row.hash === "string" && answer ? { hash: row.hash, answer } : null;
    },

    async insert(householdId, key, requestHash, rows, placement) {
      const { data, error } = await db.rpc("add_bottles_once", {
        p_household: householdId,
        p_key: key,
        p_request_hash: requestHash,
        p_rows: rows.map((r) => ({
          vintage_id: r.vintageId,
          format_ml: r.formatMl,
          location_id: r.locationId,
          loc_row: r.row,
          loc_col: r.col,
          purchase_price_cents: r.priceCents,
          currency: r.currency,
          purchased_at: r.purchasedAt,
          purchased_from: r.purchasedFrom ?? null,
          notes: r.notes ?? null,
          front_image_id: r.frontImageId ?? null,
        })),
        // numbers only: the database refuses anything else in here
        p_summary: {
          placed: placement.placed,
          unplaced: placement.unplaced,
          ...(placement.firstSlot
            ? { firstRow: placement.firstSlot.row, firstCol: placement.firstSlot.col }
            : {}),
        },
      });
      if (error) {
        if (missingFunction(error)) return null;
        throw mapDbError(error);
      }
      const row = data as { status?: unknown; result?: unknown } | null;
      const answer = answerOf(row?.result);
      if (
        (row?.status !== "added" && row?.status !== "replayed" && row?.status !== "mismatch") ||
        !answer
      )
        throw new DomainError("INTERNAL");
      return { status: row.status, answer };
    },
  };
}
