import { describe, expect, it } from "vitest";
import { SERVER_PROFILE_WAIT_MS } from "@cellr/domain";
import {
  addedWines,
  AUTO_ENRICH_MAX,
  BatchEnrichment,
  distinctWines,
  type AddedWine,
  type EnrichmentDeps,
  type Outcome,
  type PersistedEnrichment,
} from "./enrichment";

/**
 * The profile queue against a programmed server: which vintages have a profile, which can be reused, and what the
 * paid call answers. No network, no timers: `sleep` is recorded, not waited for.
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const wines = (...ns: number[]): AddedWine[] =>
  ns.map((n) => ({ vintageId: id(n), wine: `Wine ${n}`, year: 2000 + n, serverProfiles: false }));

function world(
  options: {
    /** Vintages that already have a profile, or can be reused for free. */
    known?: number[];
    /** What the paid call answers per vintage (default: a profile is written). */
    paid?: Record<number, Outcome | Outcome[]>;
    /** What the free check answers per vintage, instead of looking in `known`. */
    free?: Record<number, Outcome | Outcome[]>;
    autoMax?: number | (() => number);
    kept?: PersistedEnrichment | null;
    exclusive?: EnrichmentDeps["exclusive"];
    /** The clock (default: a fixed moment, moved on by `later`). */
    now?: () => number;
  } = {},
) {
  let clock = 1_000_000;
  const profiles = new Set((options.known ?? []).map(id));
  const log: string[] = [];
  const sleeps: number[] = [];
  let kept = options.kept ?? null;
  let settled = 0;
  let inFlight = 0;
  let most = 0;
  /** Paid calls held back until `release()`, so a test can act while one is on its way. */
  let hold: Array<() => void> | null = null;
  const take = (table: Record<number, Outcome | Outcome[]> | undefined, vintageId: string) => {
    const n = Number(vintageId.slice(-12));
    const programmed = table?.[n];
    if (programmed === undefined) return null;
    if (!Array.isArray(programmed)) return programmed;
    return programmed.length > 1 ? programmed.shift()! : programmed[0]!;
  };
  const queue = new BatchEnrichment({
    reuse: async (vintageId) => {
      log.push(`free ${Number(vintageId.slice(-12))}`);
      return (
        take(options.free, vintageId) ??
        (profiles.has(vintageId) ? { kind: "available" } : { kind: "missing" })
      );
    },
    generate: async (vintageId) => {
      log.push(`paid ${Number(vintageId.slice(-12))}`);
      inFlight += 1;
      most = Math.max(most, inFlight);
      if (hold) await new Promise<void>((release) => hold!.push(release));
      inFlight -= 1;
      const out = take(options.paid, vintageId) ?? { kind: "available" };
      if (out.kind === "available") profiles.add(vintageId);
      return out;
    },
    sleep: async (ms) => void sleeps.push(ms),
    load: () => kept,
    save: (state) => void (kept = structuredClone(state)),
    onSettled: () => void (settled += 1),
    ...(options.autoMax !== undefined ? { autoMax: options.autoMax } : {}),
    ...(options.exclusive ? { exclusive: options.exclusive } : {}),
    now: options.now ?? (() => clock),
  });
  const states = () => queue.getView().entries.map((e) => e.state);
  const paid = () => log.filter((l) => l.startsWith("paid"));
  return {
    queue,
    log,
    sleeps,
    states,
    paid,
    kept: () => kept,
    settled: () => settled,
    most: () => most,
    holdPaid: () => void (hold = []),
    release: () => hold?.shift()?.(),
    waiting: () => hold?.length ?? 0,
    /** Moves the clock on. */
    later: (ms: number) => void (clock += ms),
  };
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe("which wines are in the queue", () => {
  it("one entry per vintage, in the order added", () => {
    const twice = [...wines(1, 2), ...wines(1), { ...wines(2)[0]!, wine: "Another name" }];
    expect(distinctWines(twice).map((w) => w.wine)).toEqual(["Wine 1", "Wine 2"]);
  });

  it("only a photo that is done and really added counts", () => {
    const [a, b] = wines(1, 2) as [AddedWine, AddedWine];
    const full = (w: AddedWine) => ({
      ...w,
      wineId: "w",
      bottles: 1,
      placeLabel: null,
      unplaced: 1,
      photos: 1,
    });
    const items = [
      { status: "done" as const, added: full(a) },
      { status: "done" as const, added: full(a) }, // the same wine added twice
      { status: "done" as const, added: null }, // a wish: no bottles
      { status: "skipped" as const, added: null },
      { status: "failed" as const, added: null },
      { status: "merged" as const, added: null },
      { status: "ready" as const, added: full(b) }, // not added yet, whatever it carries
    ];
    expect(addedWines(items).map((w) => w.vintageId)).toEqual([a.vintageId]);
  });

  it("an empty batch changes nothing and asks nothing", async () => {
    const w = world();
    await w.queue.sync([]);
    expect(w.log).toEqual([]);
    expect(w.kept()).toBeNull();
    expect(w.queue.getView().total).toBe(0);
  });
});

describe("free first", () => {
  it("every wine is checked for free before any is paid for", async () => {
    const w = world({ known: [2] });
    await w.queue.sync(wines(1, 2, 3));
    expect(w.log).toEqual(["free 1", "free 2", "free 3", "paid 1", "paid 3"]);
    expect(w.states()).toEqual(["available", "available", "available"]);
  });

  it("a batch whose wines all have a profile costs nothing", async () => {
    const w = world({ known: [1, 2, 3] });
    await w.queue.sync(wines(1, 2, 3));
    expect(w.paid()).toEqual([]);
    expect(w.queue.getView()).toMatchObject({ available: 3, missing: 0, failed: 0, phase: null });
    expect(w.settled()).toBe(1);
  });

  it("never more paid calls than distinct wines, however often the batch is shown", async () => {
    const w = world();
    await w.queue.sync([...wines(1, 2), ...wines(1, 2)]);
    await w.queue.sync(wines(1, 2));
    await w.queue.sync(wines(1, 2));
    expect(w.paid()).toEqual(["paid 1", "paid 2"]);
  });

  it("one paid call at a time, with a pause between two", async () => {
    const w = world();
    await w.queue.sync(wines(1, 2, 3));
    expect(w.most()).toBe(1);
    expect(w.sleeps).toHaveLength(2);
  });
});

describe("the start policy", () => {
  it("writes by itself up to the threshold", async () => {
    const w = world();
    await w.queue.sync(wines(...Array.from({ length: AUTO_ENRICH_MAX }, (_, i) => i + 1)));
    expect(w.paid()).toHaveLength(AUTO_ENRICH_MAX);
  });

  it("waits for the person when more than the threshold is missing", async () => {
    const w = world();
    await w.queue.sync(wines(1, 2, 3, 4, 5, 6));
    expect(w.paid()).toEqual([]);
    expect(w.queue.getView()).toMatchObject({ missing: 6, phase: null, halt: null });
    await w.queue.start();
    expect(w.paid()).toHaveLength(6);
    expect(w.queue.getView().available).toBe(6);
  });

  it("counts what is missing after reuse, not the size of the batch", async () => {
    const w = world({ known: [1, 2, 3, 4, 5, 6, 7] });
    await w.queue.sync(wines(1, 2, 3, 4, 5, 6, 7, 8, 9));
    expect(w.paid()).toEqual(["paid 8", "paid 9"]);
  });

  it("a threshold of 0 always asks; a large one never does", async () => {
    const never = world({ autoMax: 0 });
    await never.queue.sync(wines(1));
    expect(never.paid()).toEqual([]);
    const always = world({ autoMax: 20 });
    await always.queue.sync(wines(...Array.from({ length: 20 }, (_, i) => i + 1)));
    expect(always.paid()).toHaveLength(20);
  });

  it("a wine the server profiles itself (CELLR_AUTO_PROFILE) is never paid for unasked, also when its attempt failed", async () => {
    // the free check finds nothing: the server's own attempt wrote no profile
    const w = world();
    const byServer = wines(1, 2, 3).map((x, i) => ({ ...x, serverProfiles: i < 2 }));
    await w.queue.sync(byServer);
    expect(w.log.filter((l) => l.startsWith("free"))).toEqual(["free 1", "free 2", "free 3"]);
    expect(w.paid()).toEqual(["paid 3"]);
    // no run was started for them (not first, a replay, past the ceiling): offered at once, paid only when asked
    expect(w.queue.getView()).toMatchObject({ missing: 2, serverWriting: 0 });
    await w.queue.start();
    expect(w.paid()).toEqual(["paid 3", "paid 1", "paid 2"]);
  });

  it("a wine whose run was really started waits; once the wait is over, it can be asked for", async () => {
    const w = world();
    await w.queue.sync(
      wines(1, 2).map((x) => ({ ...x, serverProfiles: true, serverWriting: true })),
    );
    expect(w.queue.getView()).toMatchObject({ missing: 0, serverWriting: 2 });
    await w.queue.start();
    expect(w.paid()).toEqual([]);
    w.later(SERVER_PROFILE_WAIT_MS);
    await w.queue.recheck();
    // the earlier tap did not cover them: they are offered, not paid for
    expect(w.queue.getView()).toMatchObject({ missing: 2, serverWriting: 0 });
    expect(w.paid()).toEqual([]);
    await w.queue.start();
    expect(w.paid()).toEqual(["paid 1", "paid 2"]);
  });

  it("a batch of 150 with five started: five wait, 145 are in the button, and only the five are read again", async () => {
    const w = world({ autoMax: 5 });
    const batch = wines(...Array.from({ length: 150 }, (_, i) => i + 1)).map((x, i) => ({
      ...x,
      serverProfiles: true,
      ...(i < 5 ? { serverWriting: true } : {}),
    }));
    await w.queue.sync(batch);
    expect(w.paid()).toEqual([]);
    expect(w.queue.getView()).toMatchObject({ total: 150, serverWriting: 5, missing: 145 });
    const before = w.log.length;
    await w.queue.recheck();
    expect(w.log.slice(before)).toEqual(["free 1", "free 2", "free 3", "free 4", "free 5"]);
    expect(w.paid()).toEqual([]);
    // the tap pays for the 145, never for the five being written
    await w.queue.start();
    expect(w.paid()).toHaveLength(145);
    expect(w.paid()).not.toContain("paid 1");
    expect(w.queue.getView()).toMatchObject({ serverWriting: 5, missing: 0 });
    // the wait ends: the five the server did not write are offered, and that tap did not pay for them
    w.later(SERVER_PROFILE_WAIT_MS);
    await w.queue.recheck();
    expect(w.paid()).toHaveLength(145);
    expect(w.queue.getView()).toMatchObject({ serverWriting: 0, missing: 5 });
  });

  it("'Write N profiles' leaves out the wines the server is writing, and pays nothing for them while it does", async () => {
    const w = world({ autoMax: 0 });
    await w.queue.sync([
      ...wines(1, 2),
      ...wines(3, 4).map((x) => ({ ...x, serverProfiles: true, serverWriting: true })),
    ]);
    expect(w.paid()).toEqual([]);
    const view = w.queue.getView();
    expect(view).toMatchObject({ missing: 2, serverWriting: 2 });
    expect(view.entries.map((e) => e.server ?? false)).toEqual([false, false, true, true]);
    await w.queue.start();
    expect(w.paid()).toEqual(["paid 1", "paid 2"]);
    expect(w.queue.getView()).toMatchObject({ missing: 0, serverWriting: 2 });
  });

  it("a profile the server wrote is found by the free re-check, on the shared schedule, and it ends", async () => {
    const w = world({ free: { 1: [{ kind: "missing" }, { kind: "available" }] } });
    await w.queue.sync(
      wines(1, 2).map((x) => ({ ...x, serverProfiles: true, serverWriting: true })),
    );
    // every few seconds in the first minute, calmer after it
    expect(w.queue.nextRecheckMs()).toBe(3_000);
    w.later(60_000);
    expect(w.queue.nextRecheckMs()).toBe(10_000);
    await w.queue.recheck();
    expect(w.states()).toEqual(["available", "pending"]);
    expect(w.queue.getView()).toMatchObject({ available: 1, serverWriting: 1, missing: 0 });
    // shown as written by the server until one last check just after the wait
    w.later(SERVER_PROFILE_WAIT_MS);
    expect(w.queue.nextRecheckMs()).toBe(0);
    await w.queue.recheck();
    expect(w.queue.nextRecheckMs()).toBeNull();
    expect(w.queue.getView()).toMatchObject({ serverWriting: 0, missing: 1 });
    expect(w.paid()).toEqual([]);
  });

  it("the wait goes on across a reload, and a batch kept from before has none", async () => {
    const w = world();
    const started = wines(1).map((x) => ({ ...x, serverProfiles: true, serverWriting: true }));
    await w.queue.sync(started);
    const kept = w.kept()!;
    expect(kept.entries[0]).toMatchObject({ serverSince: 1_000_000 });
    // a reload two minutes on: still waited for
    const reloaded = world({ kept, now: () => 1_000_000 + 120_000 });
    await reloaded.queue.sync(started);
    expect(reloaded.queue.getView()).toMatchObject({ serverWriting: 1, missing: 0 });
    // kept before this was stored: no time, so nothing is waited for; asked only, as before
    const older = world({
      kept: {
        ...kept,
        entries: kept.entries.map(({ vintageId, state, reason }) => ({ vintageId, state, reason })),
      },
    });
    await older.queue.sync(started);
    expect(older.queue.getView()).toMatchObject({ serverWriting: 0, missing: 1 });
    expect(older.paid()).toEqual([]);
  });

  it("a wine whose add did not say (a recovered add, an older stored batch) counts as one the server profiles", async () => {
    const w = world();
    const unknown = wines(1, 2).map((x) => ({
      vintageId: x.vintageId,
      wine: x.wine,
      year: x.year,
    }));
    await w.queue.sync(unknown);
    expect(w.paid()).toEqual([]);
    // one add of a vintage that says so is enough, whichever comes first
    expect(
      distinctWines([...wines(4), { ...wines(4)[0]!, serverProfiles: true }])[0],
    ).toMatchObject({
      serverProfiles: true,
    });
    expect(
      distinctWines([{ ...wines(4)[0]!, serverProfiles: true }, ...wines(4)])[0],
    ).toMatchObject({
      serverProfiles: true,
    });
  });

  it("a wine the server says it profiles joins a running queue: it is not paid for unasked", async () => {
    const w = world({ known: [] });
    await w.queue.sync(wines(1));
    await w.queue.sync([...wines(1), { ...wines(2)[0]!, serverProfiles: true }]);
    expect(w.paid()).toEqual(["paid 1"]);
  });

  it("a page-level threshold (autoMax as a function) is asked at every run", async () => {
    let serverWrites = true;
    const w = world({ autoMax: () => (serverWrites ? 0 : 5) });
    await w.queue.sync(wines(1, 2));
    expect(w.paid()).toEqual([]);
    // asked at every run: a deployment without the switch is as before
    serverWrites = false;
    await w.queue.sync(wines(1, 2, 3));
    expect(w.paid()).toEqual(["paid 1", "paid 2", "paid 3"]);
  });

  it("bounds the unasked calls of one batch, also when wines join later", async () => {
    const w = world();
    await w.queue.sync(wines(1, 2, 3));
    await w.queue.sync(wines(1, 2, 3, 4, 5, 6));
    // three were written by itself; three more would make six: it asks
    expect(w.paid()).toEqual(["paid 1", "paid 2", "paid 3"]);
    expect(w.queue.getView().missing).toBe(3);
  });

  it("another batch starts its own count", async () => {
    const w = world();
    await w.queue.sync(wines(1, 2, 3, 4, 5));
    await w.queue.sync(wines(11, 12));
    expect(w.paid()).toHaveLength(7);
    expect(w.queue.getView().total).toBe(2);
  });
});

describe("stopping by itself", () => {
  it("the hourly limit stops the queue; the rest waits, unpaid", async () => {
    const w = world({ paid: { 2: { kind: "failed", reason: "limit" } } });
    await w.queue.sync(wines(1, 2, 3));
    expect(w.paid()).toEqual(["paid 1", "paid 2"]);
    expect(w.states()).toEqual(["available", "failed", "pending"]);
    expect(w.queue.getView()).toMatchObject({ halt: "limit", phase: null });
    // showing the screen again does not try again by itself
    await w.queue.sync(wines(1, 2, 3));
    expect(w.paid()).toEqual(["paid 1", "paid 2"]);
  });

  it("the person's own share of the AI used up stops it at the first wine, and says for how long", async () => {
    const w = world({ paid: { 2: { kind: "share-used", share: "month" } } });
    await w.queue.sync(wines(1, 2, 3));
    expect(w.paid()).toEqual(["paid 1", "paid 2"]);
    expect(w.states()).toEqual(["available", "failed", "pending"]);
    expect(w.queue.getView()).toMatchObject({ halt: "share-month", phase: null });
  });

  it("goes on after the limit only when the person asks, checking for free first", async () => {
    const w = world({ paid: { 2: [{ kind: "failed", reason: "limit" }, { kind: "available" }] } });
    await w.queue.sync(wines(1, 2, 3));
    w.log.length = 0;
    await w.queue.retry();
    expect(w.log).toEqual(["free 2", "paid 2", "paid 3"]);
    expect(w.states()).toEqual(["available", "available", "available"]);
    expect(w.queue.getView().halt).toBeNull();
  });

  it("one wine the AI could not do does not stop the others", async () => {
    const w = world({ paid: { 1: { kind: "failed", reason: "unavailable" } } });
    await w.queue.sync(wines(1, 2, 3));
    expect(w.states()).toEqual(["failed", "available", "available"]);
    expect(w.queue.getView().halt).toBeNull();
  });

  it("two unanswered calls in a row stop it (a used-up budget looks like this)", async () => {
    const down: Outcome = { kind: "failed", reason: "unavailable" };
    const w = world({ paid: { 1: down, 2: down, 3: down, 4: down } });
    await w.queue.sync(wines(1, 2, 3, 4));
    expect(w.paid()).toEqual(["paid 1", "paid 2"]);
    expect(w.states()).toEqual(["failed", "failed", "pending", "pending"]);
    expect(w.queue.getView().halt).toBe("unavailable");
  });

  it("profiles another request is writing never stop the queue, and are found for free later", async () => {
    const running: Outcome = { kind: "running" };
    const w = world({
      paid: { 1: running, 2: running, 3: running },
      free: { 1: [{ kind: "missing" }, { kind: "available" }] },
    });
    await w.queue.sync(wines(1, 2, 3, 4));
    expect(w.paid()).toEqual(["paid 1", "paid 2", "paid 3", "paid 4"]);
    expect(w.states()).toEqual(["pending", "pending", "pending", "available"]);
    expect(w.queue.getView()).toMatchObject({ halt: null, failed: 0, missing: 3, phase: null });
    await w.queue.start();
    expect(w.states()[0]).toBe("available");
    expect(w.paid().filter((call) => call === "paid 1")).toHaveLength(1);
  });

  it("one that another request is writing does not hide that the AI is away for the others", async () => {
    const down: Outcome = { kind: "failed", reason: "unavailable" };
    const w = world({ paid: { 1: down, 2: { kind: "running" }, 3: down } });
    await w.queue.sync(wines(1, 2, 3, 4));
    expect(w.paid()).toEqual(["paid 1", "paid 2", "paid 3"]);
    expect(w.states()).toEqual(["failed", "pending", "failed", "pending"]);
    expect(w.queue.getView().halt).toBe("unavailable");
  });

  it("profiles switched off: nothing is paid for and nothing fails", async () => {
    const w = world({ free: { 1: { kind: "off" } } });
    await w.queue.sync(wines(1, 2));
    expect(w.log).toEqual(["free 1"]);
    expect(w.states()).toEqual(["pending", "pending"]);
    expect(w.queue.getView().halt).toBe("ai-off");
  });

  it("no consent for the AI: one refused call, nothing fails, and nothing is tried again by itself", async () => {
    const w = world({ paid: { 1: [{ kind: "consent" }, { kind: "available" }] } });
    await w.queue.sync(wines(1, 2, 3));
    expect(w.paid()).toEqual(["paid 1"]);
    expect(w.states()).toEqual(["pending", "pending", "pending"]);
    expect(w.queue.getView().halt).toBe("consent");
    // showing the batch again, or the connection coming back, sends nothing
    await w.queue.sync(wines(1, 2, 3));
    await w.queue.online();
    expect(w.paid()).toEqual(["paid 1"]);
    expect(w.kept()?.halt ?? null).toBeNull(); // never kept on the device: it is the server's to say
    // the person allows it and asks: the wines are taken up again
    await w.queue.retry();
    expect(w.paid()).toEqual(["paid 1", "paid 1", "paid 2", "paid 3"]);
    expect(w.states()).toEqual(["available", "available", "available"]);
    expect(w.queue.getView().halt).toBeNull();
  });

  it("a wine that left the cellar leaves the queue", async () => {
    const w = world({ free: { 2: { kind: "gone" } } });
    await w.queue.sync(wines(1, 2, 3));
    expect(w.queue.getView().entries.map((e) => e.wine)).toEqual(["Wine 1", "Wine 3"]);
  });

  it("a free check that fails is never followed by a paid call for that wine", async () => {
    const w = world({ free: { 1: { kind: "failed", reason: "error" } } });
    await w.queue.sync(wines(1, 2));
    expect(w.paid()).toEqual(["paid 2"]);
    expect(w.queue.getView().entries[0]).toMatchObject({ state: "failed", reason: "error" });
  });

  it("a dependency that throws is a wine that failed, not a crash", async () => {
    const queue = new BatchEnrichment({
      reuse: async () => ({ kind: "missing" }),
      generate: async () => {
        throw new Error("boom");
      },
      sleep: async () => {},
      save: () => {
        throw new Error("disk full");
      },
    });
    await queue.sync(wines(1));
    expect(queue.getView().entries[0]).toMatchObject({ state: "failed", reason: "error" });
  });
});

describe("without a connection", () => {
  it("stops, fails nothing, and goes on when the connection is back", async () => {
    const w = world({
      paid: { 2: [{ kind: "failed", reason: "offline" }, { kind: "available" }] },
    });
    await w.queue.sync(wines(1, 2, 3));
    expect(w.states()).toEqual(["available", "pending", "pending"]);
    expect(w.queue.getView().halt).toBe("offline");
    w.log.length = 0;
    await w.queue.online();
    // the wine whose answer may have been lost is checked for free before it is paid for again
    expect(w.log).toEqual(["free 2", "paid 2", "paid 3"]);
    expect(w.states()).toEqual(["available", "available", "available"]);
  });

  it("an answer lost on the way back is found, not paid for twice", async () => {
    // the server wrote the profile, the answer never arrived
    const w = world({ paid: { 1: { kind: "failed", reason: "offline" } } });
    await w.queue.sync(wines(1));
    w.queue.getView();
    const second = world({ known: [1], kept: w.kept() });
    await second.queue.sync(wines(1));
    expect(second.log).toEqual(["free 1"]);
    expect(second.states()).toEqual(["available"]);
  });

  it("back online does not start what the person never started", async () => {
    const w = world({ free: { 1: [{ kind: "failed", reason: "offline" }, { kind: "missing" }] } });
    await w.queue.sync(wines(1, 2, 3, 4, 5, 6));
    expect(w.queue.getView().halt).toBe("offline");
    await w.queue.online();
    expect(w.paid()).toEqual([]);
    expect(w.queue.getView()).toMatchObject({ halt: null, missing: 6 });
  });

  it("online with nothing stopped for it does nothing", async () => {
    const w = world({ known: [1] });
    await w.queue.sync(wines(1));
    w.log.length = 0;
    await w.queue.online();
    expect(w.log).toEqual([]);
  });
});

describe("the person decides", () => {
  it("stop: the call on its way is kept, nothing more is started", async () => {
    const w = world();
    w.holdPaid();
    const run = w.queue.sync(wines(1, 2, 3));
    while (w.waiting() === 0) await tick();
    expect(w.states()).toEqual(["working", "pending", "pending"]);
    w.queue.stop();
    expect(w.states()).toEqual(["working", "skipped", "skipped"]);
    w.release();
    await run;
    expect(w.paid()).toEqual(["paid 1"]);
    expect(w.states()).toEqual(["available", "skipped", "skipped"]);
  });

  it("not now is remembered: showing the batch again pays for nothing", async () => {
    const w = world();
    await w.queue.sync(wines(1, 2, 3, 4, 5, 6));
    w.queue.stop();
    await w.queue.sync(wines(1, 2, 3, 4, 5, 6));
    const reloaded = world({ kept: w.kept() });
    await reloaded.queue.sync(wines(1, 2, 3, 4, 5, 6));
    expect([...w.paid(), ...reloaded.paid()]).toEqual([]);
    expect(reloaded.states()).toEqual(Array(6).fill("skipped"));
  });

  it("a wine left for later that got its profile elsewhere is shown as having one", async () => {
    const w = world();
    await w.queue.sync(wines(1, 2, 3, 4, 5, 6));
    w.queue.stop();
    const reloaded = world({ kept: w.kept(), known: [3] });
    await reloaded.queue.sync(wines(1, 2, 3, 4, 5, 6));
    expect(reloaded.states()[2]).toBe("available");
    expect(reloaded.paid()).toEqual([]);
  });

  it("write after not now takes the wines up again", async () => {
    const w = world();
    await w.queue.sync(wines(1, 2, 3, 4, 5, 6));
    w.queue.stop();
    await w.queue.start();
    expect(w.paid()).toHaveLength(6);
  });
});

describe("kept on the device", () => {
  it("keeps ids, states and counters only", async () => {
    const w = world({ paid: { 2: { kind: "failed", reason: "limit" } } });
    await w.queue.sync(wines(1, 2, 3));
    expect(w.kept()).toEqual({
      declined: false,
      halt: "limit",
      autoPaid: 2,
      entries: [
        { vintageId: id(1), state: "available", reason: null },
        { vintageId: id(2), state: "failed", reason: "limit" },
        { vintageId: id(3), state: "pending", reason: null },
      ],
    });
    expect(JSON.stringify(w.kept())).not.toContain("Wine");
  });

  it("a call in flight is kept as waiting, never as written", async () => {
    const w = world();
    w.holdPaid();
    const run = w.queue.sync(wines(1));
    while (w.waiting() === 0) await tick();
    expect(w.kept()?.entries[0]?.state).toBe("pending");
    w.release();
    await run;
    expect(w.kept()?.entries[0]?.state).toBe("available");
  });

  it("after a reload the limit still holds: free checks only", async () => {
    const w = world({ paid: { 2: { kind: "failed", reason: "limit" } } });
    await w.queue.sync(wines(1, 2, 3));
    const reloaded = world({ kept: w.kept(), known: [1] });
    await reloaded.queue.sync(wines(1, 2, 3));
    expect(reloaded.paid()).toEqual([]);
    expect(reloaded.states()).toEqual(["available", "failed", "pending"]);
    expect(reloaded.queue.getView().halt).toBe("limit");
  });

  it("after a reload what was started by itself still counts toward the threshold", async () => {
    const w = world({ paid: { 4: { kind: "failed", reason: "offline" } } });
    await w.queue.sync(wines(1, 2, 3, 4, 5));
    expect(w.kept()?.autoPaid).toBe(4);
    // two wines joined meanwhile: 4 started by itself + 3 missing is over the threshold
    const reloaded = world({ kept: w.kept(), known: [1, 2, 3] });
    await reloaded.queue.sync(wines(1, 2, 3, 4, 5, 6));
    expect(reloaded.paid()).toEqual([]);
  });

  it("a record of another batch is not this batch's", async () => {
    const old = world();
    await old.queue.sync(wines(1, 2, 3, 4, 5, 6));
    old.queue.stop();
    const next = world({ kept: old.kept() });
    await next.queue.sync(wines(7));
    expect(next.paid()).toEqual(["paid 7"]);
    expect(next.kept()?.entries).toHaveLength(1);
  });
});

describe("two tabs", () => {
  it("a tab that finds the queue busy elsewhere starts nothing and says so", async () => {
    const w = world({ exclusive: async () => "busy" });
    await w.queue.sync(wines(1, 2));
    expect(w.log).toEqual([]);
    expect(w.queue.getView().elsewhere).toBe(true);
  });

  it("takes over what the other tab wrote, without asking anything", async () => {
    // the other tab works through the queue and keeps its record
    const other = world({ known: [1], paid: { 2: { kind: "failed", reason: "limit" } } });
    await other.queue.sync(wines(1, 2));
    // this tab found the queue busy; then the record of the other arrives (the `storage` event)
    let kept: PersistedEnrichment | null = null;
    const here = new BatchEnrichment({
      reuse: async () => ({ kind: "missing" }),
      generate: async () => ({ kind: "available" }),
      load: () => kept,
      exclusive: async () => "busy",
    });
    await here.sync(wines(1, 2));
    expect(here.getView()).toMatchObject({ elsewhere: true, available: 0 });
    kept = other.kept();
    here.adopt();
    expect(here.getView().entries.map((e) => e.state)).toEqual(["available", "failed"]);
    expect(here.getView()).toMatchObject({ elsewhere: false, halt: "limit" });
  });
});

describe("what the screen is told", () => {
  it("says which phase it is in while it works, and nothing when idle", async () => {
    const w = world();
    const phases = new Set<string>();
    w.queue.subscribe(() => phases.add(String(w.queue.getView().phase)));
    await w.queue.sync(wines(1));
    expect([...phases]).toEqual(["null", "checking", "writing"]);
    expect(w.queue.getView().phase).toBeNull();
  });

  it("refreshes once per run in which something was gained, and not otherwise", async () => {
    const w = world({ paid: { 1: { kind: "failed", reason: "error" } } });
    await w.queue.sync(wines(1));
    expect(w.settled()).toBe(0);
    await w.queue.retry();
    expect(w.settled()).toBe(0);
  });
});
