import { afterEach, describe, expect, it, vi } from "vitest";
import { ERROR_MESSAGES } from "@cellr/domain";
import {
  api,
  ApiError,
  bindClientHousehold,
  bindClientPerson,
  checkMessage,
  clientHeaders,
  errorMessage,
  limitOf,
} from "./api";

const respond = (status: number, body?: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status })),
  );

afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("returns parsed JSON and sends JSON bodies", async () => {
    respond(200, { ok: true });
    expect(await api.post("/x", { a: 1 })).toEqual({ ok: true });
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe("/api/v1/x");
    expect(init).toMatchObject({ method: "POST", credentials: "same-origin", body: '{"a":1}' });
    expect((init?.headers as Record<string, string>)["content-type"]).toBe("application/json");
  });
  it("says on every request that it asks for AI consent itself, JSON, a photo or none", async () => {
    respond(200, {});
    await api.post("/x", { a: 1 });
    const form = new FormData();
    form.set("photo", new Blob(["x"]));
    await api.post("/scans", form);
    await api.get("/x");
    for (const [, init] of vi.mocked(fetch).mock.calls)
      expect((init?.headers as Record<string, string>)["x-cellr-ai-consent"]).toBe("1");
  });
  it("says whose screens it shows on every request, once it knows, a photo too", async () => {
    respond(200, {});
    await api.get("/x");
    let person: string | null = "person-a";
    const unbind = bindClientPerson(
      () => person,
      () => {},
    );
    const form = new FormData();
    form.set("photo", new Blob(["x"]));
    await api.upload("/scans", form);
    await api.post("/sommelier", { messages: [] });
    person = null;
    await api.get("/me");
    unbind();
    await api.get("/x");
    const sent = vi
      .mocked(fetch)
      .mock.calls.map(([, init]) => (init?.headers as Record<string, string>)["x-cellr-person"]);
    expect(sent).toEqual([undefined, "person-a", "person-a", undefined, undefined]);
    expect(clientHeaders()).toEqual({ "x-cellr-ai-consent": "1" });
  });
  it("starts over when the server says someone else is signed in now (by its code, never its sentence), only then", async () => {
    const otherPerson = vi.fn();
    const unbind = bindClientPerson(() => "person-a", otherPerson);
    const other = "You are signed in as someone else now. Look at your choice about the AI again.";
    // another 409, even with the same sentence: not this
    respond(409, { error: { code: "CONFLICT", message: other } });
    await expect(api.get("/x")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(otherPerson).not.toHaveBeenCalled();
    respond(409, { error: { code: "PERSON_CHANGED", message: other } });
    await expect(api.post("/sommelier", {})).rejects.toMatchObject({ code: "PERSON_CHANGED" });
    expect(otherPerson).toHaveBeenCalledTimes(1);
    unbind();
    // a request that said nobody (not bound): the screen shows the error, nothing else happens
    await expect(api.get("/x")).rejects.toMatchObject({ code: "PERSON_CHANGED" });
    expect(otherPerson).toHaveBeenCalledTimes(1);
  });
  it("returns undefined for 204", async () => {
    respond(204);
    expect(await api.delete("/x")).toBeUndefined();
  });
  it("turns an error envelope into an ApiError with its code", async () => {
    respond(409, { error: { code: "CONFLICT", message: "custom", retryable: false } });
    await expect(api.get("/x")).rejects.toMatchObject({
      name: "ApiError",
      code: "CONFLICT",
      serverMessage: "custom",
      retryable: false,
    });
  });
  it("keeps which limit refused a request, and when to try again", async () => {
    const limit = { name: "uploads", max: 500, windowSeconds: 3600, retryAfterSeconds: 120 };
    respond(429, { error: { code: "RATE_LIMITED", message: "x", retryable: true, limit } });
    const error = await api.post("/scans", {}).catch((e: unknown) => e);
    expect(limitOf(error)).toEqual(limit);
  });
  it("ignores limit details that are malformed, or on another error", async () => {
    respond(429, {
      error: {
        code: "RATE_LIMITED",
        message: "x",
        retryable: true,
        limit: { name: "<b>", max: -1 },
      },
    });
    expect(limitOf(await api.get("/x").catch((e: unknown) => e))).toBeNull();
    respond(409, {
      error: {
        code: "CONFLICT",
        message: "x",
        retryable: false,
        limit: { name: "scans", max: 1, windowSeconds: 1, retryAfterSeconds: 1 },
      },
    });
    expect(limitOf(await api.get("/x").catch((e: unknown) => e))).toBeNull();
    expect(limitOf(new Error("plain"))).toBeNull();
  });
  it.each([404, 413, 429, 500, 502, 504])(
    "the hosting platform's own %i has our shape, not our words: INTERNAL, and its sentence is not shown",
    async (status) => {
      respond(status, { error: { code: String(status), message: "A platform's sentence" } });
      const error = await api.post("/x", {}).catch((e: unknown) => e);
      expect(error).toMatchObject({
        code: "INTERNAL",
        serverMessage: null,
        retryable: status >= 500,
      });
    },
  );
  it("copes with a non-JSON error body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>bad gateway</html>", { status: 502 })),
    );
    await expect(api.get("/x")).rejects.toMatchObject({ code: "INTERNAL", retryable: true });
  });
  it("reports a network failure as NETWORK, retryable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))),
    );
    await expect(api.get("/x")).rejects.toMatchObject({ code: "NETWORK", retryable: true });
  });
});

