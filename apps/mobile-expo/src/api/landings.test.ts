import type { RackView } from "@cellr/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { moveEach, planBack, sendStep } from "../features/places/move-many";
import { addBottles, moveBottle } from "./bottles";
import { restoreBottle } from "./cellar";
import { ApiError, type ApiClient } from "./client";
import { createLandings, LANDING_FOR_MS, landings, landingSpot } from "./landings";
import { moveBottleTo, NO_PLACE, placeUnplaced, swapBottles } from "./places";

const at = (locationId: string | null, row: number | null, col: number | null) => ({
  bottle: { id: "b1", locationId, row, col },
  previous: { locationId: null, row: null, col: null },
});

function answering(answer: unknown) {
  const calls = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() };
  for (const call of Object.values(calls)) call.mockResolvedValue(answer);
  return calls as unknown as ApiClient;
}

describe("the bottles this phone just put in a spot", () => {
  it("are taken once: the first view that shows them slides them in, no other", () => {
    const record = createLandings(() => 0);
    record.note(["a", "b"], "p:1:1");
    expect([...record.take(["a", "x"])]).toEqual(["a"]);
    expect(record.take(["a"]).size).toBe(0);
    expect(record.cameTo("p:1:1")).toBe(false); // the first bottle's spot went with it
    expect([...record.take(["b"])]).toEqual(["b"]);
  });

  it("only for a while: a place opened much later shows them as they are", () => {
    let now = 0;
    const record = createLandings(() => now);
    record.note(["a"], "p:2:3");
    expect(record.cameTo("p:2:3")).toBe(true);
    now = LANDING_FOR_MS + 1;
    expect(record.cameTo("p:2:3")).toBe(false);
    expect(record.take(["a"]).size).toBe(0);
  });

  it("are forgotten at a wipe", () => {
    const record = createLandings();
    record.note(["a"]);
    record.clear();
    expect(record.size).toBe(0);
  });
});

describe("the writes note them", () => {
  beforeEach(() => landings.clear());

  it("a move or a placement to a spot, with that spot; never one off its spot", async () => {
    await moveBottleTo(answering(at("p", 2, 3)), "b1", { locationId: "p", row: 2, col: 3 });
    expect(landings.cameTo(landingSpot("p", 2, 3))).toBe(true);
    expect([...landings.take(["b1"])]).toEqual(["b1"]);

    await placeUnplaced(answering(at("p", 1, 1)), "b1", { locationId: "p", row: 1, col: 1 });
    await moveBottle(answering(at("p", 1, 2)), "b1", { locationId: "p", row: 1, col: 2 });
    expect(landings.cameTo(landingSpot("p", 1, 2))).toBe(true);
    landings.clear();

    await moveBottleTo(answering(at(null, null, null)), "b1", NO_PLACE);
    expect(landings.size).toBe(0);
  });

  it("a bottle put back in its spot (Undo)", async () => {
    await restoreBottle(answering(at("p", 4, 4)), "b1", { locationId: "p", row: 4, col: 4 });
    expect(landings.cameTo(landingSpot("p", 4, 4))).toBe(true);
  });

  it("an add with a place: every bottle placed, the first on its spot; nothing for an add without one", async () => {
    const answer = {
      bottleIds: ["n1", "n2"],
      placed: 2,
      unplaced: 0,
      firstSlot: { row: 1, col: 5 },
    };
    const input = {
      wineId: "w",
      year: 2019,
      quantity: 2,
      locationId: "p",
      slot: { row: 1, col: 5 },
      priceCents: null,
      purchasedAt: null,
      idempotencyKey: "k",
    };
    await addBottles(answering(answer), input);
    expect(landings.cameTo(landingSpot("p", 1, 5))).toBe(true);
    expect([...landings.take(["n1", "n2"])].sort()).toEqual(["n1", "n2"]);

    await addBottles(answering({ ...answer, placed: 0 }), { ...input, locationId: null });
    // an answer about an earlier, different add moves nothing now
    await addBottles(answering({ ...answer, replayed: true, replayedDifferent: true }), input);
    expect(landings.size).toBe(0);
  });

  it("not a swap: a drag shows its own landing", async () => {
    const spot = { locationId: "p", row: 1, col: 1 };
    await swapBottles(
      answering(at("p", 1, 1)),
      { bottleId: "b1", spot },
      { bottleId: "b2", spot: { ...spot, col: 2 } },
    );
    expect(landings.size).toBe(0);
  });

  it("an answer without the bottle (an older server) notes nothing and is handed on as it came", async () => {
    await expect(
      moveBottleTo(answering({}), "b1", { locationId: "p", row: 1, col: 1 }),
    ).resolves.toEqual({});
    expect(landings.size).toBe(0);
  });
});

describe("several bottles moved together, and their Undo (features/places/move-many.ts)", () => {
  beforeEach(() => landings.clear());

  const spot = (col: number) => ({ locationId: "p", row: 1, col });
  /** Answers each move with the bottle where it was sent; the bottles in `lost` get no answer (and were moved). */
  function server(lost: ReadonlySet<string>) {
    const patch = vi.fn(async (path: string, body: { to: ReturnType<typeof spot> }) => {
      const id = decodeURIComponent(path.split("/").at(-1) ?? "");
      if (lost.has(id)) throw new ApiError("NETWORK", "", true);
      return { bottle: { id, ...body.to }, previous: { locationId: null, row: null, col: null } };
    });
    return { patch } as unknown as ApiClient;
  }
  const view = (bottles: { bottleId: string; col: number }[]) =>
    ({
      units: [
        {
          id: "p",
          label: "Rack",
          rows: 1,
          cols: 9,
          bottles: bottles.map((b) => ({ bottleId: b.bottleId, row: 1, col: b.col })),
        },
      ],
      unplaced: [],
    }) as unknown as RackView;

  it("each one moved slides in once; one whose answer was lost does not, though it lies there", async () => {
    const steps = ["a", "b", "c"].map((bottleId, i) => ({
      bottleId,
      from: spot(i + 5),
      to: spot(i + 1),
    }));
    const api = server(new Set(["b"]));
    const run = await moveEach(steps, {
      send: (step) => sendStep(api, step),
      reread: async () =>
        view([
          { bottleId: "a", col: 1 },
          { bottleId: "b", col: 2 },
          { bottleId: "c", col: 3 },
        ]),
    });
    expect(run.moved.map((s) => s.bottleId)).toEqual(["a", "b", "c"]);
    expect([...landings.take(["a", "b", "c"])].sort()).toEqual(["a", "c"]);
    expect(landings.take(["a", "c"]).size).toBe(0);
  });

  it("their Undo puts them back, and each slides into its old spot once", async () => {
    const moved = ["a", "c"].map((bottleId, i) => ({
      bottleId,
      from: spot(i + 5),
      to: spot(i + 1),
    }));
    const back = planBack(
      view([
        { bottleId: "a", col: 1 },
        { bottleId: "c", col: 2 },
      ]),
      moved,
    );
    await moveEach(back.steps, {
      send: (step) => sendStep(server(new Set()), step),
      reread: async () => undefined,
    });
    expect(landings.cameTo(landingSpot("p", 1, 5))).toBe(true);
    expect([...landings.take(["a", "c"])].sort()).toEqual(["a", "c"]);
  });
});
