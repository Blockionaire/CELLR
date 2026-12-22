import { AuthApiError, AuthError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { errorResponse } from "@/server/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

// revokeSession as Supabase Auth's answers reach it. The Supabase clients are stand-ins: the logout call returns
// whatever error the test hands it.
const { adminSignOut, createBearerClient, createCookieClient } = vi.hoisted(() => {
  const adminSignOut = vi.fn<
    (jwt: string, scope?: string) => Promise<{ data: null; error: unknown }>
  >(async () => ({ data: null, error: null }));
  return {
    adminSignOut,
    createBearerClient: vi.fn<(token: string) => unknown>(() => ({
      auth: { admin: { signOut: adminSignOut } },
    })),
    createCookieClient: vi.fn(async () => ({ auth: {} })),
  };
});
vi.mock("@/server/db/clients", () => ({ createBearerClient, createCookieClient }));

const { createAuthGateway } = await import("./gateway");

/** Auth answers the logout with this error. */
const answers = (error: AuthError) => adminSignOut.mockResolvedValueOnce({ data: null, error });
const revoke = async () => (await createAuthGateway()).revokeSession("good.token.x");

describe("revokeSession (ending a verified native session)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("logs out this one session (local scope) with a client authorised by the caller's own token", async () => {
    await expect(revoke()).resolves.toBeUndefined();
    expect(createCookieClient).not.toHaveBeenCalled();
    expect(createBearerClient).toHaveBeenCalledWith("good.token.x");
    expect(adminSignOut).toHaveBeenCalledWith("good.token.x", "local");
  });

  it.each([
    ["session_not_found", 403],
    ["user_not_found", 403],
    ["user_not_found", 404],
  ])(
    "Auth saying the session is already gone (%s, %i) counts as signed out",
    async (code, status) => {
      answers(new AuthApiError("gone", status, code));
      await expect(revoke()).resolves.toBeUndefined();
    },
  );

  it("a token Auth will not take (bad_jwt: expired in between) is a 401, so the client renews and retries", async () => {
    answers(new AuthApiError("invalid JWT", 403, "bad_jwt"));
    await expect(revoke()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it.each([
    ["a wrong key on our side", new AuthApiError("Invalid API key", 401, undefined)],
    ["a request Auth calls invalid", new AuthApiError("bad scope", 400, "validation_failed")],
    ["a 404 that names nothing", new AuthApiError("not found", 404, undefined)],
    ["a refusal with another code", new AuthApiError("no", 403, "not_admin")],
  ])("any other refusal (%s) is our error, never 'signed out'", async (_why, error) => {
    answers(error);
    await expect(revoke()).rejects.toMatchObject({ code: "INTERNAL", retryable: false });
  });

  it.each([400, 503])(
    "logs only safe metadata for an unexpected Auth response (%i)",
    async (status) => {
      const upstream = new AuthApiError("private message", status, "unexpected_failure");
      upstream.cause = new Error("private cause");
      answers(upstream);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const response = await revoke().catch(errorResponse);
        expect(response).toMatchObject({ status: 500 });
        expect(logged).toHaveBeenCalledTimes(1);
        expect(JSON.parse(logged.mock.calls[0]![0])).toEqual({
          level: "error",
          event: "api_error",
          error: { name: "AuthError", code: "unexpected_failure", status },
        });
      } finally {
        logged.mockRestore();
      }
    },
  );

  it("does not log upstream text even if the SDK throws instead of returning an error", async () => {
    adminSignOut.mockRejectedValueOnce(
      new Error("private message", { cause: new Error("private cause") }),
    );
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await revoke().catch(errorResponse);
      expect(logged).toHaveBeenCalledTimes(1);
      expect(JSON.parse(logged.mock.calls[0]![0]).error).toEqual({ name: "Error" });
    } finally {
      logged.mockRestore();
    }
  });

  it("a rate limit is retryable and says so", async () => {
    answers(new AuthApiError("slow down", 429, "over_request_rate_limit"));
    await expect(revoke()).rejects.toMatchObject({ code: "RATE_LIMITED", retryable: true });
    answers(new AuthApiError("slow down", 400, "over_request_rate_limit"));
    await expect(revoke()).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });

  it("an auth server that did not answer is retryable, never 'signed out'", async () => {
    answers(new AuthRetryableFetchError("network down", 0));
    await expect(revoke()).rejects.toMatchObject({ code: "INTERNAL", retryable: true });
    answers(new AuthApiError("unavailable", 503, undefined));
    await expect(revoke()).rejects.toMatchObject({ code: "INTERNAL", retryable: true });
  });
});
