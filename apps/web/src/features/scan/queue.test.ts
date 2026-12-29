import { describe, expect, it, vi } from "vitest";
import { addedWines, BatchEnrichment } from "./enrichment";
import {
  MAX_BOTTLES_PER_ADD,
  type LabelFacts,
  type ScanResult,
  type WineSummary,
} from "@cellr/domain";
import {
  AT_ONCE,
  BATCH_LIMIT,
  bottlesOf,
  bucketOf,
  canApproveInline,
  canReadAgain,
  keepsPhoto,
  mergedBottlesOf,
  needsAttention,
  overview,
  parseSnapshot,
  PhotoLostError,
  photosOf,
  sameWine,
  sameWineAs,
  ScanQueue,
  summarize,
  totals,
  type AddedSummary,
  type QueueDeps,
  type QueueSnapshot,
  type ReadItem,
} from "./queue";

const facts = (over: Partial<LabelFacts> = {}): LabelFacts => ({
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
  ...over,
});
let images = 0;
const result = (over: Partial<ScanResult> = {}): ScanResult => {
  images += 1;
  return {
    image: { id: `img-${images}`, blurColor: null, width: 600, height: 800 },
    outcome: "new",
    facts: facts(),
    matches: [],
    reason: null,
    labelCorners: null,
    ...over,
  };
};
const unread = (reason: ScanResult["reason"]) => result({ outcome: "unread", facts: null, reason });

