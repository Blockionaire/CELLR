import "server-only";
import type {
  BottleArtRef,
  BottleStatus,
  Spot,
  BottleView,
  CreateStorage,
  CreateWine,
  Descriptor,
  ImageRef,
  ImageSide,
  JournalEntry,
  MergeLosses,
  Slot,
  StorageKind,
  UpdateStorage,
  UpdateWine,
  WineDetail,
  WineSummary,
  WineType,
  BottleLife,
  BottleSpan,
} from "@cellr/domain";

export interface ActiveHousehold {
  id: string;
  currency: string;
}

export interface StorageRow {
  id: string;
  label: string;
  kind: StorageKind;
  rows: number;
  cols: number;
  /** Bottles currently in the cellar that sit in this unit. */
  used: number;
}

/** One physical bottle that is in the cellar, with just enough context to draw a card. */
export interface InventoryRow {
  bottleId: string;
  vintageId: string;
  wineId: string;
  producer: string;
  wineName: string;
  type: WineType;
  year: number | null;
  region: string | null;
  appellation: string | null;
  countryCode: string | null;
  locationId: string | null;
  locationLabel: string | null;
  row: number | null;
  col: number | null;
  priceCents: number | null;
  currency: string | null;
  addedAt: string;
  /** The bottle's size in ml (a half bottle is 375, a magnum 1500). Absent: a standard 75 cl bottle. */
  formatMl?: number;
  /** The label photo of this bottle, if it has one. */
  image: ImageRef | null;
  /** The AI's drinking window for this vintage (set by the service when it knows one). */
  aiWindow?: { from: number; until: number } | null;
  /** The wine's published 2D bottle picture, when the library has one. */
  art?: BottleArtRef | null;
}

/** What a person wrote about a bottle. */
export interface TastingRow {
  id: string;
  vintageId: string;
  bottleId: string | null;
  userId: string;
  userName: string | null;
  score: number | null;
  descriptors: Descriptor[];
  note: string | null;
  tastedAt: string;
  /** When it was last changed: what a take-back of exactly this answer names (TastingView.updatedAt). */
  updatedAt?: string;
}

export interface NewTasting {
  householdId: string;
  vintageId: string;
  bottleId: string;
  score: number | null;
  descriptors: Descriptor[];
  note: string | null;
}

export interface TastingPatch {
  score: number | null;
  descriptors: Descriptor[];
  note: string | null;
}

/** One opened bottle, with what it was. */
export interface OpenedRow {
  bottleId: string;
  vintageId: string;
  producer: string;
  wineName: string;
  type: WineType;
  year: number | null;
  openedAt: string;
}

/** A wine to find or create; an import may say outright that there is no appellation. */
export type NewWine = Omit<CreateWine, "appellation"> & { appellation?: string | null | undefined };

export interface NewBottle {
  vintageId: string;
  formatMl: number;
  locationId: string | null;
  row: number | null;
  col: number | null;
  priceCents: number | null;
  currency: string | null;
  purchasedAt: string | null;
  /** Only an import knows these. */
  purchasedFrom?: string | null | undefined;
  notes?: string | null | undefined;
  /** The label photo the bottle starts with. */
  frontImageId?: string | null | undefined;
}

/** A tasting carried over from an earlier app; the date it happened is kept. */
export interface ImportedTasting {
  householdId: string;
  vintageId: string;
  bottleId: string | null;
  score: number | null;
  note: string | null;
  tastedAt: string;
}

export type BottleRow = BottleView;

/** A vintage with every bottle the household has of it that is in the cellar or already opened. */
export interface VintageRows {
  vintageId: string;
  year: number | null;
  /** The wine itself; whether the viewer has starred it is added by the service. */
  wine: Omit<WineDetail, "favorite">;
  /** A wine of the shared catalogue, which nobody edits. For the server only: the page does not say it (`wine.catalog`). */
  shared?: boolean;
  bottles: BottleRow[];
  /** The newest label photo of any of these bottles. */
  image: ImageRef | null;
}

