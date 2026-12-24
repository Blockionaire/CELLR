import { AuthApiError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The robot check's token on its way to Supabase Auth, and what Auth's refusal of it becomes. Both requests for a code
// use the publishable key: Auth skips the check only for an admin's token (docs/OPEN-SIGNUP.md).
const { signInWithOtp, createClient } = vi.hoisted(() => {
  const signInWithOtp = vi.fn(async (): Promise<{ data: object; error: unknown }> => ({
    data: {},
    error: null,
  }));
  return { signInWithOtp, createClient: vi.fn(() => ({ auth: { signInWithOtp } })) };
});
vi.mock("@supabase/supabase-js", async (original) => ({
  ...(await original<typeof import("@supabase/supabase-js")>()),
  createClient,
}));
vi.mock("@/server/db/clients", () => ({
  createCookieClient: async () => ({ auth: { signInWithOtp } }),
  createBearerClient: vi.fn(),
}));

const { createAuthGateway } = await import("./gateway");
const ways = [
  ["sendEmailOtp", true],
  ["sendStepUpCode", false],
] as const;

describe.each(ways)("%s and the robot check", (send, shouldCreateUser) => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_localstack_0000000000");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_localstack_00000000000000");
  });

  it("without a token asks exactly as before", async () => {
    await (await createAuthGateway())[send]("a@b.co");
    expect(signInWithOtp).toHaveBeenCalledWith({ email: "a@b.co", options: { shouldCreateUser } });
  });

  it("passes the token on, and never with the secret key", async () => {
    await (await createAuthGateway())[send]("a@b.co", "token-1");
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: "a@b.co",
      options: { shouldCreateUser, captchaToken: "token-1" },
    });
    expect(JSON.stringify(createClient.mock.calls)).not.toContain("sb_secret");
  });

  it.each([undefined, "token-1"])(
    "Auth's refusal is said in words and logged without the address or the token (%s)",
    async (token) => {
      signInWithOtp.mockResolvedValueOnce({
        data: {},
        error: new AuthApiError("captcha protection: request disallowed", 400, "captcha_failed"),
      });
      const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        await expect((await createAuthGateway())[send]("a@b.co", token)).rejects.toMatchObject({
          code: "CHECK_FAILED",
        });
        expect(warned.mock.calls.map(([line]) => JSON.parse(line as string))).toEqual([
          { level: "warn", event: "robot_check_refused", token: token ? "sent" : "missing" },
        ]);
      } finally {
        warned.mockRestore();
      }
    },
  );
});
