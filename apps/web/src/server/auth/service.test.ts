import { AuthError } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { createAuthService } from "./service";
import { mapAuthError } from "./gateway";
import type { AuthGateway } from "./types";

const gateway = (): AuthGateway & { sent: string[]; verified: [string, string][] } => {
  const g = {
    sent: [] as string[],
    verified: [] as [string, string][],
    sendEmailOtp: vi.fn(async (e: string) => void g.sent.push(e)),
    verifyEmailOtp: vi.fn(async (e: string, c: string) => {
      g.verified.push([e, c]);
      return { userId: "u1" };
    }),
    verifyTokenHash: vi.fn(async () => {}),
    exchangeTokenHash: vi.fn(async () => ({
      access_token: "a",
      refresh_token: "r",
      expires_at: 1,
    })),
    signOut: vi.fn(async () => {}),
    revokeSession: vi.fn(async () => {}),
  };
  return g;
};

const deps = (allowed: boolean, pin: string | null = null) => ({
  isSignupAllowed: async () => allowed,
  checkPin: vi.fn(async (_e: string, p: string) => (p === pin ? { tokenHash: "th" } : null)),
  pinStatus: async () => ({ ready: true, enabled: pin !== null }),
});

describe("auth service", () => {
  it("sends a code to an allowed email", async () => {
    const g = gateway();
    await createAuthService(g, deps(true)).requestCode({
      email: "a@b.co",
    });
    expect(g.sent).toEqual(["a@b.co"]);
  });
  it("refuses — before any email is sent — when the address is not on the beta list", async () => {
    const g = gateway();
    await expect(
      createAuthService(g, deps(false)).requestCode({ email: "x@y.co" }),
    ).rejects.toMatchObject({ code: "SIGNUP_CLOSED" });
    expect(g.sendEmailOtp).not.toHaveBeenCalled();
  });
  it("passes the verified code through", async () => {
    const g = gateway();
    await createAuthService(g, deps(true)).verifyCode({
      email: "a@b.co",
      code: "123456",
    });
    expect(g.verified).toEqual([["a@b.co", "123456"]]);
  });
  it("says after the code whether a PIN is set", async () => {
    const g = gateway();
    expect(
      await createAuthService(g, deps(true, "482916")).verifyCode({
        email: "a@b.co",
        code: "123456",
      }),
    ).toEqual({ pin: { ready: true, enabled: true } });
  });
  it("a right PIN starts a session, a wrong one does not", async () => {
    const g = gateway();
    const service = createAuthService(g, deps(true, "482916"));
    await service.signInWithPin({ email: "a@b.co", pin: "482916" });
    expect(g.verifyTokenHash).toHaveBeenCalledWith("th");
    await expect(service.signInWithPin({ email: "a@b.co", pin: "111222" })).rejects.toMatchObject({
      code: "PIN_INVALID",
    });
    expect(g.verifyTokenHash).toHaveBeenCalledTimes(1);
  });
  it("a native PIN sign-in checks the PIN the same way and hands the session back, never through cookies", async () => {
    const g = gateway();
    const d = deps(true, "482916");
    const service = createAuthService(g, d);
    await expect(service.signInWithPinNative({ email: "a@b.co", pin: "482916" })).resolves.toEqual({
      access_token: "a",
      refresh_token: "r",
      expires_at: 1,
    });
    expect(g.exchangeTokenHash).toHaveBeenCalledWith("th");
    await expect(
      service.signInWithPinNative({ email: "a@b.co", pin: "111222" }),
    ).rejects.toMatchObject({ code: "PIN_INVALID" });
    expect(d.checkPin).toHaveBeenCalledTimes(2);
    expect(g.exchangeTokenHash).toHaveBeenCalledTimes(1);
    expect(g.verifyTokenHash).not.toHaveBeenCalled();
  });
  it("signs a browser out through its cookie session", async () => {
    const g = gateway();
    await createAuthService(g, deps(true)).signOut();
    expect(g.signOut).toHaveBeenCalled();
    expect(g.revokeSession).not.toHaveBeenCalled();
  });
  it("signs a native client out by ending its token's session, never through cookies", async () => {
    const g = gateway();
    await createAuthService(g, deps(true)).signOutNative("abc.def.ghi");
    expect(g.revokeSession).toHaveBeenCalledWith("abc.def.ghi");
    expect(g.signOut).not.toHaveBeenCalled();
  });
});

describe("mapAuthError", () => {
  const err = (message: string, status: number, code?: string) =>
    new AuthError(message, status, code);
  it("maps rate limits", () => {
    expect(mapAuthError(err("x", 429, "over_email_send_rate_limit"), "send")).toMatchObject({
      code: "RATE_LIMITED",
      retryable: true,
    });
    expect(mapAuthError(err("x", 429), "verify").code).toBe("RATE_LIMITED");
  });
  it("maps a bad or expired code to OTP_INVALID", () => {
    expect(mapAuthError(err("expired", 403, "otp_expired"), "verify").code).toBe("OTP_INVALID");
    expect(mapAuthError(err("bad", 400, "invalid_credentials"), "verify").code).toBe("OTP_INVALID");
    expect(mapAuthError(err("bad", 422), "verify").code).toBe("OTP_INVALID");
  });
  it("does not blame the user for a server-side failure", () => {
    expect(mapAuthError(err("boom", 500), "verify").code).toBe("INTERNAL");
    expect(mapAuthError(err("boom", 500, "unexpected_failure"), "send").code).toBe("INTERNAL");
  });
  it("a network failure (no HTTP status) is retryable and never 'wrong code'", () => {
    const net = new AuthError("fetch failed", 0, "unexpected_failure");
    expect(mapAuthError(net, "verify")).toMatchObject({ code: "INTERNAL", retryable: true });
    expect(mapAuthError(new AuthError("fetch failed", undefined), "verify").code).toBe("INTERNAL");
  });
  it("a 4xx while SENDING is not an invalid-code problem", () => {
    expect(mapAuthError(err("nope", 400), "send").code).toBe("INTERNAL");
  });
});
