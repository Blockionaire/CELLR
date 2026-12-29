import { beforeEach, describe, expect, it, vi } from "vitest";
import { profileWrites, serverCalls } from "./server-calls";

/** A service-role client that records every call and answers what each test sets. */
const { calls, answers, service } = vi.hoisted(() => {
  const calls: Array<{ table?: string; op: string; args: unknown[] }> = [];
  const answers = {
    members: 1,
    updated: [] as Array<{ id: string }>,
    /** What the next update finds, once an insert was tried. */
    updatedNext: null as Array<{ id: string }> | null,
    insertError: null as { code: string } | null,
    memberError: null as { code: string; message: string } | null,
  };
  const query = (table: string) => {
    const chain: Record<string, unknown> = {};
    const record =
      (op: string) =>
      (...args: unknown[]) => {
        calls.push({ table, op, args });
        return chain;
      };
    for (const op of ["eq", "is", "update"]) chain[op] = record(op);
    chain.select = (...args: unknown[]) => {
      calls.push({ table, op: "select", args });
      if (table === "household_members") {
        // both predicates are recorded: the membership asked about is this person in this household
        const eq = (...a: unknown[]) => {
          calls.push({ table, op: "eq", args: a });
          return {
            eq: async (...b: unknown[]) => {
              calls.push({ table, op: "eq", args: b });
              return answers.memberError
                ? { count: null, error: answers.memberError }
                : { count: answers.members, error: null };
            },
          };
        };
        return { eq };
      }
      return Promise.resolve({ data: answers.updated, error: null });
    };
    for (const op of ["insert", "upsert"])
      chain[op] = async (...args: unknown[]) => {
        calls.push({ table, op, args });
        answers.updated = answers.updatedNext ?? answers.updated;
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
  answers.updatedNext = null;
  answers.insertError = null;
  answers.memberError = null;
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
  const profile = {
    output: { summary: "x" },
    model: "m",
    generatedAt: "2026-12-21T10:00:00Z",
    over: null as string | null,
  };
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

  it("checks the membership of this request's person in that household, before either write", async () => {
    answers.updated = [{ id: "row" }];
    const membership = () =>
      calls.filter((c) => c.table === "household_members").map((c) => [c.op, ...c.args]);
    await profileWrites(me).saveProfile(home, vintage, profile);
    expect(calls[0]).toMatchObject({ table: "household_members", op: "select" });
    expect(membership()).toEqual([
      ["select", "user_id", { count: "exact", head: true }],
      ["eq", "household_id", home],
      ["eq", "user_id", me],
    ]);
    calls.length = 0;
    await profileWrites(me).addValuation(home, vintage, valuation, "m");
    expect(calls[0]).toMatchObject({ table: "household_members", op: "select" });
    expect(membership()).toEqual([
      ["select", "user_id", { count: "exact", head: true }],
      ["eq", "household_id", home],
      ["eq", "user_id", me],
    ]);
  });

  it("writes nothing when the membership cannot be read", async () => {
    answers.memberError = {
      code: "57014",
      message: "canceling statement due to statement timeout",
    };
    await expect(profileWrites(me).saveProfile(home, vintage, profile)).rejects.toBeTruthy();
    await expect(
      profileWrites(me).addValuation(home, vintage, valuation, "m"),
    ).rejects.toBeTruthy();
    expect(calls.filter((c) => c.op === "update" || c.op === "insert")).toEqual([]);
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
    expect(
      calls.filter((c) => c.op === "eq" && c.table === "vintage_insights").map((c) => c.args),
    ).toEqual([
      ["household_id", home],
      ["vintage_id", vintage],
    ]);
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("writes only over the profile that was seen: one that came meanwhile stays (0101)", async () => {
    const seen = "2026-12-01T10:00:00.123456+00:00";
    const condition = () =>
      calls
        .filter((c) => c.table === "vintage_insights" && c.args[0] === "generated_at")
        .map((c) => [c.op, ...c.args]);
    const save = (over: string | null) =>
      profileWrites(me).saveProfile(home, vintage, { ...profile, over });

    answers.updated = [{ id: "row" }];
    await expect(save(seen)).resolves.toBe(true);
    expect(condition()).toEqual([["eq", "generated_at", seen]]);

    // another one, or none any more: nothing is written, and none is put back
    calls.length = 0;
    answers.updated = [];
    await expect(save(seen)).resolves.toBe("changed");
    expect(calls.some((c) => c.op === "insert")).toBe(false);

    // there was none, and there is one by now
    calls.length = 0;
    answers.insertError = { code: "23505" };
    await expect(save(null)).resolves.toBe("changed");
    expect(condition()).toEqual([
      ["is", "generated_at", null],
      ["is", "generated_at", null],
    ]);

    // the row that came meanwhile has only the household's own value: it takes the profile
    answers.updatedNext = [{ id: "row" }];
    await expect(save(null)).resolves.toBe(true);
  });

  it("a text in another language (0101): for a member only, one per language, and false before its table", async () => {
    const text = { ...profile, language: "nl" };
    answers.members = 0;
    await expect(profileWrites(me).saveProfileText(home, vintage, text)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(calls.some((c) => c.op === "upsert")).toBe(false);

    answers.members = 1;
    await expect(profileWrites(me).saveProfileText(home, vintage, text)).resolves.toBe(true);
    expect(calls.filter((c) => c.op === "upsert")).toEqual([
      {
        table: "vintage_profile_texts",
        op: "upsert",
        args: [
          {
            household_id: home,
            vintage_id: vintage,
            language: "nl",
            output: profile.output,
            model: "m",
            generated_at: profile.generatedAt,
          },
          { onConflict: "household_id,vintage_id,language" },
        ],
      },
    ]);
    answers.insertError = { code: "PGRST205" };
    await expect(profileWrites(me).saveProfileText(home, vintage, text)).resolves.toBe(false);
    answers.insertError = { code: "57014" };
    await expect(profileWrites(me).saveProfileText(home, vintage, text)).rejects.toBeTruthy();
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

describe("the published reviews on a wine of the household", () => {
  it("are only counted for a member, and only that number is asked", async () => {
    answers.members = 0;
    await expect(serverCalls(me).publishedReviewsOn(home, vintage)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(calls.some((c) => c.table === "community_reviews")).toBe(false);
  });
});
