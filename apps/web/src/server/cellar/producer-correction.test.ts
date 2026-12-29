import { describe, expect, it, vi } from "vitest";
import {
  knownMessage,
  UpdateWineSchema,
  type DomainError,
  type UpdateWine,
  type WineSummary,
} from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import type { ServerCalls } from "@/server/privileged/server-calls";
import {
  correctionError,
  createProducerCorrection,
  refusalOf,
  type Availability,
  type ProducerCorrection,
} from "./producer-correction";
import { createCellarService } from "./service";
import type { CellarRepository } from "./types";

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null };
const correction = (answers: Answer[], state: Availability = { known: null }, now = () => 0) => {
  const correctProducer = vi.fn(async () => ({ data: null, error: null, ...answers.shift() }));
  const calls = { correctProducer } as unknown as Pick<ServerCalls, "correctProducer">;
  return {
    correctProducer,
    producers: createProducerCorrection({} as Db, calls, { state, now }),
  };
};
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: DomainError) => ({
      code: error.code,
      retryable: error.retryable,
      message: error.message,
    }),
  );

describe("whether a producer can be corrected here", () => {
  it("is asked once when it can, with ids that name no wine", async () => {
    const { producers, correctProducer } = correction([{ data: { result: "not_found" } }]);
    expect(await producers.available()).toBe(true);
    expect(await producers.available()).toBe(true);
    expect(correctProducer).toHaveBeenCalledTimes(1);
    const [asked] = correctProducer.mock.calls[0] as unknown as [Record<string, string>];
    expect(new Set(Object.values(asked))).toEqual(
      new Set(["00000000-0000-0000-0000-000000000000"]),
    );
  });

  it("is asked again after a minute when it cannot, or when it could not be asked", async () => {
    let at = 0;
    const { producers, correctProducer } = correction(
      [
        { error: { code: "PGRST202" } },
        { error: { code: "08006", message: "connection failure" } },
        { data: { result: "not_found" } },
      ],
      { known: null },
      () => at,
    );
    expect(await producers.available()).toBe(false);
    at = 59_000;
    expect(await producers.available()).toBe(false);
    expect(correctProducer).toHaveBeenCalledTimes(1);
    at = 60_000;
    expect(await producers.available()).toBe(false);
    at = 120_000;
    expect(await producers.available()).toBe(true);
    expect(correctProducer).toHaveBeenCalledTimes(3);
  });

  it("closed to the server it is not offered any more: at once after a refusal, else within five minutes", async () => {
    let at = 0;
    const closed = { error: { code: "42501", message: "permission denied for function" } };
    const { producers } = correction(
      [{ data: { result: "not_found" } }, closed],
      { known: null },
      () => at,
    );
    expect(await producers.available()).toBe(true);
    at = 5 * 60_000 - 1;
    expect(await producers.available()).toBe(true);
    at = 5 * 60_000;
    expect(await producers.available()).toBe(false);

    const tried = correction([{ data: { result: "not_found" } }, closed]);
    expect(await tried.producers.available()).toBe(true);
    expect((await failure(tried.producers.correct("w", "a", "b", false)))?.message).toBe(
      "The producer can't be corrected here yet.",
    );
    expect(await tried.producers.available()).toBe(false);
    expect(tried.correctProducer).toHaveBeenCalledTimes(2);
  });

  it("stays offered when it was there and cannot be asked just now", async () => {
    let at = 0;
    const { producers } = correction(
      [{ data: { result: "not_found" } }, { error: { code: "08006" } }],
      { known: null },
      () => at,
    );
    await producers.available();
    at = 5 * 60_000;
    expect(await producers.available()).toBe(true);
  });
});

