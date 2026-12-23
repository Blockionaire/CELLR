import { beforeEach, describe, expect, it, vi } from "vitest";

// checkPin and setPin against a stand-in for the service-role client: which database calls they make, in which order,
// and what they do with each answer. What those calls do in Postgres (budgets, the count, races) is tested in
// supabase/tests/99_pin_attempts.test.sql and scripts/db-pin-concurrency.sh.
type Answer = { data: unknown; error: { code?: string; message?: string } | null };
const calls: { fn: string; args: Record<string, unknown> }[] = [];
const answers = new Map<string, () => Answer>();
type AuthError = { code?: string; status?: number } | null;
// Auth's admin API as it is now: by default u1 still has a@b.co, and the link Auth makes is u1's.
const getUserById = vi.fn(async (id: string) => ({
  data: { user: { id, email: "a@b.co" } as { id: string; email?: string } | null },
  error: null as AuthError,
}));
const generateLink = vi.fn(async (options: { type: string; email: string }) => {
  void options; // which options each call had is read from the mock's calls
  return {
    data: {
      properties: { hashed_token: "token-hash" },
      user: { id: "u1" } as { id: string } | null,
    },
    error: null as AuthError,
  };
});
let pinRow: { failed: number } | null = null;
const db = {
  rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    return (answers.get(fn) ?? (() => ({ data: null, error: { code: "unexpected" } })))();
  }),
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: pinRow, error: null }) }) }),
  }),
  auth: { admin: { generateLink, getUserById } },
};
vi.mock("./client", () => ({ createServiceClient: () => db }));

const { checkPin, hashPin, pinStatus, setPin } = await import("./pin");

const STORED = await hashPin("482916");
const begin = (outcome: string, extra: Record<string, unknown> = {}) =>
  answers.set("pin_attempt_begin", () => ({
    data: [
      outcome === "check"
        ? { outcome, user_id: "u1", email: "a@b.co", pin_hash: STORED, attempt: "att-1", ...extra }
        : { outcome, user_id: null, email: null, pin_hash: null, attempt: null },
    ],
    error: null,
  }));
const finish = (ok: boolean) =>
  answers.set("pin_attempt_finish", () => ({ data: ok, error: null }));

beforeEach(() => {
  calls.length = 0;
  answers.clear();
  generateLink.mockClear();
  getUserById.mockClear();
  pinRow = null;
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
      { fn: "pin_attempt_finish", args: { p_attempt: "att-1", p_pin_hash: STORED, p_ok: true } },
    ]);
    expect(getUserById).toHaveBeenCalledWith("u1");
    expect(generateLink).toHaveBeenCalledWith({ type: "magiclink", email: "a@b.co" });
  });

  it("the link goes to the address the person has now, read by id after the check", async () => {
    begin("check"); // found under its old address
    finish(true);
    getUserById.mockResolvedValueOnce({
      data: { user: { id: "u1", email: "new@b.co" } },
      error: null,
    });
    await expect(checkPin("a@b.co", "482916", null)).resolves.toEqual({
      tokenHash: "token-hash",
      userId: "u1",
    });
    expect(generateLink).toHaveBeenCalledWith({ type: "magiclink", email: "new@b.co" });
  });

  it("an account deleted since the check: no link, no session", async () => {
    begin("check");
    finish(true);
    getUserById.mockResolvedValueOnce({
      data: { user: null },
      error: { code: "user_not_found", status: 404 },
    });
    await expect(checkPin("a@b.co", "482916", null)).resolves.toBeNull();
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("a link Auth made for someone else (the address moved, or a new account under it): nothing", async () => {
    begin("check");
    finish(true);
    generateLink.mockResolvedValueOnce({
      data: { properties: { hashed_token: "someone-elses" }, user: { id: "u2" } },
      error: null,
    });
    await expect(checkPin("a@b.co", "482916", null)).resolves.toBeNull();
  });

  it("Auth not answering about the person is INTERNAL, never a session", async () => {
    begin("check");
    finish(true);
    getUserById.mockResolvedValueOnce({ data: { user: null }, error: { status: 503 } });
    await expect(checkPin("a@b.co", "482916", null)).rejects.toMatchObject({ code: "INTERNAL" });
    expect(generateLink).not.toHaveBeenCalled();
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
      p_attempt: "00000000-0000-0000-0000-000000000000",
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
      data: { properties: { hashed_token: "" }, user: null },
      error: { code: "unexpected_failure", status: 500 },
    });
    await expect(checkPin("a@b.co", "482916", null)).rejects.toMatchObject({ code: "INTERNAL" });
  });
});

describe("setPin", () => {
  const proof = { sessionId: "5f0c3e9a-2b7d-4c1e-9a8f-0123456789ab" };

  it("sets through pin_set with the session and a fresh hash", async () => {
    answers.set("pin_set", () => ({ data: true, error: null }));
    await setPin("u1", "482916", proof);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      fn: "pin_set",
      args: { p_user: "u1", p_session: proof.sessionId },
    });
    expect(Object.keys(calls[0]!.args).sort()).toEqual(["p_pin_hash", "p_session", "p_user"]);
    expect(String(calls[0]!.args.p_pin_hash)).toMatch(/^scrypt\$16384\$8\$1\$/);
  });

  it("without a proof of an email code: REAUTH_REQUIRED", async () => {
    answers.set("pin_set", () => ({ data: false, error: null }));
    await expect(setPin("u1", "482916", proof)).rejects.toMatchObject({ code: "REAUTH_REQUIRED" });
  });

  it("an unknown session is sent as one no proof is ever recorded for", async () => {
    answers.set("pin_set", () => ({ data: false, error: null }));
    await expect(setPin("u1", "482916", { sessionId: null })).rejects.toMatchObject({
      code: "REAUTH_REQUIRED",
    });
    expect(calls[0]!.args).toMatchObject({ p_session: "00000000-0000-0000-0000-000000000000" });
  });
});

describe("pinStatus", () => {
  const proof = { sessionId: "5f0c3e9a-2b7d-4c1e-9a8f-0123456789ab" };

  it("no PIN, a usable one, and one locked after five counted tries", async () => {
    pinRow = null;
    await expect(pinStatus("u1")).resolves.toEqual({ ready: true, enabled: false });
    pinRow = { failed: 4 };
    await expect(pinStatus("u1")).resolves.toEqual({ ready: true, enabled: true });
    pinRow = { failed: 5 };
    await expect(pinStatus("u1")).resolves.toEqual({ ready: true, enabled: false, locked: true });
  });

  it("with the session: whether it holds a proof", async () => {
    pinRow = { failed: 5 };
    answers.set("pin_change_allowed", () => ({ data: true, error: null }));
    await expect(pinStatus("u1", proof)).resolves.toEqual({
      ready: true,
      enabled: false,
      locked: true,
      confirmed: true,
    });
    expect(calls).toEqual([
      { fn: "pin_change_allowed", args: { p_user: "u1", p_session: proof.sessionId } },
    ]);
  });
});
