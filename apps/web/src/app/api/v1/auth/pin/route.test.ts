import { beforeEach, describe, expect, it, vi } from "vitest";
import { NativePinSessionSchema } from "@cellr/domain";
import { baseHeaders } from "@/server/http-response";

// POST /api/v1/auth/pin as a browser and a native client meet it. The route, the auth service and the auth gateway are
// the real ones. Stand-ins: the PIN store (five wrong tries in a row lock the PIN, as migration 0083's
// pin_attempt_begin and pin_attempt_finish do; their budgets and races are tested against Postgres in
// supabase/tests/99_pin_attempts.test.sql and scripts/db-pin-concurrency.sh), and the two Supabase clients the gateway
// uses: the stateless one, which exchanges the token and hands the session back, and the cookie client, which writes
// the browser's session into cookies only after the session was found to be the right person's.
// The caching every API answer carries (server/http-response.ts), whatever its exact value.
const NO_STORE = baseHeaders().get("Cache-Control");

const fake = vi.hoisted(() => {
  const pins = new Map<string, { pin: string; failed: number }>();
  const cookieWrites: string[] = [];
  const statelessOptions: unknown[] = [];
  const endedSessions: string[] = [];
  let exchange: () => Promise<{ data: object; error: unknown }> = async () => ({
    data: {
      user: { id: "id-of-a@b.co" },
      session: {
        access_token: "access.jwt.x",
        refresh_token: "refresh-1",
        expires_at: 1_900_000_000,
        user: { id: "id-of-a@b.co" },
      },
    },
    error: null,
  });
  return {
    pins,
    cookieWrites,
    statelessOptions,
    endedSessions,
    setExchange: (f: typeof exchange) => void (exchange = f),
    checkPin: vi.fn(async (email: string, pin: string, source: string | null) => {
      void source; // which source each call had is read from the mock's calls
      const row = pins.get(email);
      if (!row || row.failed >= 5) return null; // none, or locked: never checked again
      if (row.pin !== pin) {
        row.failed += 1;
        return null;
      }
      row.failed = 0;
      return { tokenHash: `hash-for-${email}`, userId: `id-of-${email}` };
    }),
    createCookieClient: vi.fn(async () => ({
      auth: {
        setSession: vi.fn(async (tokens: { access_token: string }): Promise<{ error: unknown }> => {
          cookieWrites.push(`sb-session:${tokens.access_token}`);
          return { error: null };
        }),
      },
    })),
    createClient: vi.fn((_url: string, _key: string, options: unknown) => {
      statelessOptions.push(options);
      return {
        auth: {
          verifyOtp: vi.fn(async () => exchange()),
          admin: {
            signOut: vi.fn(async (token: string) => {
              endedSessions.push(token);
              return { error: null };
            }),
          },
        },
      };
    }),
  };
});

vi.mock("@/server/db/clients", () => ({
  createCookieClient: fake.createCookieClient,
  createBearerClient: vi.fn(() => {
    throw new Error("PIN sign-in never uses a bearer client");
  }),
}));
vi.mock("@supabase/supabase-js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@supabase/supabase-js")>()),
  createClient: fake.createClient,
}));
vi.mock("@/server/env", () => ({
  getServerEnv: () => ({ supabaseUrl: "https://auth.test", supabasePublishableKey: "pk" }),
  getTrustedDemoOrigins: () => new Set<string>(),
  isOnVercel: () => process.env.VERCEL === "1",
}));
vi.mock("@/server/services", async () => {
  const { createAuthService } = await import("@/server/auth/service");
  const { createAuthGateway } = await import("@/server/auth/gateway");
  return {
    getAuthService: async () =>
      createAuthService(await createAuthGateway(), {
        spendSignIn: async () => {},
        isSignupAllowed: async () => true,
        checkPin: fake.checkPin,
        pinStatus: async () => ({ ready: true, enabled: true }),
        spendPinStepUp: async () => {},
        recordPinProof: async () => {},
      }),
  };
});

