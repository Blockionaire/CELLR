import { describe, expect, it } from "vitest";
import {
  MAX_BOTTLES_PER_ADD,
  type LabelFacts,
  type ScanResult,
  type WineSummary,
} from "@cellr/domain";
import {
  bottlesOf,
  photosOf,
  ScanQueue,
  totals,
  wineKey,
  type QueueDeps,
  type QueueItem,
} from "./queue";

/**
 * THE BATCH NEVER GAINS OR LOSES A BOTTLE. Random sequences of everything a person (and the app) can do to a
 * batch, and after every single step the same questions:
 *
 * - No operation but the two that set a quantity changes any photo's own quantity (the harness keeps its own
 *   ledger of what "the person said" and compares).
 * - The bottles the rows stand for are exactly the bottles the photos stand for: nothing counted twice (a merged
 *   photo also counted as its own row), nothing counted nowhere (a merged photo whose row is gone or left out).
 * - What was added plus what is still to add is what the person said, for the photos not left out.
 * - No row stands for more than one add holds; no photo for less than one bottle.
 * - A photo is finished at most once; a merged photo is never finished and never has an `added`.
 *
 * A plain loop with a seeded generator: a failure prints its seed and step, and running that seed again gives the
 * same sequence.
 */

/** mulberry32: small, fast, and the same numbers for the same seed everywhere. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const facts: LabelFacts = {
  producer: "Château Margaux",
  name: "Pavillon Rouge",
  year: 2015,
  nonVintage: false,
  type: "red",
  countryCode: "FR",
  region: null,
  appellation: null,
  grapes: [],
  abv: null,
  volumeMl: null,
  confidence: { producer: "high", name: "high", year: "high" },
};
const wines: WineSummary[] = ["a", "b"].map((id) => ({
  id: `wine-${id}`,
  producer: "Château Margaux",
  name: "Pavillon Rouge",
  type: "red",
  countryCode: "FR",
  region: "Margaux",
}));
/** Lets the readings that were started answer (they answer within microtasks; this waits for a whole turn). */
const flush = () => new Promise((r) => setImmediate(r));

const SEEDS = 400;
const STEPS = 140;

