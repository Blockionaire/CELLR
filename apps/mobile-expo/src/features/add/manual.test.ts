import type { WineSummary } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { fakeCellr } from "../../test/fake-cellr";
import { deferred, settle } from "../../test/fakes";
import type { Details } from "./details";
import { createManualAdd, spotTaken } from "./manual";

const BASE = "http://192.168.1.20:3000";

const WINE: WineSummary = {
  id: "wine-fictif",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
};

const SIX: Details = { year: 2019, quantity: 6, priceCents: 1850, purchasedAt: "2026-12-01" };
const ONE: Details = { year: 2019, quantity: 1, priceCents: null, purchasedAt: null };

function setup() {
  const server = fakeCellr();
  const home = server.household("Household A", [WINE]);
  home.units.push({ id: "rack-1", label: "Small rack", kind: "rack", rows: 2, cols: 3 });
  server.member("user-a", home, "access-1");
  const network = vi.fn<Fetch>((input, init) => server.fetch(input, init));
  const { fetch, faults } = withWriteFaults(network);
  let generation = 0;
  const api = createApiClient({
    baseUrl: BASE,
    session: { accessToken: async () => "access-1", renew: vi.fn(), epoch: () => generation },
    fetch,
  });
  let keys = 0;
  let current = true;
  const changed = vi.fn();
  const add = createManualAdd({
    api,
    newKey: () => `00000000-0000-4000-8000-00000000000${++keys}`,
    current: () => current,
    changed,
  });
  return {
    server,
    home,
    network,
    faults,
    add,
    changed,
    gone: () => (current = false),
    nextGeneration: () => (generation += 1),
  };
}

