import { AuthError } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { DomainError } from "@cellr/domain";
import { createAuthService } from "./service";
import { mapAuthError, sessionIdOf } from "./gateway";
import type { AuthGateway } from "./types";

const SESSION = "5f0c3e9a-2b7d-4c1e-9a8f-0123456789ab";

const gateway = (): AuthGateway & { sent: string[]; verified: [string, string][] } => {
  const g = {
    sent: [] as string[],
    verified: [] as [string, string][],
    sendEmailOtp: vi.fn(async (e: string) => void g.sent.push(e)),
    verifyEmailOtp: vi.fn(async (e: string, c: string) => {
      g.verified.push([e, c]);
      return { userId: "u1", sessionId: SESSION as string | null };
    }),
    verifyTokenHash: vi.fn(async () => {}),
    exchangeTokenHash: vi.fn(async () => ({
      access_token: "a",
      refresh_token: "r",
      expires_at: 1,
    })),
    sendStepUpCode: vi.fn(async () => {}),
    confirmStepUpCode: vi.fn(async (_e: string, c: string) => {
      if (c !== "654321") throw new DomainError("OTP_INVALID");
      return { userId: "u1" };
    }),
    signOut: vi.fn(async () => {}),
    revokeSession: vi.fn(async () => {}),
  };
  return g;
};

const deps = (allowed: boolean, pin: string | null = null) => ({
  spendSignIn: vi.fn(async (...[]: [string, string, string | null]) => {}),
  isSignupAllowed: async () => allowed,
  checkPin: vi.fn(async (...[, p]: [string, string, string | null]) =>
    p === pin ? { tokenHash: "th", userId: "u1" } : null,
  ),
  pinStatus: async () => ({ ready: true, enabled: pin !== null }),
  spendPinStepUp: vi.fn(async () => {}),
  recordPinProof: vi.fn(async () => {}),
});

describe("sessionIdOf", () => {
  const token = (payload: object) =>
    ["e30", Buffer.from(JSON.stringify(payload)).toString("base64url"), "sig"].join(".");
  it("reads the session id of a token Auth just issued", () => {
    expect(sessionIdOf(token({ session_id: SESSION, sub: "u1" }))).toBe(SESSION);
  });
  it("anything else is unknown", () => {
    for (const t of [undefined, "", "a.b", token({ session_id: "nope" }), token({})])
      expect(sessionIdOf(t)).toBeNull();
  });
});

