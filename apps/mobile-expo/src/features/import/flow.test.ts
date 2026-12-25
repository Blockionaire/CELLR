import {
  IMPORTED_BEFORE,
  planWijnkelderImport,
  type EarlierImport,
  type CellarItem,
  type ImportOutcome,
  type ImportStatus,
  type ScoreScale,
  type WijnkelderBackup,
} from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "../../api/client";
import { IMPORT_TIMEOUT_MS, importWijnkelder, type CellarNow } from "../../api/import";
import { SignedOutError } from "../../auth/tokens";
import { deferred, fakeStorage, platformAnswer, settle } from "../../test/fakes";
import type { BackupChoice } from "./backup";
import { cellarItem, oldBackup, oldBottle } from "./fixtures";
import { createImportFlow, importLocked, SETTLE_MS, type ImportState } from "./flow";
import { createImportMarks } from "./marks";
import { fingerprint } from "./overlap";

const OWNER = { userId: "user-a", householdId: "house-1" };
const network = () => new ApiError("NETWORK", "", true);
const refusal = (code: "RATE_LIMITED" | "FORBIDDEN" | "HOUSEHOLD_CHANGED", status: number) =>
  new ApiError(code, "", false, null, status);
/** An answer with an error: the server's own (with its sentence), or somebody else's (none: api/client.ts). */
const failure = (status: number, message = "") =>
  new ApiError("INTERNAL", message, true, null, status);

/** The bottles a backup puts in the cellar, as `GET /cellar` answers them. */
const imported = (backup: WijnkelderBackup): CellarItem[] =>
  backup.flessen.map((f) =>
    cellarItem(
      f.producent as string,
      f.naam as string,
      f.jaargang as number | null,
      f.aantal as number,
    ),
  );

function setup(
  options: {
    backup?: WijnkelderBackup;
    keychain?: ReturnType<typeof fakeStorage>;
    /** A server with migration 0091, and what it knows of this file. */
    once?: { earlier: EarlierImport | null };
  } = {},
) {
  const backup = options.backup ?? oldBackup();
  const file = fingerprint(backup);
  const keychain = options.keychain ?? fakeStorage();
  const world = {
    cellar: [] as CellarItem[],
    places: [] as { id: string; empty: boolean }[],
    /** Time that really goes by. */
    wait: 0,
    /** What the phone's clock is set ahead by. */
    set: 0,
    current: true,
    session: true,
    once: options.once,
  };
  const clocks = { now: () => 1_000_000 + world.wait + world.set, running: () => 50 + world.wait };
  const marks = createImportMarks({ storage: keychain, key: "imports" }, clocks);
  const outcome = (committed: boolean, scoreScale: ScoreScale | null): ImportOutcome => {
    const { report } = planWijnkelderImport(backup, { scoreScale: scoreScale ?? undefined });
    const { counts } = report;
    return {
      committed,
      report,
      ...(world.once ? { once: { ...world.once, replayed: false } } : {}),
      written: committed
        ? {
            units: counts.units,
            wines: counts.wines,
            bottles: counts.bottlesInCellar,
            opened: counts.bottlesOpened,
            tastings: counts.tastings,
            favorites: counts.favorites,
            wishes: counts.wishes ?? 0,
            values: counts.values ?? 0,
            tastingsSkipped: false,
          }
        : null,
    };
  };
  const deps = {
    choose: vi.fn(async (onReading: () => Promise<void>): Promise<BackupChoice> => {
      await onReading();
      return { status: "read", value: { name: "old.json", backup, file } };
    }),
    plan: vi.fn(async (_: WijnkelderBackup, scale: ScoreScale | null) => outcome(false, scale)),
    write: vi.fn(
      async (
        _: WijnkelderBackup,
        scale: ScoreScale | null,
        onSend: () => void,
        _once: { key: string; again: string | null } | null,
      ) => {
        onSend();
        world.cellar = [...world.cellar, ...imported(backup)];
        return outcome(true, scale);
      },
    ),
    status: vi.fn(async (_: string): Promise<ImportStatus> => ({
      state: "unavailable",
      import: null,
    })),
    newKey: vi.fn(() => `key-${deps.newKey.mock.calls.length}`),
    look: vi.fn(async (): Promise<CellarNow> => ({ items: world.cellar, places: world.places })),
    refresh: vi.fn(async () => undefined),
    householdChanged: vi.fn(),
  };
  const flow = createImportFlow({
    ...deps,
    marks,
    owner: OWNER,
    current: () => world.current,
    sameSession: () => world.session,
    clocks,
  });
  const detach = flow.attach();
  const seen: ImportState[] = [];
  flow.subscribe(() => seen.push(flow.state()));
  return { flow, deps, world, marks, keychain, backup, file, seen, detach };
}

