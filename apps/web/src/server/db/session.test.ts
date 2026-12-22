import { beforeEach, describe, expect, it, vi } from "vitest";

// Both Supabase clients are stand-ins: what matters here is WHICH one a request is resolved with.
const { createBearerClient, createCookieClient } = vi.hoisted(() => {
  const signedIn = (sub: string) => ({
    data: { claims: { sub, role: "authenticated", email: `${sub}@b.co` } },
    error: null,
  });
  const bearerDb = {
    auth: { getClaims: vi.fn(async (token: string) => signedIn(`bearer:${token}`)) },
  };
  const cookieDb = { auth: { getClaims: vi.fn(async () => signedIn("cookie-user")) } };
  return {
    createBearerClient: vi.fn(() => bearerDb),
    createCookieClient: vi.fn(async () => cookieDb),
  };
});
vi.mock("./clients", () => ({ createBearerClient, createCookieClient }));

import {
  claimsBearer,
  identify,
  isTransientAuthError,
  parseBearer,
  resolveSession,
  signInFactsFromClaims,
  userIdFromClaims,
} from "./session";

describe("parseBearer", () => {
  it("extracts a JWT", () => {
    expect(parseBearer("Bearer eyJhbGciOi.payload.sig")).toBe("eyJhbGciOi.payload.sig");
    expect(parseBearer("bearer abc.def.ghi")).toBe("abc.def.ghi");
  });
  it.each([null, undefined, "", "Basic abc", "Bearer", "Bearer ", "Bearer a b", "Bearer <script>"])(
    "rejects %j",
    (h) => {
      expect(parseBearer(h)).toBeNull();
    },
  );
});

describe("claimsBearer", () => {
  it.each([
    "Bearer abc.def.ghi",
    "bearer x",
    "Bearer",
    "Bearer ",
    "Bearer <script>",
    " Bearer a b",
  ])("%j names the Bearer scheme", (h) => {
    expect(claimsBearer(h)).toBe(true);
  });
  it.each([null, undefined, "", "Basic abc", "Bearerish abc", "Token abc"])("%j does not", (h) => {
    expect(claimsBearer(h)).toBe(false);
  });
});

describe("resolveSession: which session a request is resolved with", () => {
  beforeEach(() => {
    createBearerClient.mockClear();
    createCookieClient.mockClear();
  });
  const req = (authorization?: string) =>
    new Request(
      "https://cellr.test/api/v1/me",
      authorization ? { headers: { authorization } } : {},
    );

  it("a well-formed bearer is resolved by that token alone", async () => {
    expect(await resolveSession(req("Bearer abc.def.ghi"))).toMatchObject({
      userId: "bearer:abc.def.ghi",
      via: "bearer",
    });
    expect(createCookieClient).not.toHaveBeenCalled();
  });
  it.each([
    "Bearer",
    "Bearer <script>",
    "Bearer a b",
    "bEaReR: abc",
    "Bearer=abc",
    ", Bearer abc",
    "Basic abc,\tBEARER xyz",
    "Bearer abc, Bearer xyz",
  ])(
    "a malformed bearer (%j) signs nobody in and never falls back to the cookie session",
    async (authorization) => {
      expect(await resolveSession(req(authorization))).toBeNull();
      expect(createCookieClient).not.toHaveBeenCalled();
      expect(createBearerClient).not.toHaveBeenCalled();
    },
  );
  it("a browser request (no Authorization, or another scheme) uses its cookie session as before", async () => {
    expect(await resolveSession(req())).toMatchObject({ userId: "cookie-user", via: "cookie" });
    expect(await resolveSession(req("Basic abc"))).toMatchObject({ via: "cookie" });
    expect(await resolveSession()).toMatchObject({ via: "cookie" });
    expect(createBearerClient).not.toHaveBeenCalled();
  });
});

describe("userIdFromClaims", () => {
  it("accepts a signed-in user", () => {
    expect(userIdFromClaims({ sub: "u1", role: "authenticated" })).toBe("u1");
  });
  it("rejects the anon role, a missing subject, and nothing at all", () => {
    expect(userIdFromClaims({ sub: "u1", role: "anon" })).toBeNull();
    expect(userIdFromClaims({ role: "authenticated" })).toBeNull();
    expect(userIdFromClaims({ sub: "u1" })).toBeNull();
    expect(userIdFromClaims(null)).toBeNull();
    expect(userIdFromClaims(undefined)).toBeNull();
  });
});

describe("identify", () => {
  const ok = {
    data: { claims: { sub: "u1", role: "authenticated", email: "a@b.co" } },
    error: null,
  };

  it("returns the verified user", async () => {
    expect(await identify(async () => ok)).toEqual({
      userId: "u1",
      email: "a@b.co",
      signIn: { sessionId: null, otpAt: null },
    });
  });
  it("reads how the session began: its session id and its latest otp sign-in", async () => {
    const session = "5f0c3e9a-2b7d-4c1e-9a8f-0123456789ab";
    const claims = {
      ...ok.data.claims,
      session_id: session,
      amr: [
        { method: "otp", timestamp: 1_800_000_000 },
        { method: "password", timestamp: 1_900_000_000 },
        { method: "otp", timestamp: 1_800_000_600 },
      ],
    };
    expect(await identify(async () => ({ data: { claims }, error: null }))).toMatchObject({
      signIn: { sessionId: session, otpAt: new Date(1_800_000_600_000).toISOString() },
    });
  });
  it("reads malformed sign-in facts as unknown, never as a sign-in", () => {
    for (const claims of [
      { session_id: "not-a-uuid", amr: "otp" },
      { session_id: 42, amr: [{ method: "otp", timestamp: "1800000000" }, null, "otp"] },
      { amr: [{ method: "OTP", timestamp: 1_800_000_000 }] },
      { amr: [{ method: "otp", timestamp: Number.NaN }] },
    ]) {
      expect(signInFactsFromClaims(claims)).toEqual({ sessionId: null, otpAt: null });
    }
  });
  it("treats a token the auth library rejects as signed out", async () => {
    expect(
      await identify(async () => ({
        data: null,
        error: { name: "AuthInvalidJwtError", status: 400 },
      })),
    ).toBeNull();
  });
  it("treats a token that makes the library THROW as signed out, not a server error", async () => {
    expect(
      await identify(async () => {
        throw new Error("Invalid UTF-8 sequence");
      }),
    ).toBeNull();
  });
  it("treats an anon-role token as signed out", async () => {
    expect(
      await identify(async () => ({ data: { claims: { sub: "u1", role: "anon" } }, error: null })),
    ).toBeNull();
  });
  it("does NOT report an unreachable auth server as 'signed out' — that is a retryable error", async () => {
    await expect(
      identify(async () => ({ data: null, error: { name: "AuthRetryableFetchError", status: 0 } })),
    ).rejects.toMatchObject({
      code: "INTERNAL",
      retryable: true,
    });
    await expect(
      identify(async () => ({ data: null, error: { name: "AuthApiError", status: 503 } })),
    ).rejects.toMatchObject({ code: "INTERNAL" });
  });
  it("tells transient failures from verdicts", () => {
    expect(isTransientAuthError({ name: "AuthRetryableFetchError" })).toBe(true);
    expect(isTransientAuthError({ status: 0 })).toBe(true);
    expect(isTransientAuthError({ status: 502 })).toBe(true);
    expect(isTransientAuthError({ status: 400 })).toBe(false);
    expect(isTransientAuthError({ status: 401 })).toBe(false);
  });
});
