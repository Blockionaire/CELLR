import { describe, expect, it, vi } from "vitest";
import { createSupabaseAuthGateway } from "./supabase-gateway";

/**
 * The REAL supabase-js against a fake Supabase Auth (no mock of createClient), because what is tested here lives
 * inside supabase-js: a client that kept the last session in memory (`verifyOtp` and `refreshSession` both store it,
 * also with `persistSession: false`) renews that stored session by itself when it is within 90 seconds of expiry
 * (EXPIRY_MARGIN_MS, in `refreshSession`'s own session load), then renews again with the token it was given. That
 * presents one single-use refresh token twice, and Auth ends the session (contract §3.4). One renewal is one /token
 * call, whatever the remaining lifetime.
 */

const SUPABASE_URL = "http://auth.fake.test";
const USER = { id: "user-a", aud: "authenticated", role: "authenticated", email: "a@cellr.test" };

/** Rotates refresh tokens and forgets each one once used, like the local stack's fake Auth. */
function fakeAuth(lifetimeSeconds: number) {
  const live = new Set<string>();
  let issued = 0;
  const calls: string[] = [];
  const issue = () => {
    issued += 1;
    const refresh = `r${issued}`;
    live.add(refresh);
    return {
      access_token: `a${issued}`,
      refresh_token: refresh,
      token_type: "bearer",
      expires_in: lifetimeSeconds,
      expires_at: Math.floor(Date.now() / 1000) + lifetimeSeconds,
      user: USER,
    };
  };
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" },
    });
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, string>) : {};
    if (url.pathname === "/auth/v1/verify") {
      calls.push("verify");
      return json(200, issue());
    }
    if (
      url.pathname === "/auth/v1/token" &&
      url.searchParams.get("grant_type") === "refresh_token"
    ) {
      const token = body.refresh_token ?? "";
      calls.push(`token ${token}`);
      if (!live.delete(token))
        return json(400, { code: "refresh_token_not_found", msg: "Invalid Refresh Token" });
      return json(200, issue());
    }
    return json(404, { code: "not_found", msg: url.pathname });
  });
  return { fetch, calls };
}

describe("a renewal through the real supabase-js", () => {
  it.each([
    ["outside the 90-second margin", 3_600],
    ["inside the 90-second margin", 45],
  ])(
    "sends each refresh token exactly once, over two renewals in one process (%s)",
    async (_, lifetime) => {
      const auth = fakeAuth(lifetime);
      const gateway = createSupabaseAuthGateway({
        supabaseUrl: SUPABASE_URL,
        publishableKey: "sb_publishable_localstack_0000000000",
        fetch: auth.fetch as unknown as typeof fetch,
      });

      const first = await gateway.verifyCode("a@cellr.test", "123456");
      expect(first.refreshToken).toBe("r1");
      const second = await gateway.refresh(first.refreshToken);
      expect(second.refreshToken).toBe("r2");
      const third = await gateway.refresh(second.refreshToken);
      expect(third.refreshToken).toBe("r3");

      expect(auth.calls).toEqual(["verify", "token r1", "token r2"]);
    },
  );

  it("does not answer a second renewal of a refused token from a cached failure", async () => {
    const auth = fakeAuth(45);
    const gateway = createSupabaseAuthGateway({
      supabaseUrl: SUPABASE_URL,
      publishableKey: "sb_publishable_localstack_0000000000",
      fetch: auth.fetch as unknown as typeof fetch,
    });
    await expect(gateway.refresh("unknown")).rejects.toMatchObject({ kind: "refused" });
    await expect(gateway.refresh("unknown")).rejects.toMatchObject({ kind: "refused" });
    // Both reached Auth: no 60-second failure cache in between that would hide a recovered server.
    expect(auth.calls).toEqual(["token unknown", "token unknown"]);
  });
});
