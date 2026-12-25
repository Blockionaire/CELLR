import { NextRequest, type NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The proxy with the real @supabase/ssr and auth-js; only Supabase Auth's HTTP answers are faked.
vi.mock("@/lib/public-env", () => ({
  getPublicEnv: () => ({
    supabaseUrl: "https://project.supabase.test",
    supabasePublishableKey: "sb_publishable_test",
  }),
  isDevelopment: () => false,
}));
vi.mock("@/server/env", () => ({ getAdminAllowlist: () => new Set<string>() }));

const { config, proxy } = await import("./proxy");

const KEY = "sb-project-auth-token";
/** One clock reading per test: two sessions made in one test must not differ because a second passed in between. */
let now = 0;
const NOW = () => now;
const b64 = (text: string) => Buffer.from(text).toString("base64url");
const userFor = (id: string) => ({
  id,
  aud: "authenticated",
  role: "authenticated",
  email: `${id.slice(-1)}@example.test`,
  // long enough that the session takes two cookies, as a real one with metadata can
  user_metadata: { note: "x".repeat(3500) },
  app_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
});
const A = userFor("00000000-0000-4000-8000-00000000000a");
const B = userFor("00000000-0000-4000-8000-00000000000b");
const jwt = (sub: string, exp: number) =>
  [
    b64(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    b64(JSON.stringify({ sub, role: "authenticated", aud: "authenticated", exp, iat: exp - 3600 })),
    b64("signature"),
  ].join(".");
const session = (user: typeof A, exp: number, refresh = "refresh-1") => ({
  access_token: jwt(user.id, exp),
  token_type: "bearer",
  expires_in: 3600, // the same length before and after a renewal, so the last chunk is unchanged by it
  expires_at: exp,
  refresh_token: refresh,
  user,
});
/** The session as @supabase/ssr stores it: base64url, in chunks of at most 3180 characters. */
const sessionCookies = (value: object) => {
  const encoded = "base64-" + b64(JSON.stringify(value));
  const chunks: { name: string; value: string }[] = [];
  for (let at = 0, i = 0; at < encoded.length; at += 3180, i++)
    chunks.push({ name: `${KEY}.${i}`, value: encoded.slice(at, at + 3180) });
  return chunks;
};
const request = (cookies: { name: string; value: string }[], url = "https://cellr.test/") =>
  new NextRequest(url, {
    headers: { cookie: cookies.map(({ name, value }) => `${name}=${value}`).join("; ") },
  });

/** A browser's cookie jar: applies a response's Set-Cookie (a removal deletes), as a browser does. */
function jar(initial: { name: string; value: string }[]) {
  const cookies = new Map(initial.map(({ name, value }) => [name, value]));
  return {
    cookies,
    apply(response: NextResponse) {
      for (const cookie of response.cookies.getAll()) {
        if (cookie.maxAge === 0 || cookie.value === "") cookies.delete(cookie.name);
        else cookies.set(cookie.name, cookie.value);
      }
    },
    session: () => [...cookies].filter(([name]) => name.startsWith(KEY)),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Auth's answers: who a token belongs to, and the renewal; either can be held back to reorder the answers. */
let auth: {
  user: () => Promise<Response>;
  refresh: () => Promise<Response>;
};
let refreshes = 0;
beforeEach(() => {
  now = Math.floor(Date.now() / 1000);
  refreshes = 0;
  auth = {
    user: async () => Response.json(A),
    refresh: async () => Response.json(session(A, NOW() + 3600, "refresh-2")),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/auth/v1/user")) return auth.user();
      if (url.includes("/auth/v1/token")) {
        refreshes++;
        return auth.refresh();
      }
      return new Response("not faked", { status: 500 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const sessionWrites = (response: NextResponse) =>
  response.cookies.getAll().filter((cookie) => cookie.name.startsWith(KEY));

describe("proxy: session cookies are written only with a real session write", () => {
  it("writes nothing for a signed-in browser whose session is not renewed: old cookies convert at the next write", async () => {
    const response = await proxy(request(sessionCookies(session(A, NOW() + 3600))));
    expect(refreshes).toBe(0);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("a renewal writes the whole session, HttpOnly and Secure, the unchanged chunk with this renewal's value", async () => {
    const sent = sessionCookies(session(A, NOW() + 30)); // within auth-js's refresh margin
    expect(sent.length).toBe(2);
    // one expiry for the answer and for what is expected: the clock can reach the next second in between
    const renewal = session(A, NOW() + 3600, "refresh-2");
    auth.refresh = async () => Response.json(renewal);
    const response = await proxy(request(sent));
    expect(refreshes).toBe(1);
    const renewed = sessionCookies(renewal);
    const written = sessionWrites(response);
    expect(written.map(({ name, value }) => ({ name, value }))).toEqual(
      expect.arrayContaining(renewed),
    );
    // the last chunk (the end of the user) is the same after the renewal: @supabase/ssr does not write it, the proxy does
    const [first, last] = sent as [(typeof sent)[0], (typeof sent)[0]];
    expect(response.cookies.get(last.name)?.value).toBe(last.value);
    expect(response.cookies.get(first.name)?.value).not.toBe(first.value);
    for (const cookie of written)
      expect(cookie).toMatchObject({ httpOnly: true, secure: true, path: "/", sameSite: "lax" });
    expect(response.headers.getSetCookie().every((line) => /;\s*HttpOnly/i.test(line))).toBe(true);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("over plain http on localhost the cookies are not Secure (next dev, the e2e runs)", async () => {
    const response = await proxy(
      request(sessionCookies(session(A, NOW() + 30)), "http://localhost:3000/"),
    );
    const written = sessionWrites(response);
    expect(written.length).toBeGreaterThan(0);
    for (const cookie of written) expect(cookie).toMatchObject({ httpOnly: true, secure: false });
  });

  it("a redirect that carries a renewal is never cached either", async () => {
    const response = await proxy(
      request(sessionCookies(session(A, NOW() + 30)), "https://cellr.test/sign-in"),
    );
    expect(response.status).toBe(307);
    expect(sessionWrites(response).length).toBeGreaterThan(0);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Security-Policy")).toBeTruthy();
  });

  it("a refused renewal of an expired session clears the cookies on its redirect to /sign-in, never cached", async () => {
    auth.refresh = async () =>
      Response.json(
        { code: "refresh_token_not_found", msg: "Invalid Refresh Token" },
        { status: 400 },
      );
    const response = await proxy(
      request(sessionCookies(session(A, NOW() - 10)), "https://cellr.test/cellar"),
    );
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/sign-in");
    const cleared = sessionWrites(response);
    expect(cleared.length).toBeGreaterThan(0);
    for (const cookie of cleared) expect(cookie).toMatchObject({ value: "", maxAge: 0 });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("the admin 404 for a non-admin keeps a renewal, never cached", async () => {
    const response = await proxy(
      request(sessionCookies(session(A, NOW() + 30)), "https://cellr.test/admin"),
    );
    expect(sessionWrites(response).length).toBeGreaterThan(0);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("writes nothing for a signed-out visitor", async () => {
    const response = await proxy(request([{ name: "locale", value: "nl" }]));
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});

describe("proxy: the front door", () => {
  const rewritten = (response: NextResponse) => response.headers.get("x-middleware-rewrite");

  it("signed out, / is the welcome page, under its own address, with the page's policy and no cookie", async () => {
    const response = await proxy(request([], "https://cellr.test/?lang=nl"));
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(rewritten(response)).toBe("https://cellr.test/welcome?lang=nl");
    expect(response.headers.get("Content-Security-Policy")).toContain("'nonce-");
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("a public page asked for in a language says so to the layout, for <html lang>; nothing else does", async () => {
    const language = async (
      path: string,
      { cookies = [], sent }: { cookies?: { name: string; value: string }[]; sent?: string } = {},
    ) => {
      const asked = request(cookies, "https://cellr.test" + path);
      if (sent) asked.headers.set("x-cellr-page-language", sent);
      const { headers } = await proxy(asked);
      // Next hands the page exactly the request headers named here
      expect(headers.get("x-middleware-override-headers")).toBeTruthy();
      return headers.get("x-middleware-request-x-cellr-page-language");
    };
    expect(await language("/?lang=nl")).toBe("nl");
    expect(await language("/privacy?lang=en")).toBe("en");
    expect(
      await language("/terms?lang=nl", { cookies: sessionCookies(session(A, NOW() + 3600)) }),
    ).toBe("nl");
    // a renewal on the way does not lose it
    expect(
      await language("/support?lang=nl", { cookies: sessionCookies(session(A, NOW() + 30)) }),
    ).toBe("nl");
    for (const path of [
      "/",
      "/privacy",
      "/privacy?lang=de",
      "/privacy?lang=nl&lang=en",
      "/sign-in?lang=nl",
    ])
      expect(await language(path, { sent: "nl" }), path).toBeNull();
    // signed in, "/" is the app, in the person's own language
    expect(
      await language("/?lang=nl", { cookies: sessionCookies(session(A, NOW() + 3600)) }),
    ).toBeNull();
  });

  it("a visitor without a session is answered without asking Supabase anything", async () => {
    await proxy(request([]));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("signed in, / is the app exactly as before", async () => {
    const response = await proxy(request(sessionCookies(session(A, NOW() + 3600))));
    expect(rewritten(response)).toBeNull();
    expect(response.headers.get("location")).toBeNull();
  });

  it("an expired session that cannot be renewed is cleared on the welcome page, never cached", async () => {
    auth.refresh = async () =>
      Response.json({ code: "refresh_token_not_found", msg: "Invalid" }, { status: 400 });
    const response = await proxy(request(sessionCookies(session(A, NOW() - 10))));
    expect(rewritten(response)).toBe("https://cellr.test/welcome");
    const cleared = sessionWrites(response);
    expect(cleared.length).toBeGreaterThan(0);
    for (const cookie of cleared) expect(cookie).toMatchObject({ value: "", maxAge: 0 });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("every other page of the app still goes to sign-in and remembers where", async () => {
    const response = await proxy(request([], "https://cellr.test/cellar?filter=red"));
    expect(response.headers.get("location")).toBe(
      "https://cellr.test/sign-in?next=%2Fcellar%3Ffilter%3Dred",
    );
  });

  it("the welcome page has no address of its own: /welcome leads to /, signed out and signed in", async () => {
    for (const cookies of [[], sessionCookies(session(A, NOW() + 3600))]) {
      const response = await proxy(request(cookies, "https://cellr.test/welcome"));
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("https://cellr.test/");
    }
  });

  it("robots.txt and the sitemap are answered without the proxy; look-alikes are not", () => {
    const [matcher] = config.matcher;
    const guarded = (path: string) => new RegExp(`^${matcher}$`).test(path);
    expect(guarded("/robots.txt")).toBe(false);
    expect(guarded("/sitemap.xml")).toBe(false);
    expect(guarded("/robots.txt/x")).toBe(true);
    expect(guarded("/")).toBe(true);
    expect(guarded("/cellar")).toBe(true);
  });
});

describe("proxy: a late answer for A never puts A's session back", () => {
  it("after a sign-out: the answer to a request that carried A's cookies writes none", async () => {
    const browser = jar(sessionCookies(session(A, NOW() + 3600)));
    const held = deferred<Response>();
    auth.user = () => held.promise;
    const slow = proxy(request([...browser.cookies].map(([name, value]) => ({ name, value }))));
    browser.cookies.clear(); // the sign-out's answer arrives first and clears the session
    held.resolve(Response.json(A));
    browser.apply(await slow);
    expect(browser.session()).toEqual([]);
  });

  it("after a sign-in as B: the late answer for A leaves B's session exactly as it is", async () => {
    const browser = jar(sessionCookies(session(A, NOW() + 3600)));
    const held = deferred<Response>();
    auth.user = () => held.promise;
    const slow = proxy(request([...browser.cookies].map(([name, value]) => ({ name, value }))));
    const bSession = sessionCookies(session(B, NOW() + 3600, "refresh-b"));
    browser.cookies.clear();
    for (const { name, value } of bSession) browser.cookies.set(name, value); // B signed in meanwhile
    held.resolve(Response.json(A));
    browser.apply(await slow);
    expect(browser.session()).toEqual(bSession.map(({ name, value }) => [name, value]));
  });

  it("after a sign-out: A's renewal that Auth refuses (the session was ended) writes nothing back", async () => {
    // still valid: auth-js keeps it for this request, and writes no cookie for it
    const browser = jar(sessionCookies(session(A, NOW() + 30)));
    const held = deferred<Response>();
    auth.refresh = () => held.promise;
    const slow = proxy(request([...browser.cookies].map(([name, value]) => ({ name, value }))));
    browser.cookies.clear(); // signed out; that ended A's session, so its refresh token is refused
    held.resolve(
      Response.json({ code: "session_not_found", msg: "Session not found" }, { status: 400 }),
    );
    browser.apply(await slow);
    expect(browser.session()).toEqual([]);
  });

  it("after a sign-in as B: A's late refused renewal of an expired session only clears, never writes A", async () => {
    const browser = jar(sessionCookies(session(A, NOW() - 10)));
    const held = deferred<Response>();
    auth.refresh = () => held.promise;
    const slow = proxy(request([...browser.cookies].map(([name, value]) => ({ name, value }))));
    browser.cookies.clear();
    for (const { name, value } of sessionCookies(session(B, NOW() + 3600, "refresh-b")))
      browser.cookies.set(name, value);
    held.resolve(
      Response.json({ code: "refresh_token_not_found", msg: "Invalid" }, { status: 400 }),
    );
    const response = await slow;
    const writes = sessionWrites(response);
    expect(writes.length).toBeGreaterThan(0);
    for (const cookie of writes) expect(cookie).toMatchObject({ value: "", maxAge: 0 });
    // the removal signs B out on this browser (the safe direction); no value of A is written
    browser.apply(response);
    expect(browser.session()).toEqual([]);
  });
});