/** A reading the test answers by hand, in any order. */
function deferred() {
  const pending: Array<{
    file: File;
    resolve: (r: ScanResult) => void;
    reject: (e: unknown) => void;
  }> = [];
  const read = vi.fn((file: File, item?: ReadItem) => {
    void item; // which photo it is for: looked at by the tests that care
    return new Promise<ScanResult>((resolve, reject) => pending.push({ file, resolve, reject }));
  });
  return { read, pending };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

let files = 0;
const photo = (bytes = `photo-${++files}`) => new File([bytes], `${bytes}.jpg`);

function queue(over: Partial<QueueDeps> = {}) {
  const d = deferred();
  const revoke = vi.fn();
  let previews = 0;
  let ids = 0;
  let keys = 0;
  const q = new ScanQueue({
    read: d.read,
    describe: () => "No connection",
    preview: () => `blob:${++previews}`,
    revoke,
    fingerprint: async (f) => f.text(),
    id: () => `item-${++ids}`,
    key: () => `key-${++keys}`,
    ...over,
  });
  return { q, ...d, revoke };
}

describe("the batch queue", () => {
  it("reads at most two at a time; the rest wait, and each photo is read exactly once", async () => {
    const { q, read, pending } = queue();
    await q.add([photo(), photo(), photo()]);
    expect(read).toHaveBeenCalledTimes(AT_ONCE);
    expect(q.items.map((i) => i.status)).toEqual(["reading", "reading", "waiting"]);
    pending[0]!.resolve(result());
    await flush();
    expect(read).toHaveBeenCalledTimes(3);
    pending[1]!.resolve(result());
    pending[2]!.resolve(result());
    await flush();
    expect(q.items.map((i) => i.status)).toEqual(["ready", "ready", "ready"]);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("a read photo shows its stored thumbnail: the local preview is let go", async () => {
    const { q, pending, revoke } = queue();
    await q.add([photo()]);
    expect(q.items[0]!.preview).toBe("blob:1");
    pending[0]!.resolve(result());
    await flush();
    expect(q.items[0]!.preview).toBeNull();
    expect(revoke).toHaveBeenCalledWith("blob:1");
  });

  it("a failed photo is retried only when asked, and only that one", async () => {
    const { q, read, pending } = queue();
    await q.add([photo(), photo()]);
    pending[0]!.reject(new Error("offline"));
    pending[1]!.resolve(result());
    await flush();
    expect(q.items.map((i) => i.status)).toEqual(["failed", "ready"]);
    expect(q.items[0]!.error).toBe("No connection");
    expect(read).toHaveBeenCalledTimes(2); // never retried by itself
    expect(q.retry(q.items[0]!.id)).toBe(true);
    expect(read).toHaveBeenCalledTimes(3);
    expect(read.mock.calls[2]![0]).toBe(pending[0]!.file);
    // A ready photo with a good reading is not read again.
    expect(q.retry(q.items[1]!.id)).toBe(false);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("a photo being read cannot be read a second time at once", async () => {
    const { q, read } = queue();
    await q.add([photo()]);
    expect(q.retry(q.items[0]!.id)).toBe(false);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("an item removed while it is read never comes back when the answer arrives", async () => {
    const { q, pending, revoke } = queue();
    await q.add([photo(), photo()]);
    const [first] = q.items;
    q.remove(first!.id);
    expect(revoke).toHaveBeenCalledWith(first!.preview);
    pending[0]!.resolve(result());
    await flush();
    expect(q.items.map((i) => i.id)).not.toContain(first!.id);
    expect(q.items).toHaveLength(1);
  });

  it("a late answer from an older reading never overwrites the retry's", async () => {
    const { q, pending } = queue();
    await q.add([photo()]);
    const id = q.items[0]!.id;
    pending[0]!.reject(new Error("timeout"));
    await flush();
    q.retry(id);
    const fresh = result({ outcome: "found" });
    pending[1]!.resolve(fresh);
    await flush();
    // The first request's success turns up after all: ignored.
    pending[0]!.resolve(result({ outcome: "new" }));
    await flush();
    expect(q.items[0]!.result).toBe(fresh);
    expect(q.items[0]!.run).toBe(2);
  });

  it("the scan limit or budget stops paid reading: the rest wait, unread and uncharged, until resumed", async () => {
    const { q, read, pending } = queue();
    await q.add([photo(), photo(), photo(), photo()]);
    pending[0]!.resolve(unread("budget"));
    await flush();
    expect(q.paused).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
    expect(q.items.map((i) => i.status)).toEqual(["ready", "reading", "paused", "paused"]);
    // Already on its way: it finishes normally.
    pending[1]!.resolve(result());
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    // A photo added now is not sent either.
    await q.add([photo()]);
    expect(q.items.at(-1)!.status).toBe("paused");
    expect(read).toHaveBeenCalledTimes(2);
    expect(q.resume()).toBe(3);
    expect(read).toHaveBeenCalledTimes(4);
  });

  it("no consent to read labels stops sending: the photos wait, kept, until the person resumes", async () => {
    const { q, read, pending } = queue();
    await q.add([photo(), photo(), photo()]);
    pending[0]!.resolve(unread("consent"));
    pending[1]!.resolve(unread("consent"));
    await flush();
    expect(q.paused).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
    expect(q.items.map((i) => i.status)).toEqual(["ready", "ready", "paused"]);
    // the refused photos are kept for the manual path, and can be read once the person allows it
    expect(canReadAgain(q.items[0]!)).toBe(true);
    await flush();
    expect(read).toHaveBeenCalledTimes(2); // no retry by itself
    expect(q.resume()).toBe(1);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("after a consent stop, reading one photo again first leaves the rest paused, and still resumable", async () => {
    const { q, read, pending } = queue();
    await q.add([photo(), photo(), photo(), photo()]);
    pending[0]!.resolve(unread("consent"));
    pending[1]!.resolve(unread("consent"));
    await flush();
    expect(q.items.map((i) => i.status)).toEqual(["ready", "ready", "paused", "paused"]);
    expect(q.retry(q.items[0]!.id)).toBe(true);
    // the two that were never sent still wait: the screen keeps offering to resume them
    expect(q.items.map((i) => i.status)).toEqual(["reading", "ready", "paused", "paused"]);
    expect(q.paused).toBe(true);
    expect(q.resume()).toBe(2);
    expect(q.paused).toBe(false);
    expect(read).toHaveBeenCalledTimes(4); // two refused, the one read again, and one of the resumed (two at a time)
    expect(q.retry(q.items[1]!.id)).toBe(true);
    expect(q.items.filter((i) => i.status === "paused")).toHaveLength(0);
  });

  it("after a consent stop, resuming first and then reading the refused photos again sends every photo once", async () => {
    const { q, read, pending } = queue();
    await q.add([photo(), photo(), photo(), photo()]);
    pending[0]!.resolve(unread("consent"));
    pending[1]!.resolve(unread("consent"));
    await flush();
    expect(q.resume()).toBe(2);
    expect(q.paused).toBe(false);
    expect(q.retry(q.items[0]!.id)).toBe(true);
    expect(q.retry(q.items[1]!.id)).toBe(true);
    expect(q.items.filter((i) => i.status === "paused")).toHaveLength(0);
    for (const p of pending.slice(2)) p.resolve(unread("ai-down"));
    await flush();
    for (const p of pending.slice(4)) p.resolve(unread("ai-down"));
    await flush();
    // the two refused ones twice (refused, then read again), the two that waited once
    expect(read).toHaveBeenCalledTimes(6);
  });

  it("an hourly limit refusing a photo pauses it with the rest, and says when the person can go on", async () => {
    const limit = { name: "uploads", max: 500, windowSeconds: 3600, retryAfterSeconds: 600 };
    const refused = new Error("limit");
    const { q, read, pending } = queue({
      limitOf: (e) => (e === refused ? limit : null),
      now: () => 1_000_000,
    });
    await q.add([photo(), photo(), photo()]);
    expect(q.resumeAt).toBeNull();
    pending[0]!.reject(refused);
    await flush();
    expect(q.paused).toBe(true);
    // Nothing was read or charged for it: it is not failed, it waits with the others.
    expect(q.items.map((i) => i.status)).toEqual(["paused", "reading", "paused"]);
    expect(q.items[0]!.error).toBeNull();
    expect(q.resumeAt).toBe(1_000_000 + 600_000);
    pending[1]!.resolve(result());
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    // Kept across a reload of the page, like any paused batch.
    const blobs = new Map(q.items.flatMap((i) => (i.file ? [[i.id, i.file] as const] : [])));
    const restored = ScanQueue.restore(q.snapshot(), blobs, { read, describe: () => "" });
    expect(restored?.items.map((i) => i.status)).toEqual(["paused", "ready", "paused"]);
    expect(q.resume()).toBe(2);
    expect(q.resumeAt).toBeNull();
    expect(read).toHaveBeenCalledTimes(4);
  });

  it("full photo storage half way: that photo fails with the reason, what was read stays, the rest waits", async () => {
    const full = new Error("full");
    const { q, read, pending } = queue({
      storageFull: (e) => e === full,
      describe: (e) => (e === full ? "Photos full" : "No connection"),
    });
    await q.add([photo(), photo(), photo(), photo()]);
    pending[0]!.resolve(result());
    await flush();
    pending[1]!.resolve(result());
    await flush();
    expect(read).toHaveBeenCalledTimes(4);
    pending[2]!.reject(full);
    await flush();
    // every photo was already sent: none waits, but the queue is stopped for the full storage
    expect(q.paused).toBe(false);
    expect(q.storageFull).toBe(true);
    expect(q.resumeAt).toBeNull();
    // the fourth was already on its way: its answer still counts, but nothing new is sent
    pending[3]!.resolve(result());
    await flush();
    expect(read).toHaveBeenCalledTimes(4);
    expect(q.items.map((i) => i.status)).toEqual(["ready", "ready", "failed", "ready"]);
    expect(q.items[2]!.error).toBe("Photos full");
    expect(q.items[2]!.file).not.toBeNull(); // kept, to read again once there is room
    expect(q.items[0]!.result).not.toBeNull();
    expect(q.retry(q.items[2]!.id)).toBe(true);
    expect(q.storageFull).toBe(false);
    expect(read).toHaveBeenCalledTimes(5);
  });

  it("full photo storage pauses the photos still waiting, and resume reads them", async () => {
    const full = new Error("full");
    const { q, read, pending } = queue({ storageFull: (e) => e === full });
    await q.add([photo(), photo(), photo()]);
    pending[0]!.reject(full);
    await flush();
    expect(q.items.map((i) => i.status)).toEqual(["failed", "reading", "paused"]);
    expect(q.storageFull).toBe(true);
    expect(q.resume()).toBe(1);
    expect(q.storageFull).toBe(false);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("a photo the scan limit refused waits with the others and is read again on resume", async () => {
    const { q, read, pending } = queue({ now: () => 5 });
    await q.add([photo(), photo(), photo()]);
    pending[0]!.resolve({
      ...unread("limit"),
      limit: { name: "scans", max: 200, windowSeconds: 3600, retryAfterSeconds: null },
    });
    await flush();
    expect(q.paused).toBe(true);
    // The time is unknown: the banner says "within the hour".
    expect(q.resumeAt).toBeNull();
    expect(q.items.map((i) => i.status)).toEqual(["paused", "reading", "paused"]);
    expect(q.items[0]!.result).toBeNull();
    pending[1]!.resolve(result());
    await flush();
    expect(q.resume()).toBe(2);
    expect(read).toHaveBeenCalledTimes(4);
    expect(read.mock.calls[2]![1]).toMatchObject({ id: q.items[0]!.id });
  });

  it("a second refusal without a time keeps the time already known; a later one moves it on", async () => {
    const at = { name: "uploads", max: 500, windowSeconds: 3600, retryAfterSeconds: 60 };
    const later = { ...at, retryAfterSeconds: 120 };
    const unknown = { ...at, retryAfterSeconds: null };
    const errors = new Map<unknown, typeof at | typeof unknown>();
    const { q, pending } = queue({ limitOf: (e) => errors.get(e) ?? null, now: () => 0 });
    await q.add([photo(), photo()]);
    const [a, b] = [new Error("a"), new Error("b")];
    errors.set(a, at).set(b, unknown);
    pending[0]!.reject(a);
    pending[1]!.reject(b);
    await flush();
    expect(q.resumeAt).toBe(60_000);
    q.resume();
    await flush();
    const c = new Error("c");
    errors.set(c, later);
    pending[2]!.reject(c);
    await flush();
    expect(q.resumeAt).toBe(120_000);
  });

  it("a limit answer with a time sets when the batch can go on", async () => {
    const { q, pending } = queue({ now: () => 5 });
    await q.add([photo(), photo(), photo()]);
    pending[0]!.resolve({
      ...unread("limit"),
      limit: { name: "scans", max: 200, windowSeconds: 3600, retryAfterSeconds: 30 },
    });
    await flush();
    expect(q.resumeAt).toBe(30_005);
  });

  it("any other error still fails just that photo", async () => {
    const { q, pending } = queue({ limitOf: () => null });
    await q.add([photo(), photo()]);
    pending[0]!.reject(new Error("boom"));
    await flush();
    expect(q.paused).toBe(false);
    expect(q.items[0]).toMatchObject({ status: "failed", error: "No connection" });
  });

  it("an unread answer for lack of AI can be read again explicitly; a 'not a label' one cannot", async () => {
    const { q, pending } = queue();
    await q.add([photo(), photo()]);
    pending[0]!.resolve(unread("ai-down"));
    pending[1]!.resolve(unread("not-a-label"));
    await flush();
    expect(canReadAgain(q.items[0]!)).toBe(true);
    expect(canReadAgain(q.items[1]!)).toBe(false);
  });

  it("the same photo added twice is held with a warning and not read, unless the person says so", async () => {
    const { q, read } = queue();
    const same = photo("same-bytes");
    await q.add([same, new File(["same-bytes"], "copy.jpg")]);
    expect(q.items[1]).toMatchObject({ status: "held", duplicateOf: 1 });
    expect(read).toHaveBeenCalledTimes(1);
    expect(bucketOf(q.items[1]!)).toBe("attention");
    expect(q.readAnyway(q.items[1]!.id)).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("holds at most a batch's worth of photos; the rest are refused and said so", async () => {
    const { q } = queue();
    const many = Array.from({ length: BATCH_LIMIT + 3 }, () => photo());
    expect(await q.add(many)).toEqual({ added: BATCH_LIMIT, refused: 3 });
    expect(q.items).toHaveLength(BATCH_LIMIT);
  });

  it("an item is finished once: saving again, or retrying another, never saves it twice", async () => {
    const { q, pending } = queue();
    await q.add([photo(), photo()]);
    pending[0]!.resolve(result());
    pending[1]!.reject(new Error("x"));
    await flush();
    const [a, b] = q.items;
    expect(q.finish(a!.id, "Added 1 bottle")).toBe(true);
    expect(q.finish(a!.id, "Added 1 bottle")).toBe(false);
    q.retry(b!.id);
    expect(q.items[0]).toMatchObject({ status: "done", outcome: "Added 1 bottle", file: null });
    expect(q.retry(a!.id)).toBe(false);
    // A failed photo is never finished (it has no wine to add).
    expect(q.finish(b!.id, "x")).toBe(false);
  });

  it("a skipped photo adds nothing and is not read; skipping lets go of the photo", async () => {
    const { q, pending, read } = queue();
    await q.add([photo(), photo(), photo()]);
    expect(q.skip(q.items[2]!.id)).toBe(true);
    pending[0]!.resolve(result());
    pending[1]!.resolve(result());
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(q.items[2]).toMatchObject({ status: "skipped", file: null, preview: null });
    // Not while it is being read.
    await q.add([photo()]);
    expect(q.skip(q.items[3]!.id)).toBe(false);
  });

  it("after one is handled, the next ready one follows; then the batch is summed up", async () => {
    const { q, pending } = queue();
    await q.add([photo(), photo(), photo()]);
    pending[0]!.resolve(result());
    pending[1]!.resolve(unread("not-a-label"));
    await flush();
    pending[2]!.reject(new Error("x"));
    await flush();
    const [a, b, c] = q.items;
    expect(q.nextReady(a!.id)?.id).toBe(b!.id);
    q.finish(a!.id, "Added");
    q.skip(b!.id);
    expect(q.nextReady(b!.id)).toBeUndefined();
    expect(summarize(q.items)).toMatchObject({
      total: 3,
      added: 1,
      skipped: 2,
      failed: 1,
      finished: true,
      progress: 1,
    });
    expect(c!.status).toBe("failed");
  });

  it("progress counts only photos with an answer: budget-paused photos are not progress", async () => {
    const { q, pending } = queue();
    await q.add([photo(), photo(), photo(), photo()]);
    pending[0]!.resolve(unread("budget"));
    pending[1]!.resolve(result());
    await flush();
    expect(q.items.map((i) => i.status)).toEqual(["ready", "ready", "paused", "paused"]);
    expect(summarize(q.items)).toMatchObject({ total: 4, progress: 0.5, finished: false });
    // Skipped still counts as handled, as before.
    q.skip(q.items[2]!.id);
    expect(summarize(q.items).progress).toBe(0.75);
  });

  it("a duplicate photo held aside is not progress until it is read or left out", async () => {
    const { q, pending } = queue();
    await q.add([photo("same"), new File(["same"], "copy.jpg")]);
    pending[0]!.resolve(result());
    await flush();
    expect(q.items[1]!.status).toBe("held");
    expect(summarize(q.items).progress).toBe(0.5);
    q.skip(q.items[1]!.id);
    expect(summarize(q.items).progress).toBe(1);
  });

  it("different photos of the same wine are noticed, never merged: the person decides", async () => {
    const { q, pending } = queue();
    await q.add([photo(), photo(), photo()]);
    pending[0]!.resolve(result());
    pending[1]!.resolve(result({ facts: facts({ producer: "CHATEAU MARGAUX" }) }));
    await flush();
    pending[2]!.resolve(result({ facts: facts({ year: 2016 }) }));
    await flush();
    expect(sameWineAs(q.items, q.items[1]!)).toBe(1);
    expect(sameWineAs(q.items, q.items[0]!)).toBeNull();
    // Another vintage is another wine to add.
    expect(sameWineAs(q.items, q.items[2]!)).toBeNull();
    expect(q.items.every((i) => i.status === "ready")).toBe(true);
  });

  it("a new batch only once nothing is being read; leaving lets go of every preview", async () => {
    const { q, pending, revoke } = queue();
    await q.add([photo()]);
    expect(q.clear()).toBe(false);
    pending[0]!.reject(new Error("x"));
    await flush();
    expect(q.clear()).toBe(true);
    expect(q.items).toEqual([]);
    await q.add([photo()]);
    q.dispose();
    expect(revoke).toHaveBeenCalledWith("blob:2");
  });
});

const margaux: WineSummary = {
  id: "wine-margaux",
  producer: "Château Margaux",
  name: "Pavillon Rouge",
  type: "red",
  countryCode: "FR",
  region: "Margaux",
};
const found = (over: Partial<ScanResult> = {}, wine: WineSummary = margaux) =>
  result({ outcome: "found", matches: [{ wine, score: 0.95 }], ...over });
const added = (over: Partial<AddedSummary> = {}): AddedSummary => ({
  wineId: "wine-margaux",
  vintageId: "vintage-1",
  wine: "Château Margaux Pavillon Rouge",
  year: 2015,
  bottles: 1,
  placeLabel: "Cellar",
  unplaced: 0,
  photos: 1,
  ...over,
});

/** A queue with one photo per given answer, all read. */
async function read(answers: ScanResult[], over: Partial<QueueDeps> = {}) {
  const made = queue(over);
  await made.q.add(answers.map(() => photo()));
  for (let i = 0; i < answers.length; i += 1) {
    made.pending[i]!.resolve(answers[i]!);
    await flush();
  }
  return made;
}

describe("approving from the overview", () => {
  it("an item is approved only by the person, and only when the reading needs no decision", async () => {
    const { q } = await read([found()]);
    const [a] = q.items;
    expect(a).toMatchObject({ status: "ready", reviewed: false, quantity: 1 });
    expect(canApproveInline(a!)).toBe(true);
    expect(q.reviewedItems()).toEqual([]);
    expect(q.approve(a!.id)).toBe(true);
    expect(q.items[0]!.reviewed).toBe(true);
    expect(bucketOf(q.items[0]!)).toBe("reviewed");
    expect(q.reviewedItems().map((i) => i.id)).toEqual([a!.id]);
    expect(q.unapprove(a!.id)).toBe(true);
    expect(q.unapprove(a!.id)).toBe(false);
    expect(bucketOf(q.items[0]!)).toBe("ready");
  });

  it("refuses what is uncertain, ambiguous, new, unread, yearless or contradicted by the label", async () => {
    const other: WineSummary = { ...margaux, id: "wine-other", name: "Pavillon Blanc" };
    const { q } = await read([
      found({ facts: facts({ confidence: { producer: "high", name: "low", year: "high" } }) }),
      result({
        outcome: "choose",
        matches: [
          { wine: margaux, score: 0.7 },
          { wine: other, score: 0.6 },
        ],
      }),
      result({ outcome: "new" }),
      unread("not-a-label"),
      found({ facts: facts({ year: null }) }),
      // the label names another cuvée than the wine it matched
      found({ facts: facts({ name: "Pavillon Blanc" }) }),
      // another kind of wine
      found({ facts: facts({ type: "white" }) }),
      // two wines "found": never one chosen for the person
      found({
        matches: [
          { wine: margaux, score: 0.9 },
          { wine: other, score: 0.9 },
        ],
      }),
      found({ facts: null }),
    ]);
    for (const item of q.items) {
      expect(canApproveInline(item), `photo ${item.n}`).toBe(false);
      expect(q.approve(item.id), `photo ${item.n}`).toBe(false);
    }
    expect(q.items.every((i) => !i.reviewed)).toBe(true);
    // A contradicting label is something to look at, like a hard-to-read one.
    expect(needsAttention(q.items[5]!)).toBe(true);
    expect(needsAttention(q.items[6]!)).toBe(true);
    // A missing year is not wrong, only undecided: it is reviewed on its own screen.
    expect(needsAttention(q.items[4]!)).toBe(false);
  });

  it("a new wine of which the producer or the name was not read is something to look at, not simply new", async () => {
    const nameless = { name: null, appellation: null };
    const { q } = await read([
      result(),
      result({ facts: facts({ ...nameless, region: null }) }),
      result({ facts: facts(nameless) }),
      result({ facts: facts({ producer: null }) }),
      // called by its appellation
      result({ facts: facts({ name: null, appellation: "Margaux" }) }),
    ]);
    expect(q.items.map(needsAttention)).toEqual([false, true, true, true, false]);
    expect(q.items.some(canApproveInline)).toBe(false);
  });

  it("a non-vintage wine, a remembered photo and a wine named by its printed text qualify", async () => {
    const catalog: WineSummary = { ...margaux, id: "wine-catalog", catalog: true };
    const { q } = await read([
      found({ facts: facts({ year: null, nonVintage: true }) }),
      // remembered: the facts are the earlier confirmation, so they cannot contradict anything
      found({ remembered: true, facts: facts({ name: "Something typed back then" }) }),
      found(
        { fromText: true, facts: facts({ name: "PAVILLON ROUGE DU CHATEAU MARGAUX" }) },
        catalog,
      ),
    ]);
    expect(q.items.map(canApproveInline)).toEqual([true, true, true]);
    expect(q.items.map((i) => q.approve(i.id))).toEqual([true, true, true]);
  });

  it("is not for photos that are not read, added or left out", async () => {
    const { q, pending } = queue();
    await q.add([photo(), photo(), photo()]);
    pending[0]!.resolve(found());
    pending[1]!.reject(new Error("x"));
    await flush();
    const [a, b, c] = q.items;
    expect(q.approve(b!.id)).toBe(false); // failed
    expect(q.approve(c!.id)).toBe(false); // reading
    expect(q.approve("nobody")).toBe(false);
    q.approve(a!.id);
    q.finish(a!.id, "Added");
    expect(q.approve(a!.id)).toBe(false);
    expect(q.reviewedItems()).toEqual([]);
  });

  it("a new reading is looked at again: reading again clears the approval", async () => {
    const { q, pending } = queue();
    await q.add([photo()]);
    const id = q.items[0]!.id;
    pending[0]!.resolve(unread("ai-down"));
    await flush();
    expect(q.approve(id)).toBe(false);
    q.failAdd(id, "x");
    expect(q.retry(id)).toBe(true);
    expect(q.items[0]).toMatchObject({ reviewed: false, addError: null });
    pending[1]!.resolve(found());
    await flush();
    // The new answer qualifies, but nobody approved it yet.
    expect(q.items[0]).toMatchObject({ status: "ready", reviewed: false });
    expect(canApproveInline(q.items[0]!)).toBe(true);
  });

  it("the next to review skips approved ones, in batch order, and goes round", async () => {
    const { q } = await read([found(), unread("not-a-label"), found(), found()]);
    const [a, b, c, d] = q.items;
    q.approve(c!.id);
    expect(q.nextToReview()?.id).toBe(a!.id);
    expect(q.nextToReview(a!.id)?.id).toBe(b!.id);
    expect(q.nextToReview(b!.id)?.id).toBe(d!.id);
    expect(q.nextToReview(d!.id)?.id).toBe(a!.id);
    // The plain "next ready" still includes approved ones.
    expect(q.nextReady(b!.id)?.id).toBe(c!.id);
    q.finish(a!.id, "Added");
    q.skip(b!.id);
    q.finish(d!.id, "Added");
    expect(q.nextToReview(d!.id)).toBeUndefined();
    expect(q.reviewedItems().map((i) => i.id)).toEqual([c!.id]);
  });
});

describe("quantities and merging", () => {
  it("a photo stands for 1 bottle unless the person says more, within one add", async () => {
    const { q } = await read([found()]);
    const id = q.items[0]!.id;
    expect(q.setQuantity(id, 6)).toBe(true);
    expect(q.items[0]!.quantity).toBe(6);
    for (const bad of [0, -1, 1.5, Number.NaN, MAX_BOTTLES_PER_ADD + 1])
      expect(q.setQuantity(id, bad)).toBe(false);
    expect(q.setQuantity(id, MAX_BOTTLES_PER_ADD)).toBe(true);
    expect(q.setQuantity("nobody", 2)).toBe(false);
    q.finish(id, "Added");
    expect(q.setQuantity(id, 2)).toBe(false);
    expect(q.items[0]!.quantity).toBe(MAX_BOTTLES_PER_ADD);
  });

  it("merging changes no quantity: the row counts its own bottles and the merged photo's", async () => {
    const { q, revoke } = await read([found(), found(), found()]);
    const [a, b, c] = q.items;
    q.setQuantity(a!.id, 2);
    q.setQuantity(b!.id, 3);
    q.approve(a!.id);
    expect(q.merge(b!.id, a!.id)).toBe(true);
    expect(q.items[0]).toMatchObject({ status: "ready", quantity: 2, reviewed: true });
    expect(q.items[1]).toMatchObject({ status: "merged", mergedInto: 1, quantity: 3, file: null });
    expect(bottlesOf(q.items, q.items[0]!)).toBe(5);
    expect(mergedBottlesOf(q.items, q.items[0]!)).toBe(3);
    expect(bottlesOf(q.items, q.items[1]!)).toBe(3);
    expect(bucketOf(q.items[1]!)).toBe("skipped");
    expect(photosOf(q.items, q.items[0]!)).toBe(2);
    // A merged photo is passed over when looking for "the same wine earlier".
    expect(sameWine(q.items, c!)).toMatchObject({ n: 1 });
    q.setQuantity(c!.id, 4);
    q.merge(c!.id, a!.id);
    expect(bottlesOf(q.items, q.items[0]!)).toBe(9);
    expect(revoke).toHaveBeenCalledTimes(3);
  });

  it("taking a merge apart gives back exactly its bottles, whatever was changed in between", async () => {
    // The defect this model replaces: the merge added the photo's bottles to the other one's quantity, and taking
    // it apart subtracted them again "but never below one". Lowering the total in between made a bottle appear.
    const { q } = await read([found(), found(), found()]);
    const [a, b, c] = q.items;
    q.setQuantity(b!.id, 4);
    q.merge(b!.id, a!.id);
    q.merge(c!.id, a!.id);
    const all = () => q.items.filter((i) => i.status === "ready");
    const sum = () => all().reduce((n, i) => n + bottlesOf(q.items, i), 0);
    expect(bottlesOf(q.items, q.items[0]!)).toBe(6);
    expect(photosOf(q.items, q.items[0]!)).toBe(3);
    // Raised by hand to 9 in all: 4 own, and the 5 of the two merged photos.
    expect(q.setBottles(a!.id, 9)).toBe(true);
    expect(q.items[0]!.quantity).toBe(4);
    expect(sum()).toBe(9);
    expect(q.unmerge(b!.id)).toBe(true);
    expect(q.items[1]).toMatchObject({ status: "ready", mergedInto: null, quantity: 4 });
    expect(bottlesOf(q.items, q.items[0]!)).toBe(5);
    expect(sum()).toBe(9);
    expect(q.unmerge(b!.id)).toBe(false);
    // Lowered by hand as far as it goes: one of its own, and photo 3's one.
    expect(q.setBottles(a!.id, 2)).toBe(true);
    expect(q.setBottles(a!.id, 1)).toBe(false); // that bottle is photo 3's: take it apart instead
    expect(sum()).toBe(6);
    expect(q.unmerge(c!.id)).toBe(true);
    expect(q.items.map((i) => [i.status, i.quantity])).toEqual([
      ["ready", 1],
      ["ready", 4],
      ["ready", 1],
    ]);
    expect(sum()).toBe(6);
  });

  it("the row's stepper sets the total; only the photo's own bottles change, within one add", async () => {
    const { q } = await read([found(), found(), found()]);
    const [a, b, c] = q.items;
    q.setQuantity(b!.id, 10);
    q.merge(b!.id, a!.id);
    expect(q.setBottles(a!.id, 10)).toBe(false); // would leave photo 1 without a bottle of its own
    expect(q.setBottles(a!.id, 11)).toBe(true);
    expect(q.setBottles(a!.id, MAX_BOTTLES_PER_ADD + 1)).toBe(false);
    expect(q.setBottles(a!.id, MAX_BOTTLES_PER_ADD)).toBe(true);
    expect(q.items[0]!.quantity).toBe(MAX_BOTTLES_PER_ADD - 10);
    expect(q.items[1]!.quantity).toBe(10);
    // The photo's own quantity is bounded by what the row holds too, not by the maximum alone.
    expect(q.setQuantity(a!.id, MAX_BOTTLES_PER_ADD - 9)).toBe(false);
    expect(q.setQuantity(a!.id, 1)).toBe(true);
    expect(bottlesOf(q.items, q.items[0]!)).toBe(11);
    for (const bad of [0, -1, 1.5, Number.NaN]) expect(q.setBottles(a!.id, bad)).toBe(false);
    expect(q.setBottles("nobody", 2)).toBe(false);
    // Without merged photos the two are the same thing.
    expect(q.setBottles(c!.id, 7)).toBe(true);
    expect(q.items[2]!.quantity).toBe(7);
    q.skip(c!.id);
    expect(q.setBottles(c!.id, 2)).toBe(false);
    q.finish(a!.id, "Added");
    expect(q.setBottles(a!.id, 12)).toBe(false);
    expect(bottlesOf(q.items, q.items[0]!)).toBe(11);
  });

  it("refuses to merge different wines, itself, added or unread photos, or more than one add holds", async () => {
    const other: WineSummary = { ...margaux, id: "wine-other", name: "Other" };
    const { q, pending } = queue();
    await q.add([photo(), photo(), photo(), photo(), photo()]);
    pending[0]!.resolve(found());
    pending[1]!.resolve(found());
    await flush();
    pending[2]!.resolve(found({}, other));
    pending[3]!.resolve(found());
    await flush();
    const [a, b, c, d, e] = q.items;
    expect(q.merge(a!.id, a!.id)).toBe(false);
    expect(q.merge(c!.id, a!.id)).toBe(false); // another wine
    expect(q.merge(e!.id, a!.id)).toBe(false); // still being read
    expect(q.merge(a!.id, e!.id)).toBe(false);
    expect(q.merge(a!.id, "nobody")).toBe(false);
    q.setQuantity(a!.id, MAX_BOTTLES_PER_ADD - 1);
    q.setQuantity(b!.id, 2);
    expect(q.merge(b!.id, a!.id)).toBe(false); // would be more than one add holds
    expect(q.items[0]).toMatchObject({ status: "ready", quantity: MAX_BOTTLES_PER_ADD - 1 });
    expect(q.items[1]).toMatchObject({ status: "ready", quantity: 2, mergedInto: null });
    q.setQuantity(b!.id, 1);
    expect(q.merge(b!.id, a!.id)).toBe(true); // exactly the most
    expect(bottlesOf(q.items, q.items[0]!)).toBe(MAX_BOTTLES_PER_ADD);
    expect(q.merge(d!.id, a!.id)).toBe(false); // the row is full
    expect(q.setBottles(a!.id, MAX_BOTTLES_PER_ADD - 1)).toBe(true);
    // A merged photo is frozen: not left out, removed, resized or approved on its own.
    expect(q.skip(b!.id)).toBe(false);
    q.remove(b!.id);
    expect(q.setQuantity(b!.id, 1)).toBe(false);
    expect(q.setQuantity(b!.id, 2)).toBe(false);
    expect(q.setBottles(b!.id, 2)).toBe(false);
    expect(q.approve(b!.id)).toBe(false);
    expect(q.finish(b!.id, "Added", added())).toBe(false);
    expect(q.items[1]).toMatchObject({ status: "merged", quantity: 1, added: null });
    expect(q.items).toHaveLength(5);
    q.finish(a!.id, "Added");
    expect(q.merge(d!.id, a!.id)).toBe(false); // already added
    expect(q.unmerge(b!.id)).toBe(false); // its bottles are added with it
    expect(q.items[1]!.status).toBe("merged");
  });

  it("the merged photos of a row that is left out come back as rows of their own, with their bottles", async () => {
    const { q } = await read([found(), found(), found()]);
    const [a, b, c] = q.items;
    q.setQuantity(b!.id, 3);
    q.setQuantity(c!.id, 2);
    q.approve(b!.id);
    q.merge(b!.id, a!.id);
    q.merge(c!.id, a!.id);
    expect(q.skip(a!.id)).toBe(true);
    // Before, they stayed "merged" into a photo that adds nothing: five bottles gone without a word.
    expect(q.items.map((i) => [i.status, i.mergedInto, i.quantity, i.reviewed])).toEqual([
      ["skipped", null, 1, false],
      ["ready", null, 3, false],
      ["ready", null, 2, false],
    ]);
    expect(q.unmerge(b!.id)).toBe(false);
  });

  it("the same when the row is removed, or read again", async () => {
    const { q } = await read([found(), found()]);
    const [a, b] = q.items;
    q.setQuantity(b!.id, 5);
    q.merge(b!.id, a!.id);
    q.remove(a!.id);
    expect(q.items.map((i) => [i.n, i.status, i.mergedInto, i.quantity])).toEqual([
      [2, "ready", null, 5],
    ]);
    // A reading that can be asked again and was merged into (the label was read, the AI then failed): the new
    // answer may be another wine, so what was merged into the old one stands alone again.
    const again = () => ({ ...unread("ai-down"), facts: facts() });
    const { q: q2, pending } = await read([again(), again()]);
    const [x, y] = q2.items;
    q2.setQuantity(y!.id, 2);
    expect(q2.merge(y!.id, x!.id)).toBe(true);
    expect(bottlesOf(q2.items, q2.items[0]!)).toBe(3);
    expect(q2.retry(x!.id)).toBe(true);
    expect(q2.items.map((i) => [i.status, i.mergedInto, i.quantity])).toEqual([
      ["reading", null, 1],
      ["ready", null, 2],
    ]);
    pending[2]!.reject(new Error("x"));
    await flush();
    expect(q2.items.map((i) => i.status)).toEqual(["failed", "ready"]);
  });

  it("a chain of merges: every link can be taken apart, and takes its own merged photos with it", async () => {
    const { q } = await read([found(), found(), found()]);
    const [a, b, c] = q.items;
    q.setQuantity(a!.id, 2);
    q.setQuantity(b!.id, 3);
    q.setQuantity(c!.id, 4);
    q.merge(c!.id, b!.id);
    expect(bottlesOf(q.items, q.items[1]!)).toBe(7);
    q.merge(b!.id, a!.id);
    expect(q.items.map((i) => i.quantity)).toEqual([2, 3, 4]);
    expect(bottlesOf(q.items, q.items[0]!)).toBe(9);
    expect(photosOf(q.items, q.items[0]!)).toBe(3);
    // The middle one: it comes back with the photo merged into it.
    expect(q.unmerge(b!.id)).toBe(true);
    expect(q.items.map((i) => i.status)).toEqual(["ready", "ready", "merged"]);
    expect(bottlesOf(q.items, q.items[0]!)).toBe(2);
    expect(bottlesOf(q.items, q.items[1]!)).toBe(7);
    q.merge(b!.id, a!.id);
    // The innermost one, while the one it is merged into is itself merged.
    expect(q.unmerge(c!.id)).toBe(true);
    expect(q.items.map((i) => i.status)).toEqual(["ready", "merged", "ready"]);
    expect(bottlesOf(q.items, q.items[0]!)).toBe(5);
    expect(bottlesOf(q.items, q.items[2]!)).toBe(4);
    expect(q.items.map((i) => i.quantity)).toEqual([2, 3, 4]);
  });

  it("a chain whose row is left out: its direct photos come back, each with what was merged into it", async () => {
    const { q } = await read([found(), found(), found()]);
    const [a, b, c] = q.items;
    q.setQuantity(c!.id, 4);
    q.merge(c!.id, b!.id);
    q.merge(b!.id, a!.id);
    q.skip(a!.id);
    expect(q.items.map((i) => [i.status, i.mergedInto])).toEqual([
      ["skipped", null],
      ["ready", null],
      ["merged", 2],
    ]);
    expect(bottlesOf(q.items, q.items[1]!)).toBe(5);
  });

  it("a chain whose row is added: nothing of it can be taken apart or added again", async () => {
    const { q } = await read([found(), found(), found()]);
    const [a, b, c] = q.items;
    q.merge(c!.id, b!.id);
    q.merge(b!.id, a!.id);
    expect(q.finish(a!.id, "Added 3 bottles", added({ bottles: 3, photos: 3 }))).toBe(true);
    expect(q.unmerge(b!.id)).toBe(false);
    expect(q.unmerge(c!.id)).toBe(false); // also through photo 2: its bottles went in with photo 1
    expect(q.finish(b!.id, "Added", added())).toBe(false);
    expect(q.finish(c!.id, "Added", added())).toBe(false);
    expect(q.items.map((i) => [i.status, i.added?.bottles ?? null])).toEqual([
      ["done", 3],
      ["merged", null],
      ["merged", null],
    ]);
    expect(totals(q.items)).toMatchObject({ bottles: 3, photos: 3, wines: 1 });
  });

  it("says whether the earlier photo of the same wine is already added", async () => {
    const { q } = await read([found(), found()]);
    const [a, b] = q.items;
    expect(sameWine(q.items, b!)).toEqual({ n: 1, id: a!.id, added: false });
    q.finish(a!.id, "Added");
    expect(sameWine(q.items, b!)).toEqual({ n: 1, id: a!.id, added: true });
    expect(sameWineAs(q.items, b!)).toBe(1);
    expect(sameWine(q.items, a!)).toBeNull();
  });
});

describe("adding", () => {
  it("an item is finished once, with what it added", async () => {
    const { q } = await read([found()]);
    const id = q.items[0]!.id;
    const first = added({ bottles: 2 });
    expect(q.finish(id, "Added 2 bottles", first)).toBe(true);
    expect(q.finish(id, "Added 9 bottles", added({ bottles: 9 }))).toBe(false);
    expect(q.items[0]).toMatchObject({ status: "done", outcome: "Added 2 bottles", added: first });
    expect(q.failAdd(id, "too late")).toBe(false);
    expect(q.beginAdd(id)).toBe(false);
    expect(q.items[0]!.addError).toBeNull();
  });

  it("a failed add leaves the item as it was, to be sent again with the same key", async () => {
    const { q } = await read([found(), found()]);
    const [a, b] = q.items;
    q.setQuantity(a!.id, 3);
    q.approve(a!.id);
    q.approve(b!.id);
    expect(q.beginAdd(a!.id)).toBe(true);
    expect(q.failAdd(a!.id, "No connection")).toBe(true);
    expect(q.items[0]).toMatchObject({
      status: "ready",
      reviewed: true,
      quantity: 3,
      addError: "No connection",
      addKey: a!.addKey,
      added: null,
    });
    // The rest of the batch goes on.
    expect(q.finish(b!.id, "Added", added())).toBe(true);
    expect(q.reviewedItems().map((i) => i.id)).toEqual([a!.id]);
    expect(overview(q.items)).toMatchObject({
      reviewed: 1,
      added: 1,
      addFailed: 1,
      finished: false,
    });
    // The next attempt forgets the failure, not the key.
    expect(q.beginAdd(a!.id)).toBe(true);
    expect(q.items[0]).toMatchObject({ addError: null, addKey: a!.addKey, reviewed: true });
    expect(q.finish(a!.id, "Added", added({ bottles: 3 }))).toBe(true);
    expect(q.items[0]!.addError).toBeNull();
  });

  it("every item has its own add key, for life", async () => {
    const { q, pending } = queue();
    await q.add([photo(), photo()]);
    const keys = q.items.map((i) => i.addKey);
    expect(new Set(keys).size).toBe(2);
    pending[0]!.reject(new Error("x"));
    pending[1]!.resolve(found());
    await flush();
    q.retry(q.items[0]!.id);
    pending[2]!.resolve(found());
    await flush();
    q.merge(q.items[1]!.id, q.items[0]!.id);
    q.unmerge(q.items[1]!.id);
    expect(q.items.map((i) => i.addKey)).toEqual(keys);
    // Without a test seam the key is a UUID.
    const real = new ScanQueue({
      read: async () => found(),
      describe: () => "",
      preview: () => "blob:x",
      revoke: () => {},
    });
    await real.add([photo()]);
    expect(real.items[0]!.addKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
  });
});

describe("the overview's numbers", () => {
  it("counts every photo once, and sums up what was added", async () => {
    const { q, pending } = queue();
    await q.add(Array.from({ length: 10 }, () => photo()));
    const answers: Array<ScanResult | Error> = [
      found(), // 1 ready
      found(), // 2 reviewed
      result({ outcome: "new" }), // 3 ready -> added
      unread("not-a-label"), // 4 attention
      new Error("x"), // 5 failed
      found(), // 6 merged into 1
      found(), // 7 skipped
      found({}, { ...margaux, id: "wine-2", name: "Other" }), // 8 added
      unread("budget"), // 9 attention, stops the batch: 10 is paused
    ];
    for (let i = 0; i < answers.length; i += 1) {
      const answer = answers[i]!;
      if (answer instanceof Error) pending[i]!.reject(answer);
      else pending[i]!.resolve(answer);
      await flush();
    }
    const at = (n: number) => q.items[n - 1]!;
    q.approve(at(2).id);
    q.merge(at(6).id, at(1).id);
    q.skip(at(7).id);
    q.finish(at(3).id, "Added", added({ wineId: "wine-3", bottles: 3, unplaced: 1, photos: 1 }));
    q.finish(
      at(8).id,
      "Added",
      added({ wineId: "wine-2", bottles: 2, placeLabel: null, unplaced: 0, photos: 2 }),
    );
    expect(q.items.map((i) => i.status)).toEqual([
      "ready",
      "ready",
      "done",
      "ready",
      "failed",
      "merged",
      "skipped",
      "done",
      "ready",
      "reading",
    ]);
    const o = overview(q.items);
    expect(o).toEqual({
      total: 10,
      processing: 1,
      ready: 1,
      attention: 2,
      reviewed: 1,
      added: 2,
      skipped: 2,
      failed: 1,
      paused: 0,
      addFailed: 0,
      finished: false,
    });
    expect(
      o.processing + o.ready + o.attention + o.reviewed + o.added + o.skipped + o.failed + o.paused,
    ).toBe(o.total);
    // The first tray's summary still groups failed and merged with the photos left out.
    expect(summarize(q.items)).toMatchObject({
      total: 10,
      processing: 1,
      ready: 1,
      attention: 2,
      reviewed: 1,
      added: 2,
      skipped: 3,
      failed: 1,
      finished: false,
    });
    expect(totals(q.items)).toEqual({
      wines: 2,
      bottles: 5,
      destinations: [{ placeLabel: "Cellar", bottles: 2 }],
      // one of the three, and both bottles that have no place to name
      unplaced: 3,
      photos: 3,
      withoutBottles: 0,
    });
  });

  it("paused photos are their own number; a batch of only settled photos is finished", async () => {
    const { q, pending } = queue();
    await q.add([photo(), photo(), photo(), photo()]);
    pending[0]!.resolve(unread("budget"));
    pending[1]!.resolve(found());
    await flush();
    expect(overview(q.items)).toMatchObject({ attention: 1, ready: 1, paused: 2, finished: false });
    expect(summarize(q.items)).toMatchObject({ attention: 3, ready: 1 });
    q.skip(q.items[2]!.id);
    q.skip(q.items[3]!.id);
    q.skip(q.items[0]!.id);
    expect(overview(q.items).finished).toBe(false);
    q.finish(q.items[1]!.id, "On the wish list");
    expect(overview(q.items)).toMatchObject({ added: 1, skipped: 3, finished: true });
    expect(summarize(q.items).finished).toBe(true);
    expect(totals(q.items)).toMatchObject({ wines: 0, bottles: 0, withoutBottles: 1 });
  });

  it("the same place is one destination, and the same wine one wine", async () => {
    const { q } = await read([found(), found(), found()]);
    const [a, b, c] = q.items;
    q.finish(a!.id, "Added", added({ bottles: 2, placeLabel: "Rack A" }));
    q.finish(b!.id, "Added", added({ bottles: 4, placeLabel: "Fridge", unplaced: 1 }));
    q.finish(c!.id, "Added", added({ bottles: 1, placeLabel: "Rack A" }));
    expect(totals(q.items)).toEqual({
      wines: 1,
      bottles: 7,
      destinations: [
        { placeLabel: "Rack A", bottles: 3 },
        { placeLabel: "Fridge", bottles: 3 },
      ],
      unplaced: 1,
      photos: 3,
      withoutBottles: 0,
    });
  });
});

describe("snapshot and restore", () => {
  /** One photo in every status, and the photos by item id. */
  async function everyStatus() {
    const made = queue();
    const { q, pending } = made;
    const files = Array.from({ length: 9 }, () => photo());
    await q.add(files.slice(0, 7));
    pending[0]!.resolve(found()); // 1 ready (reviewed)
    pending[1]!.reject(new Error("x")); // 2 failed
    await flush();
    pending[2]!.resolve(found()); // 3 done
    pending[3]!.resolve(found()); // 4 merged into 1
    await flush();
    pending[4]!.resolve(found()); // 5 skipped
    await flush(); // photo 7 is sent
    pending[5]!.resolve(unread("budget")); // 6 ready, unread: stops the batch
    await flush();
    await q.add([files[7]!, new File([await files[0]!.text()], "copy.jpg")]); // 8 paused, 9 held
    const at = (n: number) => q.items[n - 1]!;
    q.setQuantity(at(1).id, 2);
    q.approve(at(1).id);
    q.merge(at(4).id, at(1).id);
    q.finish(at(3).id, "Added 1 bottle", added());
    q.skip(at(5).id);
    q.failAdd(at(1).id, "No connection");
    const blobs = new Map(q.items.filter((i) => i.file).map((i) => [i.id, i.file!]));
    return { ...made, blobs };
  }

  it("a reload keeps whether the server profiles each added wine, and its profile queue pays for none of those unasked", async () => {
    const { q } = await read([found(), found(), found()]);
    const [a, b, c] = q.items;
    // the adds' answers: the server profiles wine 1 itself (and its attempt failed: nothing to reuse below), not
    // wine 2; wine 3's answer is not known (as for a recovered add)
    q.finish(a!.id, "Added", added({ vintageId: "v-1", serverProfiles: true }));
    q.finish(b!.id, "Added", added({ vintageId: "v-2", serverProfiles: false }));
    q.finish(c!.id, "Added", added({ vintageId: "v-3" }));
    const back = parseSnapshot(JSON.parse(JSON.stringify(q.snapshot())))!;
    expect(back.items.map((i) => i.added?.serverProfiles)).toEqual([true, false, undefined]);
    expect(back.items[2]!.added).not.toHaveProperty("serverProfiles");
    // what is stored there and is not a boolean is "not known" too
    const odd = JSON.parse(JSON.stringify(q.snapshot()));
    odd.items[0].added.serverProfiles = "yes";
    expect(parseSnapshot(odd)!.items[0]!.added).not.toHaveProperty("serverProfiles");

    // the page after the reload: a new profile queue over the batch as read back
    const paid: string[] = [];
    const queue = new BatchEnrichment({
      reuse: async () => ({ kind: "missing" }),
      generate: async (vintageId) => {
        paid.push(vintageId);
        return { kind: "available" };
      },
      sleep: async () => {},
    });
    await queue.sync(addedWines(back.items));
    expect(paid).toEqual(["v-2"]);
    await queue.start();
    expect(paid).toEqual(["v-2", "v-1", "v-3"]);
  });

  it("is plain data: no photo, no local preview, and it survives JSON", async () => {
    const { q } = await everyStatus();
    const snap = q.snapshot();
    expect(q.items.map((i) => i.status)).toEqual([
      "ready",
      "failed",
      "done",
      "merged",
      "skipped",
      "ready",
      "reading",
      "paused",
      "held",
    ]);
    expect(snap).toMatchObject({ v: 2, counter: 9, stopped: true });
    for (const item of snap.items) {
      expect(item).not.toHaveProperty("file");
      expect(item).not.toHaveProperty("preview");
    }
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap);
    expect(parseSnapshot(JSON.parse(JSON.stringify(snap)))).toEqual(snap);
  });

  it("comes back as it was, for every status; only an interrupted reading waits for the person", async () => {
    const { q, blobs, read } = await everyStatus();
    const snap = JSON.parse(JSON.stringify(q.snapshot())) as QueueSnapshot;
    const again = deferred();
    const restored = ScanQueue.restore(snap, blobs, {
      read: again.read,
      describe: () => "No connection",
      preview: (f) => `blob:${f.name}`,
      revoke: () => {},
    })!;
    expect(restored).not.toBeNull();
    const expected = {
      ...snap,
      items: snap.items.map((i) => (i.status === "reading" ? { ...i, status: "paused" } : i)),
    };
    expect(restored.snapshot()).toEqual(expected);
    expect(restored.paused).toBe(true);
    // What the person decided is all there.
    expect(restored.items[0]).toMatchObject({
      reviewed: true,
      quantity: 2,
      addError: "No connection",
    });
    expect(bottlesOf(restored.items, restored.items[0]!)).toBe(3);
    expect(restored.items[3]).toMatchObject({ status: "merged", mergedInto: 1 });
    expect(restored.items[2]!.added).toEqual(added());
    // Photos still to be read have their file and a fresh preview; read ones show the stored photo.
    expect(restored.items.map((i) => i.file !== null)).toEqual([
      false,
      true,
      false,
      false,
      false,
      true, // unread for lack of budget: can be asked again
      true,
      true,
      true,
    ]);
    expect(restored.items[6]!.preview).toMatch(/^blob:/);
    expect(restored.items[0]!.preview).toBeNull();
    expect(restored.items.every((i) => !i.photoLost)).toBe(true);
    // Nothing was sent, by either queue, because of the restore.
    await flush();
    expect(again.read).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(7);
  });

  it("the add key and the run numbers come back unchanged", async () => {
    const { q, blobs } = await everyStatus();
    const restored = ScanQueue.restore(q.snapshot(), blobs, {
      read: vi.fn(),
      describe: () => "",
      preview: () => "blob:p",
      revoke: () => {},
    })!;
    expect(restored.items.map((i) => i.addKey)).toEqual(q.items.map((i) => i.addKey));
    expect(restored.items.map((i) => i.run)).toEqual(q.items.map((i) => i.run));
    expect(restored.items.map((i) => i.n)).toEqual(q.items.map((i) => i.n));
    expect(restored.items.map((i) => i.id)).toEqual(q.items.map((i) => i.id));
  });

  it("never reads by itself after a restore: the person resumes, and then it goes on as before", async () => {
    const { q, pending } = queue();
    const files = [photo(), photo(), photo(), photo()];
    await q.add(files);
    pending[0]!.resolve(found());
    await flush();
    expect(q.items.map((i) => i.status)).toEqual(["ready", "reading", "reading", "waiting"]);
    const blobs = new Map(q.items.map((i, n) => [i.id, files[n]!]));
    const again = deferred();
    let ids = 100;
    const restored = ScanQueue.restore(q.snapshot(), blobs, {
      read: again.read,
      describe: () => "No connection",
      preview: () => "blob:p",
      revoke: () => {},
      fingerprint: async (f) => f.text(),
      id: () => `item-${++ids}`,
    })!;
    expect(restored.items.map((i) => i.status)).toEqual(["ready", "paused", "paused", "paused"]);
    expect(restored.paused).toBe(true);
    await flush();
    // A photo taken now waits with them, and gets the next number.
    await restored.add([photo()]);
    expect(restored.items[4]).toMatchObject({ status: "paused", n: 5 });
    // Reading another one again explicitly is that one's reading only... and it lifts the stop, as always.
    expect(again.read).not.toHaveBeenCalled();
    expect(restored.resume()).toBe(4);
    expect(again.read).toHaveBeenCalledTimes(AT_ONCE);
    expect(again.read.mock.calls[0]![0]).toBe(files[1]);
    // The interrupted reading was run 1; the new one is run 2, so the lost answer could never be mistaken for it.
    expect(restored.items[1]).toMatchObject({ status: "reading", run: 2 });
    again.pending[0]!.resolve(found());
    await flush();
    expect(restored.items[1]!.status).toBe("ready");
    expect(again.read).toHaveBeenCalledTimes(3);
  });

  it("a photo that is no longer on the device cannot be read: failed, and said so", async () => {
    const { q, blobs } = await everyStatus();
    const describe = vi.fn((e: unknown) => (e instanceof PhotoLostError ? "Photo gone" : "Other"));
    const read = vi.fn();
    const restored = ScanQueue.restore(q.snapshot(), new Map(), {
      read,
      describe,
      preview: () => "blob:p",
      revoke: () => {},
    })!;
    expect(restored.items.map((i) => i.status)).toEqual([
      "ready",
      "failed",
      "done",
      "merged",
      "skipped",
      "ready",
      "failed", // was being read
      "failed", // was paused
      "failed", // was held
    ]);
    for (const n of [7, 8, 9])
      expect(restored.items[n - 1]).toMatchObject({ photoLost: true, error: "Photo gone" });
    // The earlier failure keeps its own message, but can no longer be tried again.
    expect(restored.items[1]).toMatchObject({ photoLost: true, error: "No connection" });
    expect(restored.items.some(canReadAgain)).toBe(false);
    expect(restored.items.some(keepsPhoto)).toBe(false);
    expect(restored.retry(restored.items[6]!.id)).toBe(false);
    expect(restored.resume()).toBe(0);
    expect(read).not.toHaveBeenCalled();
    // They can be left out, and then the batch can be finished.
    expect(restored.skip(restored.items[6]!.id)).toBe(true);
    expect(blobs.size).toBeGreaterThan(0);
  });

  it("a restored failure with its photo can be tried again, when asked", async () => {
    const { q, blobs } = await everyStatus();
    const again = deferred();
    const restored = ScanQueue.restore(q.snapshot(), blobs, {
      read: again.read,
      describe: () => "No connection",
      preview: () => "blob:p",
      revoke: () => {},
    })!;
    const failed = restored.items[1]!;
    expect(failed).toMatchObject({ status: "failed", photoLost: false });
    expect(canReadAgain(failed)).toBe(true);
    expect(restored.retry(failed.id)).toBe(true);
    expect(again.read).toHaveBeenCalledTimes(1);
    expect(again.read.mock.calls[0]![0]).toBe(blobs.get(failed.id));
    expect(restored.items[1]!.run).toBe(2);
  });

  it("an approval is only kept for a reading that still qualifies", async () => {
    const { q } = await read([found()]);
    q.approve(q.items[0]!.id);
    const snap = q.snapshot();
    const tampered = {
      ...snap,
      items: snap.items.map((i) => ({
        ...i,
        result: { ...i.result!, outcome: "new", matches: [] },
      })),
    };
    const restored = ScanQueue.restore(tampered, new Map(), { read: vi.fn(), describe: () => "" })!;
    expect(restored.items[0]).toMatchObject({ status: "ready", reviewed: false });
  });

  it("anything that is not a snapshot of this version starts clean, without throwing", async () => {
    const { q } = await everyStatus();
    const snap = q.snapshot();
    const deps = { read: vi.fn(), describe: () => "" };
    const first = snap.items[0]!;
    const bad: unknown[] = [
      null,
      undefined,
      "x",
      42,
      [],
      {},
      { ...snap, v: 3 },
      { ...snap, v: 0 },
      { ...snap, v: "1" },
      { ...snap, v: "2" },
      { ...snap, items: "none" },
      { ...snap, counter: -1 },
      { ...snap, counter: 2 }, // lower than a photo number in it
      { ...snap, stopped: "yes" },
      { ...snap, items: [null] },
      { ...snap, items: [{ ...first, status: "exploded" }] },
      { ...snap, items: [{ ...first, quantity: 0 }] },
      { ...snap, items: [{ ...first, quantity: MAX_BOTTLES_PER_ADD + 1 }] },
      { ...snap, items: [{ ...first, addKey: "" }] },
      { ...snap, items: [{ ...first, result: null }] }, // read, without its answer
      { ...snap, items: [{ ...first, result: { outcome: "found" } }] },
      { ...snap, items: [{ ...first, mergedInto: 2 }] }, // not merged, yet merged into something
      { ...snap, items: [first, first] }, // the same item twice
      { ...snap, items: Array.from({ length: BATCH_LIMIT + 1 }, () => first) },
    ];
    for (const value of bad) {
      expect(parseSnapshot(value)).toBeNull();
      expect(ScanQueue.restore(value, new Map(), deps)).toBeNull();
    }
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("boom");
        },
      },
    );
    expect(ScanQueue.restore(hostile, new Map(), deps)).toBeNull();
  });

  /** A stored batch of read photos of one wine: `[n, status, quantity, mergedInto]` each. */
  type Row = [number, "ready" | "merged" | "done" | "skipped", number, number | null];
  const stored = (v: number, rows: Row[], over: Record<number, object> = {}) => ({
    v,
    counter: Math.max(...rows.map((r) => r[0])),
    stopped: false,
    items: rows.map(([n, status, quantity, mergedInto]) => ({
      id: `item-${n}`,
      n,
      fingerprint: null,
      status,
      result: found(),
      error: null,
      outcome: status === "done" ? "Added" : null,
      duplicateOf: null,
      run: 1,
      quantity,
      reviewed: false,
      mergedInto,
      added: status === "done" ? added({ bottles: quantity }) : null,
      addError: null,
      addKey: `key-${n}`,
      photoLost: false,
      ...over[n],
    })),
  });
  const rowsOf = (snap: QueueSnapshot | null) =>
    snap!.items.map((i) => [i.n, i.status, i.quantity, i.mergedInto]);
  const shown = (snap: QueueSnapshot | null) =>
    snap!.items
      .filter((i) => i.status === "ready")
      .map((i) => [i.n, bottlesOf(snap!.items, i), i.reviewed]);

  it("a batch stored by version 1 keeps its totals: the merged bottles are not counted twice", () => {
    // Version 1 added a merged photo's bottles to the quantity of the photo it was merged into. Photo 1 said 2,
    // photo 2 said 3 and was merged into it (1 stored as 5); photo 4 (1) was merged into 3 (1), which was then
    // merged into 5 (4): 3 stored as 2, 5 as 6. Read as own bottles, that batch would add 8 + 9 instead of 5 + 6.
    const snap = parseSnapshot(
      stored(
        1,
        [
          [1, "ready", 5, null],
          [2, "merged", 3, 1],
          [3, "merged", 2, 5],
          [4, "merged", 1, 3],
          [5, "ready", 6, null],
        ],
        { 1: { reviewed: true } },
      ),
    );
    expect(snap!.v).toBe(2);
    expect(rowsOf(snap)).toEqual([
      [1, "ready", 2, null],
      [2, "merged", 3, 1],
      [3, "merged", 1, 5],
      [4, "merged", 1, 3],
      [5, "ready", 4, null],
    ]);
    expect(shown(snap)).toEqual([
      [1, 5, true],
      [5, 6, false],
    ]);
    // Read a second time (it is version 2 now) nothing moves.
    expect(parseSnapshot(JSON.parse(JSON.stringify(snap)))).toEqual(snap);
    const two: Row[] = [
      [1, "ready", 5, null],
      [2, "merged", 3, 1],
    ];
    const q = ScanQueue.restore(stored(1, two), new Map(), { read: vi.fn(), describe: () => "" })!;
    expect(bottlesOf(q.items, q.items[0]!)).toBe(5);
    expect(q.snapshot().v).toBe(2);
    expect(q.unmerge("item-2")).toBe(true);
    expect(q.items.map((i) => i.quantity)).toEqual([2, 3]);
  });

  it("a version 1 total lowered by hand after merging: the merge is taken apart, nothing is added unseen", () => {
    // Photo 1 (1) had photo 2 (3) merged into it and showed 4; the person then lowered it to 2, and approved it.
    // Whose bottles those 2 are, version 1 did not keep. The row keeps the 2 it showed (and its approval: that
    // is what was approved), and photo 2 comes back as a row to decide about, instead of 1 + 3 = 4 being added
    // behind a row that said 2.
    const snap = parseSnapshot(
      stored(
        1,
        [
          [1, "ready", 2, null],
          [2, "merged", 3, 1],
          [3, "ready", 1, null],
        ],
        { 1: { reviewed: true } },
      ),
    );
    expect(rowsOf(snap)).toEqual([
      [1, "ready", 2, null],
      [2, "ready", 3, null],
      [3, "ready", 1, null],
    ]);
    expect(shown(snap)).toEqual([
      [1, 2, true],
      [2, 3, false],
      [3, 1, false],
    ]);
    // Exactly as many as the merged photo stood for is the same case: the photo itself would have none.
    const none: Row[] = [
      [1, "ready", 3, null],
      [2, "merged", 3, 1],
    ];
    expect(rowsOf(parseSnapshot(stored(1, none)))).toEqual([
      [1, "ready", 3, null],
      [2, "ready", 3, null],
    ]);
  });

  it("a version 1 row that was already added stays as it was added, with its merged photos", () => {
    const rows: Row[] = [
      [1, "done", 5, null],
      [2, "merged", 3, 1],
    ];
    const snap = parseSnapshot(stored(1, rows));
    expect(rowsOf(snap)).toEqual([
      [1, "done", 2, null],
      [2, "merged", 3, 1],
    ]);
    expect(snap!.items[0]!.added).toMatchObject({ bottles: 5 });
  });

  it("a stored merge that nothing counts any more comes back as a row of its own", () => {
    // Version 1 left a photo "merged" into one that was then left out: its bottles were in nobody's count.
    for (const v of [1, 2])
      expect(
        rowsOf(
          parseSnapshot(
            stored(v, [
              [1, "skipped", 1, null],
              [2, "merged", 3, 1], // into a photo that was left out
              [3, "merged", 2, 9], // into a photo that is gone
              [4, "merged", 1, 5], // a circle
              [5, "merged", 1, 4],
              [6, "merged", 2, 6], // into itself
              [7, "merged", 1, 2], // into a photo that only now is a row again: stays merged
            ]),
          ),
        ),
      ).toEqual([
        [1, "skipped", 1, null],
        [2, "ready", v === 1 ? 2 : 3, null],
        [3, "ready", 2, null],
        [4, "ready", 1, null],
        [5, "ready", 1, null],
        [6, "ready", 2, null],
        [7, "merged", 1, 2],
      ]);
  });

  it("a stored row that would stand for more than one add holds has its merges taken apart", () => {
    const snap = parseSnapshot(
      stored(2, [
        [1, "ready", MAX_BOTTLES_PER_ADD, null],
        [2, "merged", 1, 1],
        [3, "ready", 2, null],
        [4, "merged", 3, 3],
      ]),
    );
    expect(rowsOf(snap)).toEqual([
      [1, "ready", MAX_BOTTLES_PER_ADD, null],
      [2, "ready", 1, null],
      [3, "ready", 2, null],
      [4, "merged", 3, 3],
    ]);
  });

  it("a reading says which photo it is for, with the same key on a retry and after a restore", async () => {
    const { q, read, pending } = queue();
    const file = photo();
    await q.add([file, photo()]);
    const [a, b] = q.items;
    expect(read.mock.calls[0]).toEqual([file, { id: a!.id, n: 1, addKey: a!.addKey }]);
    expect(read.mock.calls[1]![1]).toEqual({ id: b!.id, n: 2, addKey: b!.addKey });
    pending[0]!.reject(new Error("x"));
    await flush();
    q.retry(a!.id);
    expect(read.mock.calls[2]![1]).toEqual({ id: a!.id, n: 1, addKey: a!.addKey });
    // Photo 2 was being read when the tab went away: read again after the restore, under the same key.
    const again = deferred();
    const restored = ScanQueue.restore(
      JSON.parse(JSON.stringify(q.snapshot())),
      new Map(q.items.map((i) => [i.id, i.file!])),
      { read: again.read, describe: () => "", preview: () => "blob:p", revoke: () => {} },
    )!;
    expect(restored.resume()).toBe(2);
    expect(again.read.mock.calls.map((c) => c[1])).toEqual([
      { id: a!.id, n: 1, addKey: a!.addKey },
      { id: b!.id, n: 2, addKey: b!.addKey },
    ]);
  });

  it("restores only into a queue that never held a photo", async () => {
    const { q } = await read([found()]);
    const snap = q.snapshot();
    expect(q.hydrate(snap, new Map())).toBe(false);
    const fresh = queue().q;
    expect(fresh.hydrate(snap, new Map())).toBe(true);
    expect(fresh.hydrate(snap, new Map())).toBe(false);
    expect(fresh.items).toHaveLength(1);
  });

  it("photos added while the stored batch is looked up wait for it, and come after it", async () => {
    const { q } = await read([found()]);
    const snap = q.snapshot();
    let ids = 50;
    const made = queue({ id: () => `item-${++ids}` });
    let open!: () => void;
    made.q.holdUntil(new Promise<void>((resolve) => (open = resolve)));
    const adding = made.q.add([photo()]);
    await flush();
    expect(made.q.items).toHaveLength(0);
    expect(made.read).not.toHaveBeenCalled();
    expect(made.q.hydrate(snap, new Map())).toBe(true);
    open();
    expect(await adding).toEqual({ added: 1, refused: 0 });
    expect(made.q.items.map((i) => [i.n, i.status])).toEqual([
      [1, "ready"],
      [2, "reading"],
    ]);
    // Without a hold nothing waits.
    await made.q.add([photo()]);
    expect(made.q.items).toHaveLength(3);
  });

  it("keeps a photo on the device only while it may still be read", async () => {
    const { q, pending } = queue();
    await q.add([photo(), photo(), photo()]);
    expect(q.items.map(keepsPhoto)).toEqual([true, true, true]);
    pending[0]!.resolve(found());
    pending[1]!.resolve(unread("ai-down"));
    await flush();
    pending[2]!.reject(new Error("x"));
    await flush();
    // Read: the server has it. Unread for lack of AI, or failed: it may be asked again.
    expect(q.items.map(keepsPhoto)).toEqual([false, true, true]);
    q.skip(q.items[1]!.id);
    q.remove(q.items[2]!.id);
    expect(q.items.map(keepsPhoto)).toEqual([false, false]);
  });
});
