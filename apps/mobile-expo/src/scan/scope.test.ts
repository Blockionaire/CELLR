import type { Me } from "@cellr/domain";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { meKey } from "../api/keys";
import { bindScanToScope, scopeOf, type ScanScope } from "./scope";

const me = (userId: string, activeHouseholdId: string | null): Me =>
  ({ userId, activeHouseholdId, households: [] }) as unknown as Me;

describe("who and which household a scan is for", () => {
  it("is the person signed in and the household their latest GET /me names", () => {
    const client = new QueryClient();
    expect(scopeOf(null, client)).toEqual({ userId: null, householdId: undefined });
    expect(scopeOf("user-a", client)).toEqual({ userId: "user-a", householdId: undefined });
    client.setQueryData(meKey("user-a"), me("user-a", "house-a"));
    expect(scopeOf("user-a", client)).toEqual({ userId: "user-a", householdId: "house-a" });
    client.setQueryData(meKey("user-a"), me("user-a", null));
    expect(scopeOf("user-a", client).householdId).toBeNull();
  });

  it("tells the flow at once and then on every change of person or household, and not otherwise", () => {
    let scope: ScanScope = { userId: "user-a", householdId: "house-a" };
    let fire = () => {};
    const flow = { scopeChanged: vi.fn(async () => false) };
    const unsubscribe = vi.fn();
    const stop = bindScanToScope({
      flow,
      scope: () => scope,
      subscribe: (listener) => {
        fire = listener;
        return unsubscribe;
      },
    });
    expect(flow.scopeChanged).toHaveBeenCalledTimes(1);
    expect(flow.scopeChanged).toHaveBeenLastCalledWith("user-a", "house-a");

    fire(); // something else changed in the cache
    expect(flow.scopeChanged).toHaveBeenCalledTimes(1);

    scope = { userId: "user-a", householdId: "house-b" };
    fire();
    expect(flow.scopeChanged).toHaveBeenLastCalledWith("user-a", "house-b");

    scope = { userId: null, householdId: undefined };
    fire();
    expect(flow.scopeChanged).toHaveBeenLastCalledWith(null, undefined);
    expect(flow.scopeChanged).toHaveBeenCalledTimes(3);

    stop();
    expect(unsubscribe).toHaveBeenCalled();
  });
});