describe("adding bottles by hand", () => {
  it("adds the number asked, with price and date, to a place: first on the spot asked, then the next free ones", async () => {
    const ctx = setup();
    ctx.add.chooseWine({ kind: "existing", wine: WINE });
    const outcome = await ctx.add.save(SIX, {
      locationId: "rack-1",
      slot: { row: 1, col: 2 },
      label: "Small rack",
    });
    expect(outcome).toBe("saved");
    const sent = ctx.server.requests.find((r) => r.path === "/bottles")!.body;
    expect(sent).toEqual({
      wineId: WINE.id,
      year: 2019,
      quantity: 6,
      locationId: "rack-1",
      slot: { row: 1, col: 2 },
      priceCents: 1850,
      purchasedAt: "2026-12-01",
      idempotencyKey: "00000000-0000-4000-8000-000000000001",
    });
    expect(ctx.home.bottles).toHaveLength(6);
    expect(ctx.home.bottles[0]).toMatchObject({ row: 1, col: 2, priceCents: 1850 });
    expect(ctx.add.get().saved).toMatchObject({ placed: 6, unplaced: 0, placeLabel: "Small rack" });
    expect(ctx.changed).toHaveBeenCalledTimes(1);
  });

  it("not placed yet: no place is sent", async () => {
    const ctx = setup();
    ctx.add.chooseWine({ kind: "existing", wine: WINE });
    await ctx.add.save(ONE, null);
    const sent = ctx.server.requests.find((r) => r.path === "/bottles")!.body as Record<
      string,
      unknown
    >;
    expect(sent.locationId).toBeNull();
    expect(sent).not.toHaveProperty("slot");
    expect(ctx.home.bottles[0]).toMatchObject({ locationId: null });
  });

  it("a new wine is created once, and its id kept for the next attempt", async () => {
    const ctx = setup();
    ctx.add.chooseWine({
      kind: "new",
      wine: { producer: "Maison Neuve", name: "Premier", type: "white" },
    });
    // POST /wines goes through; POST /bottles never leaves the phone.
    ctx.network
      .mockImplementationOnce((input, init) => ctx.server.fetch(input, init))
      .mockRejectedValueOnce(new TypeError("Network request failed"));
    expect(await ctx.add.save(ONE, null)).toBe("failed");
    expect(ctx.add.get().wineId).not.toBeNull();
    expect(await ctx.add.save(ONE, null)).toBe("saved");
    const wines = ctx.server.requests.filter((r) => r.method === "POST" && r.path === "/wines");
    expect(wines).toHaveLength(1);
    expect(ctx.home.wines.map((w) => w.producer)).toContain("Maison Neuve");
  });

  it("a lost answer: tried again with the same key, nothing is added twice", async () => {
    const ctx = setup();
    ctx.add.chooseWine({ kind: "existing", wine: WINE });
    ctx.faults.dropNextWriteResponse();
    expect(await ctx.add.save(SIX, null)).toBe("failed");
    expect(ctx.add.get().uncertain).toBe(true);
    expect(ctx.add.again()).toBe(false); // the key is not given up while the save may have happened

    expect(await ctx.add.save(SIX, null)).toBe("saved");
    const [a, b] = ctx.server.adds();
    expect(a).toBe(b);
    expect(ctx.home.bottles).toHaveLength(6);
    expect(ctx.add.get().saved?.replayed).toBe(true);
  });

  it("after another choice the key stays: the server answers the first add, and adds nothing", async () => {
    const ctx = setup();
    ctx.add.chooseWine({ kind: "existing", wine: WINE });
    ctx.faults.dropNextWriteResponse();
    await ctx.add.save(SIX, null);
    expect(await ctx.add.save({ ...SIX, quantity: 2 }, null)).toBe("saved");
    expect(ctx.home.bottles).toHaveLength(6);
    expect(ctx.add.get().saved).toMatchObject({ replayed: true, replayedDifferent: true });
  });

  it("a spot taken meanwhile is certain: nothing added, never another spot", async () => {
    const ctx = setup();
    ctx.home.bottles.push({
      id: "bottle-x",
      wineId: WINE.id,
      year: 2018,
      imageId: null,
      locationId: "rack-1",
      row: 1,
      col: 1,
    });
    ctx.add.chooseWine({ kind: "existing", wine: WINE });
    const place = { locationId: "rack-1", slot: { row: 1, col: 1 }, label: "Small rack" };
    expect(await ctx.add.save(ONE, place)).toBe("failed");
    expect(spotTaken(ctx.add.get().error)).toBe(true);
    expect(ctx.add.get().uncertain).toBe(false);
    expect(ctx.home.bottles).toHaveLength(1);

    expect(await ctx.add.save(ONE, { ...place, slot: { row: 2, col: 3 } })).toBe("saved");
    expect(ctx.home.bottles[1]).toMatchObject({ row: 2, col: 3 });
  });

  it("a place that is gone, or has fewer shelves now, is as certain; another refusal says nothing of the place", async () => {
    const ctx = setup();
    ctx.add.chooseWine({ kind: "existing", wine: WINE });
    const place = { locationId: "rack-gone", slot: { row: 1, col: 1 }, label: "Old rack" };
    expect(await ctx.add.save(ONE, place)).toBe("failed");
    expect(spotTaken(ctx.add.get().error)).toBe(true);
    expect(ctx.add.get().uncertain).toBe(false);
    const refused = (code: "VALIDATION" | "NOT_FOUND", words: string) =>
      spotTaken(new ApiError(code, words, false));
    expect(refused("VALIDATION", "That spot doesn't exist in this place.")).toBe(true);
    expect(refused("VALIDATION", "Give it a name.")).toBe(false);
    expect(refused("NOT_FOUND", "We couldn't find that wine.")).toBe(false);
    expect(spotTaken(new Error("no answer"))).toBe(false);
    // added before, and gone from the cellar since: another place would be asked for again and again
    const conflict = (words: string) => spotTaken(new ApiError("CONFLICT", words, false));
    expect(conflict("That spot was just taken. Pick another.")).toBe(true);
    expect(
      conflict("These bottles were already added, and they are no longer in the cellar."),
    ).toBe(false);
  });

  it("one attempt at a time", async () => {
    const ctx = setup();
    ctx.add.chooseWine({ kind: "existing", wine: WINE });
    const first = ctx.add.save(ONE, null);
    expect(await ctx.add.save(ONE, null)).toBe("refused");
    await first;
    expect(ctx.server.adds()).toHaveLength(1);
  });

  it("'add another' begins a new add with a new key", async () => {
    const ctx = setup();
    ctx.add.chooseWine({ kind: "existing", wine: WINE });
    await ctx.add.save(ONE, null);
    expect(ctx.add.again()).toBe(true);
    expect(ctx.add.get()).toMatchObject({ wine: null, saved: null });
    ctx.add.chooseWine({ kind: "existing", wine: WINE });
    await ctx.add.save(ONE, null);
    const [a, b] = ctx.server.adds();
    expect(a).not.toBe(b);
    expect(ctx.home.bottles).toHaveLength(2);
  });

  it("an add whose screen, person or household went away sends nothing more, and lands nowhere", async () => {
    const ctx = setup();
    ctx.add.chooseWine({
      kind: "new",
      wine: { producer: "Maison Neuve", name: "Premier", type: "white" },
    });
    const gate = deferred<void>();
    ctx.network.mockImplementationOnce(async (input, init) => {
      const response = await ctx.server.fetch(input, init);
      await gate.promise;
      return response;
    });
    const saving = ctx.add.save(ONE, null);
    await settle();
    ctx.gone();
    gate.resolve();
    expect(await saving).toBe("dropped");
    expect(ctx.server.adds()).toEqual([]);
    expect(ctx.add.get().saved).toBeNull();
  });

  it("a save that went through while the screen went away still refreshes the cellar, in the same session only", async () => {
    const ctx = setup();
    ctx.add.chooseWine({ kind: "existing", wine: WINE });
    const gate = deferred<void>();
    ctx.network.mockImplementationOnce(async (input, init) => {
      const response = await ctx.server.fetch(input, init);
      await gate.promise;
      return response;
    });
    const saving = ctx.add.save(ONE, null);
    await settle();
    ctx.gone();
    gate.resolve();
    expect(await saving).toBe("dropped");
    expect(ctx.home.bottles).toHaveLength(1);
    expect(ctx.changed).toHaveBeenCalledTimes(1);
  });
});
