import { describe, expect, it, vi, type Mock } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseAuthGateway } from "./supabase-gateway";

vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn() }));

const session = {
  access_token: "access-1",
  refresh_token: "refresh-1",
  expires_at: 9_000,
  expires_in: 3_600,
  token_type: "bearer",
  user: { id: "user-a", email: "kept out of the token set" },
};

function setup() {
  const auth = {
    signInWithOtp: vi.fn(async () => ({ data: {}, error: null as unknown })),
    verifyOtp: vi.fn(async () => ({
      data: { session, user: session.user },
      error: null as unknown,
    })),
    refreshSession: vi.fn(async () => ({
      data: { session, user: session.user },
      error: null as unknown,
    })),
  };
  (createClient as unknown as Mock).mockReset().mockReturnValue({ auth });
  const gateway = createSupabaseAuthGateway({
    supabaseUrl: "http://192.168.1.20:54321",
    publishableKey: "sb_publishable_localstack_0000000000",
  });
  return { auth, gateway };
}

describe("the Supabase Auth gateway", () => {
  it("builds a client that stores nothing and renews nothing by itself", async () => {
    const { gateway } = setup();
    await gateway.sendCode("native-a@cellr.test");
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledWith(
      "http://192.168.1.20:54321",
      "sb_publishable_localstack_0000000000",
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
    );
  });

  it("asks for the code exactly as the web app's server does", async () => {
    const { auth, gateway } = setup();
    await gateway.sendCode("native-a@cellr.test");
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "native-a@cellr.test",
      options: { shouldCreateUser: true },
    });
  });

  it("sends the robot check's token along when there is one, and says when Auth refuses it", async () => {
    const { auth, gateway } = setup();
    await gateway.sendCode("native-a@cellr.test", "token-1");
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "native-a@cellr.test",
      options: { shouldCreateUser: true, captchaToken: "token-1" },
    });
    auth.signInWithOtp.mockResolvedValueOnce({
      data: {},
      error: { name: "AuthApiError", status: 400, code: "captcha_failed" },
    });
    await expect(gateway.sendCode("native-a@cellr.test")).rejects.toMatchObject({
      failure: "CHECK_FAILED",
    });
  });

  it("exchanges the code for the four fields the client keeps, and nothing else of the session", async () => {
    const { auth, gateway } = setup();
    expect(await gateway.verifyCode("native-a@cellr.test", "123456")).toEqual({
      accessToken: "access-1",
      refreshToken: "refresh-1",
      expiresAt: 9_000,
      userId: "user-a",
    });
    expect(auth.verifyOtp).toHaveBeenCalledWith({
      email: "native-a@cellr.test",
      token: "123456",
      type: "email",
    });
  });

  it("maps a wrong code, a rate limit and a lost connection apart", async () => {
    const { auth, gateway } = setup();
    auth.verifyOtp.mockResolvedValueOnce({
      data: {} as never,
      error: { status: 403, code: "otp_expired" },
    });
    await expect(gateway.verifyCode("a@cellr.test", "000000")).rejects.toMatchObject({
      failure: "OTP_INVALID",
    });
    auth.verifyOtp.mockResolvedValueOnce({ data: {} as never, error: { status: 429 } });
    await expect(gateway.verifyCode("a@cellr.test", "000000")).rejects.toMatchObject({
      failure: "RATE_LIMITED",
    });
    auth.verifyOtp.mockRejectedValueOnce(new TypeError("Network request failed"));
    await expect(gateway.verifyCode("a@cellr.test", "000000")).rejects.toMatchObject({
      failure: "NETWORK",
    });
  });

  it("recognises the allow-list's refusal by Auth's whole answer, and nothing less (contract §3.1 step 3)", async () => {
    const { auth, gateway } = setup();
    const refusal = {
      name: "AuthApiError",
      status: 500,
      code: "unexpected_failure",
      message: "Database error saving new user",
    };
    auth.signInWithOtp.mockResolvedValueOnce({ data: {} as never, error: refusal });
    await expect(gateway.sendCode("native-unlisted@cellr.test")).rejects.toMatchObject({
      failure: "SIGNUP_CLOSED",
    });
    auth.signInWithOtp.mockResolvedValueOnce({
      data: {} as never,
      error: { ...refusal, message: "Something else broke" },
    });
    await expect(gateway.sendCode("native-unlisted@cellr.test")).rejects.toMatchObject({
      failure: "INTERNAL",
    });
  });

  it("does not sign anyone in on an answer without a session", async () => {
    const { auth, gateway } = setup();
    auth.verifyOtp.mockResolvedValueOnce({
      data: { session: null, user: null } as never,
      error: null,
    });
    await expect(gateway.verifyCode("a@cellr.test", "123456")).rejects.toMatchObject({
      failure: "OTP_INVALID",
    });
  });

  it("renews with the refresh token it is given, not with a session of its own", async () => {
    const { auth, gateway } = setup();
    expect((await gateway.refresh("refresh-0")).accessToken).toBe("access-1");
    expect(auth.refreshSession).toHaveBeenCalledWith({ refresh_token: "refresh-0" });
  });

  it("tells a refused renewal from one that got no answer", async () => {
    const { auth, gateway } = setup();
    auth.refreshSession.mockResolvedValueOnce({
      data: { session: null, user: null } as never,
      error: { name: "AuthApiError", status: 400, code: "refresh_token_not_found" },
    });
    await expect(gateway.refresh("refresh-0")).rejects.toMatchObject({ kind: "refused" });
    auth.refreshSession.mockResolvedValueOnce({ data: {} as never, error: { status: 0 } });
    await expect(gateway.refresh("refresh-0")).rejects.toMatchObject({ kind: "unavailable" });
    auth.refreshSession.mockRejectedValueOnce(new Error("threw"));
    await expect(gateway.refresh("refresh-0")).rejects.toMatchObject({ kind: "unavailable" });
    auth.refreshSession.mockResolvedValueOnce({
      data: { session: null, user: null } as never,
      error: null,
    });
    await expect(gateway.refresh("refresh-0")).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("builds a new client for every call, so none carries a session or a failure into the next", async () => {
    const { gateway } = setup();
    await gateway.sendCode("a@cellr.test");
    await gateway.verifyCode("a@cellr.test", "123456");
    await gateway.refresh("refresh-1");
    expect(createClient).toHaveBeenCalledTimes(3);
  });
});
