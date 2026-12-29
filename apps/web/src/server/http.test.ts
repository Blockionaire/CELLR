import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  BottleYearSchema,
  DomainError,
  ERROR_MESSAGES,
  FUTURE_VINTAGE,
  latestVintage,
} from "@cellr/domain";

// Stands in for resolveSession: a well-formed bearer is resolved by the token, anything else by the cookie session
// (x-test-via forces the answer, to test what authed does if that ever stops being true).
vi.mock("./context", async () => {
  const { parseBearer } = await import("./db/session");
  return {
    requireContext: vi.fn(async (request?: Request) => {
      if (request?.headers.get("x-test-anon")) throw new DomainError("UNAUTHENTICATED");
      const forced = request?.headers.get("x-test-via") as "cookie" | "bearer" | null | undefined;
      const via =
        forced ?? (parseBearer(request?.headers.get("authorization")) ? "bearer" : "cookie");
      return { userId: "u1", email: "a@b.co", db: {}, via };
    }),
  };
});

// Whether this request wrote a session cookie (server/db/session-writes.ts); false unless a test says otherwise.
// `asked` counts how often an answer was checked for one (each answer that went through sent()).
const sessionWrite = vi.hoisted(() => ({ written: false, asked: 0 }));
vi.mock("./db/session-writes", () => ({
  sessionWrittenThisRequest: async () => {
    sessionWrite.asked++;
    return sessionWrite.written;
  },
}));

// Stands in for the cellar repository of the household check: the active household of the person, by the services'
// own rule (ACTIVE, unless a test says otherwise).
const ACTIVE = "3f2b8c1e-5d4a-4c6b-9e7f-1a2b3c4d5e6f";
const OTHER = "7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d";
const { activeHousehold } = vi.hoisted(() => ({
  activeHousehold: vi.fn<(userId: string) => Promise<{ id: string; currency: string } | null>>(
    async () => ({ id: "3f2b8c1e-5d4a-4c6b-9e7f-1a2b3c4d5e6f", currency: "EUR" }),
  ),
}));
vi.mock("./cellar/repository", () => ({
  createCellarRepository: vi.fn(() => ({ getActiveHousehold: activeHousehold })),
}));

import {
  authed,
  checkOrigin,
  confirmsPerson,
  created,
  errorResponse,
  imageResponse,
  MAX_BODY_BYTES,
  open,
  readForm,
  readJson,
} from "./http";
import { demoOriginsIn } from "@/lib/demo-origins";

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://cellr.test/api/v1/x", {
    method: "POST",
    headers: {
      host: "cellr.test",
      origin: "https://cellr.test",
      "content-type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("checkOrigin (CSRF)", () => {
  it("lets safe methods through without an origin", () => {
    expect(() => checkOrigin(new Request("https://cellr.test/x", { method: "GET" }))).not.toThrow();
  });
  it("accepts same-origin mutations", () => {
    expect(() => checkOrigin(post({}))).not.toThrow();
  });
  it("honours x-forwarded-host (reverse proxies)", () => {
    expect(() =>
      checkOrigin(post({}, { host: "internal:3000", "x-forwarded-host": "cellr.test" })),
    ).not.toThrow();
  });
  it("rejects a cross-site origin", () => {
    expect(() => checkOrigin(post({}, { origin: "https://evil.test" }))).toThrow(DomainError);
  });
  it("rejects a mutation with no origin (cookie-authenticated CSRF)", () => {
    const req = new Request("https://cellr.test/x", {
      method: "POST",
      headers: { host: "cellr.test" },
    });
    expect(() => checkOrigin(req)).toThrow(DomainError);
  });
  it("rejects a malformed origin", () => {
    expect(() => checkOrigin(post({}, { origin: "not a url" }))).toThrow(DomainError);
  });
  it("rejects a look-alike host", () => {
    expect(() => checkOrigin(post({}, { origin: "https://cellr.test.evil.test" }))).toThrow(
      DomainError,
    );
  });
  // The bearer exemption is granted by `authed` alone (below), never by checkOrigin: the sign-in routes and the admin
  // forms call it too, and a bearer header changes nothing about whom they act for. Every header here is a well-formed
  // bearer, the kind checkOrigin used to exempt (a malformed one never was; see the route wrappers below).
  it.each(["Bearer abc.def.ghi", "bearer x", "BEARER   tok-en_~+/=", "  Bearer x  "])(
    "exempts no bearer token, however well-formed: %j",
    (authorization) => {
      for (const headers of [
        { authorization, host: "cellr.test" },
        { authorization, host: "cellr.test", origin: "https://evil.test" },
      ]) {
        const req = new Request("https://cellr.test/x", { method: "DELETE", headers });
        expect(() => checkOrigin(req), JSON.stringify(headers)).toThrow(DomainError);
      }
      // the same header from our own origin is an ordinary browser request
      expect(() => checkOrigin(post({}, { authorization }))).not.toThrow();
    },
  );
});

