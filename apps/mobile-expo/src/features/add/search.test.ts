import type { CatalogSearchHit, CatalogSearchResponse, WineSummary } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { deferred, settle } from "../../test/fakes";
import { createWineSearch, fieldsOfRecord, filterWines, hitOf, type SearchOptions } from "./search";

const WINE: WineSummary = {
  id: "wine-1",
  producer: "Château Fictif",
  name: "Grand Vin",
  type: "red",
  countryCode: "FR",
  region: "Bordeaux",
};

const hit = (overrides: Partial<CatalogSearchHit> = {}): CatalogSearchHit =>
  ({
    kind: "wine",
    wineId: WINE.id,
    recordId: null,
    producer: WINE.producer,
    name: WINE.name,
    matchedAlias: null,
    type: WINE.type,
    countryCode: WINE.countryCode,
    region: WINE.region,
    source: "household",
    verified: false,
    match: "prefix",
    bottles: 2,
    ...overrides,
  }) as CatalogSearchHit;

const answer = (results: CatalogSearchHit[], available = true): CatalogSearchResponse => ({
  query: "x",
  results,
  available,
});

/** A clock and timers the test moves by hand. */
function clock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimer: (fn: () => void, ms: number) => {
      const id = next++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer: (id: unknown) => void timers.delete(id as number),
    async advance(ms: number) {
      now += ms;
      for (const [id, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
        if (t.at <= now && timers.has(id)) {
          timers.delete(id);
          t.fn();
        }
      }
      await settle();
    },
  };
}

function setup(overrides: Partial<SearchOptions> = {}) {
  const time = clock();
  const search = vi.fn<SearchOptions["search"]>(async () => answer([hit()]));
  const wines = vi.fn<SearchOptions["wines"]>(async () => [WINE]);
  const controller = createWineSearch({
    search,
    wines,
    now: time.now,
    setTimer: time.setTimer,
    clearTimer: time.clearTimer,
    ...overrides,
  });
  return { controller, search, wines, time };
}