describe("auth service", () => {
  it("sends a code to an allowed email", async () => {
    const g = gateway();
    await createAuthService(g, deps(true)).requestCode(
      {
        email: "a@b.co",
      },
      null,
    );
    expect(g.sent).toEqual(["a@b.co"]);
  });
  it("hands the robot check's token on, for both kinds of code", async () => {
    const g = gateway();
    const service = createAuthService(g, deps(true));
    await service.requestCode({ email: "a@b.co", captchaToken: "t1" }, null);
    expect(g.sendEmailOtp).toHaveBeenCalledWith("a@b.co", "t1");
    await service.sendPinStepUpCode({ userId: "u1", email: "a@b.co", sessionId: SESSION }, "t2");
    expect(g.sendStepUpCode).toHaveBeenCalledWith("a@b.co", "t2");
  });
  it("refuses — before any email is sent — when the address is not on the beta list", async () => {
    const g = gateway();
    await expect(
      createAuthService(g, deps(false)).requestCode({ email: "x@y.co" }, null),
    ).rejects.toMatchObject({ code: "SIGNUP_CLOSED" });
    expect(g.sendEmailOtp).not.toHaveBeenCalled();
  });
  it("counts a request and a try for this visitor and address, before anything is looked up or sent", async () => {
    const g = gateway();
    const d = deps(true);
    const order: string[] = [];
    d.spendSignIn.mockImplementation(async () => void order.push("counted"));
    d.isSignupAllowed = async () => (order.push("looked up"), true);
    const service = createAuthService(g, d);
    await service.requestCode({ email: "a@b.co" }, "v4:192.0.2.1");
    await service.verifyCode({ email: "a@b.co", code: "123456" }, "v4:192.0.2.1");
    expect(d.spendSignIn.mock.calls).toEqual([
      ["code", "a@b.co", "v4:192.0.2.1"],
      ["check", "a@b.co", "v4:192.0.2.1"],
    ]);
    expect(order).toEqual(["counted", "looked up", "counted"]);
  });
  it("a used-up budget refuses the same whoever is on the list, and nothing is sent or checked", async () => {
    for (const allowed of [true, false]) {
      const g = gateway();
      const d = deps(allowed);
      d.spendSignIn.mockRejectedValue(new DomainError("RATE_LIMITED"));
      const service = createAuthService(g, d);
      await expect(service.requestCode({ email: "a@b.co" }, null)).rejects.toMatchObject({
        code: "RATE_LIMITED",
      });
      await expect(
        service.verifyCode({ email: "a@b.co", code: "123456" }, null),
      ).rejects.toMatchObject({ code: "RATE_LIMITED" });
      expect(g.sent).toEqual([]);
      expect(g.verified).toEqual([]);
    }
  });
  it("passes the verified code through", async () => {
    const g = gateway();
    await createAuthService(g, deps(true)).verifyCode(
      {
        email: "a@b.co",
        code: "123456",
      },
      null,
    );
    expect(g.verified).toEqual([["a@b.co", "123456"]]);
  });
  it("says after the code whether a PIN is set", async () => {
    const g = gateway();
    expect(
      await createAuthService(g, deps(true, "482916")).verifyCode(
        {
          email: "a@b.co",
          code: "123456",
        },
        null,
      ),
    ).toEqual({ pin: { ready: true, enabled: true, confirmed: true } });
  });
  it("a code the server verified is the proof for the session it started: no second code to set a PIN", async () => {
    const g = gateway();
    const d = deps(true);
    await createAuthService(g, d).verifyCode({ email: "a@b.co", code: "123456" }, null);
    expect(d.recordPinProof).toHaveBeenCalledWith("u1", SESSION);
  });
  it("without a session id, or if the proof is not recorded, the sign-in still works: a code is asked later", async () => {
    const g = gateway();
    vi.mocked(g.verifyEmailOtp).mockResolvedValueOnce({ userId: "u1", sessionId: null });
    const d = deps(true);
    expect(await createAuthService(g, d).verifyCode({ email: "a@b.co", code: "1" }, null)).toEqual({
      pin: { ready: true, enabled: false, confirmed: false },
    });
    expect(d.recordPinProof).not.toHaveBeenCalled();
    d.recordPinProof.mockRejectedValueOnce(new Error("database down"));
    expect(await createAuthService(g, d).verifyCode({ email: "a@b.co", code: "1" }, null)).toEqual({
      pin: { ready: true, enabled: false, confirmed: false },
    });
  });
  it("a right PIN starts a session, a wrong one does not", async () => {
    const g = gateway();
    const service = createAuthService(g, deps(true, "482916"));
    await service.signInWithPin({ email: "a@b.co", pin: "482916" }, "v4:192.0.2.1");
    expect(g.verifyTokenHash).toHaveBeenCalledWith("th", "u1");
    await expect(
      service.signInWithPin({ email: "a@b.co", pin: "111222" }, null),
    ).rejects.toMatchObject({ code: "PIN_INVALID" });
    expect(g.verifyTokenHash).toHaveBeenCalledTimes(1);
  });
  it("a native PIN sign-in checks the PIN the same way and hands the session back, never through cookies", async () => {
    const g = gateway();
    const d = deps(true, "482916");
    const service = createAuthService(g, d);
    await expect(
      service.signInWithPinNative({ email: "a@b.co", pin: "482916" }, "v4:192.0.2.1"),
    ).resolves.toEqual({
      access_token: "a",
      refresh_token: "r",
      expires_at: 1,
    });
    expect(g.exchangeTokenHash).toHaveBeenCalledWith("th", "u1");
    await expect(
      service.signInWithPinNative({ email: "a@b.co", pin: "111222" }, null),
    ).rejects.toMatchObject({ code: "PIN_INVALID" });
    expect(d.checkPin).toHaveBeenCalledTimes(2);
    expect(d.checkPin).toHaveBeenNthCalledWith(1, "a@b.co", "482916", "v4:192.0.2.1");
    expect(g.exchangeTokenHash).toHaveBeenCalledTimes(1);
    expect(g.verifyTokenHash).not.toHaveBeenCalled();
  });
  describe("step-up before a PIN is set", () => {
    const caller = {
      userId: "u1",
      email: "a@b.co",
      sessionId: "5f0c3e9a-2b7d-4c1e-9a8f-0123456789ab",
    };
    it("sends a code to the signed-in person's own email, after spending one of their requests", async () => {
      const g = gateway();
      const d = deps(true);
      await createAuthService(g, d).sendPinStepUpCode(caller);
      expect(d.spendPinStepUp).toHaveBeenCalledWith("u1", "code");
      expect(g.sendStepUpCode).toHaveBeenCalledWith("a@b.co", undefined);
    });
    it("sends nothing when the budget is spent, or the session names no email", async () => {
      const g = gateway();
      const d = deps(true);
      d.spendPinStepUp.mockRejectedValueOnce(new DomainError("RATE_LIMITED"));
      const service = createAuthService(g, d);
      await expect(service.sendPinStepUpCode(caller)).rejects.toMatchObject({
        code: "RATE_LIMITED",
      });
      await expect(service.sendPinStepUpCode({ ...caller, email: null })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      expect(g.sendStepUpCode).not.toHaveBeenCalled();
    });
    it("a right code of the caller's own records a proof for this session; a wrong one records nothing", async () => {
      const g = gateway();
      const d = deps(true);
      const service = createAuthService(g, d);
      await expect(service.confirmPinStepUpCode(caller, "111111")).rejects.toMatchObject({
        code: "OTP_INVALID",
      });
      expect(d.recordPinProof).not.toHaveBeenCalled();
      await service.confirmPinStepUpCode(caller, "654321");
      expect(d.spendPinStepUp).toHaveBeenCalledTimes(2);
      expect(d.spendPinStepUp).toHaveBeenCalledWith("u1", "confirm");
      expect(d.recordPinProof).toHaveBeenCalledWith("u1", caller.sessionId);
    });
    it("records nothing for someone else's code, or without a session id to bind it to", async () => {
      const g = gateway();
      vi.mocked(g.confirmStepUpCode).mockResolvedValueOnce({ userId: "someone-else" });
      const d = deps(true);
      const service = createAuthService(g, d);
      await expect(service.confirmPinStepUpCode(caller, "654321")).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        service.confirmPinStepUpCode({ ...caller, sessionId: null }, "654321"),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(d.recordPinProof).not.toHaveBeenCalled();
    });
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
