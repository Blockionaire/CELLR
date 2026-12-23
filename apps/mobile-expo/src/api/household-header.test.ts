import { describe, expect, it, vi, type Mock } from "vitest";
import { jsonResponse } from "../test/fakes";
import { ApiError, createApiClient, householdChanged, type Fetch } from "./client";
import { HOUSEHOLD_HEADER, householdHeader, isHouseholdWrite } from "./household-header";

const BASE = "http://192.168.1.20:3000";
const HOUSE = "6f1c2f5e-0c7a-4d43-9a54-1b2c3d4e5f60";
const session = () => ({
  accessToken: vi.fn(async () => "access-1"),
  renew: vi.fn(async () => "access-2"),
  epoch: () => 0,
});
const sentHeaders = (fetch: Mock<Fetch>, call = 0) =>
  (fetch.mock.calls[call]![1] as RequestInit).headers as Record<string, string>;

describe("which requests write into the active household (R-NAT-7)", () => {
  it("every write to the household's wines, bottles, scans and places", () => {
    for (const [method, path] of [
      ["POST", "/wines"],
      ["PATCH", "/wines/w1"],
      ["PUT", "/wines/w1/favorite"],
      ["POST", "/bottles"],
      ["PATCH", "/bottles/b1"],
      ["PUT", "/bottles/b1/tasting"],
      ["DELETE", "/bottles/b1/tasting"],
      ["POST", "/scans"],
      ["POST", "/scan-sessions"],
      ["POST", "/storage"],
      ["PATCH", "/storage/p1"],
      ["DELETE", "/storage/p1"],
    ])
      expect(isHouseholdWrite(method!, path!)).toBe(true);
  });

  it("not a read, not the person's own writes, not choosing or leaving a household", () => {
    for (const [method, path] of [
      ["GET", "/bottles"],
      ["GET", "/cellar"],
      ["PATCH", "/me"],
      ["DELETE", "/me"],
      ["POST", "/feedback"],
      ["PUT", "/households/active"],
      ["POST", "/households"],
      ["POST", "/households/join"],
      ["DELETE", "/households/h1/members/u1"],
      ["POST", "/auth/sign-out"],
      ["POST", "/winesx"],
    ])
      expect(isHouseholdWrite(method!, path!)).toBe(false);
  });

  it("names the household only when the app knows one", () => {
    expect(householdHeader("POST", "/bottles", HOUSE)).toEqual({ [HOUSEHOLD_HEADER]: HOUSE });
    expect(householdHeader("POST", "/bottles", null)).toEqual({});
    expect(householdHeader("POST", "/bottles", undefined)).toEqual({});
    expect(householdHeader("GET", "/bottles", HOUSE)).toEqual({});
  });
});

describe("the API client and the expected household", () => {
  it("sends it with a household write, as the app knows it at that moment", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(201, { ok: true }));
    let active: string | null = HOUSE;
    const api = createApiClient({
      baseUrl: BASE,
      session: session(),
      fetch,
      expectedHousehold: () => active,
    });
    await api.post("/bottles", { quantity: 1 });
    expect(sentHeaders(fetch)[HOUSEHOLD_HEADER]).toBe(HOUSE);
    active = null;
    await api.post("/bottles", { quantity: 1 });
    expect(sentHeaders(fetch, 1)).not.toHaveProperty(HOUSEHOLD_HEADER);
  });

  it("never with a read or a write of the person's own", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    const api = createApiClient({
      baseUrl: BASE,
      session: session(),
      fetch,
      expectedHousehold: () => HOUSE,
    });
    await api.get("/cellar");
    await api.patch("/me", { displayName: "J" });
    await api.put("/households/active", { householdId: HOUSE });
    for (const call of [0, 1, 2])
      expect(sentHeaders(fetch, call)).not.toHaveProperty(HOUSEHOLD_HEADER);
  });

  it("a refusal for another active household is told once and thrown as such; another conflict is not", async () => {
    const onHouseholdChanged = vi.fn();
    const fetch = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(
        jsonResponse(409, { error: { code: "HOUSEHOLD_CHANGED", message: "x", retryable: false } }),
      )
      .mockResolvedValueOnce(
        jsonResponse(409, {
          error: { code: "CONFLICT", message: "That spot was just taken.", retryable: false },
        }),
      );
    const api = createApiClient({
      baseUrl: BASE,
      session: session(),
      fetch,
      expectedHousehold: () => HOUSE,
      onHouseholdChanged,
    });
    const first = await api.post("/bottles", {}).catch((e: unknown) => e);
    expect(first).toBeInstanceOf(ApiError);
    expect(householdChanged(first)).toBe(true);
    expect((first as ApiError).retryable).toBe(false);
    expect(onHouseholdChanged).toHaveBeenCalledTimes(1);

    const second = await api.post("/bottles", {}).catch((e: unknown) => e);
    expect(householdChanged(second)).toBe(false);
    expect(onHouseholdChanged).toHaveBeenCalledTimes(1);
  });
});
