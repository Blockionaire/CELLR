import type { CellarView, HistoryView, VintageDetail, WineSummary } from "@cellr/domain";
import { QueryClient, QueryObserver, type QueryKey } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import {
  fetchCellar,
  fetchHistory,
  fetchInsight,
  fetchVintage,
  setBottleYear,
} from "../../api/cellar";
import { createApiClient, type Fetch } from "../../api/client";
import { fetchExtras } from "../../api/extras";
import { withWriteFaults } from "../../api/faults";
import { cellarKey, historyKey, wineExtrasKey, wineInsightKey, wineKey } from "../../api/keys";
import { createSessionManager } from "../../auth/session";
import { createTokenStore } from "../../auth/token-store";
import { ENVIRONMENTS } from "../../config/env";
import { fakeCellr } from "../../test/fake-cellr";
import { deferred, fakeStorage, settle, tokens } from "../../test/fakes";
import { bottlesToOpen, bottleToOpen, createCellarWrites, settledOpen } from "./actions";
import { createWriteRunner } from "./write";

/**
 * THE CELLAR'S WRITES OVER THE REAL CLIENT (plan WP4, "refetch after open and tasting"): the session manager, API
 * client and query cache as runtime.ts wires them, against the in-memory stand-in for CELLR's API.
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
  h.units.push({ id: "rack-a", label: "Rack A", kind: "rack", rows: 2, cols: 2 });
  for (const [n, col] of [
    [1, 1],
    [2, 2],
  ] as const)
    h.bottles.push({
      id: `bottle-${n}`,
      wineId: WINE.id,
      year: 2019,
      imageId: null,
      locationId: "rack-a",
      row: 1,
      col,
    });
  server.member("user-a", h, "access-1");

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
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
  const writes = createCellarWrites({ api, queryClient, userId: "user-a" });

  /** The screens that are open: the list, the wine and History, each watching its answer. */
  const watch = <T>(queryKey: QueryKey, queryFn: () => Promise<T>) => {
    const observer = new QueryObserver(queryClient, { queryKey, queryFn });
    observer.subscribe(() => {});
    return observer;
  };
  const list = watch(cellarKey("user-a", h.id), () => fetchCellar(api));
  const wine = watch(wineKey("user-a", h.id, VINTAGE), () => fetchVintage(api, VINTAGE));
  const history = watch(historyKey("user-a", h.id), () => fetchHistory(api));
  await vi.waitFor(() =>
    expect([list, wine, history].every((o) => o.getCurrentResult().isSuccess)).toBe(true),
  );
  const data = {
    list: () => list.getCurrentResult().data as CellarView,
    wine: () => wine.getCurrentResult().data as VintageDetail,
    history: () => history.getCurrentResult().data as HistoryView,
  };
  return { server, h, session, api, queryClient, writes, faults, network, data };
}

const settledAll = (queryClient: QueryClient) =>
  vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));

