import { beforeEach, describe, expect, it, vi } from "vitest";
import { DomainError } from "@cellr/domain";

/**
 * The routes of the sommelier's history. They hold no rule of their own: who may see what is the database's, the
 * switch is the service's. What these tests hold is what a route can get wrong: who is asked (the signed-in person),
 * what is passed on (validated, nothing more), the status, and that a failure never carries a word of a conversation.
 */

const requireContext = vi.hoisted(() => vi.fn());
vi.mock("@/server/context", () => ({ requireContext }));
const chat = vi.hoisted(() => ({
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

const ME = { userId: "me", email: "a@b.co", db: {}, via: "cookie" as const };
const ID = "6f1c1d2e-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
const BASE = "https://cellr.test/api/v1/sommelier/conversations";
const own = { origin: "https://cellr.test", host: "cellr.test" };
const json = { ...own, "content-type": "application/json" };
const request = (url: string, method = "GET", body?: unknown, headers: HeadersInit = json) =>
  new Request(url, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const none = { params: Promise.resolve({}) };
const withId = (id = ID) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  requireContext.mockReset().mockResolvedValue(ME);
  for (const fn of Object.values(chat)) fn.mockReset();
  servicesFor.mockClear();
  logError.mockReset();
});

describe("GET /api/v1/sommelier/conversations", () => {
  it("lists a page for the signed-in person, never cached", async () => {
    chat.conversations.mockResolvedValue({
      conversations: [],
      next: null,
      total: 0,
      retentionDays: 7,
    });
    const res = await list.GET(request(`${BASE}?limit=20&cursor=abc`), none);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(servicesFor).toHaveBeenCalledWith(ME);
    expect(chat.conversations).toHaveBeenCalledExactlyOnceWith({ limit: 20, cursor: "abc" });
    expect(chat.search).not.toHaveBeenCalled();
  });

  it("with ?q= it searches instead, with the words trimmed", async () => {
    chat.search.mockResolvedValue({ results: [] });
    const res = await list.GET(request(`${BASE}?q=%20lamb%20&limit=10`), none);
    expect(res.status).toBe(200);
    expect(chat.search).toHaveBeenCalledExactlyOnceWith("lamb", 10);
    expect(chat.conversations).not.toHaveBeenCalled();
  });

  it("a search text that is too short or too long is 422, and nothing is searched", async () => {
    for (const q of ["a", "a".repeat(101)]) {
      const res = await list.GET(request(`${BASE}?q=${q}`), none);
      expect(res.status, q).toBe(422);
    }
    expect(chat.search).not.toHaveBeenCalled();
  });

  it("signed out is 401; with the switch off the service says 404", async () => {
    requireContext.mockRejectedValueOnce(new DomainError("UNAUTHENTICATED"));
    expect((await list.GET(request(BASE), none)).status).toBe(401);
    chat.conversations.mockRejectedValue(new DomainError("NOT_FOUND"));
    expect((await list.GET(request(BASE), none)).status).toBe(404);
  });
});

describe("DELETE /api/v1/sommelier/conversations", () => {
  it("deletes everything only when the request says so in words", async () => {
    chat.removeAll.mockResolvedValue({ deleted: 4 });
    for (const body of [undefined, {}, { confirm: true }, { confirm: "yes" }]) {
      const res = await list.DELETE(request(BASE, "DELETE", body), none);
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
    expect(chat.removeAll).not.toHaveBeenCalled();
    const res = await list.DELETE(request(BASE, "DELETE", { confirm: "delete-all" }), none);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: 4 });
    expect(chat.removeAll).toHaveBeenCalledTimes(1);
  });

  it("is refused from another origin, before anything is deleted", async () => {
    const res = await list.DELETE(
      request(BASE, "DELETE", { confirm: "delete-all" }, { ...json, origin: "https://evil.test" }),
      none,
    );
    expect(res.status).toBe(403);
    expect(chat.removeAll).not.toHaveBeenCalled();
  });
});

describe("/api/v1/sommelier/conversations/[id]", () => {
  it("GET opens a page of one conversation", async () => {
    chat.conversation.mockResolvedValue({ conversation: {}, messages: [], nextBefore: null });
    const res = await one.GET(request(`${BASE}/${ID}?before=40&limit=20`), withId());
    expect(res.status).toBe(200);
    expect(chat.conversation).toHaveBeenCalledExactlyOnceWith(ID, { before: 40, limit: 20 });
  });

  it("an id that is not an id is 404 like any conversation that is not yours, and nothing is read", async () => {
    for (const id of ["1", "../other", "6f1c1d2e"]) {
      expect((await one.GET(request(`${BASE}/x`), withId(id))).status).toBe(404);
      expect(
        (await one.PATCH(request(`${BASE}/x`, "PATCH", { pinned: true }), withId(id))).status,
      ).toBe(404);
      expect((await one.DELETE(request(`${BASE}/x`, "DELETE"), withId(id))).status).toBe(404);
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

  it("a `before` that is not a positive whole number is 422", async () => {
    for (const before of ["0", "-3", "x"])
      expect((await one.GET(request(`${BASE}/${ID}?before=${before}`), withId())).status).toBe(422);
    expect(chat.conversation).not.toHaveBeenCalled();
  });

  it("PATCH passes on a trimmed title, pinned or both, and nothing else", async () => {
    chat.update.mockResolvedValue({ id: ID, title: "Lamb" });
    const res = await one.PATCH(
      request(`${BASE}/${ID}`, "PATCH", { title: "  Lamb ", pinned: true, userId: "someone" }),
      withId(),
    );
    expect(res.status).toBe(200);
    expect(chat.update).toHaveBeenCalledExactlyOnceWith(ID, { title: "Lamb", pinned: true });
    for (const body of [{}, { title: " " }, { title: "a".repeat(81) }, { pinned: "yes" }]) {
      const bad = await one.PATCH(request(`${BASE}/${ID}`, "PATCH", body), withId());
      expect(bad.status, JSON.stringify(body)).toBe(422);
    }
    expect(chat.update).toHaveBeenCalledTimes(1);
  });

  it("DELETE answers 204, also the second time", async () => {
    chat.remove.mockResolvedValue(undefined);
    for (let i = 0; i < 2; i++) {
      const res = await one.DELETE(request(`${BASE}/${ID}`, "DELETE", undefined, own), withId());
      expect(res.status).toBe(204);
    }
    expect(chat.remove).toHaveBeenCalledTimes(2);
  });

  it("a failure is logged without a word of the request", async () => {
    chat.update.mockRejectedValue(new Error("database down"));
    const res = await one.PATCH(
      request(`${BASE}/${ID}`, "PATCH", { title: "Dinner for Anna's birthday" }),
      withId(),
    );
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("Anna");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("Anna");
  });
});