describe("finding the wine as the person types", () => {
  it("asks only after a pause, and nothing for fewer than two letters", async () => {
    const { controller, search, time } = setup();
    controller.setInput("c");
    await time.advance(1000);
    expect(search).not.toHaveBeenCalled();
    expect(controller.getState().status).toBe("idle");

    controller.setInput("ch");
    controller.setInput("cha");
    controller.setInput("chat");
    expect(controller.getState()).toMatchObject({ status: "loading", input: "chat" });
    await time.advance(349);
    expect(search).not.toHaveBeenCalled();
    await time.advance(1);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]![0]).toBe("chat");
    expect(controller.getState()).toMatchObject({ status: "ready", query: "chat" });
    expect(controller.getState().results[0]).toMatchObject({ kind: "wine", wine: WINE });
  });

  it("cancels a request on its way when the person types on, and drops its late answer", async () => {
    const slow = deferred<CatalogSearchResponse>();
    const { controller, search, time } = setup();
    search.mockImplementationOnce(() => slow.promise);
    controller.setInput("chat");
    await time.advance(350);
    const signal = search.mock.calls[0]![1];
    controller.setInput("chateau");
    expect(signal.aborted).toBe(true);
    await time.advance(350);
    expect(controller.getState()).toMatchObject({ status: "ready", query: "chateau" });
    slow.resolve(answer([hit({ name: "Stale" })]));
    await settle();
    expect(controller.getState().query).toBe("chateau");
    expect(controller.getState().results[0]).toMatchObject({ wine: { name: "Grand Vin" } });
  });

  it("reuses an answer of the last minute, but never one with an external record", async () => {
    const { controller, search, time } = setup();
    controller.setInput("chat");
    await time.advance(350);
    controller.setInput("chateau");
    await time.advance(350);
    controller.setInput("chat");
    expect(controller.getState().status).toBe("ready");
    expect(search).toHaveBeenCalledTimes(2);

    await time.advance(61_000);
    controller.setInput("chateau");
    await time.advance(350);
    expect(search).toHaveBeenCalledTimes(3); // older than a minute: asked again

    search.mockResolvedValue(answer([hit({ kind: "record", wineId: null, recordId: "r1" })]));
    controller.setInput("record");
    await time.advance(350);
    controller.setInput("other");
    await time.advance(350);
    controller.setInput("record");
    await time.advance(350);
    expect(search.mock.calls.filter((c) => c[0] === "record")).toHaveLength(2);
  });

  it("too many searches: waits as long as the server says, then asks once by itself", async () => {
    const { controller, search, time } = setup();
    search.mockRejectedValueOnce(new ApiError("RATE_LIMITED", "", true, 10));
    controller.setInput("chat");
    await time.advance(350);
    expect(controller.getState()).toMatchObject({ status: "limited", input: "chat" });

    controller.setInput("chateau"); // typing on during the cool-down asks nothing
    await time.advance(5000);
    expect(search).toHaveBeenCalledTimes(1);
    expect(controller.getState()).toMatchObject({ status: "limited", input: "chateau" });
    controller.retry(); // not before the end of the cool-down either
    expect(search).toHaveBeenCalledTimes(1);

    await time.advance(5000);
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1]![0]).toBe("chateau");
    expect(controller.getState().status).toBe("ready");
  });

  it("too many searches without a time: 30 seconds", async () => {
    const { controller, search, time } = setup();
    search.mockRejectedValueOnce(new ApiError("RATE_LIMITED", "", true));
    controller.setInput("chat");
    await time.advance(350);
    await time.advance(29_000);
    expect(search).toHaveBeenCalledTimes(1);
    await time.advance(1000);
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("offline or another failure: said, what was typed stays, and 'try again' asks now", async () => {
    const { controller, search, time } = setup();
    search.mockRejectedValueOnce(new ApiError("NETWORK", "", true));
    controller.setInput("chat");
    await time.advance(350);
    expect(controller.getState()).toMatchObject({ status: "offline", input: "chat", results: [] });
    search.mockRejectedValueOnce(new ApiError("INTERNAL", "", true));
    controller.retry();
    await settle();
    expect(controller.getState().status).toBe("error");
    controller.retry();
    await settle();
    expect(controller.getState()).toMatchObject({ status: "ready", input: "chat" });
  });

  it("the search is not there: the household's own list, fetched once, filtered on the phone", async () => {
    const { controller, search, wines, time } = setup();
    search.mockResolvedValue(answer([], false));
    controller.setInput("fictif");
    await time.advance(350);
    expect(controller.getState()).toMatchObject({ status: "ready", local: true });
    expect(controller.getState().results).toEqual([{ kind: "wine", wine: WINE, hit: null }]);
    controller.setInput("nothing like it");
    await time.advance(350);
    expect(controller.getState().results).toEqual([]);
    expect(wines).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("after the screen went away, nothing is asked or set", async () => {
    const { controller, search, time } = setup();
    controller.setInput("chat");
    controller.dispose();
    await time.advance(1000);
    expect(search).not.toHaveBeenCalled();
    expect(controller.getState().status).toBe("loading");
  });
});

describe("the results", () => {
  it("a wine without an id or a kind cannot be chosen; a record starts a new wine", () => {
    expect(hitOf(hit({ wineId: null }))).toBeNull();
    expect(hitOf(hit({ type: null }))).toBeNull();
    // a catalogue wine is told from the household's own, as the scan's review says where a wine comes from
    expect(hitOf(hit({ verified: true }))).toMatchObject({ wine: { catalog: true } });
    expect(hitOf(hit())).toMatchObject({ wine: WINE });
    const record = hit({ kind: "record", wineId: null, recordId: "rec-1", countryCode: "XX" });
    expect(hitOf(record)).toEqual({ kind: "record", hit: record });
    expect(fieldsOfRecord(record)).toEqual({
      fields: {
        producer: WINE.producer,
        name: WINE.name,
        type: "red",
        countryCode: "", // not a country the form offers
        region: "Bordeaux",
      },
      recordId: "rec-1",
    });
  });

  it("the own list matches every word, accents and case aside, the start first", () => {
    const other = { ...WINE, id: "wine-2", producer: "Domaine", name: "Chateau Fictif Blanc" };
    expect(
      filterWines([other, WINE], "chateau fictif").map((h) => h.kind === "wine" && h.wine.id),
    ).toEqual(["wine-1", "wine-2"]);
    expect(filterWines([WINE], "fictif rose")).toEqual([]);
  });
});
