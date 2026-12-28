import { describe, expect, it } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { deferred, settle } from "../test/fakes";
import { cellarKey, meKey, racksKey, wishlistKey } from "./keys";
import {
  createQueryCacheCleaner,
  dropOtherHouseholds,
  queryClient,
  refreshAfterChange,
  refreshKinds,
  stillInHousehold,
} from "./query-cache";

describe("the query cache", () => {
  it("does not retry on its own: the API client already renewed and retried", () => {
    expect(queryClient.getDefaultOptions().queries?.retry).toBe(false);
  });

  it("a question is never held back for want of a connection: it would load for ever", () => {
    expect(queryClient.getDefaultOptions().queries?.networkMode).toBe("always");
  });

  it("is empty after its cleaner ran", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    client.setQueryData(meKey("user-a"), { userId: "user-a" });
    client.setQueryData(cellarKey("user-a", "house-a"), { items: [] });
    await createQueryCacheCleaner(client)();
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it("drops the other households' answers when the active household changes (contract §3.7)", () => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    client.setQueryData(meKey("user-a"), { userId: "user-a" });
    client.setQueryData(cellarKey("user-a", "house-a"), { items: ["a"] });
    client.setQueryData(cellarKey("user-a", "house-b"), { items: ["b"] });
    client.setQueryData(racksKey("user-a", "house-a"), { units: ["rack a"] });
    client.setQueryData(racksKey("user-a", "house-b"), { units: ["rack b"] });

    dropOtherHouseholds(client, "user-a", "house-b");

    expect(client.getQueryData(cellarKey("user-a", "house-a"))).toBeUndefined();
    expect(client.getQueryData(racksKey("user-a", "house-a"))).toBeUndefined();
    expect(client.getQueryData(racksKey("user-a", "house-b"))).toEqual({ units: ["rack b"] });
    expect(client.getQueryData(cellarKey("user-a", "house-b"))).toEqual({ items: ["b"] });
    expect(client.getQueryData(meKey("user-a"))).toEqual({ userId: "user-a" });
  });
});

describe("refreshing after a bottle was saved or placed", () => {
  it("does not keep an answer that was already on its way before the change (nothing cached yet)", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    const key = racksKey("user-a", "house-a");
    const before = deferred<{ units: string[] }>();
    let calls = 0;
    // The places screen is open: its first fetch is in flight, nothing is cached.
    const observer = new QueryObserver(client, {
      queryKey: key,
      queryFn: () => (++calls === 1 ? before.promise : Promise.resolve({ units: ["placed"] })),
    });
    const unsubscribe = observer.subscribe(() => {});
    await settle();
    expect(calls).toBe(1);

    const refreshing = refreshAfterChange(client, "user-a"); // the placement succeeded meanwhile
    before.resolve({ units: ["before the placement"] });
    await refreshing;
    await settle();

    expect(calls).toBe(2);
    expect(client.getQueryData(key)).toEqual({ units: ["placed"] });
    unsubscribe();
  });

  it("cancels the places' old answer also while the cellar's refetch is slow", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    const cellar = cellarKey("user-a", "house-a");
    const racks = racksKey("user-a", "house-a");
    const slowCellar = deferred<{ items: string[] }>();
    const oldRacks = deferred<{ units: string[] }>();
    let cellarCalls = 0;
    let racksCalls = 0;
    // Both screens' first fetches are in flight; the cellar's refetch will hang.
    const cellarObserver = new QueryObserver(client, {
      queryKey: cellar,
      queryFn: () =>
        ++cellarCalls === 1 ? Promise.resolve({ items: ["before"] }) : slowCellar.promise,
    });
    const racksObserver = new QueryObserver(client, {
      queryKey: racks,
      queryFn: () =>
        ++racksCalls === 1 ? oldRacks.promise : Promise.resolve({ units: ["placed"] }),
    });
    const unsubscribe = [cellarObserver.subscribe(() => {}), racksObserver.subscribe(() => {})];
    await settle();

    const refreshing = refreshAfterChange(client, "user-a"); // the placement succeeded meanwhile
    await settle();
    oldRacks.resolve({ units: ["before the placement"] }); // the cellar's refetch is still hanging
    await settle();

    expect(client.getQueryData(racks)).not.toEqual({ units: ["before the placement"] });
    expect(racksCalls).toBe(2);
    expect(client.getQueryData(racks)).toEqual({ units: ["placed"] });
    slowCellar.resolve({ items: ["placed"] });
    await refreshing;
    for (const stop of unsubscribe) stop();
  });

  it("refreshes the person's cellar and places, and nothing of anyone else", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    client.setQueryData(cellarKey("user-a", "house-a"), { items: [] });
    client.setQueryData(racksKey("user-a", "house-a"), { units: [] });
    client.setQueryData(cellarKey("user-b", "house-b"), { items: [] });
    await refreshAfterChange(client, "user-a");
    expect(client.getQueryState(cellarKey("user-a", "house-a"))?.isInvalidated).toBe(true);
    expect(client.getQueryState(racksKey("user-a", "house-a"))?.isInvalidated).toBe(true);
    expect(client.getQueryState(cellarKey("user-b", "house-b"))?.isInvalidated).toBe(false);
  });

  it("knows whether the person is still in the household a write began in", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    expect(stillInHousehold(client, "user-a", "house-a")).toBe(false); // nothing known
    client.setQueryData(meKey("user-a"), { userId: "user-a", activeHouseholdId: "house-a" });
    expect(stillInHousehold(client, "user-a", "house-a")).toBe(true);
    expect(stillInHousehold(client, "user-b", "house-a")).toBe(false);
    client.setQueryData(meKey("user-a"), { userId: "user-a", activeHouseholdId: "house-b" });
    expect(stillInHousehold(client, "user-a", "house-a")).toBe(false);
    client.setQueryData(meKey("user-a"), { userId: "user-a", activeHouseholdId: null });
    expect(stillInHousehold(client, "user-a", null)).toBe(false);
    await createQueryCacheCleaner(client)(); // a sign-out
    expect(stillInHousehold(client, "user-a", "house-b")).toBe(false);
  });

  it("refreshes only the kinds a smaller write changed, and only that person's", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    client.setQueryData(wishlistKey("user-a", "house-a"), { items: [] });
    client.setQueryData(cellarKey("user-a", "house-a"), { items: [] });
    client.setQueryData(wishlistKey("user-b", "house-b"), { items: [] });
    await refreshKinds(client, "user-a", ["wishlist"]);
    expect(client.getQueryState(wishlistKey("user-a", "house-a"))?.isInvalidated).toBe(true);
    expect(client.getQueryState(cellarKey("user-a", "house-a"))?.isInvalidated).toBe(false);
    expect(client.getQueryState(wishlistKey("user-b", "house-b"))?.isInvalidated).toBe(false);
  });
});
