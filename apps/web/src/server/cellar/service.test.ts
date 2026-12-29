import { describe, expect, it, vi } from "vitest";
import {
  DomainError,
  normalizeText,
  type AddBottles,
  type CreateStorage,
  type Slot,
  type WineSummary,
} from "@cellr/domain";
import {
  addRequestHash,
  aggregateInventory,
  buildHome,
  pricesOf,
  buildTonight,
  createCellarService,
  toDrinkSummary,
  toStorageView,
} from "./service";
import type { FoundBy } from "./found-by";
import type { BottleAddAnswer, BottleAddOnce } from "./repository";
import type {
  CellarRepository,
  ImportedTasting,
  InventoryRow,
  NewBottle,
  StorageRow,
} from "./types";

const WINE = {
  id: "w1",
  producer: "Château Test",
  name: "Grand Vin",
  type: "red" as const,
  countryCode: "FR",
  region: "Bordeaux",
};

/** In-memory repository: just enough behaviour to exercise the service's rules. */
function fakeRepo(
  options: {
    household?: { id: string; currency: string } | null;
    unit?: StorageRow;
    occupied?: Slot[];
    /** Make the first N inserts fail as if another person had just taken the same spot. */
    conflictsBeforeSuccess?: number;
    /** Extra wines the household can see (its own or the catalogue's), found by identity. */
    known?: WineSummary[];
    /** The catalogue vintage step is not set up yet. */
    noCatalogStep?: boolean;
    /** Catalogue learning fails (database down). */
    learningFails?: boolean;
  } = {},
) {
  const state = {
    inserts: [] as NewBottle[][],
    /** What was kept as a wine's grapes: the wine, how, and the names. */
    grapes: [] as string[][],
    vintages: new Map<string, string>(),
    catalogVintages: [] as string[],
    confirmations: [] as Array<{ wineId: string; year: number | null; imageId: string | null }>,
    outcomes: [] as Array<{ wineId: string; year: number | null; imageId: string }>,
    calls: [] as string[],
    producers: [] as Array<{ name: string; countryCode: string | null; exactCountry: boolean }>,
    occupiedCalls: 0,
    conflictsLeft: options.conflictsBeforeSuccess ?? 0,
    favorites: new Set<string>(),
    storage: [] as CreateStorage[],
    deletedStorage: [] as string[],
    deletedBottles: [] as string[],
    opened: [] as Array<{ ids: string[]; at: string | null }>,
    tastings: [] as ImportedTasting[],
    ratingsOff: false,
    images: new Set<string>(),
    latestImage: null as string | null,
    attached: [] as Array<string | null>,
    attachable: 1,
    /** The back label the (fake) database already holds for v1, if any. */
    back: null as string | null,
    failInsertAt: null as number | null,
    wines: [] as Array<{
      producerId: string;
      name: string;
      appellation?: string | null | undefined;
    }>,
    origins: [] as Array<{ householdId: string; wineId: string; recordId: string }>,
    failOrigin: false,
    madeWineIds: new Set<string>(),
  };
  const household =
    options.household === undefined ? { id: "h1", currency: "EUR" } : options.household;
  const repo: CellarRepository = {
    async listBottleSpans() {
      return [];
    },
    async getActiveHousehold() {
      return household;
    },
    async listWines() {
      return [WINE];
    },
    async listOwnWines() {
      return [];
    },
    async getWine(id) {
      return id === WINE.id ? WINE : (options.known?.find((w) => w.id === id) ?? null);
    },
    async catalogVintage(wineId, year) {
      if (options.noCatalogStep) return null;
      state.catalogVintages.push(`${wineId}:${year}`);
      const key = `${wineId}:${year}`;
      if (!state.vintages.has(key)) state.vintages.set(key, `cv${state.vintages.size + 1}`);
      return state.vintages.get(key)!;
    },
    async recordCatalogConfirmation(wineId, year, imageId) {
      if (options.learningFails) throw new Error("catalogue learning is down");
      state.calls.push("confirmation");
      state.confirmations.push({ wineId, year, imageId });
      return "recorded";
    },
    async recordScanOutcome(wineId, year, imageId) {
      if (options.learningFails) throw new Error("catalogue learning is down");
      state.calls.push("outcome");
      state.outcomes.push({ wineId, year, imageId });
      return "accepted";
    },
    async findWinesByIdentity(_h, producer, name, type) {
      const n = (t: string) => normalizeText(t);
      return (options.known ?? []).filter(
        (w) =>
          n(w.producer) === n(producer) &&
          w.type === type &&
          [w.name, ...(w.aliases ?? [])].some((x) => n(x) === n(name)),
      );
    },
    // many at once is one by one here: catalogue-groups.test.ts has the groups
    async findOrCreateProducers(household, wanted) {
      return Promise.all(
        wanted.map((w) => this.findOrCreateProducer(household, w.name, w.countryCode)),
      );
    },
    async findOrCreateWines(household, wanted) {
      const wines = wanted.map((w) => this.findOrCreateWine(household, w.producerId, w.input));
      return (await Promise.all(wines)).map((w) => ({ id: w.id, catalog: w.catalog === true }));
    },
    async findVintages(wanted) {
      return Promise.all(wanted.map((w) => this.findVintage(w.wineId, w.year)));
    },
    async findOrCreateVintages(wanted) {
      return Promise.all(wanted.map((w) => this.findOrCreateVintage(w.wineId, w.year)));
    },
    async findOrCreateProducer(_h, name, countryCode, exactCountry) {
      state.producers.push({ name, countryCode, exactCountry: exactCountry ?? false });
      return `p:${name}`;
    },
    async recordWineOrigin(householdId, wineId, recordId) {
      if (state.failOrigin) throw new Error("database unavailable");
      state.origins.push({ householdId, wineId, recordId });
      return "created";
    },
    async findOrCreateWine(_h, producerId, input) {
      const id = `w:${producerId}:${input.name}:${input.type}`;
      const created = !state.madeWineIds.has(id);
      state.madeWineIds.add(id);
      state.wines.push({ producerId, name: input.name, appellation: input.appellation });
      return { ...WINE, id, name: input.name, created };
    },
    async findOrCreateVintage(wineId, year) {
      const key = `${wineId}:${year}`;
      if (!state.vintages.has(key)) state.vintages.set(key, `v${state.vintages.size + 1}`);
      return state.vintages.get(key)!;
    },
    async findVintage(wineId, year) {
      return state.vintages.get(`${wineId}:${year}`) ?? null;
    },
    async listStorage() {
      return options.unit ? [options.unit] : [];
    },
    async getStorage(_h, id) {
      return options.unit && options.unit.id === id ? options.unit : null;
    },
    async occupiedSlots() {
      state.occupiedCalls += 1;
      return options.occupied ?? [];
    },
    async updateStorage() {
      return null;
    },
    async renameIfCurrent() {
      return null;
    },
    async deleteStorage(_h, id) {
      state.deletedStorage.push(id);
      return true;
    },
    async createStorage(_h, input: CreateStorage) {
      state.storage.push(input);
      return {
        id: `u${state.storage.length + 8}`,
        label: input.label,
        kind: input.kind,
        rows: input.rows,
        cols: input.cols,
        used: 0,
      };
    },
    async insertBottles(_h, rows) {
      if (state.failInsertAt !== null && state.inserts.length === state.failInsertAt)
        throw new DomainError("INTERNAL", "The database went away.");
      if (state.conflictsLeft > 0) {
        state.conflictsLeft -= 1;
        throw new DomainError("CONFLICT", "That already exists.");
      }
      state.inserts.push(rows);
      return rows.map((_, i) => `b${state.inserts.length}-${i}`);
    },
    async listInventory() {
      return [];
    },
    async getVintage() {
      return null;
    },
    async getBottle() {
      return null;
    },
    async updateBottle() {
      return null;
    },
    async updatePurchase() {
      return 0;
    },
    async updateWine() {
      return null;
    },
    async findGrapes(names) {
      const table = ["merlot", "syrah", "malbec"];
      const at = (name: string) => table.indexOf(name.toLowerCase());
      return {
        ids: names.map(at).filter((i) => i >= 0),
        missing: names.filter((name) => at(name) < 0),
      };
    },
    async fillWineGrapes(wineId, ids) {
      state.grapes.push([wineId, "fill", ...ids.map(String)]);
    },
    async changeWineGrapes(wineId, add, remove) {
      state.grapes.push([wineId, "add", ...add.map(String), "remove", ...remove.map(String)]);
    },
    async listRecentlyOpened() {
      return [];
    },
    async listFavoriteWineIds() {
      return [...state.favorites];
    },
    async getBottleVintage() {
      return "v1";
    },
    async listTastings() {
      return [];
    },
    async listScores() {
      return [];
    },
    async getMyTasting() {
      return null;
    },
    async insertTasting() {
      throw new Error("not used here");
    },
    async updateTasting() {
      return null;
    },
    async deleteMyTasting() {
      return false;
    },
    async listMyJournal() {
      return [];
    },
    async listMyJournalScores() {
      return [];
    },
    async listMyTastingScores() {
      return [];
    },
    async setFavorite(_user, wineId, favorite) {
      if (favorite) state.favorites.add(wineId);
      else state.favorites.delete(wineId);
    },
    async addFavorites(_user, wineIds) {
      for (const id of wineIds) state.favorites.add(id);
    },
    async getImageRef(_h, id) {
      return state.images.has(id) ? { id, blurColor: null, width: 100, height: 100 } : null;
    },
    async listGone() {
      return [];
    },
    async mergeWines() {
      return 0;
    },
    async mergeLosses() {
      return null;
    },
    async latestImageRef() {
      return null;
    },
    async latestImageId() {
      return state.latestImage;
    },
    async attachImage(_h, _v, imageId, side) {
      state.attached.push(imageId);
      if (side === "back" && state.attachable > 0) state.back = imageId;
      return state.attachable;
    },
    async swapBottles() {
      return "not_found" as const;
    },
    async attachBackIfEmpty(_h, _v, imageId) {
      if (state.attachable === 0) return "not_found";
      if (state.back) return "exists";
      state.back = imageId;
      return "attached";
    },
    async deleteBottles(_h, ids) {
      state.deletedBottles.push(...ids);
    },
    async markOpened(_h, ids, at) {
      state.opened.push({ ids, at });
      return ids.length;
    },
    async insertTastings(rows) {
      if (state.ratingsOff) return null;
      state.tastings.push(...rows);
      return rows.length;
    },
  };
  return { repo, state };
}

const FRIDGE: StorageRow = {
  id: "u1",
  label: "Wine fridge",
  kind: "fridge",
  rows: 2,
  cols: 3,
  used: 0,
};
const wineId = WINE.id;

/**
 * The bottles of an earlier add, as the database reads them back: their vintage, its year and wine, and where they are.
 * (A repeat of ANOTHER request is answered from these, never from what the repeat asks for.)
 */
function readBack(
  repo: CellarRepository,
  vintageId: string,
  bottleIds: readonly string[],
  where: { locationId: string; label: string } | null = null,
) {
  repo.getBottleVintage = async (_h, id) => (bottleIds.includes(id) ? vintageId : null);
  repo.getVintage = async (_h, id) =>
    id === vintageId
      ? {
          vintageId,
          year: 2020,
          wine: { ...WINE, appellation: null },
          bottles: bottleIds.map((b) => ({
            id: b,
            status: "in_cellar" as const,
            locationId: where?.locationId ?? null,
            locationLabel: where?.label ?? null,
            row: where ? 1 : null,
            col: where ? 1 : null,
            priceCents: null,
            currency: null,
            purchasedAt: null,
            addedAt: "2026-12-01T10:00:00Z",
            openedAt: null,
          })),
          image: null,
        }
      : null;
}

