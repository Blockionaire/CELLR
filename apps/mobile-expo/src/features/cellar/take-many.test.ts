import type { WineSummary } from "@cellr/domain";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { fakeCellr, type FakeBottle } from "../../test/fake-cellr";
import { createCellarWrites } from "./actions";
import type { OutReason } from "./take-out";
import {
  afterRun,
  chosenOf,
  heldTaking,
  leaveInCellar,
  leftToTake,
  NONE_TAKEN,
  notAskedYet,
  startChoosing,
  takeEach,
  toggleTick,
  waitingFor,
  type TakenMany,
} from "./take-many";

/** Several bottles taken out together, with the app's own client and writes against the stand-in server. */
const WINE: WineSummary = {
  id: "wine-a",
  producer: "Domaine Fictif",
  name: "Cuvée Alpha",
  type: "red",
  countryCode: "FR",
  region: null,
};

function cellar() {
  const server = fakeCellr();
  const house = server.household("Household A", [WINE]);
  house.units.push({ id: "rack", label: "Rack", kind: "rack", rows: 1, cols: 3 });
  for (const col of [1, 2, 3])
    house.bottles.push({
      id: `b${col}`,
      wineId: WINE.id,
      year: 2019,
      imageId: null,
      locationId: "rack",
      row: 1,
      col,
    });
  server.member("user-a", house, "access-1");
  const phone = { reachable: true };
  const { fetch, faults } = withWriteFaults(server.fetch);
  const sending: Fetch = (input, init) =>
    phone.reachable ? fetch(input, init) : Promise.reject(new TypeError("Network request failed"));
  const api = createApiClient({
    baseUrl: "https://api.example.test",
    fetch: sending,
    session: { accessToken: async () => "access-1", renew: vi.fn(), epoch: () => 0 },
    mayWrite: () => true,
  });
  const queryClient = new QueryClient();
  const refreshed = vi.spyOn(queryClient, "invalidateQueries");
  const writes = createCellarWrites({ api, queryClient, userId: "user-a" });
  const these: FakeBottle[] = house.bottles.slice();
  return {
    house,
    phone,
    faults,
    refreshed,
    these,
    status: () => house.bottles.map((b) => b.status ?? "in_cellar"),
    sent: () => server.requests.filter((r) => r.method === "PATCH").map((r) => r.path),
    go: (
      run: TakenMany = NONE_TAKEN,
      reason: OutReason = "gifted",
      which: readonly FakeBottle[] = these,
    ) => takeEach(which, run, (b, uncertain) => writes.takeOut(b, reason, uncertain, true)),
    leave: (run: TakenMany, which: readonly FakeBottle[] = these, reason: OutReason = "gifted") =>
      leaveInCellar(which, run, (b) => writes.lookForOut(b, reason)),
  };
}

