import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE_MAX_AGE, UPGRADED_MARKER } from "@/lib/session-cookies";

// The proxy with the real @supabase/ssr and auth-js; only Supabase Auth's HTTP answers are faked.
vi.mock("@/lib/public-env", () => ({
  getPublicEnv: () => ({
    supabaseUrl: "https://project.supabase.test",
    supabasePublishableKey: "sb_publishable_test",
  }),
  isDevelopment: () => false,
}));
vi.mock("@/server/env", () => ({ getAdminAllowlist: () => [] }));

const { proxy } = await import("./proxy");

const KEY = "sb-project-auth-token";
const NOW = () => Math.floor(Date.now() / 1000);
const b64 = (text: string) => Buffer.from(text).toString("base64url");
const jwt = (exp: number) =>
  [
    b64(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    b64(
      JSON.stringify({
        sub: USER.id,
        role: "authenticated",
        aud: "authenticated",
        exp,
        iat: exp - 3600,
      }),
    ),
    b64("signature"),
  ].join(".");
const USER = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "a@example.test",
  // long enough that the session takes two cookies, as a real one with metadata can
  user_metadata: { note: "x".repeat(3500) },
  app_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
const session = (exp: number, refresh = "refresh-1") => ({
  access_token: jwt(exp),
  token_type: "bearer",
  expires_in: 3600, // the same length before and after a renewal, so the last chunk is unchanged by it
  expires_at: exp,
  refresh_token: refresh,
  user: USER,
});
/** The session as @supabase/ssr stores it: base64url, in chunks of at most 3180 characters. */
const sessionCookies = (value: object) => {
  const encoded = "base64-" + b64(JSON.stringify(value));
  const chunks: { name: string; value: string }[] = [];
  for (let at = 0, i = 0; at < encoded.length; at += 3180, i++)
    chunks.push({ name: `${KEY}.${i}`, value: encoded.slice(at, at + 3180) });
  return chunks;
};
const request = (cookies: { name: string; value: string }[]) =>
  new NextRequest("https://cellr.test/", {
    headers: { cookie: cookies.map(({ name, value }) => `${name}=${value}`).join("; ") },
  });

let refreshes = 0;
beforeEach(() => {
  refreshes = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/auth/v1/user")) return Response.json(USER);
      if (url.includes("/auth/v1/token")) {
        refreshes++;
        return Response.json(session(NOW() + 3600, "refresh-2"));
      }
      return new Response("not faked", { status: 500 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("proxy: Supabase session cookies are HttpOnly", () => {
  it("writes a signed-in browser's existing cookies again once, unchanged but HttpOnly, and marks it", async () => {
    const sent = sessionCookies(session(NOW() + 3600));
    expect(sent.length).toBe(2);
    const response = await proxy(request(sent));
    expect(refreshes).toBe(0);
    for (const { name, value } of sent) {
      expect(response.cookies.get(name)).toMatchObject({
        value,
        httpOnly: true,
        path: "/",
        sameSite: "lax",
        maxAge: SESSION_COOKIE_MAX_AGE,
      });
    }
    expect(response.cookies.get(UPGRADED_MARKER)).toMatchObject({ value: "1", httpOnly: true });
    expect(response.headers.getSetCookie().every((line) => /;\s*HttpOnly/i.test(line))).toBe(true);
  });

  it("leaves a marked browser's cookies alone while nothing is refreshed", async () => {
    const sent = [...sessionCookies(session(NOW() + 3600)), { name: UPGRADED_MARKER, value: "1" }];
    const response = await proxy(request(sent));
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("a renewal writes HttpOnly cookies, and the chunks it did not change are written again too", async () => {
    const sent = sessionCookies(session(NOW() + 30)); // within auth-js's refresh margin
    const response = await proxy(request(sent));
    expect(refreshes).toBe(1);
    const written = response.cookies.getAll().filter((cookie) => cookie.name.startsWith(KEY));
    // every chunk the browser holds is written (renewed, kept or removed), none of them readable by a script
    for (const { name } of sent) expect(written.map((cookie) => cookie.name)).toContain(name);
    // the last one (the end of the user) is the same after the renewal: @supabase/ssr does not write it, the proxy does
    const [first, last] = sent as [(typeof sent)[0], (typeof sent)[0]];
    expect(response.cookies.get(last.name)?.value).toBe(last.value);
    expect(response.cookies.get(first.name)?.value).not.toBe(first.value);
    for (const cookie of written) expect(cookie.httpOnly).toBe(true);
    expect(response.cookies.get(UPGRADED_MARKER)?.httpOnly).toBe(true);
  });

  it("a renewal for a marked browser is HttpOnly as well", async () => {
    const sent = [...sessionCookies(session(NOW() + 30)), { name: UPGRADED_MARKER, value: "1" }];
    const response = await proxy(request(sent));
    expect(refreshes).toBe(1);
    const written = response.cookies.getAll().filter((cookie) => cookie.name.startsWith(KEY));
    expect(written.length).toBeGreaterThan(0);
    for (const cookie of written) expect(cookie.httpOnly).toBe(true);
  });

  it("writes nothing for a signed-out visitor", async () => {
    const response = await proxy(request([{ name: "locale", value: "nl" }]));
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});