export interface BottlePatch {
  status?: BottleStatus;
  locationId?: string | null;
  row?: number | null;
  col?: number | null;
  /** Set to null when a bottle comes back into the cellar. */
  openedAt?: null;
  /** Another vintage of the same wine (a corrected year). */
  vintageId?: string;
}

export interface PurchasePatch {
  priceCents?: number | null;
  currency?: string | null;
  purchasedAt?: string | null;
  purchasedFrom?: string | null;
}

/** What an import looks up or makes many of at once. */
export interface WantedProducer {
  name: string;
  countryCode: string | null;
}
export interface WantedWine {
  producerId: string;
  input: NewWine;
}
/** `catalog`: it is the shared catalogue's, so the household cannot add a year to it. */
export interface FoundWine {
  id: string;
  catalog: boolean;
}
export interface WantedVintage {
  wineId: string;
  year: number | null;
}

/**
 * Data access for the cellar. Every call runs AS the signed-in user, so row-level security is the
 * final authority: another household's rows are simply invisible, and writes into them are refused.
 */
/** A bottle's stay, with what it cost and when it was opened; `life` is null for one taken out as a mistake. */
export type BottleHistory = BottleSpan & { life: BottleLife | null };

export interface CellarRepository {
  /** The household the caller is working in (their active one, else their first), or null. */
  getActiveHousehold(userId: string): Promise<ActiveHousehold | null>;

  /** Wines the household can pick from: its own plus the shared catalogue. Newest first. */
  listWines(householdId: string): Promise<WineSummary[]>;
  /** Only the household's own wines (never the catalogue's): bounded by the household. */
  listOwnWines(householdId: string): Promise<WineSummary[]>;
  getWine(wineId: string): Promise<WineSummary | null>;
  /**
   * Finds the producer by (accent-insensitive) name or creates a private one. Returns its id. `exactCountry`: a
   * household producer without a country is not reused for a given country (a same-named wine there is from
   * elsewhere).
   */
  findOrCreateProducer(
    householdId: string,
    name: string,
    countryCode: string | null,
    exactCountry?: boolean,
  ): Promise<string>;
  /**
   * `created`: this call made the wine (false: it found one the household or the catalogue already had). `own`: only the
   * household's own wine will do, also when the catalogue has the same one.
   */
  findOrCreateWine(
    householdId: string,
    producerId: string,
    input: NewWine,
    own?: boolean,
  ): Promise<WineSummary & { created?: boolean }>;
  /** R-27: keep that this household's own wine was filled in from an external record. Null = not deployed. */
  recordWineOrigin(householdId: string, wineId: string, recordId: string): Promise<string | null>;
  /** `year` null = non-vintage. Returns the vintage id. */
  findOrCreateVintage(wineId: string, year: number | null): Promise<string>;
  /** The same three for many at once (catalogue-groups.ts): the ids in the order asked, as one by one would give. */
  findOrCreateProducers(householdId: string, wanted: readonly WantedProducer[]): Promise<string[]>;
  findOrCreateWines(
    householdId: string,
    wanted: readonly WantedWine[],
    own?: boolean,
  ): Promise<FoundWine[]>;
  findOrCreateVintages(wanted: readonly WantedVintage[]): Promise<string[]>;
  /** The vintages there are, in the order asked, and null where there is none. Reads only. */
  findVintages(wanted: readonly WantedVintage[]): Promise<Array<string | null>>;
  /** The vintage of a wine and year, if there is one: reads only, never writes (a repeated add is answered so). */
  findVintage(wineId: string, year: number | null): Promise<string | null>;
  /**
   * The vintage of a catalogue (canonical) wine, added when the catalogue does not list that year yet (people
   * cannot write the catalogue; a narrow database function does just this). Null = that step is not set up yet.
   */
  catalogVintage(wineId: string, year: number | null): Promise<string | null>;
  /**
   * After a person added bottles of a household wine: offers the confirmation to catalogue learning (which decides,
   * in the database, whether it may count). Returns what happened, or null when that step is not set up.
   */
  /**
   * After bottles were saved with a scanned photo: tells catalogue learning whether the wine the scan proposed was
   * kept, corrected or replaced (the database compares, once, and only when collection is allowed). Null before the
   * database step exists.
   */
  recordScanOutcome(wineId: string, year: number | null, imageId: string): Promise<string | null>;
  recordCatalogConfirmation(
    wineId: string,
    year: number | null,
    imageId: string | null,
  ): Promise<string | null>;
  /**
   * Wines with exactly this identity that the household can see: the producer's and the wine's name after
   * normalising (or one of a catalogue wine's verified aliases), and the colour. Its own and the catalogue's.
   */
  findWinesByIdentity(
    householdId: string,
    producer: string,
    name: string,
    type: WineType,
  ): Promise<WineSummary[]>;

