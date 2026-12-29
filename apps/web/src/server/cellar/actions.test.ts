import { describe, expect, it } from "vitest";
import { DomainError, STALE_LAYOUT_MESSAGE, type BottleView, type WineDetail } from "@cellr/domain";
import { buildRacks, createCellarService, toStorageView } from "./service";
import type {
  BottlePatch,
  BottleRow,
  CellarRepository,
  InventoryRow,
  PurchasePatch,
  StorageRow,
  TastingRow,
  VintageRows,
} from "./types";

const WINE: Omit<WineDetail, "favorite"> = {
  id: "w1",
  producer: "Château Test",
  name: "Grand Vin",
  type: "red",
  countryCode: "FR",
  region: "Bordeaux",
  appellation: null,
};
const FRIDGE: StorageRow = {
  id: "u1",
  label: "Wine fridge",
  kind: "fridge",
  rows: 2,
  cols: 3,
  used: 0,
};

const bottle = (over: Partial<BottleView> & { id: string }): BottleRow => ({
  status: "in_cellar",
  locationId: "u1",
  locationLabel: "Wine fridge",
  row: 1,
  col: 1,
  priceCents: null,
  currency: null,
  purchasedAt: null,
  addedAt: "2026-10-01T10:00:00Z",
  openedAt: null,
  ...over,
});

