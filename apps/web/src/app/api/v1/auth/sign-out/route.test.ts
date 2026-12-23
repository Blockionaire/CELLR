import { beforeEach, describe, expect, it, vi } from "vitest";
import { DomainError } from "@cellr/domain";

// The route as a native client and a browser meet it: which session ends depends on how the caller is signed in.
// The session is resolved for real (resolveSession, identify); only the Supabase clients and the service are stand-ins.
const { signOut, signOutNative, createBearerClient, createCookieClient, getClaims } = vi.hoisted(
  () => {
    const claims = (sub: string) => ({
      data: { claims: { sub, role: "authenticated", email: null } },
      error: null,
    });
    // what Supabase Auth says about a token: only "good.token.x" verifies; "down.token.x" finds Auth unreachable
    const getClaims = vi.fn(async (token: string) => {
      if (token === "good.token.x") return claims("native-user");
      if (token === "down.token.x")
        return { data: null, error: { name: "AuthRetryableFetchError", status: 0 } };
      return { data: null, error: { name: "AuthInvalidJwtError", status: 400 } };
    });
    const cookieDb = { auth: { getClaims: vi.fn(async () => claims("cookie-user")) } };
    return {
      signOut: vi.fn(async () => {}),
      signOutNative: vi.fn<(token: string) => Promise<void>>(async () => {}),
      getClaims,
      createBearerClient: vi.fn(() => ({ auth: { getClaims } })),
      createCookieClient: vi.fn(async () => cookieDb),
    };
  },
);
vi.mock("@/server/services", () => ({
  getAuthService: async () => ({ signOut, signOutNative }),
}));
vi.mock("@/server/db/clients", () => ({ createBearerClient, createCookieClient }));

const { POST } = await import("./route");

const call = (headers: Record<string, string>) =>
  POST(new Request("https://cellr.test/api/v1/auth/sign-out", { method: "POST", headers }), {
    params: Promise.resolve({}),
  });

describe("POST /api/v1/auth/sign-out", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a browser on our own origin ends its cookie session", async () => {
    const res = await call({ host: "cellr.test", origin: "https://cellr.test" });
    expect(res.status).toBe(204);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store"); // it clears the session cookies
    expect(signOut).toHaveBeenCalled();
    expect(signOutNative).not.toHaveBeenCalled();
  });

  it("a native client ends the session of the token it presents, verified first, with no origin to show", async () => {
    const res = await call({ authorization: "Bearer good.token.x" });
    expect(res.status).toBe(204);
    expect(getClaims).toHaveBeenCalledWith("good.token.x");
    expect(signOutNative).toHaveBeenCalledWith("good.token.x");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("a token that does not verify (expired, unknown) is a 401 so the client renews, and no logout is attempted", async () => {
    for (const headers of [
      { authorization: "Bearer expired.token.x" },
      { authorization: "Bearer made-up", host: "cellr.test", origin: "https://cellr.test" },
    ]) {
      const res = await call(headers);
      expect(res.status, headers.authorization).toBe(401);
    }
    expect(signOutNative).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("a malformed bearer from our own origin is a 401 and never ends the cookie session", async () => {
    for (const authorization of [
      "Bearer <script>",
      "Bearer a b",
      "Bearer",
      "BeArEr: good.token.x",
      ", Bearer good.token.x",
      "Basic abc, Bearer good.token.x",
      "Bearer good.token.x, Basic abc",
    ]) {
      const res = await call({ authorization, host: "cellr.test", origin: "https://cellr.test" });
      expect(res.status, authorization).toBe(401);
    }
    expect(createCookieClient).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(signOutNative).not.toHaveBeenCalled();
  });

  it("a malformed bearer from another site, or with no origin, is refused by the origin check", async () => {
    for (const headers of [
      { authorization: "Bearer <script>", host: "cellr.test" },
      { authorization: "Bearer <script>", host: "cellr.test", origin: "https://evil.test" },
    ]) {
      expect((await call(headers)).status).toBe(403);
    }
    expect(signOut).not.toHaveBeenCalled();
    expect(signOutNative).not.toHaveBeenCalled();
  });

  it("a cross-site form post still cannot sign a browser out", async () => {
    const res = await call({ host: "cellr.test", origin: "https://evil.test" });
    expect(res.status).toBe(403);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("an auth server that cannot verify the token is a retryable error, not a false 'signed out'", async () => {
    const res = await call({ authorization: "Bearer down.token.x" });
    expect(res.status).toBe(500);
    expect((await res.json()).error.retryable).toBe(true);
    expect(signOutNative).not.toHaveBeenCalled();
  });

  it("a revocation Auth did not confirm is an error the client sees, never a 204", async () => {
    signOutNative.mockRejectedValueOnce(
      new DomainError("INTERNAL", undefined, { retryable: true }),
    );
    const res = await call({ authorization: "Bearer good.token.x" });
    expect(res.status).toBe(500);
    expect((await res.json()).error.retryable).toBe(true);
  });
});