describe("taking several out", () => {
  it("sends one for each, keeps where each was, and leaves the refresh to the page", async () => {
    const s = cellar();
    const run = await s.go();
    expect(run.out).toEqual(
      [1, 2, 3].map((col) => ({
        bottleId: `b${col}`,
        previous: { locationId: "rack", row: 1, col },
      })),
    );
    expect(run.stopped).toBeNull();
    expect(leftToTake(s.these, run)).toBe(0);
    expect(s.status()).toEqual(["gifted", "gifted", "gifted"]);
    expect(s.refreshed).not.toHaveBeenCalled();
  });

  it("passes over one that had left already, and says so", async () => {
    const s = cellar();
    s.house.bottles[1]!.status = "opened";
    const run = await s.go();
    expect(run.out.map((b) => b.bottleId)).toEqual(["b1", "b3"]);
    expect(run.elsewhere.map((b) => b.bottleId)).toEqual(["b2"]);
    expect(run.stopped).toBeNull();
    expect(s.status()).toEqual(["gifted", "opened", "gifted"]);
  });

  it("stops at an answer that was lost, and trying again finds it out without taking it out twice", async () => {
    const s = cellar();
    s.faults.dropNextWriteResponse();
    const first = await s.go();
    expect(first).toMatchObject({ out: [], stopped: { bottleId: "b1", uncertain: true } });
    expect(leftToTake(s.these, first)).toBe(3);
    const second = await s.go(first);
    expect(second.out.map((b) => b.bottleId)).toEqual(["b1", "b2", "b3"]);
    expect(second.stopped).toBeNull();
    expect(s.sent()).toEqual(["/bottles/b1", "/bottles/b2", "/bottles/b3"]);
  });

  it("goes on after a break with only the ones that are left", async () => {
    const s = cellar();
    const run = await takeEach(s.these.slice(0, 1), NONE_TAKEN, async (b) => ({
      status: "out",
      reason: "removed",
      previous: { locationId: b.locationId, row: b.row, col: b.col },
      repeated: false,
    }));
    s.phone.reachable = false;
    const broken = await s.go(run);
    expect(broken.out).toHaveLength(1);
    expect(broken.stopped).toMatchObject({ bottleId: "b2", uncertain: true });
    s.phone.reachable = true;
    const rest = await s.go(broken);
    expect(rest.out.map((b) => b.bottleId)).toEqual(["b1", "b2", "b3"]);
    expect(s.sent()).toEqual(["/bottles/b2", "/bottles/b3"]); // b1 is never sent again
  });

  it("keeps only the uncertain try when its sheet is closed, and settles it without taking it out twice", async () => {
    const s = cellar();
    s.faults.dropNextWriteResponse();
    const first = await s.go(); // b1 is out, but that was not heard
    const held = heldTaking(s.these, first)!;
    expect(held.these.map((b) => b.id)).toEqual(["b1"]);
    expect(held.run).toMatchObject({ out: [], elsewhere: [], stopped: { uncertain: true } });
    const settled = await s.go(held.run, "gifted", held.these);
    expect(settled).toMatchObject({ out: [{ bottleId: "b1" }], stopped: null });
    expect(s.sent()).toEqual(["/bottles/b1"]); // looked up in History, not sent again
    expect(s.status()).toEqual(["gifted", "in_cellar", "in_cellar"]); // the others were never asked for again
    expect(heldTaking(held.these, settled)).toBeNull();
  });

  it("lets the chosen ones wait while an earlier one is settled first", () => {
    const [b1, b2, b3] = [{ id: "b1" }, { id: "b2" }, { id: "b3" }];
    expect(notAskedYet([b2, b3], [b1])).toEqual([b2, b3]); // b1 was asked for before, these two were not
    expect(notAskedYet([b1, b2], [b1])).toEqual([b2]);
    expect(notAskedYet([b1], [b1, b2])).toEqual([]);
    expect(notAskedYet([], [b1])).toEqual([]);
  });

  it("keeps nothing after a run that is certain: all out, or stopped before anything was sent", () => {
    const these = [{ id: "b1" }, { id: "b2" }];
    expect(heldTaking(these, NONE_TAKEN)).toBeNull();
    const stopped = { bottleId: "b2", error: new Error("limit"), uncertain: false };
    expect(heldTaking(these, { ...NONE_TAKEN, stopped })).toBeNull();
  });
});

