import type { WineSummary } from "@cellr/domain";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { fetchHistory, fetchVintage } from "../../api/cellar";
import { createApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import type { WriteState } from "../../api/write-runner";
import { createSessionManager } from "../../auth/session";
import { createTokenStore } from "../../auth/token-store";
import { ENVIRONMENTS } from "../../config/env";
import { fakeCellr, type FakeBottle } from "../../test/fake-cellr";
import { fakeStorage, tokens } from "../../test/fakes";
import { createCellarWrites } from "./actions";
import { bottleToTakeOut, failureShown, heldTakeOut, type OutReason, type Taken } from "./take-out";
import { createWriteRunner } from "./write";

/**
 * TAKING A BOTTLE OUT, over the real API client against the in-memory stand-in for CELLR's API: what is sent, and
 * above all what is not sent after an answer that was lost.
 */

const WINE: WineSummary = {
  id: "wine-a",
  producer: "Domaine Fictif",
  name: "Cuvée Alpha",
  type: "red",
  countryCode: "FR",
  region: null,
};
const VINTAGE = "vintage-wine-a:2019";

async function stack() {
  const server = fakeCellr();
  const h = server.household("Household A", [WINE]);
  h.units.push({ id: "rack-a", label: "Rack A", kind: "rack", rows: 1, cols: 2 });
  for (const col of [1, 2])
    h.bottles.push({
      id: `bottle-${col}`,
      wineId: WINE.id,
      year: 2019,
      imageId: null,
      locationId: "rack-a",
      row: 1,
      col,
    });
  server.member("user-a", h, "access-1");
  const session = createSessionManager({
    store: createTokenStore({
      storage: fakeStorage(),
      environment: "local",
      environments: ENVIRONMENTS,
      binding: "local|a|b",
    }),
    refresh: async () => tokens(2),
    now: () => 5_000,
  });
  await session.restore();
  await session.adopt(tokens(1));
  const network = vi.fn<Fetch>((input, init) => server.fetch(input, init));
  const { fetch, faults } = withWriteFaults(network);
  const api = createApiClient({ baseUrl: "http://192.168.1.20:3000", session, fetch });
  const writes = createCellarWrites({ api, queryClient: new QueryClient(), userId: "user-a" });
  const runner = createWriteRunner<Taken>();
  const bottle = h.bottles[0] as FakeBottle;
  /** One tap on the button, as the sheet sends it. */
  const tap = (reason: OutReason) => {
    const state = runner.state();
    const uncertain = state.status === "failed" && state.uncertain;
    return runner.run(() => writes.takeOut(bottle, reason, uncertain));
  };
  const sent = () => server.requests.filter((r) => r.method === "PATCH");
  return { server, h, api, writes, faults, network, bottle, tap, sent, state: runner.state };
}

describe("taking a bottle out", () => {
  it.each(["removed", "gifted"] as const)(
    "sends the reason once; it stands in History as %s and never as drunk",
    async (reason) => {
      const s = await stack();
      expect(await s.tap(reason)).toMatchObject({
        status: "done",
        result: {
          status: "out",
          reason,
          repeated: false,
          previous: { locationId: "rack-a", row: 1, col: 1 },
        },
      });
      expect(s.sent().map((r) => r.body)).toEqual([{ action: "remove", reason }]);
      expect((await fetchHistory(s.api)).items).toMatchObject([
        { bottleId: "bottle-1", status: reason },
      ]);
      const wine = await fetchVintage(s.api, VINTAGE);
      expect(wine.bottles.map((b) => b.id)).toEqual(["bottle-2"]);
      expect(wine.opened).toEqual([]); // nothing to ask "how was it" about
    },
  );

  it("Undo puts it back in its spot", async () => {
    const s = await stack();
    const outcome = await s.tap("gifted");
    if (outcome.status !== "done" || outcome.result.status !== "out") throw new Error("not out");
    await s.writes.restore("bottle-1", outcome.result.previous);
    expect(s.h.bottles[0]).toMatchObject({ status: "in_cellar", locationId: "rack-a", col: 1 });
    expect((await fetchHistory(s.api)).items).toEqual([]);
  });

  it("a lost answer: the next tap looks first, finds it out, and sends nothing again", async () => {
    const s = await stack();
    s.faults.dropNextWriteResponse();
    expect(await s.tap("removed")).toMatchObject({ status: "failed", uncertain: true });
    expect(await s.tap("removed")).toMatchObject({
      status: "done",
      result: { status: "out", repeated: true, previous: { locationId: "rack-a", row: 1, col: 1 } },
    });
    expect(s.sent()).toHaveLength(1);
  });

  it("a request that never arrived: the next tap looks, then sends it", async () => {
    const s = await stack();
    s.network.mockRejectedValueOnce(new TypeError("Network request failed"));
    expect(await s.tap("removed")).toMatchObject({ status: "failed", uncertain: true });
    expect(s.sent()).toHaveLength(0);
    expect(await s.tap("removed")).toMatchObject({
      status: "done",
      result: { status: "out", repeated: false },
    });
    expect(s.sent()).toHaveLength(1);
  });

  it("sends nothing when it cannot look, and stays uncertain", async () => {
    const s = await stack();
    s.faults.dropNextWriteResponse();
    await s.tap("removed");
    s.network.mockRejectedValueOnce(new TypeError("Network request failed"));
    expect(await s.tap("removed")).toMatchObject({ status: "failed", uncertain: true });
    expect(s.sent()).toHaveLength(1);
    expect(await s.tap("removed")).toMatchObject({ status: "done", result: { repeated: true } });
    expect(s.sent()).toHaveLength(1);
  });

  it("opened by someone else after a request that never arrived: says so, and leaves it opened", async () => {
    const s = await stack();
    s.network.mockRejectedValueOnce(new TypeError("Network request failed"));
    await s.tap("gifted");
    Object.assign(s.bottle, { status: "opened", openedAt: "2026-12-22T19:00:00Z" });
    expect(await s.tap("gifted")).toMatchObject({
      status: "done",
      result: { status: "elsewhere", was: "opened" },
    });
    expect(s.sent()).toHaveLength(0);
    expect(s.bottle.status).toBe("opened");
  });

  it("the first request arrives between the look and the second one: looked at once more, and done", async () => {
    const s = await stack();
    s.network.mockRejectedValueOnce(new TypeError("Network request failed"));
    await s.tap("removed");
    s.network.mockImplementationOnce(async (input, init) => {
      const nothingYet = await s.server.fetch(input, init);
      s.bottle.status = "removed";
      return nothingYet;
    });
    expect(await s.tap("removed")).toMatchObject({
      status: "done",
      result: { status: "out", repeated: true },
    });
  });

  it("a bottle that is gone at the first try is a plain refusal", async () => {
    const s = await stack();
    s.bottle.status = "opened";
    expect(await s.tap("removed")).toMatchObject({ status: "failed", uncertain: false });
    expect(s.sent()).toHaveLength(1);
  });
});

const IDLE: WriteState<never> = { status: "idle" };
const PENDING: WriteState<never> = { status: "pending", attempts: 1, uncertain: false };
const failed = (uncertain: boolean): WriteState<never> => ({
  status: "failed",
  attempts: 1,
  uncertain,
  error: null,
});
const DONE: WriteState<true> = { status: "done", attempts: 1, repeated: false, result: true };
const [first, second] = [{ id: "first" }, { id: "second" }];

describe("the sheet opened again", () => {
  const held = (over: Partial<Parameters<typeof heldTakeOut>[0]>) =>
    heldTakeOut({
      done: null,
      undo: IDLE,
      write: IDLE,
      bottles: [first, second],
      ...over,
    });

  it("goes on with a try that is on its way or may have gone through", () => {
    expect(held({ write: PENDING })).toBe("try");
    expect(held({ write: failed(true) })).toBe("try");
    expect(held({ write: failed(false) })).toBeNull();
    expect(held({})).toBeNull();
  });

  it("holds a try whose bottle left the fetched list: the next tap finds it out, and no second bottle goes", async () => {
    const s = await stack();
    s.faults.dropNextWriteResponse();
    expect(await s.tap("removed")).toMatchObject({ status: "failed", uncertain: true });

    // Closed, fetched again, opened again: the bottle is out, the other one is still there.
    const { bottles } = await fetchVintage(s.api, VINTAGE);
    expect(bottles.map((b) => b.id)).toEqual(["bottle-2"]);
    expect(held({ write: s.state(), bottles })).toBe("try");
    expect(bottleToTakeOut<{ id: string }>(bottles, null, s.bottle, s.state())).toBe(s.bottle);

    const outcome = await s.tap("removed");
    expect(outcome).toMatchObject({ result: { status: "out", repeated: true } });
    expect(s.sent()).toHaveLength(1);
    if (outcome.status !== "done" || outcome.result.status !== "out") throw new Error("not out");
    await s.writes.restore("bottle-1", outcome.result.previous);
    expect((await fetchVintage(s.api, VINTAGE)).bottles).toHaveLength(2);
  });

  it("holds a try for the last bottle too, with nothing left in the list", () => {
    expect(held({ write: failed(true), bottles: [] })).toBe("try");
    expect(bottleToTakeOut([], null, first, failed(true))).toBe(first);
    expect(held({ done: { bottleId: "first" }, write: DONE, bottles: [] })).toBe("result");
    expect(held({ bottles: [] })).toBeNull();
  });

  it("shows a result that came while it was closed, until its Undo has settled", () => {
    const out = { done: { bottleId: "first" }, write: DONE, bottles: [second] };
    expect(held(out)).toBe("result");
    expect(held({ ...out, undo: PENDING })).toBe("result");
    expect(held({ ...out, undo: failed(true) })).toBe("result");
    expect(held({ ...out, undo: DONE })).toBeNull();
    expect(held({ ...out, undo: failed(true), bottles: [first, second] })).toBeNull();
  });
});

describe("which bottle is taken out", () => {
  it("is the chosen one, else the first; an open try holds its own", () => {
    expect(bottleToTakeOut([first, second], null, null, IDLE)).toBe(first);
    expect(bottleToTakeOut([first, second], "second", null, IDLE)).toBe(second);
    expect(bottleToTakeOut([second], "second", first, failed(true))).toBe(first);
  });

  it("is never the next one in the list by itself after a refusal", () => {
    expect(bottleToTakeOut([first, second], null, first, failed(false))).toBe(first);
    expect(bottleToTakeOut([second], null, first, failed(false))).toBeNull();
    expect(bottleToTakeOut([second], "second", first, failed(false))).toBe(second);
  });
});

describe("the message of a failed try", () => {
  it("goes when another bottle is chosen after a definite refusal, and stays otherwise", () => {
    expect(failureShown(failed(false), "first", null, "first")).toBe(true);
    expect(failureShown(failed(false), "first", "second", "second")).toBe(false);
    expect(failureShown(failed(false), "first", "first", "first")).toBe(true);
    expect(failureShown(failed(false), "first", null, null)).toBe(true); // the tried one is gone, none chosen yet
    expect(failureShown(failed(false), "first", "gone", "first")).toBe(true);
    expect(failureShown(IDLE, null, null, "first")).toBe(false);
  });

  it("stays after a try that may have gone through, whatever was chosen", () => {
    expect(failureShown(failed(true), "first", "second", "first")).toBe(true);
  });
});