/** A send whose answer does not come, or says that it failed; `meanwhile` is what happens before that. */
const lost =
  (error: unknown = network(), meanwhile: () => void | Promise<void> = () => undefined) =>
  async (
    _: WijnkelderBackup,
    __: ScoreScale | null,
    onSend: () => void,
  ): Promise<ImportOutcome> => {
    onSend();
    await meanwhile();
    throw error;
  };

const reviewed = async (options?: Parameters<typeof setup>[0]) => {
  const s = setup(options);
  await s.flow.choose();
  expect(s.flow.state().step).toBe("review");
  return s;
};

/** The import sent by the real client to a hosting platform that answers for our server. */
const throughTheClient = (status: number) => {
  const send = vi.fn(async () => platformAnswer(status));
  const session = { accessToken: async () => "a", renew: async () => "a", epoch: () => 0 };
  const api = createApiClient({ baseUrl: "http://localhost", session, fetch: send });
  const write = (
    backup: WijnkelderBackup,
    scoreScale: ScoreScale | null,
    onSend: () => void,
    once: { key: string; again: string | null } | null = null,
  ) =>
    importWijnkelder(
      api,
      { backup, scoreScale, dryRun: false, language: "en", once },
      { beforeSend: onSend },
    );
  return { send, write };
};

describe("from the file to the cellar", () => {
  it("only reads until the person confirms, then sends once and shows what was written", async () => {
    const { flow, deps, marks, file, seen } = await reviewed();
    expect(deps.write).not.toHaveBeenCalled();
    expect(seen.map((s) => s.step === "pick" && s.busy)).toEqual(["choosing", "reading", false]);
    expect(flow.state()).toMatchObject({
      review: { caution: null, report: { counts: { bottlesInCellar: 5, bottlesOpened: 1 } } },
    });

    await flow.confirm();
    expect(deps.write).toHaveBeenCalledOnce();
    expect(flow.state()).toMatchObject({ step: "done", bottles: 5, outcome: { committed: true } });
    expect(deps.refresh).toHaveBeenCalledOnce();
    expect(await marks.of(OWNER)).toMatchObject([{ file, state: "done" }]);
  });

  it("a closed picker changes nothing; a file that is not one says so", async () => {
    const { flow, deps } = setup();
    deps.choose.mockResolvedValueOnce({ status: "cancelled" });
    await flow.choose();
    expect(flow.state()).toEqual({ step: "pick", busy: null, problem: null });
    deps.choose.mockResolvedValueOnce({ status: "refused", problem: "notWijnkelder" });
    await flow.choose();
    expect(flow.state()).toMatchObject({ problem: { kind: "file", problem: "notWijnkelder" } });
    expect(deps.plan).not.toHaveBeenCalled();
  });

  it("offline during the dry run or the look in the cellar: said on the first step, nothing sent", async () => {
    const { flow, deps } = setup();
    deps.plan.mockRejectedValueOnce(network());
    await flow.choose();
    expect(flow.state()).toMatchObject({ step: "pick", busy: null, problem: { kind: "failed" } });
    deps.look.mockRejectedValueOnce(network());
    await flow.choose();
    expect(flow.state()).toMatchObject({ step: "pick", busy: null, problem: { kind: "failed" } });
    expect(deps.write).not.toHaveBeenCalled();
  });

  it("another score scale is another dry run, and the one that is imported", async () => {
    const { flow, deps } = await reviewed();
    await flow.rescale(10);
    expect(flow.state()).toMatchObject({ review: { report: { scoreScale: 10 } }, busy: null });
    await flow.rescale(10); // already so
    expect(deps.plan).toHaveBeenCalledTimes(2);
    await flow.confirm();
    expect(deps.write.mock.calls[0]![1]).toBe(10);
  });

  it("another file starts again", async () => {
    const { flow } = await reviewed();
    flow.restart();
    expect(flow.state().step).toBe("pick");
  });
});