/** A repository that mimics the database rules these actions rely on (status guard, slot uniqueness, location cleared on open). */
function fake(
  bottles: BottleRow[],
  options: {
    wineUpdatable?: boolean;
    wineExists?: boolean;
    overrides?: Partial<CellarRepository>;
  } = {},
) {
  const state = {
    bottles: [...bottles],
    updates: [] as BottlePatch[],
    purchase: [] as PurchasePatch[],
    /** What was kept as a wine's grapes: the wine, how, and the names. */
    grapes: [] as string[][],
    tastings: [] as TastingRow[],
    swaps: 0,
    /** Something someone else does between the service's read and its write. */
    beforeWrite: undefined as (() => void) | undefined,
  };
  const repo: CellarRepository = {
    async listBottleSpans() {
      return [];
    },
    async deleteBottles() {},
    async getImageRef() {
      return null;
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
      return null;
    },
    async attachBackIfEmpty() {
      return "attached" as const;
    },
    async attachImage() {
      return 0;
    },
    async markOpened() {
      return 0;
    },
    async insertTastings() {
      return 0;
    },
    async addFavorites() {},
    async getActiveHousehold() {
      return { id: "h1", currency: "EUR" };
    },
    async listWines() {
      return [];
    },
    async listOwnWines() {
      return [];
    },
    async getWine(id) {
      return options.wineExists === false || id !== WINE.id ? null : WINE;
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
    async findOrCreateProducer() {
      return "p1";
    },
    async findOrCreateWine() {
      return WINE;
    },
    async recordWineOrigin() {
      return null;
    },
    async findOrCreateVintage() {
      return "v1";
    },
    async findVintage() {
      return "v1";
    },
    async catalogVintage() {
      return null;
    },
    async recordCatalogConfirmation() {
      return null;
    },
    async recordScanOutcome() {
      return null;
    },
    async findWinesByIdentity() {
      return [];
    },
    async listStorage() {
      return [FRIDGE];
    },
    async getStorage(_h, id) {
      return id === FRIDGE.id ? FRIDGE : null;
    },
    async occupiedSlots() {
      return [];
    },
    async createStorage() {
      return FRIDGE;
    },
    async updateStorage() {
      return null;
    },
    async renameIfCurrent() {
      return null;
    },
    async deleteStorage() {
      return false;
    },
    async insertBottles() {
      return [];
    },
    async listInventory() {
      return [];
    },
    async getVintage(_h, vintageId): Promise<VintageRows | null> {
      return vintageId === "v1"
        ? { vintageId, year: 2019, wine: WINE, bottles: state.bottles, image: null }
        : null;
    },
    async getBottle(_h, id) {
      return state.bottles.find((b) => b.id === id) ?? null;
    },
    async updateBottle(_h, id, patch, fromStatuses, only) {
      state.updates.push(patch);
      state.beforeWrite?.();
      const b = state.bottles.find((x) => x.id === id);
      if (!b || !fromStatuses.includes(b.status)) return null;
      if (only?.unplaced && b.locationId !== null) return null;
      const next = { ...b };
      if (patch.status) next.status = patch.status;
      if (patch.locationId !== undefined) {
        next.locationId = patch.locationId;
        next.locationLabel = patch.locationId ? FRIDGE.label : null;
      }
      if (patch.row !== undefined) next.row = patch.row;
      if (patch.col !== undefined) next.col = patch.col;
      if (patch.openedAt === null) next.openedAt = null;
      if (next.status === "opened") {
        next.locationId = null;
        next.locationLabel = null;
        next.row = null;
        next.col = null;
        next.openedAt = "2026-10-12T20:00:00Z";
      }
      // one bottle per spot
      const clash = state.bottles.some(
        (o) =>
          o.id !== id &&
          o.status === "in_cellar" &&
          next.status === "in_cellar" &&
          next.locationId !== null &&
          o.locationId === next.locationId &&
          o.row === next.row &&
          o.col === next.col,
      );
      if (clash) throw new DomainError("CONFLICT", "That already exists.");
      state.bottles = state.bottles.map((x) => (x.id === id ? next : x));
      return next;
    },
    async updatePurchase(_h, _v, patch) {
      state.purchase.push(patch);
      return state.bottles.filter((b) => b.status === "in_cellar").length;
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
    async updateWine() {
      return options.wineUpdatable === false ? null : { ...WINE, name: "Renamed" };
    },
    async listRecentlyOpened() {
      return [];
    },
    async listFavoriteWineIds() {
      return [];
    },
    async setFavorite() {},
    async getBottleVintage(_h, id) {
      return state.bottles.some((b) => b.id === id) ? "v1" : null;
    },
    async listTastings() {
      return state.tastings;
    },
    async listScores() {
      return state.tastings.flatMap((t) =>
        t.score === null ? [] : [{ vintageId: t.vintageId, score: t.score }],
      );
    },
    async getMyTasting(userId, bottleId) {
      return state.tastings.find((t) => t.userId === userId && t.bottleId === bottleId) ?? null;
    },
    async insertTasting(input) {
      if (state.tastings.some((t) => t.userId === "me" && t.bottleId === input.bottleId))
        throw new DomainError("CONFLICT", "You have already rated this bottle.");
      const row: TastingRow = {
        id: `t${state.tastings.length + 1}`,
        vintageId: input.vintageId,
        bottleId: input.bottleId,
        userId: "me",
        userName: "Joost",
        score: input.score,
        descriptors: input.descriptors,
        note: input.note,
        tastedAt: "2026-10-12T21:00:00Z",
        updatedAt: "2026-10-12T21:00:00.000001Z",
      };
      state.tastings.push(row);
      return row;
    },
    async updateTasting(id, patch) {
      const found = state.tastings.find((t) => t.id === id);
      if (!found) return null;
      Object.assign(found, patch, { updatedAt: `${found.updatedAt ?? ""}+` }); // as updated_at moves on
      return { ...found };
    },
    async deleteMyTasting(userId, bottleId, only) {
      const before = state.tastings.length;
      state.tastings = state.tastings.filter(
        (t) =>
          !(
            t.userId === userId &&
            t.bottleId === bottleId &&
            (!only || (t.id === only.id && t.updatedAt === only.updatedAt))
          ),
      );
      return state.tastings.length < before;
    },
    async listMyJournal() {
      return [];
    },
    async listMyJournalScores() {
      return [];
    },
    // like the database function: both still where the caller saw them, then both at once
    async swapBottles(_h, a, b) {
      const x = state.bottles.find((o) => o.id === a.bottleId);
      const y = state.bottles.find((o) => o.id === b.bottleId);
      if (!x || !y) return "not_found";
      if (x.status !== "in_cellar" || y.status !== "in_cellar" || !x.locationId || !y.locationId)
        return "gone";
      const at = (o: BottleRow, s: { locationId: string; row: number; col: number }) =>
        o.locationId === s.locationId && o.row === s.row && o.col === s.col;
      if (!at(x, a) || !at(y, b)) return "stale";
      state.swaps += 1;
      state.bottles = state.bottles.map((o) =>
        o.id === x.id
          ? { ...o, locationId: y.locationId, row: y.row, col: y.col }
          : o.id === y.id
            ? { ...o, locationId: x.locationId, row: x.row, col: x.col }
            : o,
      );
      return "swapped";
    },
    async listMyTastingScores(userId, bottleIds) {
      return state.tastings
        .filter((t) => t.userId === userId && t.bottleId !== null && bottleIds.includes(t.bottleId))
        .map((t) => ({ bottleId: t.bottleId as string, score: t.score }));
    },
  };
  return {
    service: createCellarService({ ...repo, ...options.overrides }, { userId: "me" }),
    state,
  };
}

const place = (row: number, col: number) => ({ locationId: "u1", row, col });
const nowhere = { locationId: null, row: null, col: null };

describe("opening a bottle", () => {
  it("opens one bottle: it leaves its spot and remembers where it was, for Undo", async () => {
    const { service } = fake([
      bottle({ id: "a", row: 1, col: 2 }),
      bottle({ id: "b", row: 1, col: 3 }),
    ]);
    const result = await service.bottleAction("a", { action: "open" });
    expect(result.bottle).toMatchObject({ status: "opened", locationId: null, row: null });
    expect(result.bottle.openedAt).not.toBeNull();
    expect(result.previous).toEqual({ locationId: "u1", row: 1, col: 2 });
  });

  it("cannot open the same bottle twice, even when two people tap at once", async () => {
    const { service } = fake([bottle({ id: "a" })]);
    await service.bottleAction("a", { action: "open" });
    await expect(service.bottleAction("a", { action: "open" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("an unknown bottle is simply not found", async () => {
    const { service } = fake([]);
    await expect(service.bottleAction("nope", { action: "open" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("Undo puts it back where it was; if that spot was taken meanwhile it comes back without a place", async () => {
    const { service, state } = fake([bottle({ id: "a", row: 1, col: 1 })]);
    await service.bottleAction("a", { action: "open" });
    const back = await service.bottleAction("a", { action: "restore", to: place(1, 1) });
    expect(back.bottle).toMatchObject({ status: "in_cellar", row: 1, col: 1, openedAt: null });

    await service.bottleAction("a", { action: "open" });
    state.bottles.push(bottle({ id: "c", row: 1, col: 1 })); // someone put another bottle there
    const late = await service.bottleAction("a", { action: "restore", to: place(1, 1) });
    expect(late.bottle).toMatchObject({ status: "in_cellar", locationId: null });
  });

  it("a second Undo is harmless", async () => {
    const { service } = fake([bottle({ id: "a" })]);
    await service.bottleAction("a", { action: "open" });
    await service.bottleAction("a", { action: "restore", to: nowhere });
    const again = await service.bottleAction("a", { action: "restore", to: nowhere });
    expect(again.bottle.status).toBe("in_cellar");
  });
});

describe("moving a bottle", () => {
  it("moves it to a free spot", async () => {
    const { service } = fake([bottle({ id: "a", row: 1, col: 1 })]);
    const { bottle: moved, previous } = await service.bottleAction("a", {
      action: "move",
      to: place(2, 3),
    });
    expect(moved).toMatchObject({ row: 2, col: 3, locationLabel: "Wine fridge" });
    expect(previous).toMatchObject({ row: 1, col: 1 });
  });

  it("says plainly when the spot was just taken", async () => {
    const { service } = fake([
      bottle({ id: "a", row: 1, col: 1 }),
      bottle({ id: "b", row: 2, col: 2 }),
    ]);
    await expect(
      service.bottleAction("a", { action: "move", to: place(2, 2) }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "That spot was just taken. Pick another.",
    });
  });

  it("refuses a spot outside the place, and a place that is not the household's", async () => {
    const { service } = fake([bottle({ id: "a" })]);
    await expect(
      service.bottleAction("a", { action: "move", to: place(3, 1) }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      service.bottleAction("a", { action: "move", to: place(1, 4) }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      service.bottleAction("a", {
        action: "move",
        to: { locationId: "elsewhere", row: 1, col: 1 },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("can take a bottle out of its place, and does nothing when it is moved onto itself", async () => {
    const { service, state } = fake([bottle({ id: "a", row: 1, col: 1 })]);
    const same = await service.bottleAction("a", { action: "move", to: place(1, 1) });
    expect(same.bottle.row).toBe(1);
    expect(state.updates).toHaveLength(0); // no write at all
    const out = await service.bottleAction("a", { action: "move", to: nowhere });
    expect(out.bottle).toMatchObject({ locationId: null, row: null, col: null });
  });

  describe("a bottle that was seen without a place", () => {
    const loose = () => bottle({ id: "a", ...nowhere, locationLabel: null });
    const put = { action: "move", to: place(2, 3), from: "unplaced" } as const;
    const stale = {
      code: "CONFLICT",
      message: "That bottle was moved by someone else. Nothing was changed.",
    };

    it("goes on the spot, and the same move sent again is answered as it is", async () => {
      const { service, state } = fake([loose()]);
      expect((await service.bottleAction("a", put)).bottle).toMatchObject({ row: 2, col: 3 });
      expect((await service.bottleAction("a", put)).bottle).toMatchObject({ row: 2, col: 3 });
      expect(state.updates).toHaveLength(1);
    });

    it("stays where someone else put it meanwhile; without the word it is moved, as before", async () => {
      const { service, state } = fake([bottle({ id: "a", row: 1, col: 1 })]);
      await expect(service.bottleAction("a", put)).rejects.toMatchObject(stale);
      expect(state.updates).toHaveLength(0);
      const { bottle: moved } = await service.bottleAction("a", {
        action: "move",
        to: place(2, 3),
      });
      expect(moved).toMatchObject({ row: 2, col: 3 });
    });

    it("is refused by the write itself when it was placed, or left, just before it", async () => {
      const placed = fake([loose()]);
      placed.state.beforeWrite = () => {
        placed.state.bottles = [bottle({ id: "a", row: 1, col: 1 })];
      };
      await expect(placed.service.bottleAction("a", put)).rejects.toMatchObject(stale);
      expect(placed.state.bottles[0]).toMatchObject({ row: 1, col: 1 });

      const opened = fake([loose()]);
      opened.state.beforeWrite = () => {
        opened.state.bottles = [{ ...loose(), status: "opened" }];
      };
      await expect(opened.service.bottleAction("a", put)).rejects.toMatchObject({
        code: "CONFLICT",
        message: "That bottle is no longer in the cellar.",
      });
    });

    it("is done when the same move, sent twice at once, got there first", async () => {
      const { service, state } = fake([loose()]);
      state.beforeWrite = () => {
        state.bottles = [bottle({ id: "a", row: 2, col: 3 })];
      };
      expect((await service.bottleAction("a", put)).bottle).toMatchObject({ row: 2, col: 3 });
    });

    it("still hears that the spot was just taken", async () => {
      const { service } = fake([loose(), bottle({ id: "b", row: 2, col: 3 })]);
      await expect(service.bottleAction("a", put)).rejects.toMatchObject({
        message: "That spot was just taken. Pick another.",
      });
    });
  });

  it("an opened bottle cannot be moved", async () => {
    const { service } = fake([bottle({ id: "a" })]);
    await service.bottleAction("a", { action: "open" });
    await expect(
      service.bottleAction("a", { action: "move", to: place(1, 2) }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("trades places with a bottle that is in the way, both at once, and back again (Undo)", async () => {
    const { service, state } = fake([
      bottle({ id: "a", row: 1, col: 1 }),
      bottle({ id: "b", row: 2, col: 3 }),
    ]);
    const expected = { self: place(1, 1), other: place(2, 3) };
    const { bottle: moved, previous } = await service.bottleAction("a", {
      action: "swap",
      with: "b",
      expected,
    });
    expect(moved).toMatchObject({ row: 2, col: 3 });
    expect(previous).toEqual(place(1, 1));
    expect(state.bottles.find((b) => b.id === "b")).toMatchObject({ row: 1, col: 1 });
    expect(state.updates).toHaveLength(0); // never as separate moves
    await service.bottleAction("a", {
      action: "swap",
      with: "b",
      expected: { self: place(2, 3), other: place(1, 1) },
    });
    expect(state.bottles.map((b) => [b.id, b.row, b.col])).toEqual([
      ["a", 1, 1],
      ["b", 2, 3],
    ]);
  });

  it("a swap based on an old picture, or with a bottle that left, changes nothing and says so", async () => {
    const { service, state } = fake([
      bottle({ id: "a", row: 1, col: 1 }),
      bottle({ id: "b", row: 2, col: 3 }),
    ]);
    await expect(
      service.bottleAction("a", {
        action: "swap",
        with: "b",
        expected: { self: place(1, 1), other: place(2, 2) },
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "One of these bottles was just moved by someone else. Nothing was changed.",
    });
    await service.bottleAction("b", { action: "open" });
    await expect(
      service.bottleAction("a", {
        action: "swap",
        with: "b",
        expected: { self: place(1, 1), other: place(2, 3) },
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      service.bottleAction("a", {
        action: "swap",
        with: "a",
        expected: { self: place(1, 1), other: place(1, 1) },
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect(state.swaps).toBe(0);
    expect(state.bottles.find((b) => b.id === "a")).toMatchObject({ row: 1, col: 1 });
  });

  it("removing a bottle works once", async () => {
    const { service } = fake([bottle({ id: "a" })]);
    expect((await service.bottleAction("a", { action: "remove" })).bottle.status).toBe("removed");
    await expect(service.bottleAction("a", { action: "remove" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });
});

describe("the vintage detail", () => {
  it("orders what is in the cellar, separates what was opened, and averages known prices", async () => {
    const { service } = fake([
      bottle({
        id: "u",
        locationId: null,
        locationLabel: null,
        row: null,
        col: null,
        priceCents: 3000,
        currency: "EUR",
      }),
      bottle({ id: "b", row: 1, col: 2, priceCents: 2000, currency: "EUR" }),
      bottle({ id: "a", row: 1, col: 1 }),
      bottle({
        id: "o1",
        status: "opened",
        locationId: null,
        locationLabel: null,
        row: null,
        col: null,
        openedAt: "2026-09-01T00:00:00Z",
      }),
      bottle({
        id: "o2",
        status: "opened",
        locationId: null,
        locationLabel: null,
        row: null,
        col: null,
        openedAt: "2026-10-01T00:00:00Z",
      }),
    ]);
    const detail = await service.vintage("v1");
    expect(detail.bottles.map((b) => b.id)).toEqual(["a", "b", "u"]);
    expect(detail.opened.map((b) => b.id)).toEqual(["o2", "o1"]);
    expect(detail).toMatchObject({ year: 2019, averagePriceCents: 2500, currency: "EUR" });
    expect(detail.wine.producer).toBe("Château Test");
  });

  it("is not found for a vintage the household owns no bottle of", async () => {
    await expect(fake([]).service.vintage("v1")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(fake([bottle({ id: "a" })]).service.vintage("other")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("still shows a vintage whose every bottle has been opened", async () => {
    const { service } = fake([bottle({ id: "a" })]);
    await service.bottleAction("a", { action: "open" });
    const detail = await service.vintage("v1");
    expect(detail.bottles).toHaveLength(0);
    expect(detail.opened).toHaveLength(1);
  });
});

describe("editing", () => {
  it("corrects a wine the household added", async () => {
    const { service } = fake([bottle({ id: "a" })]);
    expect((await service.updateWine("w1", { name: "Renamed" })).name).toBe("Renamed");
  });

  it("grapes: added, and taken off only when named as taken out", async () => {
    const { service, state } = fake([bottle({ id: "a" })]);
    await service.updateWine("w1", { grapes: ["Merlot"] });
    await service.updateWine("w1", {
      name: "Renamed",
      grapes: ["Merlot"],
      grapesRemoved: ["Syrah"],
    });
    await service.updateWine("w1", { grapes: [], grapesRemoved: ["Merlot"] });
    expect(state.grapes).toEqual([
      ["w1", "add", "0", "remove"],
      ["w1", "add", "0", "remove", "1"],
      ["w1", "add", "remove", "0"],
    ]);
  });

  it("grapes: an app that cannot name what was taken out never takes one off", async () => {
    // it leaves out the grapes it does not know, together with any other edit
    const { service, state } = fake([bottle({ id: "a" })]);
    expect((await service.updateWine("w1", { name: "Renamed", grapes: [] })).name).toBe("Renamed");
    await service.updateWine("w1", { name: "Renamed" });
    expect(state.grapes).toEqual([]);
    await service.updateWine("w1", { grapes: ["Merlot"] });
    expect(state.grapes).toEqual([["w1", "add", "0", "remove"]]);
  });

  it("grapes: one that is not in the database refuses the whole edit, before anything is written", async () => {
    const written: string[] = [];
    const { service, state } = fake([bottle({ id: "a" })], {
      overrides: {
        updateWine: async (id) => {
          written.push(id);
          return WINE;
        },
      },
    });
    for (const patch of [
      { name: "Renamed", grapes: ["Saperavi"], grapesRemoved: ["Merlot"] },
      { name: "Renamed", grapes: ["Syrah", "Saperavi"] },
      { name: "Renamed", grapesRemoved: ["Saperavi"] },
    ])
      await expect(service.updateWine("w1", patch)).rejects.toMatchObject({
        code: "VALIDATION",
        message: "One of those grapes is not known here yet, so nothing was changed.",
      });
    expect(written).toEqual([]);
    expect(state.grapes).toEqual([]);
  });

  it("explains that shared-catalogue wines cannot be edited, and that a missing wine is not found", async () => {
    await expect(
      fake([], { wineUpdatable: false }).service.updateWine("w1", { name: "x" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      fake([], { wineExists: false }).service.updateWine("w1", { name: "x" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("purchase edits record the household currency only when there is a price, and clear it with the price", async () => {
    const { service, state } = fake([bottle({ id: "a" }), bottle({ id: "b", row: 1, col: 2 })]);
    expect(
      await service.updatePurchase("v1", { priceCents: 2450, purchasedFrom: "Local shop" }),
    ).toEqual({ updated: 2 });
    expect(await service.updatePurchase("v1", { priceCents: null })).toEqual({ updated: 2 });
    expect(await service.updatePurchase("v1", { purchasedAt: "2026-10-01" })).toEqual({
      updated: 2,
    });
    expect(state.purchase).toEqual([
      { priceCents: 2450, currency: "EUR", purchasedFrom: "Local shop" },
      { priceCents: null, currency: null },
      { purchasedAt: "2026-10-01" },
    ]);
    await expect(service.updatePurchase("zzz", { priceCents: 1 })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("the racks view", () => {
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
    countryCode: null,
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
  const unit = toStorageView({ ...FRIDGE, used: 2 });

  it("puts each bottle in its spot, in reading order, and keeps the rest as unplaced", () => {
    const racks = buildRacks(
      [unit],
      [
        row({ bottleId: "c", row: 2, col: 1 }),
        row({ bottleId: "a", row: 1, col: 1 }),
        row({ bottleId: "u", locationId: null, locationLabel: null, row: null, col: null }),
      ],
    );
    expect(racks.units[0]!.bottles.map((b) => b.bottleId)).toEqual(["a", "c"]);
    expect(racks.unplaced.map((b) => b.bottleId)).toEqual(["u"]);
    expect(racks.units[0]).toMatchObject({ capacity: 6, used: 2, free: 4 });
  });

  it("says how big each bottle is, when that is known", () => {
    const racks = buildRacks(
      [unit],
      [row({ bottleId: "a", formatMl: 1500 }), row({ bottleId: "x", locationId: "gone" })],
    );
    expect(racks.units[0]!.bottles[0]).toMatchObject({ formatMl: 1500 });
    expect(racks.unplaced[0]).not.toHaveProperty("formatMl");
  });

  it("a bottle that points at a unit we do not know is treated as unplaced, never dropped", () => {
    const racks = buildRacks([unit], [row({ bottleId: "x", locationId: "gone" })]);
    expect(racks.units[0]!.bottles).toHaveLength(0);
    expect(racks.unplaced.map((b) => b.bottleId)).toEqual(["x"]);
    expect(racks.unplaced[0]).toMatchObject({ row: null, col: null });
  });
});

describe("managing places", () => {
  it("renames a place, and says when it does not exist", async () => {
    const ok = fake([], {
      overrides: { updateStorage: async () => ({ ...FRIDGE, label: "Cellar rack" }) },
    });
    expect(await ok.service.updateStorage("u1", { label: "Cellar rack" })).toMatchObject({
      label: "Cellar rack",
      capacity: 6,
    });
    await expect(fake([]).service.updateStorage("nope", { label: "x" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("a rename made against a version: renamed with the new revision, refused when stale, not found when gone (sprint 3)", async () => {
    const calls: Array<[string, string, string]> = [];
    const ok = fake([], {
      overrides: {
        renameIfCurrent: async (_h: string, id: string, label: string, revision: string) => {
          calls.push([id, label, revision]);
          return { row: { ...FRIDGE, label }, revision: "r2" };
        },
      },
    });
    expect(await ok.service.renameStorageIfCurrent("u1", "Cave", "r1")).toMatchObject({
      label: "Cave",
      revision: "r2",
    });
    expect(calls).toEqual([["u1", "Cave", "r1"]]);
    const stale = fake([], { overrides: { renameIfCurrent: async () => "stale" as const } });
    await expect(stale.service.renameStorageIfCurrent("u1", "Cave", "r0")).rejects.toMatchObject({
      code: "CONFLICT",
      message: STALE_LAYOUT_MESSAGE,
    });
    await expect(fake([]).service.renameStorageIfCurrent("nope", "x", "r1")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("deletes an empty place", async () => {
    let deleted = false;
    const { service } = fake([], {
      overrides: { deleteStorage: async () => (deleted = true) },
    });
    await service.deleteStorage("u1");
    expect(deleted).toBe(true);
  });

  it("will not delete a place that still holds bottles, and never asks the database to", async () => {
    let asked = false;
    const { service } = fake([], {
      overrides: {
        getStorage: async () => ({ ...FRIDGE, used: 2 }),
        deleteStorage: async () => (asked = true),
      },
    });
    await expect(service.deleteStorage("u1")).rejects.toMatchObject({
      code: "CONFLICT",
      message: "There are still bottles in it. Move them out first.",
    });
    expect(asked).toBe(false);
  });

  it("explains that only the owner may delete, and that an unknown place is not found", async () => {
    const notOwner = fake([], { overrides: { deleteStorage: async () => false } });
    await expect(notOwner.service.deleteStorage("u1")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(fake([]).service.deleteStorage("gone")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("how was it? (tastings)", () => {
  const opened = bottle({ id: "o", status: "opened", locationId: null, row: null, col: null });

  it("saves stars, words and a note for an opened bottle, as the signed-in person", async () => {
    const { service, state } = fake([opened]);
    const saved = await service.saveTasting("o", {
      score: 9,
      descriptors: ["fruity", "smooth"],
      note: "With the lamb.",
    });
    expect(saved).toMatchObject({ score: 9, mine: true, bottleId: "o", userName: "Joost" });
    expect(state.tastings).toHaveLength(1);
  });

  it("saving again replaces what was said, it does not add another", async () => {
    const { service, state } = fake([opened]);
    await service.saveTasting("o", { score: 6, descriptors: [], note: null });
    const second = await service.saveTasting("o", {
      score: 8,
      descriptors: ["bold"],
      note: "Day two.",
    });
    expect(state.tastings).toHaveLength(1);
    expect(second).toMatchObject({ score: 8, descriptors: ["bold"], note: "Day two." });
  });

  it("two taps at once: the loser becomes an edit instead of an error", async () => {
    let lookups = 0;
    const { service, state } = fake([opened], {
      overrides: {
        // The first look finds nothing (the other tap has not written yet)…
        async getMyTasting(userId, bottleId) {
          lookups += 1;
          if (lookups === 1) return null;
          return state.tastings.find((t) => t.userId === userId && t.bottleId === bottleId) ?? null;
        },
      },
    });
    // …but by the time this one inserts, the other tap's tasting is there.
    state.tastings.push({
      id: "t0",
      vintageId: "v1",
      bottleId: "o",
      userId: "me",
      userName: "Joost",
      score: 5,
      descriptors: [],
      note: null,
      tastedAt: "2026-10-12T20:59:00Z",
    });
    const saved = await service.saveTasting("o", { score: 9, descriptors: [], note: null });
    expect(saved.score).toBe(9);
    expect(state.tastings).toHaveLength(1);
  });

  it("only a bottle that has been opened can be rated, and only one that exists", async () => {
    const { service } = fake([bottle({ id: "a" })]);
    await expect(
      service.saveTasting("a", { score: 9, descriptors: [], note: null }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      service.saveTasting("zzz", { score: 9, descriptors: [], note: null }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("takes a tasting back, and says whether there was one", async () => {
    const { service, state } = fake([opened]);
    await service.saveTasting("o", { score: 9, descriptors: [], note: null });
    expect(await service.deleteTasting("o")).toEqual({ deleted: true });
    expect(state.tastings).toHaveLength(0);
    expect(await service.deleteTasting("o")).toEqual({ deleted: false });
  });

  it("takes back only the very answer it is given, never one changed since or given again", async () => {
    const { service, state } = fake([opened]);
    const first = await service.saveTasting("o", { score: 9, descriptors: [], note: null });
    const changed = await service.saveTasting("o", { score: 6, descriptors: [], note: null });
    const as = (t: typeof first) => ({ id: t.id, updatedAt: t.updatedAt ?? "" });
    expect(await service.deleteTasting("o", as(first))).toEqual({ deleted: false });
    expect(state.tastings.map((t) => t.score)).toEqual([6]);
    expect(await service.deleteTasting("o", as(changed))).toEqual({ deleted: true });
    expect(state.tastings).toHaveLength(0);
    // given again after it was taken back: a new answer, which an old take-back leaves alone
    await service.saveTasting("o", { score: 7, descriptors: [], note: null });
    expect(await service.deleteTasting("o", as(changed))).toEqual({ deleted: false });
    expect(state.tastings).toHaveLength(1);
  });

  it("shows tastings on the wine's page, and the household average on its card", async () => {
    const { service, state } = fake([opened], {
      overrides: {
        async getVintage() {
          return {
            vintageId: "v1",
            year: 2019,
            wine: WINE,
            image: null,
            bottles: [opened],
          };
        },
      },
    });
    await service.saveTasting("o", { score: 9, descriptors: [], note: "Lovely." });
    state.tastings.push({
      id: "t9",
      vintageId: "v1",
      bottleId: null,
      userId: "other",
      userName: "Merel",
      score: 8,
      descriptors: [],
      note: null,
      tastedAt: "2026-10-11T20:00:00Z",
    });
    const detail = await service.vintage("v1");
    expect(detail.tastings.map((t) => [t.userName, t.mine])).toEqual([
      ["Joost", true],
      ["Merel", false],
    ]);
  });
});

describe("correcting one bottle's year", () => {
  it("moves only that bottle to that year of the same wine", async () => {
    const asked: Array<[string, number | null]> = [];
    const { service, state } = fake([bottle({ id: "a" }), bottle({ id: "b", row: 1, col: 2 })], {
      overrides: {
        async findOrCreateVintage(wineId, year) {
          asked.push([wineId, year]);
          return "v2020";
        },
      },
    });
    const done = await service.bottleAction("a", { action: "setYear", year: 2020 });
    expect(done.vintageId).toBe("v2020");
    expect(asked).toEqual([["w1", 2020]]);
    expect(state.updates).toEqual([{ vintageId: "v2020" }]); // one bottle, nothing else about it
  });

  it("the same year changes nothing; non-vintage is a year too", async () => {
    const asked: Array<number | null> = [];
    const { service, state } = fake([bottle({ id: "a" })], {
      overrides: {
        async findOrCreateVintage(_w, year) {
          asked.push(year);
          return "vNV";
        },
      },
    });
    expect((await service.bottleAction("a", { action: "setYear", year: 2019 })).vintageId).toBe(
      "v1",
    );
    expect(state.updates).toEqual([]);
    await service.bottleAction("a", { action: "setYear", year: null });
    expect(asked).toEqual([null]);
  });

  it("a catalogue wine's year goes through the safe catalogue step, never a direct insert", async () => {
    let direct = 0;
    const { service } = fake([bottle({ id: "a" })], {
      overrides: {
        async getWine() {
          return { ...WINE, catalog: true };
        },
        async catalogVintage(_w, year) {
          return year === 2021 ? "vCat" : null;
        },
        async findOrCreateVintage() {
          direct += 1;
          return "vX";
        },
      },
    });
    expect((await service.bottleAction("a", { action: "setYear", year: 2021 })).vintageId).toBe(
      "vCat",
    );
    expect(direct).toBe(0);
  });

  it("an opened bottle keeps its year (its tasting belongs to it)", async () => {
    const { service } = fake([bottle({ id: "a", status: "opened" })]);
    await expect(
      service.bottleAction("a", { action: "setYear", year: 2020 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