/** A server environment for the test (only the variables it names). */
const envOf = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;
/** What a server with those variables trusts. */
const trusted = (vars: Record<string, string>) => demoOriginsIn(envOf(vars));

describe("checkOrigin: the private Codespaces address of the local demo", () => {
  const CODESPACE = "https://my-space-3200.app.github.dev";
  const demoEnv = trusted({ CELLR_DEMO_ORIGINS: CODESPACE });
  // what the Codespaces port forward delivers: the internal host, the browser's external origin
  const forwarded = (origin: string, headers: Record<string, string> = {}) =>
    post({}, { host: "localhost:3200", "x-forwarded-host": "localhost:3200", origin, ...headers });

  it("without the setting, the forwarded request is refused (the reported 403)", () => {
    expect(() => checkOrigin(forwarded(CODESPACE), trusted({}))).toThrow(DomainError);
  });
  it("accepts exactly the configured origin, arriving on loopback", () => {
    expect(() => checkOrigin(forwarded(CODESPACE), demoEnv)).not.toThrow();
    expect(() =>
      checkOrigin(post({}, { host: "127.0.0.1:3200", origin: CODESPACE }), demoEnv),
    ).not.toThrow();
  });
  it("refuses any other github.dev origin, another port, http, a look-alike or a longer origin", () => {
    for (const origin of [
      "https://other-space-3200.app.github.dev",
      "https://my-space-3201.app.github.dev",
      "http://my-space-3200.app.github.dev",
      "https://my-space-3200.app.github.dev.evil.test",
      "https://evil.test",
      "https://my-space-3200.app.github.dev:443/",
      "null",
    ])
      expect(() => checkOrigin(forwarded(origin), demoEnv), origin).toThrow(DomainError);
  });
  it("does not apply when the request did not arrive on loopback (a spoofed or real public host)", () => {
    for (const host of [
      "cellr.app",
      "localhost.evil.test",
      "localhost@evil.test",
      "127.0.0.1.evil.test",
    ])
      expect(
        () => checkOrigin(post({}, { host, "x-forwarded-host": host, origin: CODESPACE }), demoEnv),
        host,
      ).toThrow(DomainError);
  });
  it("is ignored on Vercel Production", () => {
    for (const env of [
      trusted({ CELLR_DEMO_ORIGINS: CODESPACE, VERCEL_ENV: "production" }),
      trusted({
        CELLR_DEMO_ORIGINS: CODESPACE,
        VERCEL_ENV: "preview",
        VERCEL_TARGET_ENV: "production",
      }),
    ])
      expect(() => checkOrigin(forwarded(CODESPACE), env)).toThrow(DomainError);
  });
  it("keeps every other rule: no origin, a malformed one", () => {
    const noOrigin = new Request("https://cellr.test/x", {
      method: "POST",
      headers: { host: "localhost:3200" },
    });
    expect(() => checkOrigin(noOrigin, demoEnv)).toThrow(DomainError);
    expect(() => checkOrigin(forwarded("not a url"), demoEnv)).toThrow(DomainError);
  });
  it("demoOriginsIn takes only exact origins", () => {
    const env = envOf({
      CELLR_DEMO_ORIGINS: ` ${CODESPACE} ,https://*.app.github.dev,https://a.test/path,ftp://a.test,,garbage`,
    });
    expect([...demoOriginsIn(env)]).toEqual([CODESPACE]);
    expect(demoOriginsIn(envOf({})).size).toBe(0);
  });
});