describe("never twice without asking", () => {
  it("two taps send one import, and the screen cannot be left meanwhile", async () => {
    const { flow, deps } = await reviewed();
    const answer = deferred<ImportOutcome>();
    deps.write.mockReturnValueOnce(answer.promise);
    const first = flow.confirm();
    const second = flow.confirm();
    await settle();
    expect(importLocked(flow.state())).toBe(true);
    flow.restart();
    expect(flow.state()).toMatchObject({ step: "review", busy: "sending" });
    answer.resolve({ committed: true } as ImportOutcome);
    await Promise.all([first, second]);
    expect(deps.write).toHaveBeenCalledOnce();
  });

  it("the same file again asks first, also in another launch", async () => {
    const first = await reviewed();
    await first.flow.confirm();
    const again = await reviewed({ keychain: first.keychain });
    expect(again.flow.state()).toMatchObject({
      review: { caution: { already: 0, of: 5, earlier: { state: "done" } }, accepted: false },
    });
    await again.flow.confirm();
    expect(again.deps.write).not.toHaveBeenCalled();
    again.flow.accept(true);
    await again.flow.confirm();
    expect(again.deps.write).toHaveBeenCalledOnce();
  });

  it("a cellar brought over elsewhere (the website) is seen in the cellar itself", async () => {
    const s = setup();
    s.world.cellar = imported(s.backup);
    await s.flow.choose();
    expect(s.flow.state()).toMatchObject({
      review: { caution: { already: 5, of: 5, earlier: null } },
    });
    await s.flow.confirm();
    expect(s.deps.write).not.toHaveBeenCalled();
  });

  it("someone brought it over while the review was open: asked again, nothing sent", async () => {
    const { flow, deps, world, backup } = await reviewed();
    world.cellar = imported(backup);
    await flow.confirm();
    expect(deps.write).not.toHaveBeenCalled();
    expect(flow.state()).toMatchObject({
      step: "review",
      problem: { kind: "changed" },
      review: { caution: { already: 5 }, accepted: false },
    });
  });

  it("only an earlier send turns up, with the cellar as it was: said as that", async () => {
    const { flow, deps, marks, file } = await reviewed();
    await marks.put({ ...OWNER, file, at: 1, busyFor: 1, state: "sent" });
    await flow.confirm();
    expect(deps.write).not.toHaveBeenCalled();
    expect(flow.state()).toMatchObject({
      step: "review",
      problem: { kind: "sentBefore" },
      review: { caution: { already: 0, earlier: { state: "sent" } }, accepted: false },
    });
  });

  it("no look in the cellar, no import", async () => {
    const { flow, deps } = await reviewed();
    deps.look.mockRejectedValueOnce(network());
    await flow.confirm();
    expect(deps.write).not.toHaveBeenCalled();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "failed" } });
  });

  it.each(["RATE_LIMITED", "FORBIDDEN"] as const)(
    "a definite no (%s) wrote nothing: the review stays, and trying again needs no tick",
    async (code) => {
      const { flow, deps, marks } = await reviewed();
      deps.write.mockImplementationOnce(lost(refusal(code, 429)));
      await flow.confirm();
      expect(flow.state()).toMatchObject({
        step: "review",
        busy: null,
        problem: { kind: "failed" },
      });
      expect(await marks.of(OWNER)).toEqual([]);
      await flow.confirm();
      expect(flow.state().step).toBe("done");
    },
  );
});

describe("a send that never left, or was refused at the door", () => {
  it("no token, so nothing went: the review stays, nothing is unsure", async () => {
    const { flow, deps, marks } = await reviewed();
    deps.write.mockRejectedValueOnce(network()); // before any send
    await flow.confirm();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "failed" } });
    expect(await marks.of(OWNER)).toEqual([]);
  });

  it("too large for the hosting platform (413, not our own answer)", async () => {
    const { flow, deps, marks } = await reviewed();
    deps.write.mockImplementationOnce(lost(failure(413)));
    await flow.confirm();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "failed" } });
    expect(await marks.of(OWNER)).toEqual([]);
  });
});