  listStorage(householdId: string): Promise<StorageRow[]>;
  getStorage(householdId: string, id: string): Promise<StorageRow | null>;
  occupiedSlots(locationId: string): Promise<Slot[]>;
  createStorage(householdId: string, input: CreateStorage): Promise<StorageRow>;
  /** Null = no such place in this household. */
  updateStorage(householdId: string, id: string, patch: UpdateStorage): Promise<StorageRow | null>;
  /**
   * Renames a place only while it is still at `expectedRevision` (its updated_at): one UPDATE whose WHERE carries the
   * revision, so the check and the write cannot be separated by another write. "stale": the place exists and has
   * changed since; null: no such place in this household.
   */
  renameIfCurrent(
    householdId: string,
    id: string,
    label: string,
    expectedRevision: string,
  ): Promise<{ row: StorageRow; revision: string } | "stale" | null>;
  /** False = nothing was deleted (not the owner, or already gone). */
  deleteStorage(householdId: string, id: string): Promise<boolean>;

  insertBottles(householdId: string, rows: NewBottle[]): Promise<string[]>;
  listInventory(householdId: string): Promise<InventoryRow[]>;
  /** Bottles that have left the cellar (opened, given away, removed), newest first. */
  listGone(
    householdId: string,
    limit: number,
  ): Promise<Array<OpenedRow & { status: "opened" | "gifted" | "removed"; at: string }>>;
  /** The most recently opened bottles, newest first. */
  listRecentlyOpened(householdId: string, limit: number): Promise<OpenedRow[]>;
  /** Every bottle the household ever had: when it came in, and when it left (opened, given, removed). */
  listBottleSpans(householdId: string): Promise<BottleHistory[]>;

