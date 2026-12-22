import { beforeEach, describe, expect, it, vi } from "vitest";

// checkPin and setPin against a stand-in for the service-role client: which database calls they make, in which order,
// and what they do with each answer. What those calls do in Postgres (budgets, the count, races) is tested in
// supabase/tests/99_pin_attempts.test.sql and scripts/db-pin-concurrency.sh.
type Answer = { data: unknown; error: { code?: string; message?: string } | null };
const calls: { fn: string; args: Record<string, unknown> }[] = [];
const answers = new Map<string, () => Answer>();
const generateLink = vi.fn(async () => ({
  data: { properties: { hashed_token: "token-hash" } },
  error: null as { code?: string; status?: number } | null,
}));
const db = {
  rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    return (answers.get(fn) ?? (() => ({ data: null, error: { code: "unexpected" } })))();
  }),
  auth: { admin: { generateLink } },
};
vi.mock("./client", () => ({ createServiceClient: () => db }));

const { checkPin, hashPin, setPin } = await import("./pin");

const STORED = await hashPin("482916");
const begin = (outcome: string, extra: Record<string, unknown> = {}) =>
  answers.set("pin_attempt_begin", () => ({
    data: [
      outcome === "check"
        ? { outcome, user_id: "u1", email: "a@b.co", pin_hash: STORED, ...extra }
        : { outcome, user_id: null, email: null, pin_hash: null },
    ],
    error: null,
  }));
const finish = (ok: boolean) =>
  answers.set("pin_attempt_finish", () => ({ data: ok, error: null }));

beforeEach(() => {
  calls.length = 0;
  answers.clear();
  generateLink.mockClear();
});

describe("checkPin", () => {
  it("passes the source to the budget, and a right PIN gives a token only after finish said yes", async () => {
    begin("check");
    finish(true);
    await expect(checkPin("a@b.co", "482916", "v4:192.0.2.1")).resolves.toEqual({
      tokenHash: "token-hash",
      userId: "u1",
    });
    expect(calls).toEqual([
      { fn: "pin_attempt_begin", args: { p_email: "a@b.co", p_source: "v4:192.0.2.1" } },
      { fn: "pin_attempt_finish", args: { p_user: "u1", p_pin_hash: STORED, p_ok: true } },
    ]);
    expect(generateLink).toHaveBeenCalledWith({ type: "magiclink", email: "a@b.co" });
  });

  it("a right PIN whose finish says no (changed, removed or locked meanwhile) gives nothing", async () => {
    begin("check");
    finish(false);
    await expect(checkPin("a@b.co", "482916", null)).resolves.toBeNull();
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("a wrong PIN is finished as wrong", async () => {
    begin("check");
    finish(false);
    await expect(checkPin("a@b.co", "111222", null)).resolves.toBeNull();
    expect(calls[1]).toMatchObject({ fn: "pin_attempt_finish", args: { p_ok: false } });
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("no PIN to check takes the same steps: a decoy hash, and a finish that can match nothing", async () => {
    begin("none");
    finish(true); // even a confused database cannot turn "none" into a session
    await expect(checkPin("x@b.co", "482916", null)).resolves.toBeNull();
    expect(calls.map((c) => c.fn)).toEqual(["pin_attempt_begin", "pin_attempt_finish"]);
    expect(calls[1]!.args).toMatchObject({
      p_user: "00000000-0000-0000-0000-000000000000",
      p_ok: false,
    });
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("a used-up budget is RATE_LIMITED, before any hash or finish", async () => {
    begin("limited");
    await expect(checkPin("a@b.co", "482916", "v4:192.0.2.1")).rejects.toMatchObject({
      code: "RATE_LIMITED",
      retryable: true,
    });
    expect(calls.map((c) => c.fn)).toEqual(["pin_attempt_begin"]);
  });

  it("every database error refuses, with no session and no detail", async () => {
    const failing = (): Answer => ({
      data: null,
      error: { code: "57014", message: "secret detail" },
    });
    for (const setup of [
      () => answers.set("pin_attempt_begin", failing),
      () => answers.set("pin_attempt_begin", () => ({ data: [], error: null })),
      () => {
        begin("check");
        answers.set("pin_attempt_finish", failing);
      },
      () => {
        begin("check");
        answers.set("pin_attempt_finish", () => ({ data: null, error: null }));
      },
    ]) {
      answers.clear();
      setup();
      const result = await checkPin("a@b.co", "482916", null).then(
        (value) => ({ value }),
        (error: { code?: string; message?: string }) => ({ error }),
      );
      if ("value" in result) expect(result.value).toBeNull();
      else {
        expect(result.error.code).toBe("INTERNAL");
        expect(result.error.message).not.toContain("secret");
      }
    }
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("a failed sign-in link is INTERNAL", async () => {
    begin("check");
    finish(true);
    generateLink.mockResolvedValueOnce({
      data: { properties: { hashed_token: "" } },
      error: { code: "unexpected_failure", status: 500 },
    });
    await expect(checkPin("a@b.co", "482916", null)).rejects.toMatchObject({ code: "INTERNAL" });
  });
});

describe("setPin", () => {
  const proof = {
    sessionId: "5f0c3e9a-2b7d-4c1e-9a8f-0123456789ab",
    otpAt: "2027-01-02T10:00:00.000Z",
  };

  it("sets through pin_set with the session's facts and a fresh hash", async () => {
    answers.set("pin_set", () => ({ data: true, error: null }));
    await setPin("u1", "482916", proof);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      fn: "pin_set",
      args: { p_user: "u1", p_session: proof.sessionId, p_otp_at: proof.otpAt },
    });
    expect(String(calls[0]!.args.p_pin_hash)).toMatch(/^scrypt\$16384\$8\$1\$/);
  });

  it("without a recent email code: REAUTH_REQUIRED", async () => {
    answers.set("pin_set", () => ({ data: false, error: null }));
    await expect(setPin("u1", "482916", proof)).rejects.toMatchObject({ code: "REAUTH_REQUIRED" });
  });

  it("unknown facts are sent as values that match no proof and no recent sign-in", async () => {
    answers.set("pin_set", () => ({ data: false, error: null }));
    await expect(setPin("u1", "482916", { sessionId: null, otpAt: null })).rejects.toMatchObject({
      code: "REAUTH_REQUIRED",
    });
    expect(calls[0]!.args).toMatchObject({
      p_session: "00000000-0000-0000-0000-000000000000",
      p_otp_at: "1970-01-01T00:00:00Z",
    });
  });
});