describe("when no answer comes", () => {
  it("offers no second try, and finds the cellar when it did arrive", async () => {
    const { flow, deps, world, backup, marks } = await reviewed();
    deps.write.mockImplementationOnce(
      lost(network(), () => {
        world.cellar = imported(backup);
      }),
    );
    await flow.confirm();
    expect(flow.state()).toMatchObject({ step: "unsure", look: null });
    await flow.confirm();
    flow.restart();
    expect(flow.state().step).toBe("unsure");
    expect(deps.write).toHaveBeenCalledOnce();

    // Every bottle is there, but the server may still fail on what comes after them, and take them back.
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "almost" } });
    expect(deps.refresh).not.toHaveBeenCalled();
    expect(await marks.of(OWNER)).toMatchObject([{ state: "sent" }]);
    world.wait += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toEqual({ step: "done", outcome: null, bottles: 5 });
    expect(deps.refresh).toHaveBeenCalledOnce();
    expect(await marks.of(OWNER)).toMatchObject([{ state: "done" }]);
  });

  it("bottles that were there and were taken back again are not a cellar that came over", async () => {
    const { flow, deps, world, backup } = await reviewed();
    deps.write.mockImplementationOnce(lost());
    await flow.confirm();
    world.cellar = imported(backup);
    await flow.check();
    expect(flow.state()).toMatchObject({ look: { kind: "almost" } });
    world.cellar = [];
    world.wait += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
  });

  it("the server's time starts when the last send is over, not when the first one began", async () => {
    const { flow, deps, world, marks } = await reviewed();
    deps.write.mockImplementationOnce(async (_, __, onSend) => {
      world.wait += 20_000; // waited for a token
      onSend();
      world.wait += 30_000; // sent all of it, and the token was refused
      world.wait += 20_000; // a new one
      onSend();
      await settle();
      // an app closed now knows that this second send may take its full time, and the server's after it
      expect(await marks.of(OWNER)).toMatchObject([
        { at: 1_000_000 + world.wait, busyFor: IMPORT_TIMEOUT_MS + SETTLE_MS },
      ]);
      world.wait += IMPORT_TIMEOUT_MS; // sent again, and no answer in all that time
      throw network();
    });
    await flow.confirm();
    const over = world.wait;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "wait" } });
    world.wait = over + SETTLE_MS - 1;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "wait" } });
    world.wait = over + SETTLE_MS;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
  });

  it("nothing there is only believed once the server can no longer be at work", async () => {
    const { flow, deps, world, marks } = await reviewed();
    deps.write.mockImplementationOnce(lost());
    await flow.confirm();
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "wait" } });
    world.wait += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
    expect(await marks.of(OWNER)).toEqual([]);
    await flow.confirm();
    expect(flow.state().step).toBe("done");
  });

  it("an error in the server's own words means it has stopped: no need to wait", async () => {
    const { flow, deps } = await reviewed();
    deps.write.mockImplementationOnce(lost(failure(500, "Something went wrong.")));
    await flow.confirm();
    expect(flow.state().step).toBe("unsure");
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
  });

  it.each([502, 504])(
    "a gateway that gave up (%i) does not: the server may go on",
    async (status) => {
      const { flow, deps } = await reviewed();
      deps.write.mockImplementationOnce(lost(failure(status)));
      await flow.confirm();
      await flow.check();
      expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "wait" } });
    },
  );

  it.each([404, 429, 500, 502, 504])(
    "the platform's own %i, in our shape, is no refusal: no second try before the server's time is over",
    async (status) => {
      const { flow, deps, world, marks, file } = await reviewed();
      const { send, write } = throughTheClient(status);
      deps.write.mockImplementation(write);
      await flow.confirm();
      expect(flow.state()).toMatchObject({ step: "unsure", look: null });
      expect(await marks.of(OWNER)).toMatchObject([{ file, state: "sent" }]);
      await flow.confirm();
      world.wait += SETTLE_MS - 1;
      await flow.check();
      expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "wait" } });
      expect(send).toHaveBeenCalledOnce();
      world.wait += 1;
      await flow.check();
      expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
    },
  );

  it("cut off half-way by the platform (504): what stands there is said, and not sent again", async () => {
    const { flow, deps, world, backup } = await reviewed();
    deps.write.mockImplementation(throughTheClient(504).write);
    await flow.confirm();
    world.cellar = imported(backup).slice(0, 1);
    world.wait += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "partly", got: 3, of: 6 } });
  });

  it("the platform's own 413 is a definite no: it was too large to reach the server", async () => {
    const { flow, deps, marks } = await reviewed();
    deps.write.mockImplementation(throughTheClient(413).write);
    await flow.confirm();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "failed" } });
    expect(await marks.of(OWNER)).toEqual([]);
  });

  it.each([
    ["forward", 86_400_000],
    ["back", -86_400_000],
  ])(
    "the phone's clock set %s meanwhile neither shortens the wait nor lengthens it",
    async (_, by) => {
      const { flow, deps, world } = await reviewed();
      deps.write.mockImplementationOnce(lost());
      await flow.confirm();
      world.set = by;
      await flow.check();
      expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "wait" } });
      world.wait += SETTLE_MS;
      await flow.check();
      expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
    },
  );

  it.each([
    ["forward", 86_400_000, 0],
    ["back", -86_400_000, IMPORT_TIMEOUT_MS + SETTLE_MS],
  ])(
    "the app closed and the clock set %s: the next launch still asks, and never says that nothing came over",
    async (_, by, wait) => {
      const first = await reviewed();
      first.deps.write.mockReturnValueOnce(new Promise(() => undefined));
      void first.flow.confirm();
      await settle();
      const again = setup({ keychain: first.keychain });
      again.world.set = by;
      await again.flow.choose();
      expect(again.flow.state()).toMatchObject({
        review: { caution: { earlier: { state: "sent" } }, accepted: false },
      });
      await again.flow.confirm();
      expect(again.deps.write).not.toHaveBeenCalled();
      again.flow.accept(true);
      if (wait > 0) {
        await again.flow.confirm();
        expect(again.flow.state()).toMatchObject({ problem: { kind: "underWay" } });
        again.world.wait += wait;
      }
      await again.flow.confirm();
      expect(again.deps.write).toHaveBeenCalledOnce();
      expect(again.seen).not.toContainEqual(
        expect.objectContaining({ problem: { kind: "nothingArrived" } }),
      );
    },
  );

  it("places without bottles are said, and the next try asks first", async () => {
    const { flow, deps, world } = await reviewed();
    world.places = [{ id: "mine", empty: true }];
    deps.write.mockImplementationOnce(
      lost(network(), () => {
        world.places = [...world.places, { id: "left", empty: true }, { id: "full", empty: false }];
      }),
    );
    await flow.confirm();
    world.wait += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toMatchObject({
      step: "review",
      problem: { kind: "onlyPlaces", count: 1 },
      review: { caution: { already: 0, places: 1 }, accepted: false },
    });
    await flow.confirm();
    expect(deps.write).toHaveBeenCalledOnce();
    flow.accept(true);
    await flow.confirm();
    expect(flow.state().step).toBe("done");
  });

  it("opened bottles that stand in the cellar as full ones: it stopped halfway", async () => {
    const { flow, deps, world, backup } = await reviewed();
    deps.write.mockImplementationOnce(
      lost(network(), () => {
        const [first, ...rest] = imported(backup); // three in the cellar, and the one that was opened
        world.cellar = [cellarItem(first!.producer, first!.wineName, first!.year, 4), ...rest];
      }),
    );
    await flow.confirm();
    world.wait += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "unfinished", count: 1 } });
    expect(deps.refresh).toHaveBeenCalledOnce();
  });

  it("a part of it is said, and never offered again as if nothing happened", async () => {
    const { flow, deps, world, backup } = await reviewed();
    deps.write.mockImplementationOnce(lost());
    await flow.confirm();
    world.cellar = imported(backup).slice(0, 1);
    world.wait += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "partly", got: 3, of: 6 } });
  });

  it("bottles that were there before do not count as arrived", async () => {
    const s = setup();
    s.world.cellar = imported(s.backup);
    await s.flow.choose();
    s.flow.accept(true);
    s.deps.write.mockImplementationOnce(lost());
    await s.flow.confirm();
    s.world.wait += SETTLE_MS;
    await s.flow.check();
    expect(s.flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
  });

  it("a backup of opened bottles alone cannot be looked up, and says so", async () => {
    const backup = oldBackup({
      flessen: [oldBottle({ aantal: 0 })],
      historie: [{ type: "gedronken", flesId: "f1", aantal: 2, datum: "2025-03-01" }],
    });
    const { flow, deps, world } = await reviewed({ backup });
    deps.write.mockImplementationOnce(lost());
    await flow.confirm();
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "waitOpened" } });
    world.wait += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "cannotTell" } });
  });

  it("the app was closed before the answer: the next launch still knows, and waits", async () => {
    const first = await reviewed();
    first.deps.write.mockReturnValueOnce(new Promise(() => undefined));
    void first.flow.confirm();
    await settle();
    const again = await reviewed({ keychain: first.keychain });
    expect(again.flow.state()).toMatchObject({
      review: { caution: { earlier: { state: "sent" } } },
    });
    again.flow.accept(true);
    await again.flow.confirm();
    expect(again.flow.state()).toMatchObject({ problem: { kind: "underWay" } });
    again.world.wait += SETTLE_MS; // not enough: the send itself may have gone on after the app was closed
    await again.flow.confirm();
    expect(again.deps.write).not.toHaveBeenCalled();
    again.world.wait += IMPORT_TIMEOUT_MS;
    await again.flow.confirm();
    expect(again.deps.write).toHaveBeenCalledOnce();
  });
});

