import { beforeEach, describe, expect, it, vi } from "vitest";
import { DomainError } from "@cellr/domain";

/**
 * The routes of the sommelier's history. They hold no rule of their own: who may see what is the database's, the
 * switch is the service's. What these tests hold is what a route can get wrong: the switch is asked first (with it
 * off, 404 whatever the request holds), who is asked (the signed-in person), what is passed on (validated, nothing
 * more), the status, and that a failure never carries a word of a conversation.
 */

const requireContext = vi.hoisted(() => vi.fn());
vi.mock("@/server/context", () => ({ requireContext }));
const chat = vi.hoisted(() => ({
  requireHistory: vi.fn(),
  conversations: vi.fn(),
  conversation: vi.fn(),
  search: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  removeAll: vi.fn(),
}));
const servicesFor = vi.hoisted(() => vi.fn(() => ({ sommelierChat: chat })));
vi.mock("@/server/services", () => ({ servicesFor }));
const logError = vi.hoisted(() => vi.fn());
vi.mock("@/server/log", () => ({ logError, logWarn: vi.fn(), logInfo: vi.fn() }));

const list = await import("./route");
const one = await import("./[id]/route");
const find = await import("./search/route");

const ME = { userId: "me", email: "a@b.co", db: {}, via: "cookie" as const };
const ID = "6f1c1d2e-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
const H = "11111111-1111-4111-8111-111111111111";
const BASE = "https://cellr.test/api/v1/sommelier/conversations";
const own = { origin: "https://cellr.test", host: "cellr.test" };
const json = { ...own, "content-type": "application/json" };
const request = (url: string, method = "GET", body?: unknown, headers: HeadersInit = json) =>
  new Request(url, {
    method,
    headers,
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
const none = { params: Promise.resolve({}) };
const withId = (id = ID) => ({ params: Promise.resolve({ id }) });
const switchOff = () =>
  chat.requireHistory.mockImplementation(() => {
    throw new DomainError("NOT_FOUND");
  });

beforeEach(() => {
  requireContext.mockReset().mockResolvedValue(ME);
  for (const fn of Object.values(chat)) fn.mockReset();
  servicesFor.mockClear();
  logError.mockReset();
});

describe("GET /api/v1/sommelier/conversations", () => {
  it("lists a page for the signed-in person, never cached", async () => {
    chat.conversations.mockResolvedValue({
      householdId: "h1",
      conversations: [],
      next: null,
      total: 0,
      retentionDays: 7,
    });
    const res = await list.GET(request(`${BASE}?limit=20&cursor=abc&householdId=${H}`), none);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(servicesFor).toHaveBeenCalledWith(ME);
    expect(chat.requireHistory).toHaveBeenCalledTimes(1);
    expect(chat.conversations).toHaveBeenCalledExactlyOnceWith({
      limit: 20,
      cursor: "abc",
      householdId: H,
    });
    expect(chat.search).not.toHaveBeenCalled();
  });

  it("words in the address are never searched (searching is a POST)", async () => {
    chat.conversations.mockResolvedValue({ conversations: [], next: null, total: 0 });
    const res = await list.GET(request(`${BASE}?q=lamb`), none);
    expect(res.status).toBe(200);
    expect(chat.conversations).toHaveBeenCalledExactlyOnceWith({});
    expect(chat.search).not.toHaveBeenCalled();
  });

  it("signed out is 401; with the switch off 404, before the request is read", async () => {
    requireContext.mockRejectedValueOnce(new DomainError("UNAUTHENTICATED"));
    expect((await list.GET(request(BASE), none)).status).toBe(401);
    switchOff();
    // a cursor that would be 422 with the switch on
    expect((await list.GET(request(`${BASE}?cursor=`), none)).status).toBe(404);
    expect(chat.conversations).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/sommelier/conversations/search", () => {
  it("searches the words in the body, trimmed, in the household the screen shows", async () => {
    chat.search.mockResolvedValue({ householdId: H, results: [] });
    const res = await find.POST(
      request(`${BASE}/search`, "POST", { q: " lamb ", limit: 10, householdId: H }),
      none,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(chat.search).toHaveBeenCalledExactlyOnceWith({ q: "lamb", limit: 10, householdId: H });
  });

  it("a search text that is too short or too long, or no household, is 422, and nothing is searched", async () => {
    for (const body of [
      {},
      { q: "a", householdId: H },
      { q: "a".repeat(101), householdId: H },
      { q: "lamb", limit: 0, householdId: H },
      { q: "lamb" },
      { q: "lamb", householdId: "h1" },
    ]) {
      const res = await find.POST(request(`${BASE}/search`, "POST", body), none);
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
    expect(chat.search).not.toHaveBeenCalled();
  });

  it("with the switch off 404, whatever the body holds", async () => {
    switchOff();
    for (const body of [{ q: "lamb" }, "not json"])
      expect((await find.POST(request(`${BASE}/search`, "POST", body), none)).status).toBe(404);
    expect(chat.search).not.toHaveBeenCalled();
  });

  it("is refused from another origin, before anything is searched", async () => {
    const res = await find.POST(
      request(`${BASE}/search`, "POST", { q: "lamb" }, { ...json, origin: "https://evil.test" }),
      none,
    );
    expect(res.status).toBe(403);
    expect(chat.search).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/v1/sommelier/conversations", () => {
  it("deletes everything only when the request says so in words and names the household", async () => {
    chat.removeAll.mockResolvedValue({ deleted: 4 });
    for (const body of [
      undefined,
      {},
      { confirm: true, householdId: H },
      { confirm: "yes", householdId: H },
      { confirm: "delete-all" },
      { confirm: "delete-all", householdId: "h1" },
    ]) {
      const res = await list.DELETE(request(BASE, "DELETE", body), none);
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
    expect(chat.removeAll).not.toHaveBeenCalled();
    const res = await list.DELETE(
      request(BASE, "DELETE", { confirm: "delete-all", householdId: H }),
      none,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: 4 });
    expect(chat.removeAll).toHaveBeenCalledExactlyOnceWith({
      confirm: "delete-all",
      householdId: H,
    });
  });

  it("a household switched away from is 409, and nothing is said about it", async () => {
    chat.removeAll.mockRejectedValue(new DomainError("CONFLICT"));
    const res = await list.DELETE(
      request(BASE, "DELETE", { confirm: "delete-all", householdId: H }),
      none,
    );
    expect(res.status).toBe(409);
  });

  it("is refused from another origin, before anything is deleted", async () => {
    const res = await list.DELETE(
      request(
        BASE,
        "DELETE",
        { confirm: "delete-all", householdId: H },
        { ...json, origin: "https://evil.test" },
      ),
      none,
    );
    expect(res.status).toBe(403);
    expect(chat.removeAll).not.toHaveBeenCalled();
  });
});

describe("/api/v1/sommelier/conversations/[id]", () => {
  it("GET opens a page of one conversation", async () => {
    chat.conversation.mockResolvedValue({ conversation: {}, messages: [], nextBefore: null });
    const res = await one.GET(
      request(`${BASE}/${ID}?before=40&limit=20&householdId=${H}`),
      withId(),
    );
    expect(res.status).toBe(200);
    expect(chat.conversation).toHaveBeenCalledExactlyOnceWith(ID, {
      before: 40,
      limit: 20,
      householdId: H,
    });
  });

  it("an id that is not an id is 404 like any conversation that is not yours, and nothing is read", async () => {
    for (const id of ["1", "../other", "6f1c1d2e"]) {
      expect((await one.GET(request(`${BASE}/x`), withId(id))).status).toBe(404);
      expect(
        (await one.PATCH(request(`${BASE}/x`, "PATCH", { pinned: true }), withId(id))).status,
      ).toBe(404);
      expect(
        (await one.DELETE(request(`${BASE}/x`, "DELETE", { householdId: H }), withId(id))).status,
      ).toBe(404);
    }
    expect(chat.conversation).not.toHaveBeenCalled();
    expect(chat.update).not.toHaveBeenCalled();
    expect(chat.remove).not.toHaveBeenCalled();
    chat.conversation.mockRejectedValue(new DomainError("NOT_FOUND"));
    const res = await one.GET(request(`${BASE}/${ID}`), withId());
    expect(res.status).toBe(404);
    // The body says nothing about why: not "not yours", not "expired".
    expect(JSON.stringify(await res.json())).not.toMatch(/yours|expired|household|exist/i);
  });

  it("a `before` that is not a positive whole number of at most 100 is 422", async () => {
    for (const before of ["0", "-3", "x", "101", "2147483648"])
      expect((await one.GET(request(`${BASE}/${ID}?before=${before}`), withId())).status).toBe(422);
    expect(chat.conversation).not.toHaveBeenCalled();
  });

  it("with the switch off every method is 404, before the request is read", async () => {
    switchOff();
    expect((await one.GET(request(`${BASE}/${ID}?before=x`), withId())).status).toBe(404);
    expect((await one.PATCH(request(`${BASE}/${ID}`, "PATCH", {}), withId())).status).toBe(404);
    expect((await one.DELETE(request(`${BASE}/${ID}`, "DELETE", "x"), withId())).status).toBe(404);
    expect(chat.conversation).not.toHaveBeenCalled();
    expect(chat.update).not.toHaveBeenCalled();
    expect(chat.remove).not.toHaveBeenCalled();
  });

  it("PATCH passes on one change (a trimmed title, or pinned), with the household shown", async () => {
    chat.update.mockResolvedValue({ id: ID, title: "Lamb" });
    const shown = { householdId: H };
    const res = await one.PATCH(
      request(`${BASE}/${ID}`, "PATCH", { title: "  Lamb ", ...shown, extra: "dropped" }),
      withId(),
    );
    expect(res.status).toBe(200);
    expect(chat.update).toHaveBeenCalledExactlyOnceWith(ID, { title: "Lamb", ...shown });
    for (const body of [
      shown,
      { title: " ", ...shown },
      { title: "a".repeat(81), ...shown },
      { pinned: "yes", ...shown },
      // L2: one operation per request
      { title: "Lamb", pinned: true, ...shown },
      { pinned: true },
    ]) {
      const bad = await one.PATCH(request(`${BASE}/${ID}`, "PATCH", body), withId());
      expect(bad.status, JSON.stringify(body)).toBe(422);
    }
    expect(chat.update).toHaveBeenCalledTimes(1);
  });

  it("DELETE names the household it was confirmed in, and answers 204, also the second time", async () => {
    chat.remove.mockResolvedValue(undefined);
    for (const body of [undefined, {}, { householdId: "h1" }])
      expect(
        (await one.DELETE(request(`${BASE}/${ID}`, "DELETE", body), withId())).status,
        JSON.stringify(body),
      ).toBe(422);
    expect(chat.remove).not.toHaveBeenCalled();
    for (let i = 0; i < 2; i++) {
      const res = await one.DELETE(
        request(`${BASE}/${ID}`, "DELETE", { householdId: H }),
        withId(),
      );
      expect(res.status).toBe(204);
    }
    expect(chat.remove).toHaveBeenCalledTimes(2);
    expect(chat.remove).toHaveBeenCalledWith(ID, { householdId: H });
  });

  it("a failure is logged without a word of the request", async () => {
    chat.update.mockRejectedValue(new Error("database down"));
    const res = await one.PATCH(
      request(`${BASE}/${ID}`, "PATCH", {
        title: "Dinner for Anna's birthday",
        householdId: H,
      }),
      withId(),
    );
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("Anna");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("Anna");
  });
});