describe("errorMessage", () => {
  it("names a limit with words of its own wherever the error is shown, and leaves other limits generic", () => {
    const t = (k: string) => k;
    const hourly = (name: string) =>
      new ApiError("RATE_LIMITED", ERROR_MESSAGES.RATE_LIMITED, true, {
        name,
        max: 1,
        windowSeconds: 3600,
        retryAfterSeconds: null,
      });
    expect(errorMessage(hourly("uploads"), t, ERROR_MESSAGES)).toBe("errors.limit.short.uploads");
    expect(errorMessage(hourly("insights"), t, ERROR_MESSAGES)).toBe("errors.limit.short.insights");
    expect(errorMessage(hourly("sign_in_code"), t, ERROR_MESSAGES)).toBe(
      "errors.limit.short.sign_in_code",
    );
    expect(errorMessage(hourly("sign_in_check"), t, ERROR_MESSAGES)).toBe(
      "errors.limit.short.sign_in_check",
    );
    expect(errorMessage(hourly("events"), t, ERROR_MESSAGES)).toBe("errors.RATE_LIMITED");
  });
  const t = (key: string) => `T(${key})`;
  it("translates by code when the server only sent the stock sentence", () => {
    const e = new ApiError("RATE_LIMITED", ERROR_MESSAGES.RATE_LIMITED, true);
    expect(errorMessage(e, t, ERROR_MESSAGES)).toBe("T(errors.RATE_LIMITED)");
  });
  it("keeps custom server wording it doesn't know", () => {
    const e = new ApiError("CONFLICT", "You're the last owner.", false);
    expect(errorMessage(e, t, ERROR_MESSAGES)).toBe("You're the last owner.");
  });
  it("translates a server sentence it knows", () => {
    const e = new ApiError(
      "CONFLICT",
      "You're the last owner. Delete the household instead, or hand it over first.",
      false,
    );
    expect(errorMessage(e, t, ERROR_MESSAGES)).toBe("T(errors.known.lastOwner)");
  });
  it("translates a form check, or falls back to the general sentence", () => {
    expect(checkMessage([{ message: "Give your household a name." }], t)).toBe(
      "T(errors.known.householdName)",
    );
    expect(
      checkMessage([{ message: "Too small: expected string to have >=1 characters" }], t),
    ).toBe("T(errors.VALIDATION)");
    expect(checkMessage([], t)).toBe("T(errors.VALIDATION)");
  });
  it("handles network failures and unknown errors kindly", () => {
    expect(errorMessage(new ApiError("NETWORK", "", true), t, ERROR_MESSAGES)).toBe(
      "T(errors.network)",
    );
    expect(errorMessage(new Error("boom"), t, ERROR_MESSAGES)).toBe("T(errors.INTERNAL)");
  });
});

describe("the household a write is meant for (x-cellr-household, R-NAT-7)", () => {
  const HOUSE = "6f1c2f5e-0c7a-4d43-9a54-1b2c3d4e5f60";
  const sentHousehold = () =>
    vi
      .mocked(fetch)
      .mock.calls.map(([, init]) => (init?.headers as Record<string, string>)["x-cellr-household"]);

  it("names the household the screens show on every write into it, a photo and a new route too; never on a read or a write about the person", async () => {
    respond(200, {});
    await api.post("/bottles", {}); // nothing bound yet: as a client from before
    const unbind = bindClientHousehold(
      () => HOUSE,
      () => {},
    );
    const form = new FormData();
    form.set("photo", new Blob(["x"]));
    await api.upload("/scans", form);
    await api.patch("/bottles/b1", { action: "open" });
    await api.put("/wines/w1/favorite", { favorite: true });
    await api.delete("/wishlist/x1");
    await api.post("/a-route-added-later", {});
    await api.get("/cellar");
    await api.patch("/me", { locale: "nl" });
    await api.put("/households/active", { householdId: HOUSE });
    await api.post("/feedback", { text: "x" });
    unbind();
    await api.post("/bottles", {});
    expect(sentHousehold()).toEqual([
      undefined,
      HOUSE,
      HOUSE,
      HOUSE,
      HOUSE,
      HOUSE,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("a refusal for another household is told, thrown with its code, and not retried; another conflict is not told", async () => {
    const changed = vi.fn();
    const unbind = bindClientHousehold(() => HOUSE, changed);
    respond(409, {
      error: {
        code: "HOUSEHOLD_CHANGED",
        message: ERROR_MESSAGES.HOUSEHOLD_CHANGED,
        retryable: false,
      },
    });
    const error = await api.post("/bottles", {}).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "HOUSEHOLD_CHANGED", retryable: false });
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledTimes(1);
    respond(409, { error: { code: "CONFLICT", message: "That spot was just taken." } });
    await api.post("/bottles", {}).catch(() => undefined);
    expect(changed).toHaveBeenCalledTimes(1);
    unbind();
  });

  it("its sentence is the translated one, never the server's English", () => {
    const t = (key: string) => `t:${key}`;
    const error = new ApiError("HOUSEHOLD_CHANGED", ERROR_MESSAGES.HOUSEHOLD_CHANGED, false);
    expect(errorMessage(error, t as never, ERROR_MESSAGES)).toBe("t:errors.HOUSEHOLD_CHANGED");
  });
});
