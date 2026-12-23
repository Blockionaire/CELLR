import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ERROR_MESSAGES } from "@cellr/domain";
import { api } from "@/lib/api";
import { AGAIN_AFTER_MS, watchHousehold } from "./household-of-screens";

const HOUSE = "6f1c2f5e-0c7a-4d43-9a54-1b2c3d4e5f60";
const refused = () =>
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: "HOUSEHOLD_CHANGED", message: ERROR_MESSAGES.HOUSEHOLD_CHANGED },
          }),
          { status: 409 },
        ),
    ),
  );

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the household this tab's screens show (R-NAT-7)", () => {
  it("a refusal reads the household again once, GET /me and the page, for several refusals at once", async () => {
    vi.useFakeTimers();
    refused();
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const refresh = vi.fn();
    const stop = watchHousehold(HOUSE, { client, refresh });
    await Promise.all([1, 2, 3].map(() => api.post("/bottles", {}).catch(() => undefined)));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
    // nothing was sent again by itself
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(3);
    // a refusal later (the page came back with the same household) reads it again
    vi.advanceTimersByTime(AGAIN_AFTER_MS);
    await api.post("/bottles", {}).catch(() => undefined);
    expect(refresh).toHaveBeenCalledTimes(2);
    stop();
  });

  it("names the household it was rendered for, and nothing once it is gone (onboarding, signed out)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 200 })),
    );
    const client = new QueryClient();
    const stop = watchHousehold(HOUSE, { client, refresh: () => {} });
    await api.post("/bottles", {});
    stop();
    const none = watchHousehold(null, { client, refresh: () => {} });
    await api.post("/bottles", {});
    none();
    const sent = vi
      .mocked(fetch)
      .mock.calls.map(([, init]) => (init?.headers as Record<string, string>)["x-cellr-household"]);
    expect(sent).toEqual([HOUSE, undefined]);
  });
});
