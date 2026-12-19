import { describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { cellarKey, meKey, racksKey } from "./cellar";
import { createQueryCacheCleaner, dropOtherHouseholds, queryClient } from "./query-cache";

describe("the query cache", () => {
  it("does not retry on its own: the API client already renewed and retried", () => {
    expect(queryClient.getDefaultOptions().queries?.retry).toBe(false);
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