  getVintage(householdId: string, vintageId: string): Promise<VintageRows | null>;
  getBottle(householdId: string, bottleId: string): Promise<BottleRow | null>;
  /** Which vintage a bottle is of. */
  getBottleVintage(householdId: string, bottleId: string): Promise<string | null>;
  /**
   * The back label, only if the vintage has none (atomically, in the caller's household): "exists" when it has one.
   */
  attachBackIfEmpty(
    householdId: string,
    vintageId: string,
    imageId: string,
  ): Promise<"attached" | "exists" | "not_found">;
  /**
   * Trades the places of two placed bottles in one transaction (database function `swap_bottles`), only if both are
   * still exactly where `a` and `b` say. "stale": one of them has moved since; "gone": one is no longer in the
   * cellar or has no place; nothing is changed unless it says "swapped".
   */
  swapBottles(
    householdId: string,
    a: { bottleId: string } & Spot,
    b: { bottleId: string } & Spot,
  ): Promise<"swapped" | "stale" | "gone" | "not_found">;
  /**
   * Updates one bottle, only if it is currently in one of `fromStatuses` (and, with `unplaced`, has no place), checked
   * by the write itself. Null = no such bottle in that state.
   */
  updateBottle(
    householdId: string,
    bottleId: string,
    patch: BottlePatch,
    fromStatuses: readonly BottleStatus[],
    only?: { unplaced: boolean },
  ): Promise<BottleRow | null>;
  /** A label photo of this household, if it exists (and is theirs to see). */
  getImageRef(householdId: string, imageId: string): Promise<ImageRef | null>;
  /** The newest label photo among the bottles of a vintage, so a new bottle can share it. */
  latestImageId(householdId: string, vintageId: string): Promise<string | null>;
  /** Points every bottle of the vintage (in the cellar or already opened) at the photo. Returns how many. */
  attachImage(
    householdId: string,
    vintageId: string,
    imageId: string | null,
    side?: ImageSide,
  ): Promise<number>;
  /** The newest label photo of one side among the bottles of a vintage. */
  latestImageRef(householdId: string, vintageId: string, side: ImageSide): Promise<ImageRef | null>;
  /** Folds one of the household's own wines into another (see migration 0012). Returns how many bottles moved. */
  mergeWines(sourceWineId: string, targetWineId: string): Promise<number>;
  /**
   * What that merge would not keep, in the household the first wine is of (as the merge itself, whichever household is
   * active); null when one of the two is not there for this person. Changes nothing.
   */
  mergeLosses(sourceWineId: string, targetWineId: string): Promise<MergeLosses | null>;
  /** Removes bottles (undoing a half-finished import). */
  deleteBottles(householdId: string, bottleIds: string[]): Promise<void>;
  /** Marks bottles opened on the given day (an import backdates them). Returns how many changed. */
  markOpened(householdId: string, bottleIds: string[], openedAt: string | null): Promise<number>;
  /** Purchase facts for every bottle of the vintage still in the cellar. Returns how many changed. */
  updatePurchase(householdId: string, vintageId: string, patch: PurchasePatch): Promise<number>;
  /** The grapes of the reference table these names mean, in any spelling, and the names that are none of them. */
  findGrapes(names: readonly string[]): Promise<{ ids: number[]; missing: string[] }>;
  /** Gives one of the household's own wines these grapes, only when it has none yet. */
  fillWineGrapes(wineId: string, ids: readonly number[]): Promise<void>;
  /**
   * Adds grapes to one of the household's own wines and takes others off. A grape in neither list stays as it is, with
   * its share.
   */
  changeWineGrapes(
    wineId: string,
    add: readonly number[],
    remove: readonly number[],
  ): Promise<void>;
  /** Null = nothing changed (not yours to edit, e.g. a shared-catalogue wine). */
  updateWine(wineId: string, patch: UpdateWine): Promise<WineSummary | null>;

  /** Everyone's tastings of one vintage in this household, newest first. */
  listTastings(householdId: string, vintageId: string): Promise<TastingRow[]>;
  /** Every rating (not words or notes alone) in this household, to work out averages. */
  listScores(householdId: string): Promise<Array<{ vintageId: string; score: number }>>;
  /**
   * The person's own tastings in this household, newest first (at most `limit` + 1, so the caller can tell
   * whether there are more), with the wine and the bottle's label photo. Null before the tastings step.
   */
  listMyJournal(householdId: string, userId: string, limit: number): Promise<JournalEntry[] | null>;
  /** Every one of the person's tastings in this household: wine and score only, for the journal's summary. */
  listMyJournalScores(
    householdId: string,
    userId: string,
  ): Promise<Array<{ wineId: string; score: number | null }>>;
  getMyTasting(userId: string, bottleId: string): Promise<TastingRow | null>;
  /** CONFLICT when this person already has a tasting for the bottle. */
  insertTasting(input: NewTasting): Promise<TastingRow>;
  updateTasting(id: string, patch: TastingPatch): Promise<TastingRow | null>;
  /** With `only`: just that answer, as it was then (its id and `updated_at`); false when it is no longer so. */
  deleteMyTasting(
    userId: string,
    bottleId: string,
    only?: { id: string; updatedAt: string },
  ): Promise<boolean>;
  /** This person's tastings of the given bottles (score may be null when only words were left). */
  listMyTastingScores(
    userId: string,
    bottleIds: string[],
  ): Promise<Array<{ bottleId: string; score: number | null }>>;

  /** Many tastings at once. Null = ratings are not switched on yet (the database step is still to do). */
  insertTastings(rows: ImportedTasting[]): Promise<number | null>;

  /** The wines this person has starred. Favourites belong to a person, not to the household. */
  listFavoriteWineIds(userId: string): Promise<string[]>;
  /** Stars or un-stars a wine for this person. Doing it twice is harmless. */
  setFavorite(userId: string, wineId: string, favorite: boolean): Promise<void>;
  /** Stars many wines at once. */
  addFavorites(userId: string, wineIds: string[]): Promise<void>;
}