describe("a backup that made the app stop", () => {
  it("is said when the import is opened again, and not twice", async () => {
    const first = setup();
    first.deps.choose.mockImplementationOnce(async (onReading) => {
      await onReading();
      return new Promise(() => undefined); // iOS ends the app
    });
    void first.flow.choose();
    await settle();
    const again = setup({ keychain: first.keychain });
    await settle();
    expect(again.flow.state()).toMatchObject({ step: "pick", problem: { kind: "stoppedReading" } });
    await again.flow.choose();
    expect(again.flow.state().step).toBe("review");
    const third = setup({ keychain: first.keychain });
    await settle();
    expect(third.flow.state()).toMatchObject({ step: "pick", problem: null });
  });
});

describe("another person or household", () => {
  it("before the send: nothing is sent, and nothing is kept as sent", async () => {
    const { flow, deps, world, marks } = await reviewed();
    deps.look.mockImplementationOnce(async () => {
      world.current = false;
      return { items: [], places: [] };
    });
    await flow.confirm();
    expect(deps.write).not.toHaveBeenCalled();
    expect(await marks.of(OWNER)).toEqual([]);
  });

  it("refused by the server (409): said once, nothing written", async () => {
    const { flow, deps, marks } = await reviewed();
    deps.write.mockImplementationOnce(lost(refusal("HOUSEHOLD_CHANGED", 409)));
    await flow.confirm();
    expect(deps.householdChanged).toHaveBeenCalledOnce();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "failed" } });
    expect(await marks.of(OWNER)).toEqual([]);
  });

  it("switched before the look: the cellar of the other household is not compared", async () => {
    const { flow, deps } = await reviewed();
    deps.look.mockRejectedValueOnce(new ApiError("HOUSEHOLD_CHANGED", "", false));
    await flow.confirm();
    expect(deps.write).not.toHaveBeenCalled();
    expect(deps.householdChanged).toHaveBeenCalledOnce();
  });

  it.each([
    ["no answer", network()],
    ["a refusal", refusal("HOUSEHOLD_CHANGED", 409)],
    ["signed out", new SignedOutError()],
  ])(
    "the session ended while it was on its way (%s): nothing kept, nothing said",
    async (_, error) => {
      const { flow, deps, world, marks, seen } = await reviewed();
      deps.write.mockImplementationOnce(
        lost(error, async () => {
          world.session = false;
          world.current = false;
          await marks.clear(); // the wipe
        }),
      );
      await flow.confirm();
      expect(await marks.of(OWNER)).toEqual([]);
      expect(deps.householdChanged).not.toHaveBeenCalled();
      expect(deps.refresh).not.toHaveBeenCalled();
      expect(seen.at(-1)).toMatchObject({ step: "review", busy: "sending" });
    },
  );

  it("signed out meanwhile: nothing is shown", async () => {
    const { flow, deps, seen } = await reviewed();
    deps.write.mockRejectedValueOnce(new SignedOutError());
    await flow.confirm();
    expect(seen.at(-1)).toMatchObject({ step: "review", busy: "sending" });
    expect(deps.refresh).not.toHaveBeenCalled();
  });

  it("the screen went away: an import that went through is still remembered and refreshed", async () => {
    const { flow, deps, marks, detach } = await reviewed();
    const answer = deferred<ImportOutcome>();
    deps.write.mockReturnValueOnce(answer.promise);
    const sending = flow.confirm();
    await settle();
    detach();
    answer.resolve({ committed: true } as ImportOutcome);
    await sending;
    expect(await marks.of(OWNER)).toMatchObject([{ state: "done" }]);
    expect(deps.refresh).toHaveBeenCalledOnce();
    expect(flow.state().step).toBe("review");
  });
});