const { POST } = await import("./route");
const { AuthApiError } = await import("@supabase/supabase-js");

const BROWSER = { host: "cellr.test", origin: "https://cellr.test" };
const NATIVE = { "x-cellr-client": "native" };

const call = (
  headers: Record<string, string>,
  body: unknown = { email: "a@b.co", pin: "482916" },
) =>
  POST(
    new Request("https://cellr.test/api/v1/auth/pin", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) },
  );

/** What a caller can tell from an answer: status, body and every header. */
const seen = async (res: Response) => ({
  status: res.status,
  body: await res.text(),
  headers: [...res.headers.entries()],
});

describe("POST /api/v1/auth/pin", () => {
  it("signing in has no person yet: an x-cellr-person left from someone else changes nothing, on either client", async () => {
    // `clientPreconditions` (server/http.ts) belongs to `authed`; a sign-in is `open` or the native branch.
    for (const headers of [NATIVE, BROWSER]) {
      const res = await call({ ...headers, "x-cellr-person": "id-of-someone-else" });
      expect(res.status).toBe(200);
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    fake.pins.clear();
    fake.pins.set("a@b.co", { pin: "482916", failed: 0 });
    fake.cookieWrites.length = 0;
    fake.statelessOptions.length = 0;
    fake.endedSessions.length = 0;
    fake.setExchange(async () => ({
      data: {
        user: { id: "id-of-a@b.co" },
        session: {
          access_token: "access.jwt.x",
          refresh_token: "refresh-1",
          expires_at: 1_900_000_000,
          user: { id: "id-of-a@b.co" },
        },
      },
      error: null,
    }));
  });

  describe("a native client", () => {
    it("gets the session in the body, no-store, and never a cookie", async () => {
      const res = await call(NATIVE);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe(NO_STORE);
      expect(res.headers.get("set-cookie")).toBeNull();
      expect(NativePinSessionSchema.parse(await res.json())).toEqual({
        access_token: "access.jwt.x",
        refresh_token: "refresh-1",
        expires_at: 1_900_000_000,
      });
      // the session was made by a client with no cookie store, no storage and no refresh timer
      expect(fake.createCookieClient).not.toHaveBeenCalled();
      expect(fake.cookieWrites).toEqual([]);
      expect(fake.statelessOptions).toEqual([
        { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
      ]);
    });

    it("answers only the three fields, whatever else the session holds", async () => {
      fake.setExchange(async () => ({
        data: {
          session: {
            access_token: "access.jwt.x",
            refresh_token: "refresh-1",
            expires_at: 1_900_000_000,
            expires_in: 3600,
            user: { id: "id-of-a@b.co", email: "a@b.co" },
          },
          user: { id: "id-of-a@b.co" },
        },
        error: null,
      }));
      expect(Object.keys(await (await call(NATIVE)).json()).sort()).toEqual([
        "access_token",
        "expires_at",
        "refresh_token",
      ]);
    });

    it("a session without its tokens is our error, retryable, and still no-store", async () => {
      fake.setExchange(async () => ({ data: { session: null }, error: null }));
      const res = await call(NATIVE);
      expect(res.status).toBe(500);
      expect(res.headers.get("cache-control")).toBe(NO_STORE);
      expect((await res.json()).error).toMatchObject({ code: "INTERNAL", retryable: true });
    });

    it("an Auth rate limit on the exchange is RATE_LIMITED, as on the web", async () => {
      const limited = () => new AuthApiError("slow down", 429, "over_request_rate_limit");
      fake.setExchange(async () => ({ data: { session: null }, error: limited() }));
      const native = await seen(await call(NATIVE));
      const browser = await seen(await call(BROWSER));

      expect(native.status).toBe(429);
      expect(native).toEqual(browser);
      expect(native.headers).toContainEqual(["cache-control", NO_STORE]);
    });

    it("an invalid body is a validation error, before any PIN is checked", async () => {
      for (const body of [
        { email: "a@b.co" },
        { email: "nope", pin: "482916" },
        { email: "a@b.co", pin: "12" },
      ]) {
        const res = await call(NATIVE, body);
        expect(res.headers.get("cache-control")).toBe(NO_STORE);
        expect((await res.json()).error.code).toBe("VALIDATION");
      }
      expect(fake.checkPin).not.toHaveBeenCalled();
    });
  });

  describe("telling a native client from a browser", () => {
    it("refuses the native header on anything that looks like a browser, before the PIN is checked", async () => {
      for (const extra of [
        { origin: "https://evil.test" },
        { origin: "https://cellr.test", host: "cellr.test" }, // a page on our own origin: tokens never reach a script
        { origin: "null" },
        { cookie: "sb-access-token=x" },
        { cookie: "unrelated=1" },
        { "sec-fetch-site": "cross-site" },
        { "sec-fetch-mode": "cors" },
        { authorization: "Bearer abc.def.ghi" },
      ]) {
        const res = await call({ ...NATIVE, ...extra });
        expect(res.status, JSON.stringify(extra)).toBe(403);
        expect(res.headers.get("cache-control")).toBe(NO_STORE);
        expect(res.headers.get("set-cookie")).toBeNull();
      }
      expect(fake.checkPin).not.toHaveBeenCalled();
      expect(fake.createClient).not.toHaveBeenCalled();
    });

    it("refuses the header with any other value, even from our own origin", async () => {
      for (const value of ["web", "Native", "native ", "1", ""]) {
        const res = await call({ ...BROWSER, "x-cellr-client": value });
        expect(res.status, JSON.stringify(value)).toBe(403);
      }
      for (const value of ["web", "Native", "1"]) {
        expect((await call({ "x-cellr-client": value })).status).toBe(403);
      }
      expect(fake.checkPin).not.toHaveBeenCalled();
    });

    it("a cross-site request without the header gets the browser flow, which refuses it for its origin", async () => {
      for (const headers of [
        { host: "cellr.test", origin: "https://evil.test" },
        { host: "cellr.test" },
        {},
      ]) {
        const res = await call(headers);
        expect(res.status, JSON.stringify(headers)).toBe(403);
      }
      expect(fake.checkPin).not.toHaveBeenCalled();
    });
  });

  describe("a browser on our own origin (unchanged)", () => {
    it("signs in through the cookie client and answers { ok: true }, no-store", async () => {
      const res = await call(BROWSER);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe(NO_STORE);
      expect(await res.json()).toEqual({ ok: true });
      // exchanged where no cookie can be written, then the checked session handed to the cookie client
      expect(fake.createClient).toHaveBeenCalledTimes(1);
      expect(fake.cookieWrites).toEqual(["sb-session:access.jwt.x"]);
    });
  });

  describe("the session is the person whose PIN was checked", () => {
    const someoneElse = async () => ({
      data: {
        user: { id: "someone-else" },
        session: {
          access_token: "stray.jwt.x",
          refresh_token: "refresh-x",
          expires_at: 1_900_000_000,
          user: { id: "someone-else" },
        },
      },
      error: null,
    });

    it("a session for anyone else is ended at once: no tokens, no cookie, the answer of a wrong PIN", async () => {
      const wrong = await seen(await call(NATIVE, { email: "a@b.co", pin: "000000" }));
      fake.setExchange(someoneElse);
      const native = await seen(await call(NATIVE));
      const browser = await seen(await call(BROWSER));
      expect(native).toEqual(wrong);
      expect(native.status).toBe(422);
      expect(native.body).not.toContain("stray");
      expect(browser.status).toBe(422);
      expect(fake.cookieWrites).toEqual([]);
      expect(fake.endedSessions).toEqual(["stray.jwt.x", "stray.jwt.x"]);
    });
  });

  describe("the PIN check is the same for both clients", () => {
    it("an unknown address, an address without a PIN, a wrong PIN and a locked PIN answer alike, per client", async () => {
      for (const headers of [NATIVE, BROWSER]) {
        fake.pins.clear();
        fake.pins.set("wrong@b.co", { pin: "482916", failed: 0 });
        fake.pins.set("locked@b.co", { pin: "482916", failed: 0 });
        for (let i = 0; i < 5; i++) await call(headers, { email: "locked@b.co", pin: "000000" });
        const answers = await Promise.all([
          call(headers, { email: "unknown@b.co", pin: "482916" }).then(seen),
          call(headers, { email: "wrong@b.co", pin: "111222" }).then(seen),
          call(headers, { email: "locked@b.co", pin: "482916" }).then(seen),
        ]);
        expect(answers[0]!.status).toBe(422);
        expect(JSON.parse(answers[0]!.body).error.code).toBe("PIN_INVALID");
        expect(answers[1]).toEqual(answers[0]);
        expect(answers[2]).toEqual(answers[0]);
      }
    });

    it("a wrong PIN answers the same to both clients", async () => {
      const native = await seen(await call(NATIVE, { email: "a@b.co", pin: "111222" }));
      const browser = await seen(await call(BROWSER, { email: "a@b.co", pin: "111222" }));
      expect(native).toEqual(browser);
      expect(native.status).toBe(422);
    });

    it("five wrong tries in a row lock the PIN, counted across both clients", async () => {
      const wrong = { email: "a@b.co", pin: "111222" };
      for (const headers of [BROWSER, NATIVE, BROWSER, NATIVE]) {
        expect((await call(headers, wrong)).status).toBe(422);
      }
      expect(fake.pins.get("a@b.co")?.failed).toBe(4);
      expect((await call(NATIVE, wrong)).status).toBe(422); // the fifth, from the other client
      // the right PIN no longer works, on either client: sign in with an emailed code
      expect((await call(NATIVE)).status).toBe(422);
      expect((await call(BROWSER)).status).toBe(422);
      expect(fake.createClient).not.toHaveBeenCalled();
      expect(fake.cookieWrites).toEqual([]);
    });

    it("switching client after four wrong tries gives no fresh count", async () => {
      const wrong = { email: "a@b.co", pin: "111222" };
      for (let i = 0; i < 4; i++) await call(NATIVE, wrong);
      expect((await call(BROWSER, wrong)).status).toBe(422);
      expect(fake.pins.get("a@b.co")?.failed).toBe(5);
    });
  });

  describe("the caller's source, for the per-source budget", () => {
    const vercel = process.env.VERCEL;
    const restore = () => {
      if (vercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = vercel;
    };

    it("off Vercel, no header is trusted: no source, only the global budget", async () => {
      delete process.env.VERCEL;
      try {
        const spoofed = { "x-vercel-forwarded-for": "192.0.2.1", "x-forwarded-for": "192.0.2.2" };
        await call({ ...NATIVE, ...spoofed });
        await call({ ...BROWSER, ...spoofed });
        expect(fake.checkPin.mock.calls.map((c) => c[2])).toEqual([null, null]);
      } finally {
        restore();
      }
    });

    it("on Vercel, the platform's own header, for both clients alike; never x-forwarded-for or x-real-ip", async () => {
      process.env.VERCEL = "1";
      try {
        const headers = {
          "x-vercel-forwarded-for": "198.51.100.7",
          "x-forwarded-for": "192.0.2.2",
          "x-real-ip": "192.0.2.3",
        };
        await call({ ...NATIVE, ...headers });
        await call({ ...BROWSER, ...headers });
        await call({ ...NATIVE, "x-forwarded-for": "192.0.2.2", "x-real-ip": "192.0.2.3" });
        expect(fake.checkPin.mock.calls.map((c) => c[2])).toEqual([
          "v4:198.51.100.7",
          "v4:198.51.100.7",
          "unknown",
        ]);
      } finally {
        restore();
      }
    });
  });
});
