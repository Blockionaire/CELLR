import { beforeEach, describe, expect, it, vi } from "vitest";
import { profileWrites, serverCalls } from "./server-calls";

/** A service-role client that records every call and answers what each test sets. */
const { calls, answers, service } = vi.hoisted(() => {
  const calls: Array<{ table?: string; op: string; args: unknown[] }> = [];
  const answers = {
    members: 1,
    updated: [] as Array<{ id: string }>,
    insertError: null as { code: string } | null,
  };
  const query = (table: string) => {
    const chain: Record<string, unknown> = {};
    const record =
      (op: string) =>
      (...args: unknown[]) => {
        calls.push({ table, op, args });
        return chain;
      };
    for (const op of ["eq", "update"]) chain[op] = record(op);
    chain.select = (...args: unknown[]) => {
      calls.push({ table, op: "select", args });
      if (table === "household_members")
        return {
          eq: () => ({ eq: async () => ({ count: answers.members, error: null }) }),
        };
      return Promise.resolve({ data: answers.updated, error: null });
    };
    chain.insert = async (...args: unknown[]) => {
      calls.push({ table, op: "insert", args });
      return { error: answers.insertError };
    };
    return chain;
  };
  const rpc = vi.fn(async (...args: unknown[]) => {
    calls.push({ op: "rpc", args });
    return { data: null, error: null };
  });
  const service = vi.fn(() => ({ rpc, from: query }));
  return { calls, answers, service };
});
vi.mock("./client", () => ({ createServiceClient: service }));

const me = "aaaaaaaa-0000-4000-8000-000000000001";
const someoneElse = "aaaaaaaa-0000-4000-8000-000000000009";
const home = "bbbbbbbb-0000-4000-8000-000000000002";
const vintage = "cccccccc-0000-4000-8000-000000000003";

beforeEach(() => {
  calls.length = 0;
  answers.members = 1;
  answers.updated = [];
  answers.insertError = null;
});

describe("the server's calls as the person", () => {
  it("always names this request's person, even when the arguments try to name someone else", async () => {
    const forged = { p_user: someoneElse, p_actor: someoneElse } as unknown as { p_user: string };
    await serverCalls(me).sendFriendRequest(forged);
    await serverCalls(me).catalogVintage({
      p_wine_id: vintage,
      p_year: 2019,
      ...({ p_actor: someoneElse } as object),
    });
    expect(calls.map((c) => c.args)).toEqual([
      ["send_friend_request_as_user", { p_user: someoneElse, p_actor: me }],
      ["catalog_vintage_as_user", { p_wine_id: vintage, p_year: 2019, p_actor: me }],
    ]);
  });
});

describe("wine profiles and valuations, written by the server (0079)", () => {
  const profile = { output: { summary: "x" }, model: "m", generatedAt: "2026-12-21T10:00:00Z" };
  const valuation = {
    lowCents: 1000,
    highCents: 2000,
    currency: "EUR",
    basis: "shops",
    sources: [{ name: "A shop", url: "https://shop.example/a" }],
  };

  it("writes nothing for a household the person is not a member of", async () => {
    answers.members = 0;
    await expect(profileWrites(me).saveProfile(home, vintage, profile)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      profileWrites(me).addValuation(home, vintage, valuation, "m"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(calls.filter((c) => c.op === "update" || c.op === "insert")).toEqual([]);
  });

  it("checks the membership of this request's person in that household", async () => {
    answers.updated = [{ id: "row" }];
    await profileWrites(me).saveProfile(home, vintage, profile);
    expect(calls[0]).toMatchObject({ table: "household_members", op: "select" });
  });

  it("updates the household's profile, with the shared-cache result alongside", async () => {
    answers.updated = [{ id: "row" }];
    await expect(
      profileWrites(me).saveProfile(home, vintage, { ...profile, cacheResult: "hit" }),
    ).resolves.toBe(true);
    const update = calls.find((c) => c.op === "update");
    expect(update?.table).toBe("vintage_insights");
    expect(update?.args[0]).toMatchObject({
      output: profile.output,
      model: "m",
      generated_at: profile.generatedAt,
      cache_result: "hit",
    });
    expect(calls.filter((c) => c.op === "eq").map((c) => c.args)).toEqual([
      ["household_id", home],
      ["vintage_id", vintage],
    ]);
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("inserts the profile when the household has none yet, without a cache result it did not measure", async () => {
    await expect(profileWrites(me).saveProfile(home, vintage, profile)).resolves.toBe(true);
    const insert = calls.find((c) => c.op === "insert");
    expect(insert?.args[0]).toEqual({
      household_id: home,
      vintage_id: vintage,
      output: profile.output,
      model: "m",
      generated_at: profile.generatedAt,
    });
  });

  it("adds a valuation as one more entry of the history", async () => {
    await expect(profileWrites(me).addValuation(home, vintage, valuation, "m")).resolves.toBe(true);
    const insert = calls.find((c) => c.op === "insert");
    expect(insert?.table).toBe("vintage_valuations");
    expect(insert?.args[0]).toEqual({
      household_id: home,
      vintage_id: vintage,
      low_cents: 1000,
      high_cents: 2000,
      currency: "EUR",
      basis: "shops",
      sources: [{ name: "A shop", url: "https://shop.example/a" }],
      model: "m",
    });
  });

  it("says 'not there' before the database step for it", async () => {
    answers.insertError = { code: "42P01" };
    await expect(profileWrites(me).addValuation(home, vintage, valuation, "m")).resolves.toBe(
      false,
    );
  });
});