describe("a server that brings an import over once (0091)", () => {
  const counts = { units: 1, wines: 2, bottles: 5, opened: 1, tastings: 1, favorites: 0 };
  const done = (key: string, mine = true): EarlierImport => ({
    ...{ key, mine, counts },
    at: "2027-01-10T12:00:00.000Z",
  });
  const once = { earlier: null };
  /** What went with each send. */
  const sentWith = (deps: ReturnType<typeof setup>["deps"]) =>
    deps.write.mock.calls.map((call) => call[3]);

  it("gets a key with every import, and this phone keeps nothing of its own", async () => {
    const { flow, deps, keychain } = await reviewed({ once });
    await flow.confirm();
    expect(flow.state()).toMatchObject({ step: "done", bottles: 5 });
    expect(sentWith(deps)).toEqual([{ key: "key-1", again: null }]);
    expect(keychain.items.size).toBe(0);
  });

  it("after a lost answer it says what became of it, without any wait", async () => {
    const { flow, deps } = await reviewed({ once });
    deps.write.mockImplementationOnce(lost());
    await flow.confirm();
    deps.status.mockResolvedValueOnce({ state: "running", import: null });
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "running" } });
    deps.status.mockResolvedValueOnce({ state: "done", import: done("key-1") });
    await flow.check();
    expect(deps.status).toHaveBeenCalledWith("key-1");
    expect(flow.state()).toMatchObject({
      step: "done",
      bottles: 5,
      outcome: { written: { bottles: 5, opened: 1 } },
    });
    expect(deps.write).toHaveBeenCalledOnce();
    expect(deps.refresh).toHaveBeenCalledOnce();
  });

  it("cut off by the hosting platform (its own 504): the server is asked, nothing is sent again", async () => {
    const { flow, deps } = await reviewed({ once });
    const { send, write } = throughTheClient(504);
    deps.write.mockImplementation(write);
    await flow.confirm();
    expect(flow.state()).toMatchObject({ step: "unsure", look: null });
    await flow.confirm();
    deps.status.mockResolvedValueOnce({ state: "done", import: done("key-1") });
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "done", bottles: 5 });
    expect(send).toHaveBeenCalledOnce();
  });

  it("not in: tried again at once, with the same key", async () => {
    const { flow, deps } = await reviewed({ once });
    deps.write.mockImplementationOnce(lost());
    await flow.confirm();
    deps.status.mockResolvedValueOnce({ state: "unknown", import: null });
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
    await flow.confirm();
    expect(flow.state().step).toBe("done");
    expect(sentWith(deps).map((o) => o?.key)).toEqual(["key-1", "key-1"]);
  });

  it("a file someone here brought over before asks first, and names that import when it goes", async () => {
    const { flow, deps } = await reviewed({ once: { earlier: done("theirs", false) } });
    expect(flow.state()).toMatchObject({
      review: { caution: { known: { key: "theirs", mine: false }, earlier: null } },
    });
    await flow.confirm();
    expect(deps.write).not.toHaveBeenCalled();
    flow.accept(true);
    await flow.confirm();
    expect(sentWith(deps)).toEqual([{ key: "key-1", again: "theirs" }]);
    expect(flow.state().step).toBe("done");
  });

  it("brought over by someone else since the review: that one is shown, and asked about", async () => {
    const { flow, deps, world } = await reviewed({ once });
    deps.write.mockImplementationOnce(
      lost(new ApiError("CONFLICT", IMPORTED_BEFORE, false, null, 409), () => {
        world.once = { earlier: done("theirs", false) };
      }),
    );
    await flow.confirm();
    expect(flow.state()).toMatchObject({
      step: "review",
      problem: { kind: "failed" },
      review: { caution: { known: { key: "theirs" } }, accepted: false },
    });
    flow.accept(true);
    await flow.confirm();
    expect(sentWith(deps).at(-1)).toEqual({ key: "key-1", again: "theirs" });
  });

  it("put back to a server that keeps no keys: the cellar has to tell, after its time", async () => {
    const { flow, deps, world } = await reviewed({ once });
    deps.write.mockImplementationOnce(lost());
    await flow.confirm();
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "wait" } });
    world.wait += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
  });
});