describe("the cellar's writes", () => {
  it("after opening a bottle, the list, the wine and History show it without a manual refresh", async () => {
    const s = await stack();
    expect(s.data.list().bottleCount).toBe(2);
    expect(s.data.history().items).toEqual([]);

    const result = await s.writes.open("bottle-1");
    await settledAll(s.queryClient);

    expect(result.previous).toEqual({ locationId: "rack-a", row: 1, col: 1 });
    expect(s.data.list().bottleCount).toBe(1);
    expect(s.data.wine().bottles.map((b) => b.id)).toEqual(["bottle-2"]);
    expect(s.data.wine().opened.map((b) => b.id)).toEqual(["bottle-1"]);
    expect(s.data.history().items).toMatchObject([{ bottleId: "bottle-1", vintageId: VINTAGE }]);
  });

  it("after a tasting note, the wine and History show it; removing it takes it away again", async () => {
    const s = await stack();
    await s.writes.open("bottle-1");
    await s.writes.saveTasting("bottle-1", {
      score: 8,
      descriptors: ["fruity"],
      note: "Lovely with dinner",
    });
    await settledAll(s.queryClient);
    expect(s.data.wine().tastings).toMatchObject([
      { bottleId: "bottle-1", score: 8, note: "Lovely with dinner", mine: true },
    ]);
    expect(s.data.history().items[0]).toMatchObject({ myScore: 8 });

    expect(await s.writes.deleteTasting("bottle-1")).toEqual({ deleted: true });
    await settledAll(s.queryClient);
    expect(s.data.wine().tastings).toEqual([]);
  });

  it("Undo puts the bottle back in its spot; a second Undo changes nothing", async () => {
    const s = await stack();
    const { previous } = await s.writes.open("bottle-1");
    await s.writes.restore("bottle-1", previous);
    await s.writes.restore("bottle-1", previous);
    await settledAll(s.queryClient);
    expect(s.h.bottles.find((b) => b.id === "bottle-1")).toMatchObject({
      status: "in_cellar",
      locationId: "rack-a",
      row: 1,
      col: 1,
    });
    expect(s.data.list().bottleCount).toBe(2);
  });

  it("a favourite and an edit are sent as the new values, and the wine shows them", async () => {
    const s = await stack();
    await s.writes.setFavorite(WINE.id, true);
    await s.writes.setFavorite(WINE.id, true);
    await s.writes.updateWine(WINE.id, { region: "Bordeaux" });
    await settledAll(s.queryClient);
    expect(s.data.wine().wine).toMatchObject({ favorite: true, region: "Bordeaux" });
    expect(s.data.list().items[0]).toMatchObject({ favorite: true });
    const puts = s.server.requests.filter((r) => r.method === "PUT");
    expect(puts.map((r) => r.body)).toEqual([{ favorite: true }, { favorite: true }]);
  });

  it("a producer saved without the rest of the edit is still an error, and the pages show it", async () => {
    const s = await stack();
    const message =
      "The new producer was saved, but not all of the other changes. Save again to finish.";
    s.network.mockImplementationOnce(async () => {
      s.h.wines[0]!.producer = "Domaine Exemple";
      return new Response(
        JSON.stringify({ error: { code: "CONFLICT", message, retryable: true } }),
        { status: 409, headers: { "content-type": "application/json" } },
      );
    });
    await expect(s.writes.updateWine(WINE.id, { region: "Bordeaux" })).rejects.toMatchObject({
      serverMessage: message,
    });
    await settledAll(s.queryClient);
    expect(s.data.wine().wine.producer).toBe("Domaine Exemple");
  });

  it("a favourite the server has stays when reading the cellar again fails, and an old answer cannot undo it", async () => {
    const s = await stack();
    const fail = () => Promise.reject(new TypeError("Network request failed"));
    // an answer of before the write, still on its way when the write is done
    const old = deferred<Response>();
    s.network.mockImplementationOnce(() => old.promise);
    void s.queryClient.invalidateQueries({ queryKey: cellarKey("user-a", s.h.id) });
    s.network.mockImplementation((input, init) =>
      (init.method ?? "GET") === "GET" ? fail() : s.server.fetch(input, init),
    );
    expect(await s.writes.setFavorite(WINE.id, true)).toEqual({ wineId: WINE.id, favorite: true });
    await settledAll(s.queryClient);
    expect(s.data.list().items[0]).toMatchObject({ wineId: WINE.id, favorite: true });
    expect(s.data.wine().wine.favorite).toBe(true);
    // it is marked as old all the same: the page's own query still says that reading it failed
    expect(s.queryClient.getQueryState(cellarKey("user-a", s.h.id))).toMatchObject({
      status: "error",
      isInvalidated: true,
    });
  });

  it("a favourite that was refused, or whose answer was lost, changes nothing on the pages", async () => {
    const s = await stack();
    s.faults.dropNextWriteResponse();
    await expect(s.writes.setFavorite(WINE.id, true)).rejects.toThrow();
    expect(s.data.list().items[0]).toMatchObject({ favorite: false });
    expect(s.data.wine().wine.favorite).toBe(false);
  });

  it("what was paid goes on every bottle in the cellar, and the wine shows it", async () => {
    const s = await stack();
    await s.writes.open("bottle-1");
    expect(
      await s.writes.updatePurchase(VINTAGE, { priceCents: 1850, purchasedFrom: "Shop" }),
    ).toEqual({
      updated: 1,
    });
    await settledAll(s.queryClient);
    expect(s.data.wine().bottles).toMatchObject([{ id: "bottle-2", priceCents: 1850 }]);
  });

  it("what is known about a bottle replaces what was known, and the page's own answer is fetched again", async () => {
    const s = await stack();
    const key = wineExtrasKey("user-a", s.h.id, VINTAGE);
    const extras = new QueryObserver(s.queryClient, {
      queryKey: key,
      queryFn: () => fetchExtras(s.api, VINTAGE),
    });
    extras.subscribe(() => {});
    await settledAll(s.queryClient);
    const gift = { acquiredHow: "gift", giftFrom: "Someone" } as const;
    const occasion = { occasionTitle: "New Year", occasionOn: "2026-12-31" };
    await s.writes.saveExtras("bottle-1", { ...gift, ...occasion });
    await settledAll(s.queryClient);
    expect(extras.getCurrentResult().data?.items).toEqual([
      { bottleId: "bottle-1", ...gift, ...occasion },
    ]);
    const none = { acquiredHow: null, giftFrom: null, occasionTitle: null, occasionOn: null };
    await s.writes.saveExtras("bottle-1", none);
    await settledAll(s.queryClient);
    expect(extras.getCurrentResult().data?.items).toEqual([{ bottleId: "bottle-1", ...none }]);
  });

  it("a label photo taken off is gone from the wine; taking it off again is harmless", async () => {
    const s = await stack();
    s.h.photos.set(`${VINTAGE}:front`, "image-1");
    s.h.photos.set(`${VINTAGE}:back`, "image-2");
    await s.writes.removePhoto(VINTAGE, "front");
    await s.writes.removePhoto(VINTAGE, "front");
    await settledAll(s.queryClient);
    expect(s.data.wine()).toMatchObject({ image: null, backImage: { id: "image-2" } });
  });

  it("a value of one's own is stored and shown, and null goes back to the estimate; no AI is asked", async () => {
    const s = await stack();
    const queryKey = wineInsightKey("user-a", s.h.id, VINTAGE);
    const insight = new QueryObserver(s.queryClient, {
      queryKey,
      queryFn: () => fetchInsight(s.api, VINTAGE),
    });
    insight.subscribe(() => {});
    await settledAll(s.queryClient);
    await s.writes.saveMyValue(VINTAGE, 2450);
    await settledAll(s.queryClient);
    expect(insight.getCurrentResult().data?.myValueCents).toBe(2450);
    await s.writes.saveMyValue(VINTAGE, null);
    await settledAll(s.queryClient);
    expect(insight.getCurrentResult().data?.myValueCents).toBeNull();
    await expect(s.writes.saveMyValue(VINTAGE, -1)).rejects.toThrow();
    const puts = s.server.requests.filter((r) => r.method === "PUT");
    expect(puts.map((r) => r.body)).toEqual([{ myValueCents: 2450 }, { myValueCents: null }]);
    expect(s.server.aiCalls).toEqual([]);
  });

  it("an open whose answer was lost, tried again by the person, opens ONE bottle and says it went through", async () => {
    const s = await stack();
    const runner = createWriteRunner<unknown>();
    s.faults.dropNextWriteResponse();
    expect(await runner.run(() => s.writes.open("bottle-1"), settledOpen)).toMatchObject({
      status: "failed",
      uncertain: true,
    });
    // Nothing is sent again by itself.
    await settle();
    const opens = () =>
      s.server.requests.filter((r) => r.method === "PATCH" && r.path === "/bottles/bottle-1");
    expect(opens()).toHaveLength(1);

    expect(await runner.run(() => s.writes.open("bottle-1"), settledOpen)).toMatchObject({
      status: "done",
      repeated: true,
    });
    expect(opens()).toHaveLength(2);
    expect(s.h.bottles.filter((b) => b.status === "opened").map((b) => b.id)).toEqual(["bottle-1"]);
  });

  it("an open that went through counts as done when the refresh after it fails, and is not sent again", async () => {
    const s = await stack();
    const runner = createWriteRunner<unknown>();
    vi.spyOn(s.queryClient, "invalidateQueries").mockRejectedValueOnce(new Error("refresh failed"));
    expect(await runner.run(() => s.writes.open("bottle-1"), settledOpen)).toMatchObject({
      status: "done",
      repeated: false,
    });
    const opens = s.server.requests.filter(
      (r) => r.method === "PATCH" && r.path === "/bottles/bottle-1",
    );
    expect(opens).toHaveLength(1);
  });

  it("an answer that arrives after the session changed hands refreshes nothing", async () => {
    const s = await stack();
    const gate = deferred<void>();
    s.network.mockImplementationOnce(async (input, init) => {
      const response = await s.server.fetch(input, init);
      await gate.promise;
      return response;
    });
    const opening = s.writes.open("bottle-1").catch((error: unknown) => error);
    await settle();
    await s.session.wipe();
    const before = s.server.requests.length;
    gate.resolve();
    expect(await opening).toMatchObject({ name: "SignedOutError" });
    await settle();
    expect(s.server.requests.slice(before)).toEqual([]);
  });
});

