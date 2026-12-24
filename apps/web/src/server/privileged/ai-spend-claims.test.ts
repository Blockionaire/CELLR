import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiSpendClaims } from "./ai-spend-claims";
import { claimSharedProfileResearch } from "./shared-profiles";

interface Answer {
  data: unknown;
  error: { code: string; message: string } | null;
}
const { rpc, state } = vi.hoisted(() => {
  const state = { answer: { data: null, error: null } as unknown, configured: true };
  return { state, rpc: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => state.answer) };
});
vi.mock("server-only", () => ({}));
vi.mock("./client", () => ({ createServiceClient: () => (state.configured ? { rpc } : null) }));

const me = "aaaaaaaa-0000-4000-8000-000000000001";
const someoneElse = "aaaaaaaa-0000-4000-8000-000000000009";
const key = {
  householdId: "bbbbbbbb-0000-4000-8000-000000000002",
  vintageId: "cccccccc-0000-4000-8000-000000000003",
  kind: "value" as const,
};
const token = "dddddddd-0000-4000-8000-000000000004";
const answer = (a: Partial<Answer>) => void (state.answer = { data: null, error: null, ...a });
const away = { code: "AI_UNAVAILABLE", retryable: true };
/** Its migration is not applied: said as that, and not as something to try again. */
const notReady = {
  code: "AI_UNAVAILABLE",
  retryable: false,
  message: expect.stringContaining("one more database step"),
};

beforeEach(() => {
  rpc.mockClear();
  state.configured = true;
  answer({});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the claim before a paid AI call (0087)", () => {
  it("is always asked for this request's person, whatever the key says", async () => {
    answer({ data: { granted: true, token, seconds: 300 } });
    await aiSpendClaims(me).claim({ ...key, ...({ p_actor: someoneElse } as object) });
    expect(rpc).toHaveBeenCalledWith("claim_ai_spend", {
      p_actor: me,
      p_household_id: key.householdId,
      p_vintage_id: key.vintageId,
      p_kind: "value",
    });
  });

  it("granted: the token and how long it lasts; not granted: no token", async () => {
    answer({ data: { granted: true, token, seconds: 300 } });
    await expect(aiSpendClaims(me).claim(key)).resolves.toEqual({ token, seconds: 300 });
    answer({ data: { granted: false, token: null, seconds: 0 } });
    await expect(aiSpendClaims(me).claim(key)).resolves.toEqual({ token: null });
  });

  it.each([
    ["the server may not call it", { error: { code: "42501", message: "permission denied" } }],
    ["the database is away", { error: { code: "", message: "fetch failed" } }],
    ["nothing", { data: null }],
    ["a grant without a token", { data: { granted: true, token: null, seconds: 300 } }],
    ["a grant without a time", { data: { granted: true, token } }],
    ["something else", { data: "yes" }],
  ])("%s: never a go-ahead", async (_name, given) => {
    answer(given);
    await expect(aiSpendClaims(me).claim(key)).rejects.toMatchObject(away);
  });

  it.each(["PGRST202", "42883"])(
    "the function is missing (%s): never a go-ahead, and asking again does not help",
    async (code) => {
      answer({ error: { code, message: "no function" } });
      await expect(aiSpendClaims(me).claim(key)).rejects.toMatchObject(notReady);
      await expect(aiSpendClaims(me).running(key)).rejects.toMatchObject(notReady);
      expect(console.error).toHaveBeenCalled(); // the operator finds it in the log
    },
  );

  it("no service role: never a go-ahead", async () => {
    state.configured = false;
    await expect(aiSpendClaims(me).claim(key)).rejects.toMatchObject(away);
    await expect(aiSpendClaims(me).running(key)).rejects.toMatchObject(away);
  });

  it("a refusal of the person or the wine is said as what it is", async () => {
    answer({ error: { code: "42501", message: "not_a_member" } });
    await expect(aiSpendClaims(me).claim(key)).rejects.toMatchObject({ code: "FORBIDDEN" });
    answer({ error: { code: "P0001", message: "not_found" } });
    await expect(aiSpendClaims(me).claim(key)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("running: only a plain yes is a yes, and an error is not an answer", async () => {
    answer({ data: true });
    await expect(aiSpendClaims(me).running(key)).resolves.toBe(true);
    answer({ data: false });
    await expect(aiSpendClaims(me).running(key)).resolves.toBe(false);
    answer({ error: { code: "57014", message: "timeout" } });
    await expect(aiSpendClaims(me).running(key)).rejects.toMatchObject(away);
  });

  it("is given back with its token, and a failure to do so is not an error", async () => {
    await aiSpendClaims(me).release(key, token);
    expect(rpc).toHaveBeenCalledWith("release_ai_spend", {
      p_household_id: key.householdId,
      p_vintage_id: key.vintageId,
      p_kind: "value",
      p_token: token,
    });
    answer({ error: { code: "57014", message: "timeout" } });
    await expect(aiSpendClaims(me).release(key, token)).resolves.toBeUndefined();
  });
});

describe("the claim on a shared profile's research (0039)", () => {
  it("is asked for as long as the household's own claim lasts", async () => {
    answer({ data: { granted: true, token } });
    await expect(claimSharedProfileResearch(key.vintageId, "en")).resolves.toEqual({
      mine: true,
      token,
    });
    expect(rpc).toHaveBeenCalledWith("claim_shared_profile_research", {
      p_vintage_id: key.vintageId,
      p_language: "en",
      p_ttl_seconds: 300,
    });
  });

  it("nothing to share is a go-ahead without a token; a claim that cannot be asked never is", async () => {
    answer({ data: { granted: true, token: null } });
    await expect(claimSharedProfileResearch(key.vintageId, "en")).resolves.toEqual({
      mine: true,
      token: null,
    });
    answer({ error: { code: "PGRST202", message: "no function" } });
    await expect(claimSharedProfileResearch(key.vintageId, "en")).rejects.toMatchObject(notReady);
    answer({ error: { code: "57014", message: "timeout" } });
    await expect(claimSharedProfileResearch(key.vintageId, "en")).rejects.toMatchObject(away);
    answer({ data: null });
    await expect(claimSharedProfileResearch(key.vintageId, "en")).rejects.toMatchObject(away);
    state.configured = false;
    await expect(claimSharedProfileResearch(key.vintageId, "en")).rejects.toMatchObject(away);
  });
});