describe("readForm", () => {
  const form = (headers: Record<string, string>) =>
    new Request("https://cellr.test/api/v1/images", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=x", ...headers },
      body: "--x--",
    });

  it("refuses an upload that doesn't say how big it is, or says it is too big", async () => {
    await expect(readForm(form({}), 100)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(readForm(form({ "content-length": "0" }), 100)).rejects.toMatchObject({
      code: "VALIDATION",
    });
    await expect(readForm(form({ "content-length": "101" }), 100)).rejects.toMatchObject({
      code: "UPLOAD_REJECTED",
    });
  });
});

describe("readJson", () => {
  const schema = z.object({ n: z.number().default(1) });
  it("parses and validates", async () => {
    expect(await readJson(post({ n: 5 }), schema)).toEqual({ n: 5 });
  });
  it("applies defaults for an empty body when optional", async () => {
    const req = new Request("https://cellr.test/x", { method: "POST" });
    expect(await readJson(req, schema, { optional: true })).toEqual({ n: 1 });
  });
  it("requires a body unless optional", async () => {
    await expect(
      readJson(new Request("https://cellr.test/x", { method: "POST" }), schema),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("rejects a non-JSON content type", async () => {
    await expect(
      readJson(post("n=1", { "content-type": "text/plain" }), schema),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("rejects malformed JSON", async () => {
    await expect(readJson(post("{nope"), schema)).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("rejects schema violations", async () => {
    await expect(readJson(post({ n: "five" }), schema)).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });
  it("says of a vintage that is still to come that it is the year", async () => {
    const bottle = z.object({ year: BottleYearSchema });
    await expect(readJson(post({ year: latestVintage() + 1 }), bottle)).rejects.toMatchObject({
      code: "VALIDATION",
      message: FUTURE_VINTAGE,
    });
    await expect(readJson(post({ year: 1700 }), bottle)).rejects.toMatchObject({
      message: ERROR_MESSAGES.VALIDATION,
    });
  });
  it("rejects oversized bodies, declared or actual", async () => {
    await expect(
      readJson(post({}, { "content-length": String(MAX_BODY_BYTES + 1) }), schema),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      readJson(post({ pad: "x".repeat(MAX_BODY_BYTES + 10) }), schema),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    // counted in bytes: these are two each
    await expect(
      readJson(post({ pad: "é".repeat(MAX_BODY_BYTES * 0.6) }), schema),
    ).rejects.toMatchObject({ message: "That request is too large." });
  });
  it("says what is too large in the route's own words", async () => {
    const tooLarge = "That is more than we can bring in at once. Try a smaller file.";
    for (const request of [post({}, { "content-length": "100" }), post({ pad: "x".repeat(100) })])
      await expect(readJson(request, schema, { maxBytes: 50, tooLarge })).rejects.toMatchObject({
        message: tooLarge,
      });
  });
});

describe("error responses", () => {
  it("map a DomainError to its status and a human message", async () => {
    const res = errorResponse(new DomainError("RATE_LIMITED", undefined, { retryable: true }));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: { code: "RATE_LIMITED", message: ERROR_MESSAGES.RATE_LIMITED, retryable: true },
    });
  });
  it("say which limit was reached and when to try again", async () => {
    const limit = { name: "uploads", max: 500, windowSeconds: 3600, retryAfterSeconds: 754 };
    const res = errorResponse(
      new DomainError("RATE_LIMITED", undefined, { retryable: true, limit }),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("754");
    expect(await res.json()).toEqual({
      error: { code: "RATE_LIMITED", message: ERROR_MESSAGES.RATE_LIMITED, retryable: true, limit },
    });
    const unknown = errorResponse(
      new DomainError("RATE_LIMITED", undefined, { limit: { ...limit, retryAfterSeconds: null } }),
    );
    expect(unknown.headers.get("Retry-After")).toBeNull();
  });
  it("hide the details of unexpected errors", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse(new Error("password=hunter2 at db.internal:5432"));
    const body = JSON.stringify(await res.json());
    expect(res.status).toBe(500);
    expect(body).not.toMatch(/hunter2|db\.internal/);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
  it("are never cacheable", () => {
    expect(errorResponse(new DomainError("NOT_FOUND")).headers.get("cache-control")).toBe(
      "private, no-store",
    );
  });
});

describe("route wrappers", () => {
  const ctxFor = (id = "abc") => ({ params: Promise.resolve({ id }) });

  describe("an answer that carries a session cookie written in this request is never cached", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const image = authed<{ id: string }>(async () => imageResponse(bytes));
    const get = () => image(new Request("https://cellr.test/x"), ctxFor());

    it("an image without a cookie change keeps its private caching", async () => {
      sessionWrite.written = false;
      expect((await get()).headers.get("Cache-Control")).toBe(
        "private, max-age=31536000, immutable",
      );
    });

    it("the same image with a renewed session cookie is private, no-store", async () => {
      sessionWrite.written = true;
      try {
        expect((await get()).headers.get("Cache-Control")).toBe("private, no-store");
      } finally {
        sessionWrite.written = false;
      }
    });

    it("also a refusal, a sign-in route's answer and one whose headers cannot change", async () => {
      sessionWrite.written = true;
      try {
        const refused = await authed<{ id: string }>(async () => {
          throw new DomainError("NOT_FOUND");
        })(new Request("https://cellr.test/x"), ctxFor());
        expect(refused.status).toBe(404);
        expect(refused.headers.get("Cache-Control")).toBe("private, no-store");
        const signIn = await open<{ id: string }>(async () =>
          Response.redirect("https://cellr.test/", 303),
        )(new Request("https://cellr.test/x"), ctxFor());
        expect(signIn.status).toBe(303);
        expect(signIn.headers.get("location")).toBe("https://cellr.test/");
        expect(signIn.headers.get("Cache-Control")).toBe("private, no-store");
      } finally {
        sessionWrite.written = false;
      }
    });

    it("a picture that is never kept (an avatar, a household's own) is private, no-store", () => {
      // one that stands in for a better one is kept for a day; what may not be kept at all still is not
      expect(imageResponse(bytes, { forNow: true }).headers.get("Cache-Control")).toBe(
        "private, max-age=86400",
      );
      expect(
        imageResponse(bytes, { forNow: true, noStore: true }).headers.get("Cache-Control"),
      ).toBe("private, no-store");
      expect(imageResponse(bytes, { noStore: true }).headers.get("Cache-Control")).toBe(
        "private, no-store",
      );
    });
  });

  it("authed: returns JSON for plain results", async () => {
    const handler = authed<{ id: string }>(async ({ ctx, params }) => ({
      user: ctx.userId,
      id: params.id,
    }));
    const res = await handler(new Request("https://cellr.test/x"), ctxFor("42"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: "u1", id: "42" });
  });
  it("authed: 204 for undefined, passes a Response through", async () => {
    expect(
      (
        await authed<{ id: string }>(async () => undefined)(
          new Request("https://cellr.test/x"),
          ctxFor(),
        )
      ).status,
    ).toBe(204);
    expect(
      (
        await authed<{ id: string }>(async () => created({ id: 1 }))(
          new Request("https://cellr.test/x"),
          ctxFor(),
        )
      ).status,
    ).toBe(201);
  });
  it("authed: 401 when nobody is signed in, and the handler never runs", async () => {
    const run = vi.fn();
    const res = await authed<{ id: string }>(async () => run())(
      new Request("https://cellr.test/x", { headers: { "x-test-anon": "1" } }),
      ctxFor(),
    );
    expect(res.status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });
  it("authed: CSRF check runs before anything else", async () => {
    const run = vi.fn();
    const res = await authed<{ id: string }>(async () => run())(
      post({}, { origin: "https://evil.test" }),
      ctxFor(),
    );
    expect(res.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });
  it("authed: a thrown DomainError becomes its HTTP error", async () => {
    const res = await authed<{ id: string }>(async () => {
      throw new DomainError("CONFLICT", "nope");
    })(new Request("https://cellr.test/x"), ctxFor());
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe("nope");
  });
  it("authed: startedAt is when the request came in, before the sign-in and the household check", async () => {
    let t = 1_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => t);
    activeHousehold.mockImplementationOnce(async () => {
      t += 3_000; // a slow database
      return { id: ACTIVE, currency: "EUR" };
    });
    try {
      const res = await authed(async ({ startedAt }) => ({ startedAt, now: t }))(
        post({}, { "x-cellr-household": ACTIVE }),
        { params: Promise.resolve({}) },
      );
      expect(await res.json()).toEqual({ startedAt: 1_000, now: 4_000 });
    } finally {
      clock.mockRestore();
    }
  });
  it("open: does not require a session but still checks the origin", async () => {
    const handler = open<{ id: string }>(async () => ({ ok: true }));
    expect((await handler(post({}), ctxFor())).status).toBe(200);
    expect((await handler(post({}, { origin: "https://evil.test" }), ctxFor())).status).toBe(403);
  });
});

describe("route wrappers: who is exempt from the origin check", () => {
  const ctxFor = () => ({ params: Promise.resolve({}) });
  const crossSite = (authorization: string, extra: Record<string, string> = {}) =>
    post({}, { authorization, origin: "https://evil.test", ...extra });
  const native = (authorization: string) =>
    new Request("https://cellr.test/x", { method: "POST", headers: { authorization } });

  it("authed: a native client with a well-formed bearer and no Origin is resolved by its token", async () => {
    const res = await authed(async ({ ctx }) => ({ via: ctx.via }))(
      native("Bearer abc.def.ghi"),
      ctxFor(),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ via: "bearer" });
  });
  it("authed: a malformed bearer is no token authentication, so it is origin-checked", async () => {
    const run = vi.fn();
    for (const authorization of ["Bearer a b", "Bearer <script>", "Bearer"]) {
      expect((await authed(async () => run())(crossSite(authorization), ctxFor())).status).toBe(
        403,
      );
      expect((await authed(async () => run())(native(authorization), ctxFor())).status).toBe(403);
    }
    expect(run).not.toHaveBeenCalled();
  });
  it("authed: the exemption needs the token to be what resolved the request", async () => {
    const run = vi.fn();
    const res = await authed(async () => run())(
      crossSite("Bearer abc.def.ghi", { "x-test-via": "cookie" }),
      ctxFor(),
    );
    expect(res.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });
  it("open: a bearer header, well-formed or not, never exempts a sign-in route", async () => {
    const run = vi.fn(async () => ({ ok: true }));
    for (const authorization of ["Bearer abc.def.ghi", "Bearer x"]) {
      expect((await open(run)(crossSite(authorization), ctxFor())).status).toBe(403);
      expect((await open(run)(native(authorization), ctxFor())).status).toBe(403);
    }
    expect(run).not.toHaveBeenCalled();
  });
});

describe("route wrappers: clients from before consent was asked", () => {
  const ctxFor = () => ({ params: Promise.resolve({}) });
  const get = (headers: Record<string, string> = {}) =>
    new Request("https://cellr.test/x", { headers });
  const unread = async () => ({ result: { outcome: "unread", reason: "consent" } });
  const refused = async () => {
    throw new DomainError("CONSENT_REQUIRED");
  };

  it("a client that knows consent gets the reason and the 403 as they are", async () => {
    const knows = { "x-cellr-ai-consent": "1" };
    expect(await (await authed(unread)(get(knows), ctxFor())).json()).toEqual({
      result: { outcome: "unread", reason: "consent" },
    });
    const res = await authed(refused)(get(knows), ctxFor());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatchObject({
      code: "CONSENT_REQUIRED",
      message: ERROR_MESSAGES.CONSENT_REQUIRED,
    });
  });

  it("an older client hears the AI is off, and a 403 that says to reload or update", async () => {
    expect(await (await authed(unread)(get(), ctxFor())).json()).toEqual({
      result: { outcome: "unread", reason: "ai-off" },
    });
    const res = await authed(refused)(get({ "x-cellr-ai-consent": "0" }), ctxFor());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatchObject({
      code: "CONSENT_REQUIRED",
      message: expect.stringMatching(/Reload the page, or update the app/),
    });
  });

  it("other refusals, and answers without the reason, are the same for every client", async () => {
    const other = await authed(async () => {
      throw new DomainError("CONFLICT");
    })(get(), ctxFor());
    expect((await other.json()).error.message).toBe(ERROR_MESSAGES.CONFLICT);
    expect(await (await authed(async () => ({ reason: "limit" }))(get(), ctxFor())).json()).toEqual(
      { reason: "limit" },
    );
  });
});

describe("route wrappers: the person a client's screens belong to (x-cellr-person)", () => {
  const ctxFor = () => ({ params: Promise.resolve({}) });
  const get = (headers: Record<string, string> = {}) =>
    new Request("https://cellr.test/x", { headers });

  it("the signed-in person, or no header (a client from before): the route runs", async () => {
    const run = vi.fn(async ({ request }: { request: Request }) => ({
      confirmed: confirmsPerson(request),
    }));
    expect(await (await authed(run)(get({ "x-cellr-person": "u1" }), ctxFor())).json()).toEqual({
      confirmed: true,
    });
    expect(await (await authed(run)(get(), ctxFor())).json()).toEqual({ confirmed: false });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("someone else (another account signed in since, in this browser): 409, before the route runs", async () => {
    const run = vi.fn(async () => ({ ok: true }));
    for (const person of ["u2", "", "U1"]) {
      const res = await authed(run)(get({ "x-cellr-person": person }), ctxFor());
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatchObject({
        code: "PERSON_CHANGED",
        message: "You are signed in as someone else now. Look at your choice about the AI again.",
      });
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("is checked against the verified session, the bearer of a native client too", async () => {
    const run = vi.fn(async () => ({ ok: true }));
    const native = (person: string) =>
      new Request("https://cellr.test/x", {
        headers: { authorization: "Bearer abc.def.ghi", "x-cellr-person": person },
      });
    expect((await authed(run)(native("u1"), ctxFor())).status).toBe(200);
    expect((await authed(run)(native("u2"), ctxFor())).status).toBe(409);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("a refusal in a request that also renewed the session is private, no-store, like every answer", async () => {
    const run = vi.fn(async () => ({ ok: true }));
    sessionWrite.written = true;
    try {
      // the refusal and the older-client answers each go through sent(), which marks a renewed cookie no-store
      const before = sessionWrite.asked;
      const answers = [
        authed(run)(get({ "x-cellr-person": "u2", "x-cellr-ai-consent": "1" }), ctxFor()),
        authed(run)(get({ "x-cellr-person": "u2" }), ctxFor()), // an older client, refused as well
        authed(async () => {
          throw new DomainError("CONSENT_REQUIRED");
        })(get({ "x-cellr-person": "u1" }), ctxFor()), // the older client's 403
        authed(async () => imageResponse(new Uint8Array([1])))(get(), ctxFor()), // passed through as is
      ] as const;
      const [changed, olderChanged, olderConsent, image] = await Promise.all(answers);
      expect(sessionWrite.asked - before).toBe(4);
      expect([changed.status, olderChanged.status, olderConsent.status, image.status]).toEqual([
        409, 409, 403, 200,
      ]);
      for (const res of [changed, olderChanged, olderConsent, image])
        expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      expect((await changed.json()).error.code).toBe("PERSON_CHANGED");
      expect(run).not.toHaveBeenCalled();
    } finally {
      sessionWrite.written = false;
    }
  });
});

describe("route wrappers: the household a write is meant for (x-cellr-household)", () => {
  const ctxFor = () => ({ params: Promise.resolve({}) });
  const native = (headers: Record<string, string> = {}) =>
    new Request("https://cellr.test/api/v1/bottles", {
      method: "POST",
      headers: {
        authorization: "Bearer abc.def.ghi",
        "content-type": "application/json",
        ...headers,
      },
      body: "{}",
    });
  const refused = async (res: Response, status: number, code: string) => {
    expect(res.status).toBe(status);
    expect((await res.json()).error.code).toBe(code);
  };

  it("no header (the web, an older app build): the route runs, and nothing extra is read", async () => {
    activeHousehold.mockClear();
    const run = vi.fn(async () => ({ ok: true }));
    expect((await authed(run)(native(), ctxFor())).status).toBe(200);
    expect(run).toHaveBeenCalledTimes(1);
    expect(activeHousehold).not.toHaveBeenCalled();
  });

  it("the active household: the route runs, after one read of the active household for this person", async () => {
    activeHousehold.mockClear();
    const run = vi.fn(async () => ({ ok: true }));
    expect((await authed(run)(native({ "x-cellr-household": ACTIVE }), ctxFor())).status).toBe(200);
    expect(
      (await authed(run)(native({ "x-cellr-household": ACTIVE.toUpperCase() }), ctxFor())).status,
    ).toBe(200);
    expect(run).toHaveBeenCalledTimes(2);
    expect(activeHousehold).toHaveBeenCalledTimes(2);
    expect(activeHousehold).toHaveBeenCalledWith("u1");
  });

  it("another household (switched elsewhere since), or none: 409, before the route runs", async () => {
    const run = vi.fn(async () => ({ ok: true }));
    await refused(
      await authed(run)(native({ "x-cellr-household": OTHER }), ctxFor()),
      409,
      "HOUSEHOLD_CHANGED",
    );
    activeHousehold.mockResolvedValueOnce(null);
    await refused(
      await authed(run)(native({ "x-cellr-household": ACTIVE }), ctxFor()),
      409,
      "HOUSEHOLD_CHANGED",
    );
    expect(run).not.toHaveBeenCalled();
  });

  it("not a household id: 422, before anything is read", async () => {
    activeHousehold.mockClear();
    const run = vi.fn(async () => ({ ok: true }));
    for (const value of ["", "h1", ACTIVE.slice(1), `${ACTIVE},${OTHER}`]) {
      await refused(
        await authed(run)(native({ "x-cellr-household": value }), ctxFor()),
        422,
        "VALIDATION",
      );
    }
    expect(run).not.toHaveBeenCalled();
    expect(activeHousehold).not.toHaveBeenCalled();
  });

  it("a request for someone else is refused as that first, whatever household it names", async () => {
    activeHousehold.mockClear();
    const run = vi.fn(async () => ({ ok: true }));
    await refused(
      await authed(run)(native({ "x-cellr-person": "u2", "x-cellr-household": OTHER }), ctxFor()),
      409,
      "PERSON_CHANGED",
    );
    expect(activeHousehold).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it("a failed read of the active household refuses the request too (never runs it unchecked)", async () => {
    const run = vi.fn(async () => ({ ok: true }));
    activeHousehold.mockRejectedValueOnce(
      new DomainError("INTERNAL", undefined, { retryable: true }),
    );
    expect((await authed(run)(native({ "x-cellr-household": ACTIVE }), ctxFor())).status).toBe(500);
    expect(run).not.toHaveBeenCalled();
  });
});