describe("adding bottles", () => {
  it("creates one physical bottle per unit of quantity, sharing one vintage", async () => {
    const { repo, state } = fakeRepo();
    const service = createCellarService(repo, { userId: "me" });
    const result = await service.addBottles({
      wineId,
      year: 2019,
      quantity: 3,
      locationId: null,
      priceCents: null,
      purchasedAt: null,
      formatMl: 750,
    });
    expect(result.bottleIds).toHaveLength(3);
    expect(state.inserts[0]).toHaveLength(3);
    expect(new Set(state.inserts[0]!.map((b) => b.vintageId)).size).toBe(1);
    expect(result).toMatchObject({ placed: 0, unplaced: 3, placeLabel: null, year: 2019 });
  });

  it("different years of the same wine are different vintages", async () => {
    const { repo, state } = fakeRepo();
    const service = createCellarService(repo, { userId: "me" });
    const base = {
      wineId,
      quantity: 1,
      locationId: null,
      priceCents: null,
      purchasedAt: null,
      formatMl: 750,
    };
    await service.addBottles({ ...base, year: 2018 });
    await service.addBottles({ ...base, year: 2019 });
    await service.addBottles({ ...base, year: null });
    expect(new Set(state.inserts.flat().map((b) => b.vintageId)).size).toBe(3);
  });

  it("places bottles in the next free spots, shelf by shelf", async () => {
    const { repo, state } = fakeRepo({ unit: FRIDGE, occupied: [{ row: 1, col: 1 }] });
    const service = createCellarService(repo, { userId: "me" });
    const result = await service.addBottles({
      wineId,
      year: 2020,
      quantity: 3,
      locationId: FRIDGE.id,
      priceCents: null,
      purchasedAt: null,
      formatMl: 750,
    });
    expect(state.inserts[0]!.map((b) => [b.row, b.col])).toEqual([
      [1, 2],
      [1, 3],
      [2, 1],
    ]);
    expect(state.inserts[0]!.every((b) => b.locationId === FRIDGE.id)).toBe(true);
    expect(result).toMatchObject({ placed: 3, unplaced: 0, placeLabel: "Wine fridge" });
  });

  it("when the place is too full, the rest are added without a place instead of being lost", async () => {
    const { repo, state } = fakeRepo({
      unit: FRIDGE,
      occupied: [1, 2, 3].flatMap((col) => [{ row: 1, col }]).concat([{ row: 2, col: 1 }]),
    });
    const service = createCellarService(repo, { userId: "me" });
    const result = await service.addBottles({
      wineId,
      year: 2020,
      quantity: 4,
      locationId: FRIDGE.id,
      priceCents: null,
      purchasedAt: null,
      formatMl: 750,
    });
    expect(result).toMatchObject({ placed: 2, unplaced: 2 });
    expect(state.inserts[0]!.filter((b) => b.locationId === null)).toHaveLength(2);
    expect(state.inserts[0]).toHaveLength(4);
  });

  it("keeps the price per bottle and records the household's currency only when a price is given", async () => {
    const { repo, state } = fakeRepo({ household: { id: "h1", currency: "GBP" } });
    const service = createCellarService(repo, { userId: "me" });
    const base = {
      wineId,
      year: 2020,
      quantity: 2,
      locationId: null,
      purchasedAt: "2026-10-01",
      formatMl: 750,
    };
    await service.addBottles({ ...base, priceCents: 2450 });
    await service.addBottles({ ...base, priceCents: null });
    expect(state.inserts[0]!.every((b) => b.priceCents === 2450 && b.currency === "GBP")).toBe(
      true,
    );
    expect(state.inserts[1]!.every((b) => b.priceCents === null && b.currency === null)).toBe(true);
    expect(state.inserts[0]![0]!.purchasedAt).toBe("2026-10-01");
  });

  it("looks again and takes other spots when someone grabs the same one at the same moment", async () => {
    const { repo, state } = fakeRepo({ unit: FRIDGE, conflictsBeforeSuccess: 2 });
    const service = createCellarService(repo, { userId: "me" });
    const result = await service.addBottles({
      wineId,
      year: 2020,
      quantity: 1,
      locationId: FRIDGE.id,
      priceCents: null,
      purchasedAt: null,
      formatMl: 750,
    });
    expect(result.placed).toBe(1);
    expect(state.occupiedCalls).toBe(3);
  });

  it("gives up with the conflict after a few tries instead of looping", async () => {
    const { repo } = fakeRepo({ unit: FRIDGE, conflictsBeforeSuccess: 99 });
    const service = createCellarService(repo, { userId: "me" });
    await expect(
      service.addBottles({
        wineId,
        year: 2020,
        quantity: 1,
        locationId: FRIDGE.id,
        priceCents: null,
        purchasedAt: null,
        formatMl: 750,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  describe("an exact spot for the first bottle (an empty spot tapped in a rack)", () => {
    const at = (slot: { row: number; col: number }, quantity = 1) => ({
      wineId,
      year: 2020,
      quantity,
      locationId: FRIDGE.id,
      priceCents: null,
      purchasedAt: null,
      formatMl: 750,
      slot,
    });

    it("puts the bottle on that spot, not on the first free one", async () => {
      const { repo, state } = fakeRepo({ unit: FRIDGE });
      const service = createCellarService(repo, { userId: "me" });
      const result = await service.addBottles(at({ row: 2, col: 3 }));
      expect(state.inserts[0]!.map((b) => [b.locationId, b.row, b.col])).toEqual([
        [FRIDGE.id, 2, 3],
      ]);
      expect(result).toMatchObject({
        placed: 1,
        unplaced: 0,
        placeLabel: "Wine fridge",
        firstSlot: { row: 2, col: 3 },
      });
    });

    it("with several bottles the first keeps the spot and the rest take the next free ones", async () => {
      const { repo, state } = fakeRepo({ unit: FRIDGE, occupied: [{ row: 1, col: 1 }] });
      const service = createCellarService(repo, { userId: "me" });
      const result = await service.addBottles(at({ row: 2, col: 2 }, 3));
      expect(state.inserts[0]!.map((b) => [b.row, b.col])).toEqual([
        [2, 2],
        [1, 2],
        [1, 3],
      ]);
      expect(result).toMatchObject({ placed: 3, unplaced: 0, firstSlot: { row: 2, col: 2 } });
    });

    it("bottles that do not fit any more are added without a place, and counted", async () => {
      const { repo, state } = fakeRepo({
        unit: FRIDGE,
        occupied: [
          { row: 1, col: 1 },
          { row: 1, col: 2 },
          { row: 1, col: 3 },
          { row: 2, col: 1 },
        ],
      });
      const service = createCellarService(repo, { userId: "me" });
      const result = await service.addBottles(at({ row: 2, col: 3 }, 4));
      expect(state.inserts[0]!.map((b) => [b.row, b.col])).toEqual([
        [2, 3],
        [2, 2],
        [null, null],
        [null, null],
      ]);
      expect(result).toMatchObject({ placed: 2, unplaced: 2 });
    });

    it("a taken spot is refused, and nothing is added somewhere else", async () => {
      const { repo, state } = fakeRepo({ unit: FRIDGE, occupied: [{ row: 2, col: 3 }] });
      const service = createCellarService(repo, { userId: "me" });
      await expect(service.addBottles(at({ row: 2, col: 3 }))).rejects.toMatchObject({
        code: "CONFLICT",
        message: "That spot was just taken. Pick another.",
      });
      expect(state.inserts).toHaveLength(0);
    });

    it("a spot taken by someone else at the same moment is refused on the next look", async () => {
      const occupied: Array<{ row: number; col: number }> = [];
      const { repo, state } = fakeRepo({ unit: FRIDGE, occupied, conflictsBeforeSuccess: 1 });
      const insert = repo.insertBottles.bind(repo);
      repo.insertBottles = async (h, rows) => {
        // the other person's bottle landed on the spot first
        if (state.conflictsLeft > 0) occupied.push({ row: 1, col: 2 });
        return insert(h, rows);
      };
      const service = createCellarService(repo, { userId: "me" });
      await expect(service.addBottles(at({ row: 1, col: 2 }))).rejects.toMatchObject({
        code: "CONFLICT",
        message: "That spot was just taken. Pick another.",
      });
      expect(state.inserts).toHaveLength(0);
    });

    it("a spot outside the place is refused", async () => {
      const { repo, state } = fakeRepo({ unit: FRIDGE });
      const service = createCellarService(repo, { userId: "me" });
      for (const slot of [
        { row: 3, col: 1 },
        { row: 1, col: 4 },
      ])
        await expect(service.addBottles(at(slot))).rejects.toMatchObject({
          code: "VALIDATION",
          message: "That spot doesn't exist in this place.",
        });
      expect(state.inserts).toHaveLength(0);
    });

    it("a place of another household is not found, spot or not", async () => {
      const { repo, state } = fakeRepo({ unit: FRIDGE });
      const service = createCellarService(repo, { userId: "me" });
      await expect(
        service.addBottles({ ...at({ row: 1, col: 1 }), locationId: "u-elsewhere" }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(state.inserts).toHaveLength(0);
    });

    it("without a spot the result says nothing about one (as before)", async () => {
      const { repo } = fakeRepo({ unit: FRIDGE });
      const service = createCellarService(repo, { userId: "me" });
      const plain = { ...at({ row: 1, col: 1 }), slot: undefined };
      expect(await service.addBottles(plain)).not.toHaveProperty("firstSlot");
    });
  });

  it("refuses an unknown wine or place, and needs a household", async () => {
    const { repo } = fakeRepo({ unit: FRIDGE });
    const service = createCellarService(repo, { userId: "me" });
    const base = { year: 2020, quantity: 1, priceCents: null, purchasedAt: null, formatMl: 750 };
    await expect(
      service.addBottles({ ...base, wineId: "nope", locationId: null }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      service.addBottles({ ...base, wineId, locationId: "nowhere" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const lonely = createCellarService(fakeRepo({ household: null }).repo, { userId: "me" });
    await expect(lonely.wines()).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("favourites", () => {
  it("stars and un-stars a wine for this person; doing it twice is harmless", async () => {
    const { repo, state } = fakeRepo();
    const service = createCellarService(repo, { userId: "me" });
    expect(await service.setFavorite(wineId, true)).toEqual({ wineId, favorite: true });
    await service.setFavorite(wineId, true);
    expect([...state.favorites]).toEqual([wineId]);
    expect(await service.setFavorite(wineId, false)).toEqual({ wineId, favorite: false });
    expect([...state.favorites]).toEqual([]);
  });

  it("refuses a wine that does not exist, and needs a household", async () => {
    const { repo, state } = fakeRepo();
    const service = createCellarService(repo, { userId: "me" });
    await expect(service.setFavorite("nope", true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(state.favorites.size).toBe(0);
    const lonely = createCellarService(fakeRepo({ household: null }).repo, { userId: "me" });
    await expect(lonely.setFavorite(wineId, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("storage", () => {
  it("reports capacity and free spots", () => {
    expect(toStorageView({ ...FRIDGE, used: 4 })).toMatchObject({ capacity: 6, used: 4, free: 2 });
    expect(toStorageView({ ...FRIDGE, used: 9 }).free).toBe(0);
  });
});

describe("the cellar view", () => {
  const row = (over: Partial<InventoryRow>): InventoryRow => ({
    bottleId: "b",
    vintageId: "v1",
    wineId: "w1",
    producer: "Château Test",
    wineName: "Grand Vin",
    type: "red",
    year: 2019,
    region: "Bordeaux",
    appellation: null,
    countryCode: "FR",
    locationId: "u1",
    locationLabel: "Wine fridge",
    row: 1,
    col: 1,
    priceCents: null,
    currency: null,
    addedAt: "2026-10-01T10:00:00Z",
    image: null,
    ...over,
  });

  it("collapses bottles of one vintage into one card with a count", () => {
    const view = aggregateInventory([
      row({ bottleId: "1" }),
      row({ bottleId: "2" }),
      row({ bottleId: "3" }),
    ]);
    expect(view.items).toHaveLength(1);
    expect(view.items[0]).toMatchObject({ count: 3, unplaced: 0, places: ["Wine fridge"] });
    expect(view.bottleCount).toBe(3);
  });

  it("keeps vintages of the same wine apart", () => {
    const view = aggregateInventory([row({}), row({ vintageId: "v2", year: 2020 })]);
    expect(view.items.map((i) => i.year).sort()).toEqual([2019, 2020]);
    expect(view.bottleCount).toBe(2);
  });

  it("lists each place once and counts the unplaced", () => {
    const view = aggregateInventory([
      row({ bottleId: "1", locationLabel: "Wine fridge" }),
      row({ bottleId: "2", locationLabel: "Cabinet" }),
      row({ bottleId: "3", locationLabel: "Wine fridge" }),
      row({ bottleId: "4", locationLabel: null }),
    ]);
    expect(view.items[0]).toMatchObject({
      count: 4,
      unplaced: 1,
      places: ["Wine fridge", "Cabinet"],
    });
  });

  it("marks the wines the viewer has starred, and only those", () => {
    const view = aggregateInventory(
      [row({ vintageId: "a", wineId: "w1" }), row({ vintageId: "b", wineId: "w2", year: 2020 })],
      new Set(["w2"]),
    );
    expect(Object.fromEntries(view.items.map((i) => [i.vintageId, i.favorite]))).toEqual({
      a: false,
      b: true,
    });
  });

  it("shows what was added most recently first", () => {
    const view = aggregateInventory([
      row({ vintageId: "old", producer: "A", addedAt: "2026-09-01T10:00:00Z" }),
      row({ vintageId: "new", producer: "Z", addedAt: "2026-10-05T10:00:00Z" }),
    ]);
    expect(view.items.map((i) => i.vintageId)).toEqual(["new", "old"]);
  });

  it("shows what the household thought of a wine as a rating, and none until someone has rated it", () => {
    const view = aggregateInventory(
      [row({ vintageId: "a" }), row({ vintageId: "b", wineId: "w2", year: 2020 })],
      new Set(),
      [
        { vintageId: "a", score: 9 },
        { vintageId: "a", score: 8 },
      ],
    );
    const byId = Object.fromEntries(view.items.map((i) => [i.vintageId, i.rating]));
    expect(byId).toEqual({ a: { average: 4.3, count: 2 }, b: null });
  });

  it("is empty for an empty cellar", () => {
    expect(aggregateInventory([])).toEqual({ items: [], bottleCount: 0 });
  });

  it("says the bottle sizes when some are not 75 cl, largest first; all 75 cl says nothing", () => {
    const view = aggregateInventory([
      row({ bottleId: "1", formatMl: 375 }),
      row({ bottleId: "2", formatMl: 1500 }),
      row({ bottleId: "3", formatMl: 750 }),
      row({ bottleId: "4", formatMl: 375 }),
      row({ vintageId: "v2", bottleId: "5", formatMl: 750 }),
      row({ vintageId: "v2", bottleId: "6" }),
    ]);
    const byId = Object.fromEntries(view.items.map((i) => [i.vintageId, i]));
    expect(byId.v1).toMatchObject({
      count: 4,
      formats: [
        { ml: 1500, count: 1 },
        { ml: 750, count: 1 },
        { ml: 375, count: 2 },
      ],
    });
    expect(byId.v2!.count).toBe(2);
    expect(byId.v2).not.toHaveProperty("formats");
    expect(view.bottleCount).toBe(6);
  });
});

describe("the home view", () => {
  const row = (over: Partial<InventoryRow>): InventoryRow => ({
    bottleId: "b",
    vintageId: "v1",
    wineId: "w1",
    producer: "Château Test",
    wineName: "Grand Vin",
    type: "red",
    year: 2019,
    region: null,
    appellation: null,
    countryCode: "FR",
    locationId: "u1",
    locationLabel: "Wine fridge",
    row: 1,
    col: 1,
    priceCents: null,
    currency: null,
    addedAt: "2026-10-01T10:00:00Z",
    image: null,
    ...over,
  });
  const units = [
    toStorageView({ id: "u1", label: "Wine fridge", kind: "fridge", rows: 2, cols: 3, used: 2 }),
    toStorageView({ id: "u2", label: "Rack", kind: "rack", rows: 2, cols: 2, used: 0 }),
  ];

  it("counts bottles and distinct wines (not vintages), and the space used", () => {
    const home = buildHome(
      [
        row({ bottleId: "1", vintageId: "v1" }),
        row({ bottleId: "2", vintageId: "v2", year: 2020 }), // same wine, other vintage
        row({
          bottleId: "3",
          vintageId: "v3",
          wineId: "w2",
          locationId: null,
          locationLabel: null,
        }),
      ],
      units,
      [],
    );
    expect(home).toMatchObject({
      bottleCount: 3,
      wineCount: 2,
      capacity: 10,
      used: 2,
      unplaced: 1,
    });
  });

  it("adds up only the prices that are known, and says how many that is", () => {
    const home = buildHome(
      [
        row({ bottleId: "1", priceCents: 2450, currency: "EUR" }),
        row({ bottleId: "2", priceCents: 1000, currency: "EUR" }),
        row({ bottleId: "3" }),
      ],
      units,
      [],
    );
    expect(home).toMatchObject({ valueCents: 3450, pricedCount: 2, currency: "EUR" });
  });

  it("has no value at all when no price is known", () => {
    expect(buildHome([row({})], units, [])).toMatchObject({
      valueCents: null,
      pricedCount: 0,
      currency: null,
    });
  });

  it("one currency: exactly the same Home whether or not the household's currency is given", () => {
    const rows = [
      row({ bottleId: "1", priceCents: 2450, currency: "EUR" }),
      row({ bottleId: "2", priceCents: 1000, currency: "EUR" }),
      row({ bottleId: "3" }),
    ];
    const now = new Date("2026-10-12T12:00:00Z");
    expect(buildHome(rows, units, [], new Set(), now, [], "EUR")).toEqual(
      buildHome(rows, units, [], new Set(), now, []),
    );
    expect(buildHome([row({})], units, [], new Set(), now, [], "EUR")).toEqual(
      buildHome([row({})], units, [], new Set(), now, []),
    );
  });

  it("never adds prices of another currency: they are left out, and named", () => {
    const home = buildHome(
      [
        row({ bottleId: "1", priceCents: 2450, currency: "EUR" }),
        row({ bottleId: "2", priceCents: 30000, currency: "SEK" }),
        row({ bottleId: "3", priceCents: 20000, currency: "SEK" }),
        row({ bottleId: "4" }),
      ],
      units,
      [],
      new Set(),
      new Date(),
      [],
      "EUR",
    );
    expect(home).toMatchObject({
      valueCents: 2450,
      pricedCount: 1,
      currency: "EUR",
      uncounted: [{ currency: "SEK", count: 2 }],
    });
  });

  it("a wine's mean price (pricesOf), one currency: as before", () => {
    expect(
      pricesOf(
        [
          { priceCents: 2000, currency: "EUR" },
          { priceCents: 3000, currency: "EUR" },
          { priceCents: null, currency: null },
        ],
        "EUR",
      ),
    ).toEqual({ averagePriceCents: 2500, currency: "EUR" });
    expect(pricesOf([{ priceCents: null, currency: null }], "EUR")).toEqual({
      averagePriceCents: null,
      currency: null,
    });
  });

  it("a wine's mean price counts only the household's currency, and names the rest", () => {
    expect(
      pricesOf(
        [
          { priceCents: 2000, currency: "EUR" },
          { priceCents: 30000, currency: "SEK" },
        ],
        "EUR",
      ),
    ).toEqual({
      averagePriceCents: 2000,
      currency: "EUR",
      uncounted: [{ currency: "SEK", count: 1 }],
    });
    expect(pricesOf([{ priceCents: 30000, currency: "SEK" }], "EUR")).toEqual({
      averagePriceCents: null,
      currency: "EUR",
      uncounted: [{ currency: "SEK", count: 1 }],
    });
  });

  it("lists what was added most recently (at most eight) and passes on what was opened", () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      row({
        bottleId: `b${i}`,
        vintageId: `v${i}`,
        wineId: `w${i}`,
        wineName: `Wine ${i}`,
        addedAt: `2026-10-${String(i + 1).padStart(2, "0")}T10:00:00Z`,
      }),
    );
    const opened = [
      {
        bottleId: "o1",
        vintageId: "v1",
        producer: "P",
        wineName: "Opened",
        type: "red" as const,
        year: 2015,
        openedAt: "2026-10-09T20:00:00Z",
        myScore: null,
        rated: false,
      },
    ];
    const home = buildHome(rows, units, opened);
    expect(home.recentlyAdded).toHaveLength(8);
    expect(home.recentlyAdded[0]?.wineName).toBe("Wine 9");
    expect(home.recentlyOpened).toEqual(opened);
  });

  it("is quiet for an empty cellar", () => {
    expect(buildHome([], [], [], new Set(), new Date("2026-10-12T10:00:00Z"))).toEqual({
      generatedAt: "2026-10-12T10:00:00.000Z",
      drinkSoon: [],
      atPeak: [],
      bottleCount: 0,
      wineCount: 0,
      valueCents: null,
      pricedCount: 0,
      currency: null,
      capacity: 0,
      used: 0,
      unplaced: 0,
      recentlyAdded: [],
      recentlyOpened: [],
      heroArt: [],
      tonight: [],
    });
  });

  it("gives the hero only wines of this cellar with a published 2D picture, never a photo", () => {
    const art = { id: "art1", width: 300, height: 900 };
    const home = buildHome(
      [
        row({ bottleId: "1", vintageId: "v1", wineId: "w1", image: { id: "photo" } as never }),
        row({ bottleId: "2", vintageId: "v2", wineId: "w2", art }),
      ],
      units,
      [],
    );
    expect(home.heroArt?.map((i) => i.vintageId)).toEqual(["v2"]);
    expect(home.heroArt?.[0]?.art).toEqual(art);
  });
});

describe("when to drink it, on the cards and on Home", () => {
  const NOW = new Date("2026-10-12T12:00:00Z");
  const row = (over: Partial<InventoryRow>): InventoryRow => ({
    bottleId: "b",
    vintageId: "v1",
    wineId: "w1",
    producer: "Château Test",
    wineName: "Cuvée Test",
    type: "red",
    year: 2019,
    region: "Bordeaux",
    appellation: null,
    countryCode: "FR",
    locationId: null,
    locationLabel: null,
    row: null,
    col: null,
    priceCents: 3000,
    currency: "EUR",
    addedAt: "2026-10-01T10:00:00Z",
    image: null,
    ...over,
  });
  const phases = (rows: InventoryRow[]) =>
    Object.fromEntries(
      aggregateInventory(rows, new Set(), [], NOW).items.map((i) => [i.vintageId, i.drink.phase]),
    );

  it("every card says where its wine stands in its window", () => {
    expect(
      phases([
        // Bordeaux red, rough window 2011–2019: too uncertain to call it past its best.
        row({ vintageId: "old", year: 2008 }),
        // The same wine with an AI window for this vintage may say so.
        row({ vintageId: "oldai", year: 2008, aiWindow: { from: 2012, until: 2020 } }),
        row({ vintageId: "mid", year: 2019 }), // 2022–2030
        row({ vintageId: "new", year: 2025 }), // opens 2028
        row({ vintageId: "nv", year: null }),
      ]),
    ).toEqual({ old: "unknown", oldai: "past", mid: "peak", new: "young", nv: "unknown" });
  });

  it("uses the average of the prices paid: the dearer bottle waits longer", () => {
    const cheap = aggregateInventory([row({ priceCents: 800 })], new Set(), [], NOW).items[0]!
      .drink;
    const grand = aggregateInventory([row({ priceCents: 15000 })], new Set(), [], NOW).items[0]!
      .drink;
    expect(grand.until).toBeGreaterThan(cheap.until!);
  });

  it("describes a single wine the same way", () => {
    expect(
      toDrinkSummary(
        {
          type: "red",
          year: 2019,
          region: "Bordeaux",
          appellation: null,
          countryCode: "FR",
          name: "Cuvée Test",
          pricePerBottleCents: 3000,
        },
        NOW,
      ),
    ).toMatchObject({ phase: "peak", from: 2022, until: 2030 });
  });

  it("Home lists what to open first: past its best, then the end of the window, at most three", () => {
    const ai = (from: number, until: number) => ({ aiWindow: { from, until } });
    const rows = [
      row({ vintageId: "past", wineId: "w1", year: 2005, wineName: "Past", ...ai(2008, 2016) }),
      row({
        vintageId: "ready",
        wineId: "w2",
        year: 2015,
        region: "Beaujolais",
        wineName: "Ready",
        ...ai(2016, 2027),
      }),
      row({ vintageId: "peak", wineId: "w3", year: 2019, wineName: "Peak", ...ai(2022, 2034) }),
      row({ vintageId: "old2", wineId: "w4", year: 2009, wineName: "Old two", ...ai(2012, 2020) }),
      row({
        vintageId: "old3",
        wineId: "w5",
        year: 2010,
        wineName: "Old three",
        ...ai(2013, 2021),
      }),
      // Only a rough estimate says this one is past: never on Home.
      row({ vintageId: "rough", wineId: "w6", year: 2004, wineName: "Rough" }),
    ];
    const home = buildHome(rows, [], [], new Set(), NOW);
    expect(home.drinkSoon).toHaveLength(3);
    expect(home.drinkSoon.some((i) => i.wineName === "Rough")).toBe(false);
    expect(home.drinkSoon.every((i) => ["ready", "past"].includes(i.drink.phase))).toBe(true);
    expect(home.drinkSoon.map((i) => i.drink.urgency)).toEqual(
      [...home.drinkSoon.map((i) => i.drink.urgency)].sort((a, b) => a - b),
    );
    expect(home.drinkSoon.some((i) => i.wineName === "Peak")).toBe(false);
  });

  it("Home suggests for tonight what is at its best, then what is to drink soon: never a wine past its window", () => {
    const ai = (from: number, until: number) => ({ aiWindow: { from, until } });
    const rows = [
      row({ vintageId: "past", wineId: "w1", year: 2005, wineName: "Past", ...ai(2008, 2016) }),
      row({ vintageId: "ready", wineId: "w2", year: 2015, wineName: "Ready", ...ai(2016, 2027) }),
      row({ vintageId: "peak", wineId: "w3", year: 2019, wineName: "Peak", ...ai(2022, 2034) }),
      row({ vintageId: "open", wineId: "w4", year: 2022, wineName: "Opening", ...ai(2026, 2036) }),
      row({ vintageId: "young", wineId: "w5", year: 2024, wineName: "Young", ...ai(2029, 2040) }),
      // the rough table calls this one at its best: a guess about its style is no reason to suggest it
      row({ vintageId: "rough", wineId: "w6", year: 2019, wineName: "Rough" }),
    ];
    const home = buildHome(rows, [], [], new Set(), NOW);
    expect(home.tonight?.map((i) => [i.wineName, i.drink.phase])).toEqual([
      ["Peak", "peak"],
      ["Ready", "ready"],
      ["Opening", "developing"],
    ]);
    // the list of urgency is what it was: the wine past its window leads it
    expect(home.drinkSoon.map((i) => i.wineName)).toEqual(["Past", "Ready"]);
    expect(home.atPeak.map((i) => i.wineName)).toEqual(["Peak"]);

    const onlyPast = buildHome(rows.slice(0, 1), [], [], new Set(), NOW);
    expect(onlyPast.tonight).toEqual([]);
    expect(onlyPast.drinkSoon.map((i) => i.wineName)).toEqual(["Past"]);
  });
});

describe("tonight", () => {
  const NOW = new Date("2026-10-12T12:00:00Z");
  const row = (over: Partial<InventoryRow>): InventoryRow => ({
    bottleId: "b",
    vintageId: "v1",
    wineId: "w1",
    producer: "Château Test",
    wineName: "Cuvée Test",
    type: "red",
    year: 2018,
    region: "Bordeaux",
    appellation: null,
    countryCode: "FR",
    locationId: "u1",
    locationLabel: "Wine fridge",
    row: 1,
    col: 1,
    priceCents: 3000,
    currency: "EUR",
    addedAt: "2026-10-01T10:00:00Z",
    image: null,
    ...over,
  });
  const ask = (rows: InventoryRow[], dish: string | null = null, occasion = "anything") =>
    buildTonight(
      rows,
      new Set(),
      [],
      { dish, occasion } as Parameters<typeof buildTonight>[3],
      NOW,
    );

  it("suggests from the cellar, and names the one bottle to open: the easiest to reach", () => {
    const rows = [
      row({ bottleId: "far", row: 3, col: 4 }),
      row({ bottleId: "near", row: 1, col: 2 }),
      row({ bottleId: "mid", row: 2, col: 1 }),
    ];
    const view = ask(rows, "steak");
    expect(view.considered).toBe(1);
    expect(view.picks).toHaveLength(1);
    expect(view.picks[0]).toMatchObject({
      slot: "best",
      bottleId: "near",
      count: 3,
      place: { label: "Wine fridge", row: 1, col: 2 },
      wineName: "Cuvée Test",
    });
  });

  it("a bottle without a place says so", () => {
    const view = ask([row({ locationId: null, locationLabel: null, row: null, col: null })]);
    expect(view.picks[0]?.place).toBeNull();
  });

  it("an empty cellar has nothing to suggest", () => {
    expect(ask([])).toEqual({ dish: null, occasion: "anything", considered: 0, picks: [] });
  });

  it("gives up to three different wines, the best match first", () => {
    const rows = [
      row({ vintageId: "claret", wineId: "a", wineName: "Claret", bottleId: "1" }),
      row({
        vintageId: "chablis",
        wineId: "b",
        wineName: "Chablis",
        type: "white",
        region: "Chablis",
        bottleId: "2",
      }),
      row({
        vintageId: "brut",
        wineId: "c",
        wineName: "Brut",
        type: "sparkling",
        region: "Champagne",
        bottleId: "3",
      }),
      row({ vintageId: "extra", wineId: "d", wineName: "Extra", bottleId: "4" }),
    ];
    const view = ask(rows, "steak");
    expect(view.picks.length).toBeLessThanOrEqual(3);
    expect(new Set(view.picks.map((p) => p.vintageId)).size).toBe(view.picks.length);
    expect(view.picks[0]?.type).toBe("red");
    expect(view.picks.map((p) => p.slot)[0]).toBe("best");
  });
});

describe("moving house from Wijnkelder", () => {
  const fles = (over: Record<string, unknown> = {}) => ({
    id: "f1",
    naam: "Pavillon Rouge",
    producent: "Château Margaux",
    land: "Frankrijk",
    kleur: "rood",
    jaargang: 2015,
    aantal: 2,
    appellatie: "Margaux",
    favoriet: true,
    locatie: { kelder: "Kelder", rek: "1", rij: 1, vak: 1 },
    ...over,
  });
  const backupOf = (over: Record<string, unknown> = {}) => ({
    app: "wijnkelder" as const,
    flessen: [fles()],
    notities: [],
    historie: [],
    ...over,
  });
  const request = (over: Record<string, unknown> = {}) => ({
    backup: backupOf(),
    dryRun: false,
    ...over,
  });

  it("a year the catalogue does not list is asked of the server's step only when it is confirmed", async () => {
    const { repo, state } = fakeRepo();
    const found = vi.fn<typeof repo.findOrCreateWines>(async (_h, wanted) =>
      wanted.map(() => ({ id: "cw", catalog: true })),
    );
    const service = createCellarService({ ...repo, findOrCreateWines: found }, { userId: "me" });
    await service.importWijnkelder(request({ dryRun: true }) as never);
    expect(found).not.toHaveBeenCalled();
    expect(state.catalogVintages).toEqual([]);
    await service.importWijnkelder(request() as never);
    expect(state.catalogVintages).toEqual(["cw:2015"]);
    expect(state.inserts[0]).toHaveLength(2);
  });

  it("a dry run only reports: nothing is written", async () => {
    const { repo, state } = fakeRepo();
    const result = await createCellarService(repo, { userId: "me" }).importWijnkelder(
      request({ dryRun: true }) as never,
    );
    expect(result.committed).toBe(false);
    expect(result.written).toBeNull();
    expect(result.report.counts).toMatchObject({ wines: 1, bottlesInCellar: 2 });
    expect(state.storage).toEqual([]);
    expect(state.inserts).toEqual([]);
  });

  it("writes places, wines, bottles in their spots, the opened ones backdated, tastings and stars", async () => {
    const { repo, state } = fakeRepo();
    const result = await createCellarService(repo, { userId: "me" }).importWijnkelder(
      request({
        backup: backupOf({
          historie: [{ type: "gedronken", flesId: "f1", aantal: 1, datum: "2026-03-01" }],
          notities: [
            { flesId: "f1", datum: "2026-03-01", score: 4.5, tekst: "Prachtig" },
            { flesId: "f1", datum: "2026-04-01", score: 4.2 },
          ],
        }),
      }) as never,
    );
    expect(result.written).toEqual({
      units: 1,
      wines: 1,
      bottles: 2,
      opened: 1,
      tastings: 2,
      favorites: 1,
      wishes: 0,
      values: 0,
      tastingsSkipped: false,
    });
    expect(state.storage).toEqual([{ label: "Rack 1", kind: "rack", rows: 1, cols: 2 }]);
    expect(state.wines).toEqual([
      { producerId: "p:Château Margaux", name: "Pavillon Rouge", appellation: "Margaux" },
    ]);
    const rows = state.inserts.flat();
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.locationId === "u9").map((r) => [r.row, r.col])).toEqual([
      [1, 1],
      [1, 2],
    ]);
    // The opened bottle has no spot; it was opened on the day the old app said.
    expect(rows.filter((r) => r.locationId === null)).toHaveLength(1);
    expect(state.opened).toEqual([{ ids: ["b1-2"], at: "2026-03-01T12:00:00.000Z" }]);
    // Of the two tasting notes, the first belongs to the opened bottle.
    expect(state.tastings.map((t) => [t.bottleId, t.score, t.tastedAt])).toEqual([
      ["b1-2", 9, "2026-03-01T12:00:00.000Z"],
      [null, 8.4, "2026-04-01T12:00:00.000Z"], // to a tenth of a star
    ]);
    expect(state.favorites.size).toBe(1);
  });

  it("without the ratings step the cellar still comes over, and it says the ratings did not", async () => {
    const { repo, state } = fakeRepo();
    state.ratingsOff = true;
    const result = await createCellarService(repo, { userId: "me" }).importWijnkelder(
      request({
        backup: backupOf({ notities: [{ flesId: "f1", datum: "2026-03-01", score: 5 }] }),
      }) as never,
    );
    expect(result.written).toMatchObject({ bottles: 2, tastings: 0, tastingsSkipped: true });
  });

  it("a place with the same name gets a number instead of failing", async () => {
    const { repo, state } = fakeRepo({
      unit: { id: "u1", label: "Rack 1", kind: "rack", rows: 2, cols: 2, used: 0 },
    });
    await createCellarService(repo, { userId: "me" }).importWijnkelder(request() as never);
    expect(state.storage.map((s) => s.label)).toEqual(["Rack 1 (2)"]);
  });

  it("when it breaks half way, what it made is taken away again", async () => {
    const { repo, state } = fakeRepo();
    state.failInsertAt = 1; // the second batch of 500
    const big = backupOf({
      flessen: [
        fles({ aantal: 200 }),
        fles({ id: "f2", naam: "B", aantal: 200 }),
        fles({ id: "f3", naam: "C", aantal: 200 }),
      ],
    });
    await expect(
      createCellarService(repo, { userId: "me" }).importWijnkelder(
        request({ backup: big }) as never,
      ),
    ).rejects.toMatchObject({ code: "INTERNAL" });
    expect(state.deletedBottles).toHaveLength(500);
    expect(state.deletedStorage).toEqual(["u9"]);
  });

  it("refuses more than it can handle before it writes anything", async () => {
    const { repo, state } = fakeRepo();
    const flessen = Array.from({ length: 26 }, (_, i) =>
      fles({ id: `f${i}`, naam: `W${i}`, aantal: 200, locatie: {} }),
    );
    await expect(
      createCellarService(repo, { userId: "me" }).importWijnkelder(
        request({ backup: backupOf({ flessen }) }) as never,
      ),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect(state.storage).toEqual([]);
    expect(state.inserts).toEqual([]);
  });
});

describe("label photos on bottles", () => {
  const add = {
    wineId,
    year: 2019,
    quantity: 2,
    locationId: null,
    priceCents: null,
    purchasedAt: null,
    formatMl: 750,
  };

  it("a new bottle of a wine you already have a photo of shares that photo", async () => {
    const { repo, state } = fakeRepo();
    state.latestImage = "photo-1";
    await createCellarService(repo, { userId: "me" }).addBottles(add);
    expect(state.inserts[0]!.map((b) => b.frontImageId)).toEqual(["photo-1", "photo-1"]);
  });

  it("a photo given now wins, and must be one of this household's", async () => {
    const { repo, state } = fakeRepo();
    state.latestImage = "old";
    state.images.add("new");
    const service = createCellarService(repo, { userId: "me" });
    await service.addBottles({ ...add, imageId: "new" });
    expect(state.inserts[0]!.every((b) => b.frontImageId === "new")).toBe(true);
    await expect(service.addBottles({ ...add, imageId: "someone-elses" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(state.inserts).toHaveLength(1); // nothing was added for the refused one
  });

  it("adding without any photo around leaves the bottles photo-less", async () => {
    const { repo, state } = fakeRepo();
    await createCellarService(repo, { userId: "me" }).addBottles(add);
    expect(state.inserts[0]!.every((b) => !b.frontImageId)).toBe(true);
  });

  it("attaching a photo needs the photo and a wine you have bottles of", async () => {
    const { repo, state } = fakeRepo();
    const service = createCellarService(repo, { userId: "me" });
    await expect(service.attachPhoto("v1", "nope")).rejects.toMatchObject({ code: "NOT_FOUND" });
    state.images.add("p1");
    expect(await service.attachPhoto("v1", "p1")).toEqual({
      vintageId: "v1",
      imageId: "p1",
      attached: true,
    });
    expect(state.attached).toEqual(["p1"]);
    state.attachable = 0; // no bottle of that wine in this household
    await expect(service.attachPhoto("v1", "p1")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a back label from a scan goes on only if there is none; replacing stays possible on purpose", async () => {
    const { repo, state } = fakeRepo();
    const service = createCellarService(repo, { userId: "me" });
    state.images.add("b1");
    state.images.add("b2");
    expect(await service.attachPhoto("v1", "b1", "back", { onlyIfEmpty: true })).toMatchObject({
      attached: true,
    });
    // a second one (another member, at the same moment) is told there is one and changes nothing
    expect(await service.attachPhoto("v1", "b2", "back", { onlyIfEmpty: true })).toMatchObject({
      attached: false,
    });
    expect(state.back).toBe("b1");
    // after the person said "replace it": the plain path
    expect(await service.attachPhoto("v1", "b2", "back")).toMatchObject({ attached: true });
    expect(state.back).toBe("b2");
    // the front label is never touched by any of this
    expect(state.attached.filter((id) => id !== "b2")).toEqual([]);
  });

  it("removing a photo clears it on the wine's bottles", async () => {
    const { repo, state } = fakeRepo();
    await createCellarService(repo, { userId: "me" }).removePhoto("v1");
    expect(state.attached).toEqual([null]);
  });
});

describe("the shared catalogue", () => {
  const catalogWine: WineSummary = {
    id: "cw",
    producer: "Domaine Test",
    name: "Cuvée Alpha",
    type: "red",
    countryCode: "FR",
    region: "Bourgogne",
    catalog: true,
    aliases: ["Alpha"],
  };
  const typed = {
    producer: "DOMAINE TEST",
    name: "cuvee alpha",
    type: "red" as const,
    countryCode: "FR",
  };

  it("typing a catalogue wine's exact identity uses it: no private duplicate is made", async () => {
    const { repo, state } = fakeRepo({ known: [catalogWine] });
    const service = createCellarService(repo, { userId: "me" });
    expect((await service.createWine(typed)).id).toBe("cw");
    expect((await service.createWine({ ...typed, name: "Alpha" })).id).toBe("cw");
    expect(state.wines).toHaveLength(0);
  });

  it("the household's own wine of that name is kept, never swapped for the catalogue's", async () => {
    const own: WineSummary = {
      id: "own",
      producer: catalogWine.producer,
      name: catalogWine.name,
      type: "red",
      countryCode: "FR",
      region: "Bourgogne",
    };
    const { repo, state } = fakeRepo({ known: [own, catalogWine] });
    const service = createCellarService(repo, { userId: "me" });
    expect((await service.createWine(typed)).id).toBe("own");
    expect(state.wines).toHaveLength(0);
  });

  it("the same producer, name and colour from another country is a new private wine under that country's producer", async () => {
    const ownFr: WineSummary = {
      id: "own-fr",
      producer: "Domaine Test",
      name: "Cuvée Alpha",
      type: "red",
      countryCode: "FR",
      region: null,
    };
    const { repo, state } = fakeRepo({ known: [ownFr] });
    const service = createCellarService(repo, { userId: "me" });
    const made = await service.createWine({ ...typed, countryCode: "IT" });
    expect(made.id).not.toBe("own-fr");
    expect(state.wines.map((w) => w.name)).toEqual(["cuvee alpha"]);
    // The producer of the French wine (possibly one without a country) is not reused for the Italian one.
    expect(state.producers).toEqual([
      { name: "DOMAINE TEST", countryCode: "IT", exactCountry: true },
    ]);
  });

  it("without a contradiction the producer lookup is unchanged", async () => {
    const { repo, state } = fakeRepo();
    const service = createCellarService(repo, { userId: "me" });
    await service.createWine({ ...typed, name: "Something New" });
    expect(state.producers).toEqual([
      { name: "DOMAINE TEST", countryCode: "FR", exactCountry: false },
    ]);
  });

  it("R-27: a wine started from an external record keeps where it came from (the household's own wine only)", async () => {
    const record = "11111111-1111-4111-8111-111111111111";
    const { repo, state } = fakeRepo({ known: [catalogWine] });
    const service = createCellarService(repo, { userId: "me" });
    const made = await service.createWine({
      ...typed,
      name: "Something New",
      sourceRecordId: record,
    });
    expect(state.origins).toEqual([{ householdId: "h1", wineId: made.id, recordId: record }]);
    // a catalogue wine found instead gets no origin: its sources are admin-verified links
    expect((await service.createWine({ ...typed, sourceRecordId: record })).id).toBe("cw");
    expect(state.origins).toHaveLength(1);
    // nor does a wine of the household's own that was already there: it was not filled in from the record
    expect(
      (await service.createWine({ ...typed, name: "Something New", sourceRecordId: record })).id,
    ).toBe(made.id);
    expect(state.origins).toHaveLength(1);
    // without a record nothing is recorded
    await service.createWine({ ...typed, name: "Third" });
    expect(state.origins).toHaveLength(1);
  });

  it("R-27: a failing origin step never stops the person adding the wine", async () => {
    const { repo, state } = fakeRepo();
    state.failOrigin = true;
    const service = createCellarService(repo, { userId: "me" });
    const made = await service.createWine({
      ...typed,
      name: "Something New",
      sourceRecordId: "11111111-1111-4111-8111-111111111111",
    });
    expect(made.name).toBe("Something New");
  });

  it("grapes go with a wine of the household's own, new or not, and never to the catalogue's", async () => {
    const { repo, state } = fakeRepo({ known: [catalogWine] });
    const service = createCellarService(repo, { userId: "me" });
    const made = await service.createWine({ ...typed, name: "Something New", grapes: ["Merlot"] });
    await service.createWine({ ...typed, name: "Something New", grapes: ["Syrah"] });
    // (only filled in: what the wine has stays, repository.test.ts)
    expect(state.grapes).toEqual([
      [made.id, "fill", "0"],
      [made.id, "fill", "1"],
    ]);
    expect((await service.createWine({ ...typed, grapes: ["Merlot"] })).id).toBe("cw");
    await service.createWine({ ...typed, name: "Third" });
    expect(state.grapes).toHaveLength(2);
  });

  it("grapes that could not be kept never stop the person adding the wine", async () => {
    const { repo } = fakeRepo();
    repo.fillWineGrapes = () => Promise.reject(new Error("down"));
    const service = createCellarService(repo, { userId: "me" });
    const made = await service.createWine({ ...typed, name: "Something New", grapes: ["Merlot"] });
    expect(made.name).toBe("Something New");
  });

  it("a new wine keeps the grapes that are there when another is not in the database yet", async () => {
    const { repo, state } = fakeRepo();
    const service = createCellarService(repo, { userId: "me" });
    const made = await service.createWine({
      ...typed,
      name: "Something New",
      grapes: ["Saperavi", "Merlot"],
    });
    expect(state.grapes).toEqual([[made.id, "fill", "0"]]);
  });

  it("an unknown or only similar wine is made privately, as before", async () => {
    const { repo, state } = fakeRepo({ known: [catalogWine] });
    const service = createCellarService(repo, { userId: "me" });
    await service.createWine({ ...typed, name: "Cuvée Alfa" });
    await service.createWine({ ...typed, type: "white" });
    expect(state.wines.map((w) => w.name)).toEqual(["Cuvée Alfa", "cuvee alpha"]);
  });

  it("a bottle of a catalogue wine in a year the catalogue does not list yet gets that year safely", async () => {
    const { repo, state } = fakeRepo({ known: [catalogWine] });
    const service = createCellarService(repo, { userId: "me" });
    const add = (year: number | null) =>
      service.addBottles({
        wineId: "cw",
        year,
        quantity: 1,
        locationId: null,
        priceCents: null,
        purchasedAt: null,
        formatMl: 750,
      });
    const first = await add(2015);
    const again = await add(2015);
    await add(null);
    expect(first.vintageId).toBe(again.vintageId);
    expect(state.catalogVintages).toEqual(["cw:2015", "cw:2015", "cw:null"]);
  });

  it("before the catalogue step exists, a catalogue wine's listed year still works as before", async () => {
    const { repo } = fakeRepo({ known: [catalogWine], noCatalogStep: true });
    const service = createCellarService(repo, { userId: "me" });
    await expect(
      service.addBottles({
        wineId: "cw",
        year: 2019,
        quantity: 1,
        locationId: null,
        priceCents: null,
        purchasedAt: null,
        formatMl: 750,
      }),
    ).resolves.toMatchObject({ year: 2019 });
  });

  it("the household's own wines never go through the catalogue step", async () => {
    const { repo, state } = fakeRepo();
    const service = createCellarService(repo, { userId: "me" });
    await service.addBottles({
      wineId,
      year: 2019,
      quantity: 1,
      locationId: null,
      priceCents: null,
      purchasedAt: null,
      formatMl: 750,
    });
    expect(state.catalogVintages).toHaveLength(0);
  });

  it("an add refused for its photo or its spot writes no catalogue year (checked first)", async () => {
    const unit = { id: "u1", label: "Rack 1", kind: "rack" as const, rows: 2, cols: 2, used: 1 };
    const { repo, state } = fakeRepo({
      known: [catalogWine],
      unit,
      occupied: [{ row: 1, col: 1 }],
    });
    const service = createCellarService(repo, { userId: "me" });
    const add = (over: Partial<Parameters<typeof service.addBottles>[0]>) =>
      service.addBottles({
        wineId: "cw",
        year: 2011,
        quantity: 1,
        locationId: null,
        priceCents: null,
        purchasedAt: null,
        formatMl: 750,
        ...over,
      });
    await expect(add({ imageId: "not-mine" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(add({ locationId: "u1", slot: { row: 1, col: 1 } })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(state.catalogVintages).toEqual([]);
    expect(state.inserts).toEqual([]);
    // the same add, valid: the year is written, once, and the bottle goes into it
    const ok = await add({ locationId: "u1", slot: { row: 2, col: 2 } });
    expect(state.catalogVintages).toEqual(["cw:2011"]);
    expect(state.inserts[0]?.[0]?.vintageId).toBe(ok.vintageId);
  });
});

describe("catalogue learning", () => {
  const add = (wine: string, imageId?: string) => ({
    wineId: wine,
    year: 2019,
    quantity: 5,
    locationId: null,
    priceCents: 2500,
    purchasedAt: null,
    formatMl: 750,
    ...(imageId ? { imageId } : {}),
  });

  it("adding bottles of a household wine offers one confirmation, with the scan photo, and nothing private", async () => {
    const { repo, state } = fakeRepo();
    state.images.add("00000000-0000-4000-8000-0000000000aa");
    const service = createCellarService(repo, { userId: "me" });
    await service.addBottles(add(wineId, "00000000-0000-4000-8000-0000000000aa"));
    expect(state.confirmations).toEqual([
      { wineId, year: 2019, imageId: "00000000-0000-4000-8000-0000000000aa" },
    ]);
  });

  it("saving with a scanned photo tells catalogue learning what was kept, before the confirmation", async () => {
    const { repo, state } = fakeRepo();
    state.images.add("00000000-0000-4000-8000-0000000000aa");
    await createCellarService(repo, { userId: "me" }).addBottles(
      add(wineId, "00000000-0000-4000-8000-0000000000aa"),
    );
    expect(state.outcomes).toEqual([
      { wineId, year: 2019, imageId: "00000000-0000-4000-8000-0000000000aa" },
    ]);
    expect(state.calls).toEqual(["outcome", "confirmation"]);
  });

  it("a catalogue wine saved from a scan reports its outcome too (but is not proposed again)", async () => {
    const cw: WineSummary = {
      id: "cw",
      producer: "P",
      name: "N",
      type: "red",
      countryCode: "FR",
      region: null,
      catalog: true,
    };
    const { repo, state } = fakeRepo({ known: [cw] });
    state.images.add("00000000-0000-4000-8000-0000000000aa");
    await createCellarService(repo, { userId: "me" }).addBottles(
      add("cw", "00000000-0000-4000-8000-0000000000aa"),
    );
    expect(state.outcomes).toHaveLength(1);
    expect(state.confirmations).toHaveLength(0);
  });

  it("without a scanned photo there is no outcome to record (typing never counts)", async () => {
    const { repo, state } = fakeRepo();
    await createCellarService(repo, { userId: "me" }).addBottles(add(wineId));
    expect(state.outcomes).toHaveLength(0);
  });

  it("a catalogue wine is not proposed again", async () => {
    const cw: WineSummary = {
      id: "cw",
      producer: "P",
      name: "N",
      type: "red",
      countryCode: "FR",
      region: null,
      catalog: true,
    };
    const { repo, state } = fakeRepo({ known: [cw] });
    await createCellarService(repo, { userId: "me" }).addBottles(add("cw"));
    expect(state.confirmations).toHaveLength(0);
  });

  it("when catalogue learning fails, the bottles are still added", async () => {
    const { repo, state } = fakeRepo({ learningFails: true });
    const result = await createCellarService(repo, { userId: "me" }).addBottles(add(wineId));
    expect(result.bottleIds).toHaveLength(5);
    expect(state.inserts).toHaveLength(1);
  });
});

describe("adding bottles once per key (Scanner 2.0)", () => {
  // a made-up idempotency key (a plain UUID, nothing secret): low-entropy on purpose, so no secret scanner mistakes it
  const KEY = "00000000-0000-4000-8000-0000000000a1";
  const add = {
    wineId,
    year: 2020,
    quantity: 2,
    locationId: null,
    priceCents: null,
    purchasedAt: null,
    formatMl: 750,
    idempotencyKey: KEY,
  };

  /** The database's part, in memory: a key holds the hash and answer of the request that first used it. */
  function fakeOnce(options: { missing?: boolean; conflicts?: number } = {}) {
    const kept = new Map<string, { hash: string; answer: BottleAddAnswer }>();
    const state = {
      inserts: [] as NewBottle[][],
      lookups: 0,
      conflictsLeft: options.conflicts ?? 0,
    };
    const once: BottleAddOnce = {
      async lookup(householdId, key) {
        state.lookups += 1;
        if (options.missing) return null;
        return kept.get(`${householdId}/${key}`) ?? null;
      },
      async insert(householdId, key, hash, rows, placement) {
        if (options.missing) return null;
        const prior = kept.get(`${householdId}/${key}`);
        if (prior)
          return { status: prior.hash === hash ? "replayed" : "mismatch", answer: prior.answer };
        if (state.conflictsLeft > 0) {
          state.conflictsLeft -= 1;
          throw new DomainError("CONFLICT", "That already exists."); // and the key is not kept
        }
        state.inserts.push(rows);
        const answer = {
          ...placement,
          bottleIds: rows.map((_, i) => `once${state.inserts.length}-${i}`),
        };
        kept.set(`${householdId}/${key}`, { hash, answer });
        return { status: "added", answer };
      },
    };
    return { once, state, kept };
  }

  it("the first request adds the bottles through the keyed insert, and is not marked as a repeat", async () => {
    const { repo, state } = fakeRepo();
    const { once, state: kept } = fakeOnce();
    const result = await createCellarService(repo, { userId: "me", addOnce: once }).addBottles(add);
    expect(result.bottleIds).toEqual(["once1-0", "once1-1"]);
    expect(result).not.toHaveProperty("replayed");
    expect(kept.inserts).toHaveLength(1);
    expect(state.inserts).toHaveLength(0); // never also the plain insert
  });

  it("the same key again returns the same bottles, adds nothing, and does not teach the catalogue twice", async () => {
    const { repo, state } = fakeRepo();
    state.images.add("photo-1");
    const { once, state: kept } = fakeOnce();
    const service = createCellarService(repo, { userId: "me", addOnce: once });
    const first = await service.addBottles({ ...add, imageId: "photo-1" });
    const again = await service.addBottles({ ...add, imageId: "photo-1" });
    expect(again).toEqual({ ...first, replayed: true });
    expect(kept.inserts).toHaveLength(1);
    expect(state.inserts).toHaveLength(0);
    // the learning steps after the insert ran once, with the request that added the bottles
    expect(state.outcomes).toHaveLength(1);
    expect(state.confirmations).toHaveLength(1);
  });

  it("a repeat is recognised before spots are worked out: the spot the first try took is not a conflict", async () => {
    const { once } = fakeOnce();
    const at = { ...add, quantity: 1, locationId: FRIDGE.id, slot: { row: 2, col: 3 } };
    const first = await createCellarService(fakeRepo({ unit: FRIDGE }).repo, {
      userId: "me",
      addOnce: once,
    }).addBottles(at);
    expect(first).toMatchObject({ placed: 1, firstSlot: { row: 2, col: 3 } });
    // the retry meets a rack in which that spot is now taken (by the first try)
    const later = fakeRepo({ unit: FRIDGE, occupied: [{ row: 2, col: 3 }] });
    later.repo.findVintage = async () => first.vintageId; // the same database: the vintage the first try wrote
    const again = await createCellarService(later.repo, { userId: "me", addOnce: once }).addBottles(
      at,
    );
    expect(again).toEqual({ ...first, replayed: true });
    expect(later.state.occupiedCalls).toBe(0);
  });

  it("the same key with a changed request adds nothing and answers what the first one added", async () => {
    const { repo, state } = fakeRepo();
    const { once, state: kept } = fakeOnce();
    const service = createCellarService(repo, { userId: "me", addOnce: once });
    const first = await service.addBottles(add);
    readBack(repo, first.vintageId, first.bottleIds);
    // the answer was lost; the person changed the quantity and the price and tried again
    const again = await service.addBottles({ ...add, quantity: 5, priceCents: 1900 });
    expect(again).toMatchObject({
      vintageId: first.vintageId,
      year: 2020,
      bottleIds: first.bottleIds,
      placed: first.placed,
      unplaced: first.unplaced,
      replayed: true,
      replayedDifferent: true,
    });
    expect(again.bottleIds).toHaveLength(2); // the two that are in, not the five now asked for
    expect(kept.inserts).toHaveLength(1);
    expect(state.inserts).toHaveLength(0);
    expect(state.confirmations).toHaveLength(1); // nothing learned twice
  });

  it("a changed retry describes the bottles as they were added: their wine, year and place, not the new request's", async () => {
    const { repo } = fakeRepo({ unit: FRIDGE });
    const { once, state: kept } = fakeOnce();
    const service = createCellarService(repo, { userId: "me", addOnce: once });
    const first = await service.addBottles({ ...add, quantity: 1, locationId: FRIDGE.id });
    // the bottles themselves say what they are
    repo.getBottleVintage = async () => first.vintageId;
    repo.getVintage = async () => ({
      vintageId: first.vintageId,
      year: 2020,
      wine: { ...WINE, appellation: null },
      bottles: first.bottleIds.map((id) => ({
        id,
        status: "in_cellar" as const,
        locationId: FRIDGE.id,
        locationLabel: "Wine fridge",
        row: 1,
        col: 1,
        priceCents: null,
        currency: null,
        purchasedAt: null,
        addedAt: "2026-12-01T10:00:00Z",
        openedAt: null,
      })),
      image: null,
    });
    // retried for another year, unplaced, and even for a wine and a place that do not exist (any more)
    for (const changed of [
      { year: 2015, locationId: null },
      { wineId: "gone", locationId: "nowhere" },
    ]) {
      const again = await service.addBottles({ ...add, quantity: 1, ...changed });
      expect(again).toMatchObject({
        wine: { id: WINE.id, name: WINE.name },
        vintageId: first.vintageId,
        year: 2020,
        bottleIds: first.bottleIds,
        placed: 1,
        unplaced: 0,
        placeLabel: "Wine fridge",
        replayed: true,
        replayedDifferent: true,
      });
    }
    expect(kept.inserts).toHaveLength(1);
  });

  it("a changed request that loses a race for the key adds nothing either, and never answers with its own vintage", async () => {
    const { repo, state } = fakeRepo();
    const { once, kept } = fakeOnce();
    const lookup = once.lookup.bind(once);
    once.lookup = async (h, k) => {
      const found = await lookup(h, k);
      kept.set(`${h}/${k}`, {
        hash: "another request",
        answer: { bottleIds: ["theirs-0"], placed: 0, unplaced: 1, firstSlot: null },
      });
      return found;
    };
    const service = createCellarService(repo, { userId: "me", addOnce: once });
    // their bottles cannot be read back: what they were cannot be told (never guessed from this request)
    await expect(service.addBottles(add)).rejects.toMatchObject({ code: "CONFLICT" });
    // (it was a new, checked add until its insert met the key: the only vintage is that of its own wine and year)
    expect([...state.vintages.keys()]).toEqual([`${wineId}:2020`]);
    // and when they can, they are the answer
    readBack(repo, "their-vintage", ["theirs-0"]);
    kept.clear();
    expect(await service.addBottles(add)).toMatchObject({
      vintageId: "their-vintage",
      bottleIds: ["theirs-0"],
      unplaced: 1,
      replayed: true,
      replayedDifferent: true,
    });
    expect(state.inserts).toHaveLength(0);
    expect(state.confirmations).toHaveLength(0);
    expect([...state.vintages.keys()]).toEqual([`${wineId}:2020`]);
  });

  it("two requests with one key at once: the one that lost the race answers the winner's bottles", async () => {
    const { repo, state } = fakeRepo();
    const { once, kept } = fakeOnce();
    const service = createCellarService(repo, { userId: "me", addOnce: once });
    // the other request commits between this one's lookup and its insert
    const lookup = once.lookup.bind(once);
    once.lookup = async (h, k) => {
      const found = await lookup(h, k);
      kept.set(`${h}/${k}`, {
        hash: addRequestHash(add as AddBottles),
        answer: { bottleIds: ["theirs-0", "theirs-1"], placed: 0, unplaced: 2, firstSlot: null },
      });
      return found;
    };
    const result = await service.addBottles(add);
    expect(result).toMatchObject({ bottleIds: ["theirs-0", "theirs-1"], replayed: true });
    expect(state.confirmations).toHaveLength(0);
  });

  it("a spot taken a moment ago is still retried on the next free one, under the same key", async () => {
    const { repo } = fakeRepo({ unit: FRIDGE });
    const { once, state: kept } = fakeOnce({ conflicts: 1 });
    const result = await createCellarService(repo, { userId: "me", addOnce: once }).addBottles({
      ...add,
      locationId: FRIDGE.id,
    });
    expect(result.placed).toBe(2);
    expect(kept.inserts).toHaveLength(1);
  });

  it("before the database step is taken a key is ignored: bottles are added the plain way", async () => {
    const { repo, state } = fakeRepo();
    const { once } = fakeOnce({ missing: true });
    const service = createCellarService(repo, { userId: "me", addOnce: once });
    const result = await service.addBottles(add);
    expect(result.bottleIds).toHaveLength(2);
    expect(result).not.toHaveProperty("replayed");
    expect(state.inserts).toHaveLength(1);
  });

  it("without a key nothing changes: the keyed insert is never asked", async () => {
    const { repo, state } = fakeRepo();
    const { once, state: kept } = fakeOnce();
    const service = createCellarService(repo, { userId: "me", addOnce: once });
    const plain = { ...add, idempotencyKey: undefined };
    await service.addBottles(plain);
    await service.addBottles(plain);
    expect(state.inserts).toHaveLength(2);
    expect(kept.lookups).toBe(0);
    expect(kept.inserts).toHaveLength(0);
  });

  it("the request hash covers what is asked and not the key", () => {
    const base = add as AddBottles;
    expect(addRequestHash(base)).toMatch(/^[0-9a-f]{64}$/);
    expect(addRequestHash({ ...base, idempotencyKey: undefined })).toBe(addRequestHash(base));
    for (const other of [
      { quantity: 3 },
      { year: 2021 },
      { priceCents: 100 },
      { formatMl: 1500 },
      { wineId: "0b0b5c0e-7c1f-4f7e-9d59-0c8c5c1d2a11" },
    ])
      expect(addRequestHash({ ...base, ...other }), JSON.stringify(other)).not.toBe(
        addRequestHash(base),
      );
  });
});

describe("adding at the same moment: one key twice, and several people into one place", () => {
  const key = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const add = {
    wineId,
    year: 2020,
    quantity: 3,
    locationId: FRIDGE.id,
    priceCents: null,
    purchasedAt: null,
    formatMl: 750,
  };

  /**
   * The database's part for requests that run at the same time: one set of bottles and keys behind every request.
   * An insert is all or nothing and refuses a spot that is taken (as the unique index does); with a key it also
   * claims the key in that same step (as `add_bottles_once` does). Every call to the database waits a few turns
   * first (`hops`, from a seeded generator), so requests started together really cross each other, differently
   * for every seed. What the real database does under real sessions is scripts/db-add-once-concurrency.sh.
   */
  function world(seed = 1, taken: Slot[] = []) {
    let a = seed >>> 0;
    const rnd = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const hops = async () => {
      for (let i = Math.floor(rnd() * 4); i >= 0; i -= 1) await new Promise((r) => setImmediate(r));
    };
    const bottles = new Map<string, Slot | null>(taken.map((s, i) => [`there-${i}`, s]));
    const kept = new Map<string, { hash: string; answer: BottleAddAnswer }>();
    const log = { inserts: 0, refused: 0, outcomes: 0, confirmations: 0, vintageWrites: 0 };
    const insert = (rows: NewBottle[]) => {
      const spots = new Set([...bottles.values()].flatMap((s) => (s ? [`${s.row}:${s.col}`] : [])));
      for (const r of rows) {
        if (r.row === null || r.col === null) continue;
        if (spots.has(`${r.row}:${r.col}`)) {
          log.refused += 1;
          throw new DomainError("CONFLICT", "That already exists."); // nothing of it is in
        }
        spots.add(`${r.row}:${r.col}`);
      }
      log.inserts += 1;
      return rows.map((r, i) => {
        const id = `b${log.inserts}-${i}`;
        bottles.set(id, r.row !== null && r.col !== null ? { row: r.row, col: r.col } : null);
        return id;
      });
    };
    const once: BottleAddOnce = {
      async lookup(h, k) {
        await hops();
        return kept.get(`${h}/${k}`) ?? null;
      },
      async insert(h, k, hash, rows, placement) {
        await hops();
        const prior = kept.get(`${h}/${k}`);
        if (prior)
          return { status: prior.hash === hash ? "replayed" : "mismatch", answer: prior.answer };
        const answer = { ...placement, bottleIds: insert(rows) };
        kept.set(`${h}/${k}`, { hash, answer });
        return { status: "added", answer };
      },
    };
    /** One request: its own service, the same database. */
    const request = (input: AddBottles) => {
      const { repo, state } = fakeRepo({ unit: FRIDGE });
      state.images.add("photo-1");
      // one database: the vintage of the wine and year is "v1" once an add wrote it; bottles read back from it
      const write = repo.findOrCreateVintage.bind(repo);
      repo.findOrCreateVintage = async (...args) => {
        log.vintageWrites += 1;
        return write(...args);
      };
      const catalogue = repo.catalogVintage.bind(repo);
      repo.catalogVintage = async (...args) => {
        log.vintageWrites += 1;
        return catalogue(...args);
      };
      repo.findVintage = async () => (log.vintageWrites > 0 ? "v1" : null);
      repo.getBottleVintage = async (_h, id) => (bottles.has(id) ? "v1" : null);
      repo.occupiedSlots = async () => {
        await hops();
        return [...bottles.values()].flatMap((s) => (s ? [s] : []));
      };
      repo.insertBottles = async (_h, rows) => {
        await hops();
        return insert(rows);
      };
      const outcome = repo.recordScanOutcome.bind(repo);
      repo.recordScanOutcome = async (...args) => {
        log.outcomes += 1;
        return outcome(...args);
      };
      const confirmation = repo.recordCatalogConfirmation.bind(repo);
      repo.recordCatalogConfirmation = async (...args) => {
        log.confirmations += 1;
        return confirmation(...args);
      };
      return createCellarService(repo, { userId: "me", addOnce: once })
        .addBottles(input)
        .then(
          (result) => ({ result, error: null }),
          (error: unknown) => ({ result: null, error: error as DomainError }),
        );
    };
    const spots = () => [...bottles.values()].flatMap((s) => (s ? [`${s.row}:${s.col}`] : []));
    return { request, bottles, kept, log, spots, remove: (id: string) => bottles.delete(id) };
  }
  const full = (free: number): Slot[] =>
    Array.from({ length: FRIDGE.rows * FRIDGE.cols - free }, (_, i) => ({
      row: Math.floor(i / FRIDGE.cols) + 1,
      col: (i % FRIDGE.cols) + 1,
    }));

  it("one key, twenty requests at once: the bottles are added once, and every request gets that one answer", async () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const w = world(seed);
      const input = { ...add, quantity: 2, imageId: "photo-1", idempotencyKey: key(1) };
      const answers = await Promise.all(Array.from({ length: 20 }, () => w.request(input)));
      expect(w.log.inserts, `seed ${seed}`).toBe(1);
      expect(w.bottles.size).toBe(2);
      const ids = answers.map((x) => x.result?.bottleIds.join());
      expect(new Set(ids)).toEqual(new Set(["b1-0,b1-1"]));
      expect(answers.every((x) => x.result?.placed === 2 && x.result.unplaced === 0)).toBe(true);
      // exactly one of them added (and is not marked as a repeat); what follows an add ran once, with that one
      expect(answers.filter((x) => !x.result?.replayed)).toHaveLength(1);
      expect(w.log.outcomes).toBe(1);
      expect(w.log.confirmations).toBe(1);
    }
  });

  it("one key twice at once for an exact spot: the one that comes second gets the first answer, not 'that spot was just taken'", async () => {
    // The defect: the second request had looked the key up (unknown), the first then put its bottle on the spot,
    // and the second, working out its spots, found the spot taken and refused the add as a conflict: the person
    // was told their own bottle was in the way, for an add that had gone through.
    const w = world();
    const input = { ...add, quantity: 2, slot: { row: 2, col: 2 }, idempotencyKey: key(2) };
    const first = await w.request(input);
    expect(first.result).toMatchObject({ placed: 2, firstSlot: { row: 2, col: 2 } });
    // a request that looked the key up before the first one was in: the key only shows when asked again
    const { repo } = fakeRepo({ unit: FRIDGE });
    repo.occupiedSlots = async () => [...w.bottles.values()].flatMap((s) => (s ? [s] : []));
    repo.findVintage = async () => first.result!.vintageId;
    let lookups = 0;
    const late: BottleAddOnce = {
      lookup: async (h, k) => ((lookups += 1) === 1 ? null : (w.kept.get(`${h}/${k}`) ?? null)),
      insert: async () => {
        throw new Error("nothing is inserted for a spot that is taken");
      },
    };
    const service = createCellarService(repo, { userId: "me", addOnce: late });
    expect(await service.addBottles(input)).toEqual({ ...first.result, replayed: true });
    expect(lookups).toBe(2);
    // the same, crossed for real, forty ways
    for (let seed = 1; seed <= 40; seed += 1) {
      const again = world(seed);
      const answers = await Promise.all(Array.from({ length: 6 }, () => again.request(input)));
      expect(
        answers.map((x) => x.error?.code ?? "ok"),
        `seed ${seed}`,
      ).toEqual(Array(6).fill("ok"));
      expect(again.log.inserts).toBe(1);
      expect(again.spots().sort()).toEqual(["1:1", "2:2"]);
    }
  });

  it("the spot was taken by this key's own first try, which asked for something else: still 'already added'", async () => {
    const w = world();
    const first = await w.request({
      ...add,
      quantity: 1,
      slot: { row: 1, col: 2 },
      idempotencyKey: key(3),
    });
    const { repo } = fakeRepo({ unit: FRIDGE });
    repo.occupiedSlots = async () => [{ row: 1, col: 2 }];
    readBack(repo, first.result!.vintageId, first.result!.bottleIds, {
      locationId: FRIDGE.id,
      label: FRIDGE.label,
    });
    let lookups = 0;
    const late: BottleAddOnce = {
      lookup: async (h, k) => ((lookups += 1) === 1 ? null : (w.kept.get(`${h}/${k}`) ?? null)),
      insert: async () => null,
    };
    const result = await createCellarService(repo, { userId: "me", addOnce: late }).addBottles({
      ...add,
      quantity: 4,
      slot: { row: 1, col: 2 },
      idempotencyKey: key(3),
    });
    expect(result).toMatchObject({
      bottleIds: first.result!.bottleIds,
      placed: 1,
      replayed: true,
      replayedDifferent: true,
    });
  });

  it("an exact spot that someone ELSE took is a conflict as before, with or without a key", async () => {
    const w = world(1, [{ row: 2, col: 2 }]);
    for (const idempotencyKey of [key(4), undefined]) {
      const { error } = await w.request({ ...add, slot: { row: 2, col: 2 }, idempotencyKey });
      expect(error).toMatchObject({
        code: "CONFLICT",
        message: "That spot was just taken. Pick another.",
      });
    }
    expect(w.log.inserts).toBe(0);
    expect(w.kept.size).toBe(0);
  });

  it("two people add 3 bottles each into a place with 4 free spots: 4 placed, 2 without a place, none lost, no spot twice", async () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const w = world(seed, full(4));
      const [a, b] = await Promise.all([
        w.request({ ...add, idempotencyKey: key(10) }),
        w.request({ ...add, idempotencyKey: key(11) }),
      ]);
      const where = `seed ${seed}`;
      expect(a.error ?? b.error, where).toBeNull();
      for (const x of [a, b]) {
        expect(x.result!.bottleIds, where).toHaveLength(3);
        expect(x.result!.placed + x.result!.unplaced, where).toBe(3);
        // what the answer says is what is there
        const placed = x.result!.bottleIds.filter((id) => w.bottles.get(id) != null).length;
        expect(placed, where).toBe(x.result!.placed);
      }
      expect(a.result!.placed + b.result!.placed, where).toBe(4);
      expect(new Set(w.spots()).size, where).toBe(FRIDGE.rows * FRIDGE.cols); // full, and no spot twice
      expect(w.bottles.size, where).toBe(FRIDGE.rows * FRIDGE.cols + 2);
    }
  });

  it("the same spot asked for by two people at once: one gets it, the other is told, and nothing of theirs is added", async () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const w = world(seed);
      const at = { ...add, quantity: 2, slot: { row: 1, col: 3 } };
      const both = await Promise.all([
        w.request({ ...at, idempotencyKey: key(20) }),
        w.request({ ...at, idempotencyKey: key(21) }),
      ]);
      const where = `seed ${seed}`;
      const won = both.filter((x) => x.result);
      const lost = both.filter((x) => x.error);
      expect([won.length, lost.length], where).toEqual([1, 1]);
      expect(lost[0]!.error!.code, where).toBe("CONFLICT");
      expect(w.bottles.size, where).toBe(2);
      expect([...w.bottles.keys()].sort(), where).toEqual([...won[0]!.result!.bottleIds].sort());
      expect(w.kept.size, where).toBe(1); // the loser's key is free: it can be sent again for another spot
    }
  });

  it("more bottles than free spots: a repeat reports the same placed and unplaced, whatever the place holds now", async () => {
    const w = world(1, full(2));
    const input = { ...add, quantity: 5, idempotencyKey: key(30) };
    const first = await w.request(input);
    expect(first.result).toMatchObject({ placed: 2, unplaced: 3 });
    expect(first.result!.bottleIds).toHaveLength(5);
    // one of its bottles is taken out again: there is room now, and the repeat must not notice
    w.remove(first.result!.bottleIds[0]!);
    const again = await Promise.all(Array.from({ length: 5 }, () => w.request(input)));
    for (const x of again) expect(x.result).toEqual({ ...first.result, replayed: true });
    expect(w.log.inserts).toBe(1);
  });

  it("the bottles were removed since: the key still means 'already added', and nothing is added again", async () => {
    const w = world();
    const input = { ...add, quantity: 2, idempotencyKey: key(31) };
    const first = await w.request(input);
    for (const id of first.result!.bottleIds) w.remove(id);
    expect(w.bottles.size).toBe(0);
    const same = await w.request(input);
    expect(same.result).toEqual({ ...first.result, replayed: true });
    const writes = w.log.vintageWrites;
    // asked for something else (another quantity; another wine and year, of the catalogue): the bottles cannot be
    // read back, so what was added cannot be told. A conflict: nothing added, and no vintage written for the new ask.
    for (const changed of [{ quantity: 6 }, { wineId: "cw", year: 2011 }]) {
      const other = await w.request({ ...input, ...changed });
      expect(other.result).toBeNull();
      expect(other.error).toMatchObject({ code: "CONFLICT" });
    }
    expect(w.log.vintageWrites).toBe(writes);
    expect(w.bottles.size).toBe(0);
    expect(w.log.inserts).toBe(1);
  });

  it("the same key value in two households is two keys", async () => {
    const kept = new Map<string, { hash: string; answer: BottleAddAnswer }>();
    const once: BottleAddOnce = {
      lookup: async (h, k) => kept.get(`${h}/${k}`) ?? null,
      insert: async (h, k, hash, rows, placement) => {
        const answer = { ...placement, bottleIds: rows.map((_, i) => `${h}-${i}`) };
        kept.set(`${h}/${k}`, { hash, answer });
        return { status: "added", answer };
      },
    };
    const input = { ...add, quantity: 1, locationId: null, idempotencyKey: key(40) };
    const answers = [];
    for (const id of ["h1", "h2"]) {
      const { repo } = fakeRepo({ household: { id, currency: "EUR" } });
      answers.push(
        await createCellarService(repo, { userId: "me", addOnce: once }).addBottles(input),
      );
    }
    expect(answers.map((x) => [x.bottleIds, x.replayed])).toEqual([
      [["h1-0"], undefined],
      [["h2-0"], undefined],
    ]);
  });
});

describe("the inventory says which sizes are reserved (each reservation is of one bottle)", () => {
  const row = (bottleId: string, formatMl: number): InventoryRow => ({
    bottleId,
    vintageId: "v1",
    wineId: "w1",
    producer: "Antinori",
    wineName: "Tignanello",
    type: "red",
    year: 2018,
    region: "Tuscany",
    appellation: null,
    countryCode: "IT",
    locationId: null,
    locationLabel: null,
    row: null,
    col: null,
    priceCents: null,
    currency: null,
    addedAt: "2026-11-01T00:00:00Z",
    formatMl,
    image: null,
  });
  const rows = [row("b1", 1500), row("b2", 750), row("b3", 750)];
  const serviceWith = (bottles: string[], count = bottles.length) => {
    const { repo } = fakeRepo();
    repo.listInventory = async () => rows;
    return createCellarService(repo, {
      userId: "me",
      reservations: async () => ({
        vintages: new Map([["v1", { count, title: "Jubileum", on: null }]]),
        bottles: new Set(bottles),
      }),
    });
  };

  it("the magnum kept, or a 75 cl bottle kept", async () => {
    const magnum = (await serviceWith(["b1"]).inventory()).items[0]!;
    expect(magnum.reserved).toMatchObject({ count: 1, formats: [{ ml: 1500, count: 1 }] });
    const standard = (await serviceWith(["b2"]).inventory()).items[0]!;
    expect(standard.reserved).toMatchObject({ count: 1, formats: [{ ml: 750, count: 1 }] });
  });

  it("when the bottles do not add up to the count, no sizes are claimed", async () => {
    const item = (await serviceWith(["b1"], 2).inventory()).items[0]!;
    expect(item.reserved).toEqual({ count: 2, title: "Jubileum", on: null });
  });
});

describe("the cellar's own list: what a search also looks in, and what each wine is worth", () => {
  const row = (over: Partial<InventoryRow>): InventoryRow => ({
    bottleId: "b1",
    vintageId: "v1",
    wineId: "w1",
    producer: "Antinori",
    wineName: "Tignanello",
    type: "red",
    year: 2018,
    region: "Tuscany",
    appellation: null,
    countryCode: "IT",
    locationId: null,
    locationLabel: null,
    row: null,
    col: null,
    priceCents: 9000,
    currency: "EUR",
    addedAt: "2026-11-01T00:00:00Z",
    formatMl: 750,
    image: null,
    ...over,
  });
  type Options = Parameters<typeof createCellarService>[1];
  const serviceWith = (options: Partial<Options>) => {
    const { repo } = fakeRepo();
    repo.listInventory = async () => [
      row({}),
      row({ bottleId: "b2", formatMl: 1500, priceCents: 20000 }),
      row({ bottleId: "b3", vintageId: "v2", wineId: "w2", priceCents: null }),
    ];
    return createCellarService(repo, { userId: "me", ...options });
  };
  const foundBy = vi.fn<(household: string, wines: unknown) => Promise<FoundBy>>(async () => ({
    wines: new Map([["v1", { grapes: ["Sangiovese"], notes: ["For our anniversary"] }]]),
    grapeNames: { Sangiovese: ["Brunello"] },
    notesCut: false,
  }));
  const profiles = async () => ({
    windows: [{ vintageId: "v1", from: 2030, until: 2040 }],
    values: [{ vintageId: "v1", valueCents: 12000, currency: "EUR" }],
    grapes: [{ vintageId: "v2", grapes: ["Merlot"] }],
  });

  it("carries grapes, notes and a worth per wine, in the household's currency", async () => {
    const view = await serviceWith({ foundBy, profiles }).browse();
    expect(view.currency).toBe("EUR");
    expect(view.grapeNames).toEqual({ Sangiovese: ["Brunello"] });
    // said only when it is so
    expect(view).not.toHaveProperty("notesCut");
    const cut = async () => ({ ...(await foundBy("h1", [])), notesCut: true });
    expect((await serviceWith({ foundBy: cut, profiles }).browse()).notesCut).toBe(true);
    // the words are asked for the wines in the cellar only, with the grapes their profiles name
    expect(foundBy).toHaveBeenCalledWith(
      expect.any(String),
      expect.arrayContaining([
        { vintageId: "v1", wineId: expect.any(String), profileGrapes: [] },
        { vintageId: "v2", wineId: "w2", profileGrapes: ["Merlot"] },
      ]),
    );
    const [first, second] = ["v1", "v2"].map((id) => view.items.find((i) => i.vintageId === id)!);
    expect(first).toMatchObject({ grapes: ["Sangiovese"], notes: ["For our anniversary"] });
    // the AI's window comes from the same reading
    expect(first!.drink).toMatchObject({ from: 2030, until: 2040 });
    // the value is of a 75 cl bottle: the magnum is left out, whatever it cost
    expect(first!.worth).toEqual({ cents: 12000, counted: 1, unknown: 1, otherCurrency: 0 });
    expect(second).not.toHaveProperty("notes");
    expect(second!.worth).toMatchObject({ cents: null, unknown: 1 });
  });

  it("the inventory the Sommelier reads never carries a note or a worth", async () => {
    const view = await serviceWith({ foundBy, profiles }).inventory();
    expect(JSON.stringify(view)).not.toContain("anniversary");
    for (const item of view.items) expect(item).not.toHaveProperty("worth");
  });

  it("the list still comes when either cannot be read; that is written down without what it was about", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fails = async () => Promise.reject(new Error("For our anniversary"));
    const view = await serviceWith({ foundBy: fails, profiles: fails }).browse();
    const lines = said.mock.calls.map(String).join();
    said.mockRestore();
    expect(lines).toContain("cellar_list_search_words_failed");
    expect(lines).toContain("cellar_list_profiles_failed");
    expect(lines).not.toContain("anniversary");
    expect(view.items).toHaveLength(2);
    for (const item of view.items) {
      expect(item).not.toHaveProperty("worth");
      expect(item).not.toHaveProperty("grapes");
    }
  });
});
