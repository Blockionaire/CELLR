import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The real @supabase/ssr behind createCookieClient; Next's cookie store and Supabase Auth's HTTP answers are faked.
const store = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  writes: [] as { name: string; value: string; options: Record<string, unknown> }[],
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...store.jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      store.writes.push({ name, value, options });
      store.jar.set(name, value);
    },
  }),
}));
vi.mock("@/server/env", () => ({
  getServerEnv: () => ({
    supabaseUrl: "https://project.supabase.test",
    supabasePublishableKey: "sb_publishable_test",
  }),
}));

const { createCookieClient } = await import("./clients");

const b64 = (text: string) => Buffer.from(text).toString("base64url");
const USER = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
};
const exp = () => Math.floor(Date.now() / 1000) + 3600;
const jwt = () =>
  [
    b64(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    b64(JSON.stringify({ sub: USER.id, role: "authenticated", aud: "authenticated", exp: exp() })),
    b64("signature"),
  ].join(".");

beforeEach(() => {
  store.jar.clear();
  store.writes.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/auth/v1/user")) return Response.json(USER);
      if (url.includes("/auth/v1/logout")) return new Response(null, { status: 204 });
      return new Response("not faked", { status: 500 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("createCookieClient", () => {
  it("writes the session cookies HttpOnly when a session is set (sign-in)", async () => {
    const db = await createCookieClient();
    const { error } = await db.auth.setSession({ access_token: jwt(), refresh_token: "refresh-1" });
    expect(error).toBeNull();
    const session = store.writes.filter((write) => write.name.startsWith("sb-project-auth-token"));
    expect(session.length).toBeGreaterThan(0);
    for (const write of session) {
      expect(write.options).toMatchObject({ httpOnly: true, path: "/", sameSite: "lax" });
    }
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