describe("what the database answers", () => {
  it.each([
    ["corrected", null],
    ["not_found", "NOT_FOUND"],
    ["shared", "FORBIDDEN"],
    ["stale", "CONFLICT"],
    ["conflict", "CONFLICT"],
    ["busy", "CONFLICT"],
    ["reviewed", "CONFLICT"],
    ["something new", "INTERNAL"],
  ])("%s", (result, code) => {
    expect(refusalOf({ result })?.code ?? null).toBe(code);
  });

  it("a clash on the old name, while the edit gives a new one, is another wine: nothing is said of moving", () => {
    const message = (renamed: boolean) => refusalOf({ result: "conflict" }, renamed)!.message;
    expect(knownMessage(message(false))).toBe("makerWine");
    expect(knownMessage(message(true))).toBe("makerOldName");
  });

  it("only what passes by itself can be tried again as it is", () => {
    const again = (result: string) => refusalOf({ result })!.retryable;
    expect(["busy", "stale", "conflict", "reviewed"].map(again)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    for (const error of [
      { code: "40001", message: "membership_changing" },
      { code: "40P01" },
      { code: "55P03" },
      { code: "22023", message: "producer_not_found" },
    ])
      expect(correctionError(error)).toMatchObject({ code: "CONFLICT", retryable: true });
    expect(correctionError({ code: "PGRST202" })).toMatchObject({ retryable: false });
    expect(correctionError({ code: "P0001", message: "account_deleting" }).message).toContain(
      "being deleted",
    );
  });
});

describe("an edit that corrects the producer", () => {
  const WINE: WineSummary = {
    id: "w1",
    producer: "Gewurztraminer",
    name: "Réserve",
    type: "white",
    countryCode: "FR",
    region: "Alsace",
  };
  function setup({
    wine = WINE,
    there = [],
    available = true,
    refused,
    ofHousehold = "h1",
  }: {
    wine?: WineSummary;
    there?: WineSummary[];
    available?: boolean;
    refused?: DomainError;
    ofHousehold?: string;
  } = {}) {
    const calls: string[] = [];
    const households: string[] = [];
    const renames: boolean[] = [];
    let now = wine;
    const producers: ProducerCorrection = {
      available: async () => available,
      current: async () => ({ id: "p-wrong", name: now.producer, householdId: ofHousehold }),
      correct: async (_wine, from, to, renamed) => {
        renames.push(renamed);
        if (refused) throw refused;
        calls.push(`correct ${from} -> ${to}`);
        now = { ...now, producer: to.replace("made ", "") };
      },
    };
    const repo = {
      getActiveHousehold: async () => ({ id: "h1", name: "Home", currency: "EUR" }),
      getWine: async () => now,
      findGrapes: async (names: readonly string[]) => ({
        ids: [],
        missing: names.filter((n) => n === "Nonsense"),
      }),
      findWinesByIdentity: async (household: string) => {
        households.push(household);
        return there;
      },
      findOrCreateProducer: async (household: string, name: string) => {
        households.push(household);
        calls.push(`producer ${name}`);
        return `made ${name}`;
      },
      updateWine: async (_id: string, patch: UpdateWine) => {
        calls.push(`fields ${Object.keys(patch).join(" ")}`);
        now = { ...now, ...(patch.name ? { name: patch.name } : {}) };
        return now;
      },
    } as unknown as CellarRepository;
    const service = createCellarService(repo, { userId: "u1", producers });
    const edit = (patch: UpdateWine) => service.updateWine("w1", patch);
    return { calls, edit, households, renames };
  }
  const right = { producer: "Trimbach", producerWas: "Gewurztraminer" };

  it("hangs the wine under the right one first, then changes the rest", async () => {
    const { calls, edit } = setup();
    expect(await edit({ ...right, name: "Gewurztraminer Réserve" })).toMatchObject({
      producer: "Trimbach",
      name: "Gewurztraminer Réserve",
    });
    expect(calls).toEqual(["producer Trimbach", "correct p-wrong -> made Trimbach", "fields name"]);
  });

  it("alone it answers with the wine as it is now, and writes no other field", async () => {
    const { calls, edit } = setup();
    expect(await edit(right)).toMatchObject({ producer: "Trimbach" });
    expect(calls).toEqual(["producer Trimbach", "correct p-wrong -> made Trimbach"]);
  });

  it("looks and makes in the household of the wine, also when another one is active", async () => {
    const { edit, households } = setup({ ofHousehold: "h2" });
    await edit(right);
    expect(households).toEqual(["h2", "h2"]);
  });

  it("says whether the same edit renames the wine: another spelling of its name is no other name", async () => {
    const { edit, renames } = setup();
    await edit({ ...right, name: "RESERVE" });
    expect(renames).toEqual([false]);
    const other = setup();
    await other.edit({ ...right, name: "Cuvée" });
    expect(other.renames).toEqual([true]);
  });

  it("sent once more after a lost answer changes nothing more", async () => {
    const { calls, edit } = setup({ wine: { ...WINE, producer: "Trimbach" } });
    expect(await edit(right)).toMatchObject({ producer: "Trimbach" });
    expect(calls).toEqual([]);
  });

  it("is refused before anything is made or written", async () => {
    // by the name this same edit gives the wine
    const own = { ...WINE, id: "w2", producer: "Trimbach", name: "Other" };
    const cases: [Parameters<typeof setup>[0], UpdateWine, string][] = [
      // somebody else changed it since
      [{ wine: { ...WINE, producer: "Hugel" } }, right, "Someone else changed the producer"],
      // the household has it there already, or the shared catalogue does
      [{ there: [own] }, right, "You already have this wine under that producer"],
      [{ there: [{ ...own, catalog: true }] }, right, "You already have this wine under that"],
      [{ available: false }, right, "can't be corrected here yet"],
      [{ wine: { ...WINE, catalog: true } }, right, "shared catalogue"],
      [{}, { producer: "GEWÜRZTRAMINER", producerWas: "Gewurztraminer" }, "spelled another way"],
      [{}, { ...right, grapes: ["Nonsense"] }, "grapes is not known"],
    ];
    for (const [given, patch, message] of cases) {
      const { calls, edit } = setup(given);
      expect((await failure(edit({ ...patch, name: "Other" })))?.message).toContain(message);
      expect(calls).toEqual([]);
    }
  });

  it("refused by the database: the other fields of the edit are not saved either", async () => {
    const { calls, edit } = setup({ refused: refusalOf({ result: "busy" })! });
    expect(await failure(edit({ ...right, name: "Other" }))).toMatchObject({ retryable: true });
    expect(calls).toEqual(["producer Trimbach"]);
  });

  it("an edit from an app that knows nothing of it works as before", async () => {
    const { calls, edit } = setup({ available: false });
    await edit({ name: "Other" });
    expect(calls).toEqual(["fields name"]);
  });

  it("never comes without the producer that was seen", () => {
    expect(UpdateWineSchema.safeParse({ producer: "Trimbach" }).success).toBe(false);
    expect(UpdateWineSchema.safeParse({ producerWas: "Trimbach" }).success).toBe(false);
    expect(UpdateWineSchema.safeParse(right).success).toBe(true);
  });
});
