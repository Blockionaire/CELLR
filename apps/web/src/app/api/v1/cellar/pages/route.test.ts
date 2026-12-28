import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLIENT_HOUSEHOLD_HEADER, CLIENT_PERSON_HEADER } from "@cellr/domain";

// GET /api/v1/cellar/pages: which ids reach the service, and who is refused before it. The session and the client's
// preconditions are resolved for real; the Supabase client, the household read and the service are stand-ins.
const HOUSE = "00000000-0000-4000-8000-0000000000b1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const { pages } = vi.hoisted(() => ({
  pages: vi.fn(async (ids: string[]) => ({
    householdId: HOUSE,
    items: [],
    missing: ids,
    more: [],
  })),
}));
vi.mock("@/server/services", () => ({ servicesFor: () => ({ cellarPages: { pages } }) }));
vi.mock("@/server/cellar/repository", () => ({
  createCellarRepository: () => ({ getActiveHousehold: async () => ({ id: HOUSE }) }),
}));
vi.mock("@/server/db/clients", () => ({
  createBearerClient: () => ({
    auth: {
      getClaims: async () => ({
        data: { claims: { sub: "me", role: "authenticated", email: "me@b.co" } },
        error: null,
      }),
    },
  }),
  createCookieClient: async () => ({ auth: { getClaims: async () => ({ data: null }) } }),
}));

const { GET } = await import("./route");

const get = (query: string, headers: Record<string, string> = {}) =>
  GET(
    new Request(`https://cellr.test/api/v1/cellar/pages${query}`, {
      headers: { authorization: "Bearer good.token.x", ...headers },
    }),
    { params: Promise.resolve({}) },
  );
const codeOf = async (res: Response) =>
  ((await res.json()) as { error: { code: string } }).error.code;

describe("GET /api/v1/cellar/pages", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks for each id once and answers what was found, never kept by a cache", async () => {
    const res = await get("?ids=B,a,b,,not-an-id");
    expect(res.status).toBe(200);
    expect(pages).toHaveBeenCalledExactlyOnceWith(["b", "a", "not-an-id"]);
    expect(await res.json()).toEqual({
      householdId: HOUSE,
      items: [],
      missing: ["b", "a", "not-an-id"],
      more: [],
    });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("asking for nothing is a mistake of the caller", async () => {
    for (const query of ["", "?ids=", "?ids=,%20,"]) {
      const res = await get(query);
      expect([res.status, await codeOf(res)]).toEqual([422, "VALIDATION"]);
    }
    expect(pages).not.toHaveBeenCalled();
  });

  it("put together for someone else or for another household: refused, and nothing is read", async () => {
    const someone = await get("?ids=a", { [CLIENT_PERSON_HEADER]: "someone-else" });
    expect([someone.status, await codeOf(someone)]).toEqual([409, "PERSON_CHANGED"]);
    const elsewhere = await get("?ids=a", {
      [CLIENT_PERSON_HEADER]: "me",
      [CLIENT_HOUSEHOLD_HEADER]: OTHER,
    });
    expect([elsewhere.status, await codeOf(elsewhere)]).toEqual([409, "HOUSEHOLD_CHANGED"]);
    expect(pages).not.toHaveBeenCalled();
    const right = await get("?ids=a", {
      [CLIENT_PERSON_HEADER]: "me",
      [CLIENT_HOUSEHOLD_HEADER]: HOUSE,
    });
    expect(right.status).toBe(200);
  });

  it("without a session there is no answer", async () => {
    const res = await GET(new Request("https://cellr.test/api/v1/cellar/pages?ids=a"), {
      params: Promise.resolve({}),
    });
    expect(res.status).toBe(401);
    expect(pages).not.toHaveBeenCalled();
  });
});