describe("which bottle is opened", () => {
  const [first, second] = [{ id: "first" }, { id: "second" }];

  it("is the chosen one, else the first", () => {
    expect(bottleToOpen([first, second], "second", null)).toBe(second);
    expect(bottleToOpen([first, second], null, null)).toBe(first);
    expect(bottleToOpen([], null, null)).toBeNull();
  });

  it("stays the bottle of an uncertain attempt when the list no longer has it", () => {
    expect(bottleToOpen([second], null, first)).toBe(first);
    expect(bottleToOpen([second], "first", first)).toBe(first);
  });

  it("opens several as the chosen one first, then the easiest to reach, never more than there are", () => {
    const third = { id: "third" };
    const all = [first, second, third];
    expect(bottlesToOpen(all, second, 2)).toEqual([second, first]);
    expect(bottlesToOpen(all, first, 1)).toEqual([first]);
    expect(bottlesToOpen(all, third, 9)).toEqual([third, first, second]);
    expect(bottlesToOpen(all, first, 0)).toEqual([first]);
    // the held bottle of an uncertain try leads, also when the list no longer has it
    expect(bottlesToOpen([second, third], first, 2)).toEqual([first, second]);
  });
});

describe("correcting the vintage of one bottle", () => {
  it("moves that bottle only, and names the vintage it is now", async () => {
    const { server, h, api } = await stack();
    const run = createWriteRunner<Awaited<ReturnType<typeof setBottleYear>>>();
    const outcome = await run.run(() => setBottleYear(api, "bottle-1", 2020));
    expect(outcome.status === "done" && outcome.result.vintageId).toBe("vintage-wine-a:2020");
    expect(server.requests.at(-1)).toMatchObject({
      method: "PATCH",
      path: "/bottles/bottle-1",
      body: { action: "setYear", year: 2020 },
    });
    expect(h.bottles.map((b) => b.year)).toEqual([2020, 2019]);
    const nonVintage = await setBottleYear(api, "bottle-1", null);
    expect(nonVintage.vintageId).toBe("vintage-wine-a:null");
  });

  it("after a lost answer, a second try finds it done and still names the vintage", async () => {
    const { server, h, api, network } = await stack();
    const run = createWriteRunner<Awaited<ReturnType<typeof setBottleYear>>>();
    network.mockImplementationOnce(async (input, init) => {
      await server.fetch(input, init);
      throw new TypeError("Network request failed");
    });
    const send = () => setBottleYear(api, "bottle-1", 2020);
    expect(await run.run(send)).toMatchObject({ status: "failed", uncertain: true });
    const again = await run.run(send);
    expect(again.status === "done" && again.result.vintageId).toBe("vintage-wine-a:2020");
    expect(h.bottles.map((b) => b.year)).toEqual([2020, 2019]);
  });

  it("is refused for a bottle that was opened meanwhile", async () => {
    const { h, api } = await stack();
    Object.assign(h.bottles[0]!, { status: "opened", openedAt: "2026-12-22T19:00:00Z" });
    const run = createWriteRunner<Awaited<ReturnType<typeof setBottleYear>>>();
    expect(await run.run(() => setBottleYear(api, "bottle-1", 2020))).toMatchObject({
      status: "failed",
      uncertain: false,
      error: { code: "CONFLICT" },
    });
  });
});
