import { describe, expect, it } from "vitest";
import { createAddLookup, createKnownAddKeys, type KnownAddKeys } from "./add-lookup";
import type { BottleAddAnswer } from "./repository";
import type { VintageRows } from "./types";

// made-up idempotency keys (plain UUIDs, nothing secret)
const K1 = "11111111-1111-4111-8111-111111111111";
const K2 = "22222222-2222-4222-8222-222222222222";
const K3 = "33333333-3333-4333-8333-333333333333";

const vintage = (over: Partial<VintageRows> = {}): VintageRows =>
  ({
    vintageId: "v1",
    year: 2019,
    wine: {
      id: "w1",
      producer: "Domaine Lot",
      name: "Vingt",
      type: "red",
      countryCode: "FR",
      region: null,
      appellation: null,
    },
    bottles: [
      { id: "b1", locationLabel: null },
      { id: "b2", locationLabel: "Rack A" },
      { id: "b9", locationLabel: "Elsewhere" },
    ],
    ...over,
  }) as unknown as VintageRows;

function setup(
  stored: Record<string, BottleAddAnswer> | null,
  bottles: Record<string, string> = { b1: "v1", b2: "v1" },
) {
  const asked: Array<{ householdId: string; keys: readonly string[] }> = [];
  const keys: KnownAddKeys = {
    async known(householdId, list) {
      asked.push({ householdId, keys: list });
      return stored
        ? list.filter((k) => k in stored).map((key) => ({ key, answer: stored[key]! }))
        : null;
    },
  };
  const service = createAddLookup({
    keys,
    repo: {
      getBottleVintage: async (_h, bottleId) => bottles[bottleId] ?? null,
      getVintage: async (_h, vintageId) => (vintageId === "v1" ? vintage() : null),
    },
    householdId: async () => "h1",
  });
  return { service, asked };
}

const ANSWER: BottleAddAnswer = {
  bottleIds: ["b1", "b2"],
  placed: 1,
  unplaced: 1,
  firstSlot: null,
};

describe("which adds of a batch already went through", () => {
  it("answers only the known keys, with what was added read back from the bottles", async () => {
    const { service, asked } = setup({ [K1]: ANSWER });
    expect(await service.lookup([K2, K1, K1])).toEqual([
      {
        key: K1,
        result: {
          wine: {
            id: "w1",
            producer: "Domaine Lot",
            name: "Vingt",
            type: "red",
            countryCode: "FR",
            region: null,
          },
          vintageId: "v1",
          year: 2019,
          bottleIds: ["b1", "b2"],
          placed: 1,
          unplaced: 1,
          placeLabel: "Rack A",
          replayed: true,
        },
      },
    ]);
    // asked once, for this request's household, each key once
    expect(asked).toEqual([{ householdId: "h1", keys: [K2, K1] }]);
  });

  it("a key whose bottles were removed since is still known: it cannot be added again", async () => {
    const { service } = setup({ [K1]: { ...ANSWER, bottleIds: ["gone-1"] } });
    expect(await service.lookup([K1])).toEqual([{ key: K1, result: null }]);
  });

  it("no keys kept here (the database step is not taken), or none asked: nothing is known", async () => {
    expect(await setup(null).service.lookup([K1, K2])).toEqual([]);
    const none = setup({ [K1]: ANSWER });
    expect(await none.service.lookup([])).toEqual([]);
    expect(none.asked).toEqual([]);
  });
});

describe("reading the database's answer about known keys", () => {
  const db = (answer: { data?: unknown; error?: { code?: string; message?: string } | null }) => {
    const sent: unknown[] = [];
    const client = {
      rpc: async (name: string, args: unknown) => {
        sent.push([name, args]);
        return { data: answer.data ?? null, error: answer.error ?? null };
      },
    };
    return { keys: createKnownAddKeys(client as never), sent };
  };

  it("asks as the signed-in person, for their household, and reads ids and placement numbers", async () => {
    const { keys, sent } = db({
      data: [
        {
          key: K1,
          result: { bottleIds: ["b1"], placed: 1, unplaced: 0, firstRow: 2, firstCol: 3 },
        },
        // not a stored answer: not known, never guessed at
        { key: K2, result: { bottleIds: "b1", placed: 1, unplaced: 0 } },
        { key: K3, result: null },
      ],
    });
    expect(await keys.known("h1", [K1, K2, K3])).toEqual([
      {
        key: K1,
        answer: { bottleIds: ["b1"], placed: 1, unplaced: 0, firstSlot: { row: 2, col: 3 } },
      },
    ]);
    expect(sent).toEqual([["bottle_adds_known", { p_household: "h1", p_keys: [K1, K2, K3] }]]);
  });

  it("a database without the function knows no keys; any other failure is thrown", async () => {
    expect(await db({ error: { code: "PGRST202" } }).keys.known("h1", [K1])).toBeNull();
    await expect(
      db({ error: { code: "42501", message: "not_a_member" } }).keys.known("h1", [K1]),
    ).rejects.toThrow();
    expect(await db({ data: "nonsense" }).keys.known("h1", [K1])).toEqual([]);
  });
});