describe("leaving it in the cellar after an answer that was lost", () => {
  it("drops the try when the bottle is still there, and goes on with the others only", async () => {
    const s = cellar();
    s.phone.reachable = false;
    const lost = await s.go();
    expect(lost.stopped).toMatchObject({ bottleId: "b1", uncertain: true });
    s.phone.reachable = true;
    const { status, these, run } = await s.leave(lost);
    expect(status).toBe("stays");
    expect(these.map((b) => b.id)).toEqual(["b2", "b3"]);
    expect(run).toEqual(NONE_TAKEN);
    expect(s.sent()).toEqual([]); // it only looked
    expect(heldTaking(these, run)).toBeNull(); // nothing is held any more
    await s.go(run, "gifted", these);
    expect(s.status()).toEqual(["in_cellar", "gifted", "gifted"]);
  });

  it("counts the bottle, with its Undo, when it had left after all", async () => {
    const s = cellar();
    s.faults.dropNextWriteResponse();
    const { status, these, run } = await s.leave(await s.go());
    expect(status).toBe("left");
    expect(run.out).toEqual([{ bottleId: "b1", previous: { locationId: "rack", row: 1, col: 1 } }]);
    expect(run.stopped).toBeNull();
    expect(leftToTake(these, run)).toBe(2);
    expect(s.sent()).toEqual(["/bottles/b1"]);
  });

  it("says so when someone opened it meanwhile", async () => {
    const s = cellar();
    s.phone.reachable = false;
    const lost = await s.go();
    s.phone.reachable = true;
    s.house.bottles[0]!.status = "opened";
    const { status, run } = await s.leave(lost);
    expect(status).toBe("left");
    expect(run).toEqual({
      out: [],
      elsewhere: [{ bottleId: "b1", was: "opened" }],
      stopped: null,
    });
  });

  it("drops nothing while that cannot be looked up", async () => {
    const s = cellar();
    s.phone.reachable = false;
    const lost = await s.go();
    const { status, these, run } = await s.leave(lost);
    expect(status).toBe("unknown");
    expect(these).toHaveLength(3);
    expect(run.stopped).toMatchObject({ bottleId: "b1", uncertain: true });
  });
});

describe("bottles ticked while an earlier one waits to be settled", () => {
  /** b1's answer was lost and its sheet closed; then b2 and b3 are ticked. */
  async function waiting(lose: (s: ReturnType<typeof cellar>) => void) {
    const s = cellar();
    lose(s);
    const only = s.these.slice(0, 1);
    const held = heldTaking(only, await s.go(NONE_TAKEN, "gifted", only))!;
    s.phone.reachable = true;
    const choosing = toggleTick(toggleTick(startChoosing(), "b2"), "b3");
    return { s, held, choosing };
  }
  /** The page's bottles: the ones still in the cellar. */
  const here = (s: ReturnType<typeof cellar>) =>
    s.house.bottles.filter((b) => (b.status ?? "in_cellar") === "in_cellar");
  const ids = (list: readonly { id: string }[]) => list.map((b) => b.id);

  it("stay ticked when it is settled by trying again, and then go themselves", async () => {
    const { s, held, choosing } = await waiting((c) => c.faults.dropNextWriteResponse());
    expect(waitingFor(chosenOf(choosing, s.these), held.these, held.run)).toBe(2);
    const settled = await s.go(held.run, "gifted", held.these);
    // nothing waits for it any more, so the sheet no longer says "first the bottle whose answer was lost"
    expect(waitingFor(chosenOf(choosing, s.these), held.these, settled)).toBe(0);

    const after = afterRun(choosing, here(s), held.these);
    expect(after.on).toBe(true);
    const next = chosenOf(after, here(s));
    expect(ids(next)).toEqual(["b2", "b3"]);
    await s.go(NONE_TAKEN, "gifted", next);
    expect(s.sent()).toEqual(["/bottles/b1", "/bottles/b2", "/bottles/b3"]);
    expect(afterRun(after, here(s), next)).toEqual({ on: false, ticked: new Set() });
  });

  it("stay ticked when it is left in the cellar, which is not ticked itself", async () => {
    const { s, held, choosing } = await waiting((c) => (c.phone.reachable = false));
    const all = toggleTick(choosing, "b1");
    const found = await s.leave(held.run, held.these);
    expect(found).toMatchObject({ status: "stays", these: [] });
    const after = afterRun(all, here(s), held.these);
    expect(after.on).toBe(true);
    expect(ids(chosenOf(after, here(s)))).toEqual(["b2", "b3"]);
  });

  it("the choosing ends with the run when nothing else is ticked, and one that left is not ticked", async () => {
    const { s, held } = await waiting((c) => c.faults.dropNextWriteResponse());
    const only = toggleTick(startChoosing(), "b1");
    expect(afterRun(only, s.these, held.these).on).toBe(false);
    s.house.bottles[1]!.status = "opened";
    expect(chosenOf(toggleTick(startChoosing(), "b2"), here(s))).toEqual([]);
  });
});
