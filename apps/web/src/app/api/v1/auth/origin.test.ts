import { beforeEach, describe, expect, it, vi } from "vitest";

// The sign-in routes write session cookies (otp/verify, pin) or send mail (otp/request): a bearer header is not what
// they act on, so it must never exempt them from the origin check. A cross-site page that could send one would
// otherwise sign a browser into the attacker's account (login CSRF) or mail codes in its name.
const service = vi.hoisted(() => ({
  requestCode: vi.fn(async () => {}),
  verifyCode: vi.fn(async () => ({ pin: { ready: true, enabled: false } })),
  signInWithPin: vi.fn(async () => {}),
}));
vi.mock("@/server/services", () => ({ getAuthService: async () => service }));

const routes = {
  "otp/request": {
    POST: (await import("./otp/request/route")).POST,
    body: { email: "a@b.co" },
    acts: service.requestCode,
  },
  "otp/verify": {
    POST: (await import("./otp/verify/route")).POST,
    body: { email: "a@b.co", code: "123456" },
    acts: service.verifyCode,
  },
  pin: {
    POST: (await import("./pin/route")).POST,
    body: { email: "a@b.co", pin: "482916" },
    acts: service.signInWithPin,
  },
};

const call = (name: keyof typeof routes, headers: Record<string, string>) =>
  routes[name].POST(
    new Request(`https://cellr.test/api/v1/auth/${name}`, {
      method: "POST",
      headers: { host: "cellr.test", "content-type": "application/json", ...headers },
      body: JSON.stringify(routes[name].body),
    }),
    { params: Promise.resolve({}) },
  );

describe("the sign-in routes: a bearer header never exempts them from the origin check", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(Object.keys(routes) as (keyof typeof routes)[])(
    "%s refuses a cross-site request that carries a well-formed bearer",
    async (name) => {
      for (const authorization of ["Bearer x", "Bearer abc.def.ghi"]) {
        const res = await call(name, { authorization, origin: "https://evil.test" });
        expect(res.status, authorization).toBe(403);
      }
      expect(routes[name].acts).not.toHaveBeenCalled();
    },
  );

  it.each(Object.keys(routes) as (keyof typeof routes)[])(
    "%s refuses a bearer caller with no origin (a native client signs in with Supabase Auth instead)",
    async (name) => {
      expect((await call(name, { authorization: "Bearer abc.def.ghi" })).status).toBe(403);
      expect(routes[name].acts).not.toHaveBeenCalled();
    },
  );

  it.each(Object.keys(routes) as (keyof typeof routes)[])(
    "%s still serves our own origin (the request above was refused for its origin alone)",
    async (name) => {
      expect((await call(name, { origin: "https://cellr.test" })).status).toBe(200);
      expect(routes[name].acts).toHaveBeenCalledTimes(1);
    },
  );
});
