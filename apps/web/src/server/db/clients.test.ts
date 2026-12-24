import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The real @supabase/ssr behind createCookieClient; Next's cookie store and Supabase Auth's HTTP answers are faked.
const store = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  writes: [] as { name: string; value: string; options: Record<string, unknown> }[],
  request: new Map<string, string>(),
  cookies: {} as object,
}));
const newRequest = () => {
  store.cookies = {
    getAll: () => [...store.jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      store.writes.push({ name, value, options });
      store.jar.set(name, value);
    },
  };
};
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => store.request.get(name) ?? null }),
  // one object for the whole request, as Next's cookies() answers
  cookies: async () => store.cookies,
}));
vi.mock("@/server/env", () => ({
  getServerEnv: () => ({
    supabaseUrl: "https://project.supabase.test",
    supabasePublishableKey: "sb_publishable_test",
  }),
}));

const { createCookieClient } = await import("./clients");
const { sessionWrittenThisRequest } = await import("./session-writes");

const b64 = (text: string) => Buffer.from(text).toString("base64url");
const USER = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
};
const exp = () => Math.floor(Date.now() / 1000) + 3600;
/** A session whose user is long enough to take two cookies; the same length before and after a refresh. */
const big = (expiresAt: number, refresh: string) => ({
  access_token: [
    b64(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    b64(
      JSON.stringify({ sub: USER.id, role: "authenticated", aud: "authenticated", exp: expiresAt }),
    ),
    b64("signature"),
  ].join("."),
  token_type: "bearer",
  expires_in: 3600,
  expires_at: expiresAt,
  refresh_token: refresh,
  user: { ...USER, user_metadata: { note: "x".repeat(3500) } },
});
const chunks = (value: object) => {
  const encoded = "base64-" + b64(JSON.stringify(value));
  const out: { name: string; value: string }[] = [];
  for (let at = 0, i = 0; at < encoded.length; at += 3180, i++)
    out.push({ name: `sb-project-auth-token.${i}`, value: encoded.slice(at, at + 3180) });
  return out;
};
const jwt = () =>
  [
    b64(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    b64(JSON.stringify({ sub: USER.id, role: "authenticated", aud: "authenticated", exp: exp() })),
    b64("signature"),
  ].join(".");

// The clock stands still (the timers do not): the faked answer and what a test expects of it both take the hour from
// now, and a second that passed in between made them differ.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T12:00:00.900Z") });
  store.jar.clear();
  store.writes.length = 0;
  newRequest();
  store.request = new Map([
    ["x-forwarded-proto", "https"],
    ["host", "cellr.example"],
  ]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/auth/v1/user")) return Response.json(USER);
      if (url.includes("/auth/v1/logout")) return new Response(null, { status: 204 });
      if (url.includes("/auth/v1/token")) return Response.json(big(exp(), "refresh-2"));
      return new Response("not faked", { status: 500 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("createCookieClient", () => {
  it("notes a session write for this request only, so its answer is sent private, no-store", async () => {
    const db = await createCookieClient();
    expect(await sessionWrittenThisRequest()).toBe(false);
    await db.auth.setSession({ access_token: jwt(), refresh_token: "refresh-1" });
    expect(await sessionWrittenThisRequest()).toBe(true);
    newRequest(); // the next request starts with nothing written
    expect(await sessionWrittenThisRequest()).toBe(false);
  });

  it("writes the session cookies HttpOnly when a session is set (sign-in)", async () => {
    const db = await createCookieClient();
    const { error } = await db.auth.setSession({ access_token: jwt(), refresh_token: "refresh-1" });
    expect(error).toBeNull();
    const session = store.writes.filter((write) => write.name.startsWith("sb-project-auth-token"));
    expect(session.length).toBeGreaterThan(0);
    for (const write of session) {
      expect(write.options).toMatchObject({
        httpOnly: true,
        secure: true,
        path: "/",
        sameSite: "lax",
      });
    }
  });

  it("over plain http on localhost (next dev, the e2e runs) the cookies are HttpOnly but not Secure", async () => {
    store.request = new Map([
      ["x-forwarded-proto", "http"],
      ["host", "localhost:3000"],
    ]);
    const db = await createCookieClient();
    await db.auth.setSession({ access_token: jwt(), refresh_token: "refresh-1" });
    const session = store.writes.filter((write) => write.name.startsWith("sb-project-auth-token"));
    expect(session.length).toBeGreaterThan(0);
    for (const write of session)
      expect(write.options).toMatchObject({ httpOnly: true, secure: false });
  });

  it("a refresh writes the whole session again, the chunk it did not change included, with this refresh's value", async () => {
    const before = chunks(big(Math.floor(Date.now() / 1000) - 10, "refresh-1"));
    expect(before.length).toBe(2);
    for (const { name, value } of before) store.jar.set(name, value);
    const db = await createCookieClient();
    await db.auth.getSession(); // expired: renewed, and written through setAll
    const after = chunks(big(exp(), "refresh-2"));
    const [, tail] = after as [(typeof after)[0], (typeof after)[0]];
    expect(tail.value).toBe(before[1]!.value); // unchanged by the refresh: @supabase/ssr alone would skip it
    const written = store.writes.filter((write) => write.name.startsWith("sb-project-auth-token"));
    expect(written.map(({ name, value }) => ({ name, value }))).toEqual(
      expect.arrayContaining(after),
    );
    for (const write of written)
      expect(write.options).toMatchObject({ httpOnly: true, secure: true });
  });

  it("removes them with the same path on sign-out, so the browser drops the cookie it has", async () => {
    const db = await createCookieClient();
    await db.auth.setSession({ access_token: jwt(), refresh_token: "refresh-1" });
    store.writes.length = 0;
    await db.auth.signOut();
    const removed = store.writes.filter((write) => write.name.startsWith("sb-project-auth-token"));
    expect(removed.length).toBeGreaterThan(0);
    for (const write of removed) expect(write.options).toMatchObject({ path: "/", maxAge: 0 });
  });
});
