import {
  planWijnkelderImport,
  type CellarItem,
  type CellarView,
  type ImportOutcome,
  type ScoreScale,
  type WijnkelderBackup,
} from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { SignedOutError } from "../../auth/tokens";
import { deferred, fakeStorage, settle } from "../../test/fakes";
import type { BackupChoice } from "./backup";
import { cellarItem, oldBackup, oldBottle } from "./fixtures";
import { createImportFlow, importLocked, SETTLE_MS, type ImportState } from "./flow";
import { createImportMarks } from "./marks";
import { fingerprint } from "./overlap";

const OWNER = { userId: "user-a", householdId: "house-1" };
const network = () => new ApiError("NETWORK", "", true);
const refusal = (code: "RATE_LIMITED" | "FORBIDDEN" | "HOUSEHOLD_CHANGED", status: number) =>
  new ApiError(code, "", false, null, status);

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
  options: { backup?: WijnkelderBackup; keychain?: ReturnType<typeof fakeStorage> } = {},
) {
  const backup = options.backup ?? oldBackup();
  const file = fingerprint(backup);
  const keychain = options.keychain ?? fakeStorage();
  const marks = createImportMarks({ storage: keychain, key: "imports" });
  const world = { cellar: [] as CellarItem[], now: 1_000_000, current: true };
  const outcome = (committed: boolean, scoreScale: ScoreScale | null): ImportOutcome => {
    const { report } = planWijnkelderImport(backup, { scoreScale: scoreScale ?? undefined });
    const { counts } = report;
    return {
      committed,
      report,
      written: committed
        ? {
            units: counts.units,
            wines: counts.wines,
            bottles: counts.bottlesInCellar,
            opened: counts.bottlesOpened,
            tastings: counts.tastings,
            favorites: counts.favorites,
            tastingsSkipped: false,
          }
        : null,
    };
  };
  const deps = {
    choose: vi.fn(async (onReading: () => void): Promise<BackupChoice> => {
      onReading();
      return { status: "read", value: { name: "old.json", backup, file } };
    }),
    plan: vi.fn(async (_: WijnkelderBackup, scale: ScoreScale | null) => outcome(false, scale)),
    write: vi.fn(async (_: WijnkelderBackup, scale: ScoreScale | null) => {
      world.cellar = [...world.cellar, ...imported(backup)];
      return outcome(true, scale);
    }),
    cellar: vi.fn(async () => ({ items: world.cellar }) as unknown as CellarView),
    refresh: vi.fn(async () => undefined),
    householdChanged: vi.fn(),
  };
  const flow = createImportFlow({
    ...deps,
    marks,
    owner: OWNER,
    current: () => world.current,
    now: () => world.now,
  });
  const detach = flow.attach();
  const seen: ImportState[] = [];
  flow.subscribe(() => seen.push(flow.state()));
  return { flow, deps, world, marks, keychain, backup, file, seen, detach };
}

const reviewed = async (options?: Parameters<typeof setup>[0]) => {
  const s = setup(options);
  await s.flow.choose();
  expect(s.flow.state().step).toBe("review");
  return s;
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
    deps.cellar.mockRejectedValueOnce(network());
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

  it("no look in the cellar, no import", async () => {
    const { flow, deps } = await reviewed();
    deps.cellar.mockRejectedValueOnce(network());
    await flow.confirm();
    expect(deps.write).not.toHaveBeenCalled();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "failed" } });
  });

  it.each(["RATE_LIMITED", "FORBIDDEN"] as const)(
    "a definite no (%s) wrote nothing: the review stays, and trying again needs no tick",
    async (code) => {
      const { flow, deps, marks } = await reviewed();
      deps.write.mockRejectedValueOnce(refusal(code, 429));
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

describe("when no answer comes", () => {
  it("offers no second try, and finds the cellar when it did arrive", async () => {
    const { flow, deps, world, backup, marks } = await reviewed();
    deps.write.mockImplementationOnce(async () => {
      world.cellar = imported(backup);
      throw network();
    });
    await flow.confirm();
    expect(flow.state()).toMatchObject({ step: "unsure", look: null });
    await flow.confirm();
    flow.restart();
    expect(flow.state().step).toBe("unsure");
    expect(deps.write).toHaveBeenCalledOnce();

    await flow.check();
    expect(flow.state()).toEqual({ step: "done", outcome: null, bottles: 5 });
    expect(deps.refresh).toHaveBeenCalledOnce();
    expect(await marks.of(OWNER)).toMatchObject([{ state: "done" }]);
  });

  it("nothing there is only believed once the server can no longer be at work", async () => {
    const { flow, deps, world, marks } = await reviewed();
    deps.write.mockRejectedValueOnce(network());
    await flow.confirm();
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "wait" } });
    world.now += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
    expect(await marks.of(OWNER)).toEqual([]);
    await flow.confirm();
    expect(flow.state().step).toBe("done");
  });

  it("an error the server answered with means it has stopped: no need to wait", async () => {
    const { flow, deps } = await reviewed();
    deps.write.mockRejectedValueOnce(new ApiError("INTERNAL", "", true, null, 500));
    await flow.confirm();
    expect(flow.state().step).toBe("unsure");
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
  });

  it("a part of it is said, and never offered again as if nothing happened", async () => {
    const { flow, deps, world, backup } = await reviewed();
    deps.write.mockRejectedValueOnce(network());
    await flow.confirm();
    world.cellar = imported(backup).slice(0, 1);
    world.now += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "partly", got: 3, of: 5 } });
  });

  it("bottles that were there before do not count as arrived", async () => {
    const s = setup();
    s.world.cellar = imported(s.backup);
    await s.flow.choose();
    s.flow.accept(true);
    s.deps.write.mockRejectedValueOnce(network());
    await s.flow.confirm();
    s.world.now += SETTLE_MS;
    await s.flow.check();
    expect(s.flow.state()).toMatchObject({ step: "review", problem: { kind: "nothingArrived" } });
  });

  it("a backup of opened bottles alone cannot be looked up, and says so", async () => {
    const backup = oldBackup({
      flessen: [oldBottle({ aantal: 0 })],
      historie: [{ type: "gedronken", flesId: "f1", aantal: 2, datum: "2025-03-01" }],
    });
    const { flow, deps, world } = await reviewed({ backup });
    deps.write.mockRejectedValueOnce(network());
    await flow.confirm();
    world.now += SETTLE_MS;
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
    again.world.now += SETTLE_MS;
    await again.flow.confirm();
    expect(again.deps.write).toHaveBeenCalledOnce();
  });
});

describe("another person or household", () => {
  it("before the send: nothing is sent, and nothing is kept as sent", async () => {
    const { flow, deps, world, marks } = await reviewed();
    deps.cellar.mockImplementationOnce(async () => {
      world.current = false;
      return { items: [] } as unknown as CellarView;
    });
    await flow.confirm();
    expect(deps.write).not.toHaveBeenCalled();
    expect(await marks.of(OWNER)).toEqual([]);
  });

  it("refused by the server (409): said once, nothing written", async () => {
    const { flow, deps, marks } = await reviewed();
    deps.write.mockRejectedValueOnce(refusal("HOUSEHOLD_CHANGED", 409));
    await flow.confirm();
    expect(deps.householdChanged).toHaveBeenCalledOnce();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "failed" } });
    expect(await marks.of(OWNER)).toEqual([]);
  });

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