async function run(seed: number) {
  const rnd = prng(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  let images = 0;
  let ids = 0;
  let files = 0;
  /** A reading: mostly one of two wines (so photos can be merged), sometimes unread or failed. */
  const read = async (): Promise<ScanResult> => {
    const roll = rnd();
    const pick = wines[int(wines.length)]!;
    await Promise.resolve();
    if (roll < 0.08) throw new Error("offline");
    images += 1;
    const base = {
      image: { id: `img-${images}`, blurColor: null, width: 600, height: 800 },
      matches: [],
      reason: null,
      labelCorners: null,
    };
    // unread, but with the label's text: it can be read again AND merged (the same wine "as read")
    if (roll < 0.2) return { ...base, outcome: "unread", facts, reason: "ai-down" };
    if (roll < 0.24) return { ...base, outcome: "unread", facts: null, reason: "limit" };
    return { ...base, outcome: "found", facts, matches: [{ wine: pick, score: 0.9 }] };
  };
  const deps: QueueDeps = {
    read,
    describe: () => "failed",
    preview: () => "blob:x",
    revoke: () => {},
    fingerprint: async () => null,
    id: () => `item-${++ids}`,
    key: () => `key-${ids}`,
  };
  let q = new ScanQueue(deps);

  /** What the person said each photo stands for by itself; changed only when a quantity was set. */
  const said = new Map<string, number>();
  const finished = new Set<string>();
  /** The bottles added so far, as the harness told `finish`. */
  let addedBottles = 0;
  /** How often the interesting things really happened, so the test can say it tested them. */
  const seen = { merged: 0, apart: 0, setFree: 0, restored: 0, mergedAdded: 0 };
  const mergedNow = () => q.items.filter((i) => i.status === "merged").length;
  let step = 0;
  let last = "start";

  /** Plain comparisons: three million `expect` calls would take longer than the batches themselves. */
  const must = (holds: boolean, what: string) => {
    if (!holds) throw new Error(`seed ${seed}, step ${step} (${last}): ${what}`);
  };
  const check = () => {
    const items = q.items;
    const live = items.filter((i) => i.status !== "skipped");
    const rows = live.filter((i) => i.status !== "merged");
    const sum = (list: readonly QueueItem[], of: (i: QueueItem) => number) =>
      list.reduce((n, i) => n + of(i), 0);

    for (const i of items) {
      // nobody but the person changes a quantity
      must(i.quantity === (said.get(i.id) ?? 1), `the own quantity of photo ${i.n} changed`);
      must(
        Number.isInteger(i.quantity) && i.quantity >= 1 && i.quantity <= MAX_BOTTLES_PER_ADD,
        `photo ${i.n} stands for ${i.quantity}`,
      );
      must((i.status === "merged") === (i.mergedInto !== null), `photo ${i.n}: merged or not`);
      must(
        (i.status === "done") === finished.has(i.id),
        `photo ${i.n}: done without being finished`,
      );
      if (i.status === "merged") {
        must(i.added === null, `merged photo ${i.n} has an added of its own`);
        // its chain of merges ends at a row that is read or added: something counts it
        let row: QueueItem | undefined = i;
        for (let hops = 0; row?.status === "merged" && hops <= items.length; hops += 1) {
          const into: number | null = row.mergedInto;
          row = items.find((x) => x.n === into);
        }
        must(
          row?.status === "ready" || row?.status === "done",
          `merged photo ${i.n} is counted by no row (${row?.status ?? "gone"})`,
        );
      } else {
        must(bottlesOf(items, i) <= MAX_BOTTLES_PER_ADD, `row ${i.n} is more than one add holds`);
      }
    }
    // the rows stand for exactly the photos' bottles, and for exactly the photos
    const inRows = sum(rows, (i) => bottlesOf(items, i));
    const inPhotos = sum(live, (i) => i.quantity);
    must(inRows === inPhotos, `the rows stand for ${inRows} bottles, the photos for ${inPhotos}`);
    must(sum(rows, (i) => photosOf(items, i)) === live.length, "the rows do not cover the photos");
    // added + still to add = what the person said
    const done = rows.filter((i) => i.status === "done");
    must(totals(items).bottles === addedBottles, `the totals say ${totals(items).bottles} added`);
    must(
      sum(done, (i) => i.added?.bottles ?? 0) === sum(done, (i) => bottlesOf(items, i)),
      "an added row no longer stands for what was added for it",
    );
    const open = sum(
      rows.filter((i) => i.status !== "done"),
      (i) => bottlesOf(items, i),
    );
    const saidInAll = sum(live, (i) => said.get(i.id) ?? 1);
    must(
      addedBottles + open === saidInAll,
      `${addedBottles} added and ${open} to add, but the person said ${saidInAll}`,
    );
  };

  const of = (list: readonly QueueItem[]) => list[int(list.length)];
  const any = () => of(q.items);
  /** Half of the time a row that photos were merged into, when there is one: that is where bottles could go wrong. */
  const anyRow = () =>
    (int(2) ? of(q.items.filter((i) => photosOf(q.items, i) > 1)) : undefined) ?? any();
  /** Mostly two read photos of the same wine (a merge that can go through), sometimes any two. */
  const pair = (): [QueueItem | undefined, QueueItem | undefined] => {
    const ready = q.items.filter((i) => i.status === "ready");
    const a = of(ready);
    const same = a
      ? ready.filter((i) => i.id !== a.id && wineKey(i.result) === wineKey(a.result))
      : [];
    return int(4) && same.length ? [a, of(same)] : [any(), any()];
  };
  for (step = 1; step <= STEPS; step += 1) {
    const item = anyRow();
    const roll = int(17);
    if (roll <= 1 || !item) {
      last = "add";
      await q.add(Array.from({ length: 1 + int(3) }, () => new File([`${++files}`], "p.jpg")));
    } else if (roll === 2) {
      const n = 1 + int(MAX_BOTTLES_PER_ADD + 2) - 1; // 0 … MAX + 1: the edges are refused
      last = `setQuantity(${item.n}, ${n})`;
      if (q.setQuantity(item.id, n)) said.set(item.id, n);
    } else if (roll === 3) {
      const n = int(MAX_BOTTLES_PER_ADD + 2);
      last = `setBottles(${item.n}, ${n})`;
      const merged = bottlesOf(q.items, item) - item.quantity;
      if (q.setBottles(item.id, n)) {
        said.set(item.id, n - merged);
        must(
          bottlesOf(
            q.items,
            q.items.find((i) => i.id === item.id)!,
          ) === n,
          "the row's total",
        );
      }
    } else if (roll <= 7) {
      const [from, into] = pair();
      last = `merge(${from?.n} into ${into?.n})`;
      if (from && into && q.merge(from.id, into.id)) seen.merged += 1;
    } else if (roll === 8) {
      const merged = q.items.filter((i) => i.status === "merged");
      const pick = merged[int(merged.length)] ?? item;
      last = `unmerge(${pick.n})`;
      if (q.unmerge(pick.id)) seen.apart += 1;
    } else if (roll === 9) {
      last = `approve(${item.n})`;
      q.approve(item.id);
    } else if (roll === 10) {
      last = `skip(${item.n})`;
      const before = mergedNow();
      q.skip(item.id);
      seen.setFree += before - mergedNow();
    } else if (roll === 11) {
      last = `remove(${item.n})`;
      const before = mergedNow();
      q.remove(item.id);
      seen.setFree += before - mergedNow();
      if (!q.items.some((i) => i.id === item.id)) said.delete(item.id);
    } else if (roll === 12) {
      last = `retry(${item.n})`;
      const before = mergedNow();
      if (!q.retry(item.id)) q.resume();
      seen.setFree += before - mergedNow();
    } else if (roll === 13) {
      // the add went through: what was added is what the row stood for, said once
      const bottles = bottlesOf(q.items, item);
      const photos = photosOf(q.items, item);
      last = `finish(${item.n}) with ${bottles}`;
      const wine = item.result?.matches[0]?.wine;
      const ok =
        q.beginAdd(item.id) &&
        q.finish(item.id, "Added", {
          wineId: wine?.id ?? "wine-new",
          vintageId: "v",
          wine: "x",
          year: 2015,
          bottles,
          placeLabel: int(2) ? "Cellar" : null,
          unplaced: 0,
          photos,
        });
      if (ok) {
        must(!finished.has(item.id), "finished twice");
        finished.add(item.id);
        addedBottles += bottles;
        if (photos > 1) seen.mergedAdded += 1;
      }
      // a second tap adds nothing
      must(!q.finish(item.id, "Added"), "a second finish went through");
    } else if (roll === 14) {
      last = `failAdd(${item.n})`;
      if (q.beginAdd(item.id)) q.failAdd(item.id, "No connection");
    } else {
      last = "snapshot + restore";
      await flush(); // answers on their way land first: the old queue is let go
      const stored: unknown = JSON.parse(JSON.stringify(q.snapshot()));
      const blobs = new Map(q.items.filter((i) => i.file).map((i) => [i.id, i.file!]));
      const again = ScanQueue.restore(stored, blobs, deps);
      expect(again, `seed ${seed}, step ${step}: the stored batch is understood`).not.toBeNull();
      // stored and read back, the batch says the same about every bottle
      expect(again!.snapshot().items.map((i) => [i.id, i.quantity, i.mergedInto, i.added])).toEqual(
        q.snapshot().items.map((i) => [i.id, i.quantity, i.mergedInto, i.added]),
      );
      q.dispose();
      q = again!;
      seen.restored += 1;
    }
    check();
    if (int(3) === 0) {
      await flush();
      last += ", then the readings answered";
      check();
    }
  }
  return { finished: finished.size, addedBottles, photos: ids, ...seen };
}

describe("the batch never gains or loses a bottle", () => {
  it(`holds after every step of ${SEEDS} random batches of ${STEPS} steps`, async () => {
    const all: Record<string, number> = {};
    for (let seed = 1; seed <= SEEDS; seed += 1)
      for (const [what, n] of Object.entries(await run(seed))) all[what] = (all[what] ?? 0) + n;
    // The sequences really got somewhere: photos were read, merged, taken apart, set free, stored and added.
    expect(all.photos).toBeGreaterThan(SEEDS * 5);
    expect(all.finished).toBeGreaterThan(SEEDS);
    expect(all.addedBottles).toBeGreaterThan(all.finished!);
    for (const what of ["merged", "apart", "setFree", "restored", "mergedAdded"])
      expect(all[what], `${what}: ${JSON.stringify(all)}`).toBeGreaterThan(SEEDS);
  }, 60_000);
});
