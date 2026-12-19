import { beforeEach, describe, expect, it, vi } from "vitest";

// DELETE /api/v1/me: after the account is deleted, the session the caller used is ended (best effort). The session
// is resolved for real; the Supabase clients and the services are stand-ins.
const { signOut, signOutNative, deleteAccount, createBearerClient, createCookieClient } =
  vi.hoisted(() => {
    const claims = (sub: string) => ({
      data: { claims: { sub, role: "authenticated", email: `${sub}@b.co` } },
      error: null,
    });
    return {
      signOut: vi.fn(async () => {}),
      signOutNative: vi.fn<(token: string) => Promise<void>>(async () => {}),
      deleteAccount: vi.fn<(email: string) => Promise<void>>(async () => {}),
      createBearerClient: vi.fn(() => ({
        auth: { getClaims: vi.fn(async () => claims("native-user")) },
      })),
      createCookieClient: vi.fn(async () => ({
        auth: { getClaims: vi.fn(async () => claims("cookie-user")) },
      })),
    };
  });
const getAuthService = vi.fn(async () => ({ signOut, signOutNative }));
vi.mock("@/server/services", () => ({
  getAuthService,
  servicesFor: () => ({ account: { delete: deleteAccount } }),
}));
vi.mock("@/server/db/clients", () => ({ createBearerClient, createCookieClient }));

const { DELETE } = await import("./route");

const del = (headers: Record<string, string>, email: string) =>
  DELETE(
    new Request("https://cellr.test/api/v1/me", {
      method: "DELETE",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ email }),
    }),
    { params: Promise.resolve({}) },
  );

describe("DELETE /api/v1/me ends the session it was called with", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a native caller: the account goes, then the session of its verified bearer token", async () => {
    const res = await del({ authorization: "Bearer good.token.x" }, "native-user@b.co");
    expect(res.status).toBe(204);
    expect(deleteAccount).toHaveBeenCalledWith("native-user@b.co");
    expect(signOutNative).toHaveBeenCalledWith("good.token.x");
    expect(signOut).not.toHaveBeenCalled();
    expect(createCookieClient).not.toHaveBeenCalled();
  });

  it("a browser: the account goes, then its cookie session", async () => {
    const res = await del({ host: "cellr.test", origin: "https://cellr.test" }, "cookie-user@b.co");
    expect(res.status).toBe(204);
    expect(signOut).toHaveBeenCalled();
    expect(signOutNative).not.toHaveBeenCalled();
  });

  it("a failure initialising the auth service after deletion still returns 204", async () => {
    getAuthService.mockRejectedValueOnce(new Error("auth unavailable"));
    const res = await del({ authorization: "Bearer good.token.x" }, "native-user@b.co");
    expect(res.status).toBe(204);
    expect(deleteAccount).toHaveBeenCalledBefore(getAuthService);
    expect(signOutNative).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("ending the session is best effort: the account is already gone, so a failure there is still a 204", async () => {
    signOutNative.mockRejectedValueOnce(new Error("auth down"));
    const res = await del({ authorization: "Bearer good.token.x" }, "native-user@b.co");
    expect(res.status).toBe(204);
    expect(deleteAccount).toHaveBeenCalled();
  });
});
