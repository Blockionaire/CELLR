import { describe, expect, it } from "vitest";
import { nodeCipher } from "../test/fake-copy";
import { bytesOf, fakePhone, photoItem, reading } from "../test/fake-batch";
import type { KeptHead } from "./batch-format";
import {
  CLOCK_BACK_MS,
  createBatchKeep,
  KEEP_AT_MOST_MS,
  KEEP_MS,
  keptBatchKey,
  type BatchKeep,
  type NewPicture,
  type Opened,
} from "./batch-keep";

const KEY = keptBatchKey("staging");
const A = { userId: "user-a", householdId: "house-a" };
const T = 1_800_000_000_000;
const HEAD: KeptHead = {
  startedAt: T,
  touchedAt: T,
  sessionId: "session-1",
  counter: 0,
  limit: 20,
  stop: null,
  photos: 0,
  bottles: 0,
};
const picture = (key: string): NewPicture => ({
  full: bytesOf(`full ${key}`),
  width: 1200,
  height: 1600,
  small: bytesOf(`small ${key}`),
});
type Phone = ReturnType<typeof fakePhone>;

/** The app, started on this phone. */
const launch = (phone: Phone, now = T): BatchKeep =>
  createBatchKeep({
    storage: phone.storage,
    key: KEY,
    files: phone.batchFiles,
    cipher: nodeCipher,
    now: () => now,
  });
async function opened(keep: BatchKeep, owner = A): Promise<Opened> {
  const found = await keep.open(owner);
  if (found.status !== "open") throw new Error(`not open: ${found.status}`);
  return found;
}
/** A phone with a batch of two photos on it. */
async function withBatch() {
  const phone = fakePhone();
  const keep = launch(phone);
  const batch = (await keep.begin(A, HEAD))!;
  await batch.add(photoItem("a", 1, { quantity: 6 }), picture("a"));
  await batch.add(photoItem("b", 2), picture("b"));
  await batch.writeHead({ ...HEAD, counter: 2, photos: 2, bottles: 7 });
  return { phone, keep, batch };
}

describe("a batch kept on the device", () => {
  it("is there at the next start: how many bottles first, then all of it, pictures included", async () => {
    const { phone, batch } = await withBatch();
    await batch.writeItem(
      photoItem("b", 2, { read: "read", result: reading("image-b", "Réserve") }),
    );
    const keep = launch(phone);
    expect(await keep.look(A)).toEqual({
      status: "kept",
      head: { ...HEAD, counter: 2, photos: 2, bottles: 7 },
    });
    const { items, damaged, batch: next } = await opened(keep);
    expect(damaged).toBe(0);
    expect(items.map(({ item }) => [item.key, item.n, item.read, item.quantity])).toEqual([
      ["a", 1, "waiting", 6],
      ["b", 2, "read", 1],
    ]);
    expect(items[1]).toMatchObject({ full: { width: 1200, height: 1600 }, small: true });
    expect(await next.picture("b", "full")).toEqual(bytesOf("full b"));
    expect(await next.picture("b", "small")).toEqual(bytesOf("small b"));
    expect(await next.picture("c", "small")).toBeNull();
  });

  it("is unreadable without the key in the Keychain, wines and photos alike", async () => {
    const { phone, batch } = await withBatch();
    await batch.writeItem(photoItem("a", 1, { result: reading("image-a", "Réserve") }));
    for (const bytes of phone.files.values()) {
      const words = new TextDecoder().decode(bytes);
      for (const plain of ["Alpha", "full", "small", "session-1", "house-a"])
        expect(words).not.toContain(plain);
    }
    expect([...phone.items.keys()]).toEqual([KEY]);
    // a back-up put on another phone: the files, and no key
    const other = fakePhone();
    for (const [name, bytes] of phone.files) other.files.set(name, bytes);
    expect(await launch(other).look(A)).toEqual({ status: "none" });
    expect(other.empty).toBe(true);
  });

  it("deletes a photo's full picture once it is read, and a photo that is left out whole", async () => {
    const { phone, batch } = await withBatch();
    expect(await batch.dropFull(photoItem("a", 1, { read: "read" }))).toBe(true);
    expect(await batch.remove("b")).toBe(true);
    expect([...phone.files.keys()].sort()).toEqual(["a.photo", "a.small", "batch"]);
    // removed is removed: a write that comes after it does not bring it back
    expect(await batch.writeItem(photoItem("b", 2))).toBe(false);
    const { items } = await opened(launch(phone));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ full: null, small: true });
  });

  it("is never written over by a new one", async () => {
    const { phone } = await withBatch();
    const keep = launch(phone);
    const before = new Map(phone.files);
    expect(await keep.begin(A, { ...HEAD, sessionId: "session-2" })).toBeNull();
    expect(phone.files).toEqual(before);
    await keep.clear();
    expect(await keep.begin(A, HEAD)).not.toBeNull();
  });

  it("gets a key of its own, so what is left of an older one stays noise", async () => {
    const { phone, keep } = await withBatch();
    const old = phone.files.get("a.photo")!;
    const key = phone.items.get(KEY);
    await keep.clear();
    await keep.begin(A, HEAD);
    expect(phone.items.get(KEY)).not.toBe(key);
    phone.files.set("a.photo", old);
    expect(await opened(launch(phone))).toMatchObject({ items: [], damaged: 1 });
    expect([...phone.files.keys()]).toEqual(["batch"]);
  });
});

describe("whose it is", () => {
  it.each([
    ["another person", { userId: "user-b", householdId: "house-b" }],
    ["another person of the same household", { userId: "user-b", householdId: "house-a" }],
    ["another household of theirs", { userId: "user-a", householdId: "house-b" }],
    ["no household any more", { userId: "user-a", householdId: null }],
  ])("%s: it is gone, key and files, and they are told nothing of it", async (_, owner) => {
    const { phone } = await withBatch();
    expect(await launch(phone).look(owner)).toEqual({ status: "none" });
    expect(phone.empty).toBe(true);
  });

  it("a wipe leaves nothing, also at a start without anyone, and also of a newer app", async () => {
    const { phone } = await withBatch();
    phone.items.set(KEY, JSON.stringify({ v: 2, userId: "user-a" }));
    await launch(phone).clear();
    expect(phone.empty).toBe(true);
    await launch(phone).clear();
  });

  it("a wipe is the last word: what was still being written for the batch is not", async () => {
    const { phone, keep, batch } = await withBatch();
    const late = [
      batch.add(photoItem("c", 3), picture("c")),
      batch.writeItem(photoItem("a", 1)),
      batch.writeHead(HEAD),
    ];
    const wiped = keep.clear();
    const after = batch.writeItem(photoItem("b", 2));
    await wiped;
    expect(await Promise.all(late)).toEqual([false, false, false]);
    expect(await after).toBe(false);
    expect(await batch.picture("a", "full")).toBeNull();
    expect(phone.empty).toBe(true);
  });

  it("a wipe while a batch is being begun or opened: there is none after it", async () => {
    const phone = fakePhone();
    const keep = launch(phone);
    const [begun] = await Promise.all([keep.begin(A, HEAD), keep.clear()]);
    expect(begun).toBeNull();
    expect(phone.empty).toBe(true);
    const there = await withBatch();
    const next = launch(there.phone);
    const [found] = await Promise.all([next.open(A), next.clear()]);
    expect(found.status).not.toBe("open");
    expect(there.phone.empty).toBe(true);
  });

  it("a wipe that could not delete says so, and the key is gone all the same", async () => {
    const { phone, keep } = await withBatch();
    phone.failing.delete = true;
    await expect(keep.clear()).rejects.toThrow();
    expect(phone.items.size).toBe(0);
    phone.failing.delete = false;
    await keep.clear();
    expect(phone.empty).toBe(true);
  });
});

describe("what is not opened", () => {
  it("one of a newer app: not opened, not deleted, not written over", async () => {
    const { phone } = await withBatch();
    const item = JSON.parse(phone.items.get(KEY)!) as Record<string, unknown>;
    phone.items.set(KEY, JSON.stringify({ ...item, v: 2, more: "of that version" }));
    const before = [new Map(phone.items), new Map(phone.files)];
    const keep = launch(phone, T + 100 * KEEP_MS);
    expect(await keep.look(A)).toEqual({ status: "newer" });
    expect(await keep.open(A)).toEqual({ status: "newer" });
    expect(await keep.begin(A, HEAD)).toBeNull();
    expect([phone.items, phone.files]).toEqual(before);
    // it does say whose it is, in every version
    expect(await keep.look({ ...A, householdId: "house-b" })).toEqual({ status: "none" });
    expect(phone.empty).toBe(true);
  });

  it.each(["batch", "a.photo"])("one with a newer record in it (%s): the same", async (file) => {
    const { phone } = await withBatch();
    const { key } = JSON.parse(phone.items.get(KEY)!) as { key: string };
    const context = bytesOf(`${KEY}:user-a:house-a:${file}`);
    phone.files.set(file, await nodeCipher.seal(bytesOf('{"v":2,"key":"a","n":1}'), key, context));
    phone.files.set("nobody.full", bytesOf("a file no record names"));
    const before = new Map(phone.files);
    expect(await launch(phone).open(A)).toEqual({ status: "newer" });
    expect(phone.files).toEqual(before);
  });

  it.each([
    [
      "not touched for a week",
      KEEP_MS,
      { status: "kept" },
      KEEP_MS + 1,
      { status: "gone", why: "old" },
    ],
    [
      "from before the clock was put back",
      -CLOCK_BACK_MS,
      { status: "kept" },
      -CLOCK_BACK_MS - 1,
      { status: "gone", why: "clock" },
    ],
  ])("one %s: gone, and said why", async (_, still, kept, over, gone) => {
    const { phone } = await withBatch();
    expect(await launch(phone, T + still).look(A)).toMatchObject(kept);
    expect(await launch(phone, T + over).look(A)).toEqual(gone);
    expect(phone.empty).toBe(true);
    expect(await launch(phone, T + over).look(A)).toEqual({ status: "none" });
  });

  it("one that was begun two weeks ago, however lately it was touched", async () => {
    const { phone, batch } = await withBatch();
    const now = T + KEEP_AT_MOST_MS + 1;
    await batch.writeHead({ ...HEAD, touchedAt: now });
    expect(await launch(phone, now - 1).look(A)).toMatchObject({ status: "kept" });
    expect(await launch(phone, now).look(A)).toEqual({ status: "gone", why: "old" });
  });

  it("a damaged photo costs that photo; those counted with it stand on their own, to be looked at", async () => {
    const { phone, batch } = await withBatch();
    await batch.writeItem(photoItem("b", 2, { mergedInto: "a", confirmed: true }));
    phone.files.get("a.photo")![20]! ^= 1;
    const { items, damaged } = await opened(launch(phone));
    expect(damaged).toBe(1);
    expect(items.map(({ item }) => [item.key, item.mergedInto, item.confirmed])).toEqual([
      ["b", null, false],
    ]);
    expect([...phone.files.keys()].sort()).toEqual(["b.full", "b.photo", "b.small", "batch"]);
  });

  it("a damaged batch file: gone, and said", async () => {
    const { phone } = await withBatch();
    phone.files.get("batch")![20]! ^= 1;
    expect(await launch(phone).look(A)).toEqual({ status: "gone", why: "damaged" });
    expect(phone.empty).toBe(true);
  });

  it("when the Keychain or the disk does not answer nothing is known, and nothing is deleted", async () => {
    const { phone } = await withBatch();
    const files = phone.files.size;
    for (const what of ["get", "read"] as const) {
      phone.failing[what] = true;
      await expect(launch(phone).look(A)).rejects.toThrow();
      await expect(launch(phone).open(A)).rejects.toThrow();
      await expect(launch(phone).begin(A, HEAD)).rejects.toThrow();
      phone.failing[what] = false;
    }
    expect([phone.items.size, phone.files.size]).toEqual([1, files]);
    expect((await opened(launch(phone))).items).toHaveLength(2);
  });

  it("a full disk refuses the new, and what was there stays", async () => {
    const { phone, batch } = await withBatch();
    phone.failing.write = true;
    await expect(batch.add(photoItem("c", 3), picture("c"))).rejects.toThrow("disk full");
    await expect(batch.writeItem(photoItem("a", 1, { quantity: 12 }))).rejects.toThrow("disk full");
    phone.failing.write = false;
    const { items } = await opened(launch(phone));
    expect(items.map(({ item }) => item.quantity)).toEqual([6, 1]);
    expect(await batch.writeItem(photoItem("a", 1, { quantity: 12 }))).toBe(true);
  });
});

describe("the app is killed at any moment", () => {
  /** Each step, and what a photo can be at the start after it: as before the step, or as after it. */
  async function work(phone: Phone, done: (step: string) => void) {
    const keep = launch(phone);
    const batch = (await keep.begin(A, HEAD))!;
    done("begun");
    await batch.add(photoItem("a", 1), picture("a"));
    done("a");
    await batch.add(photoItem("b", 2), picture("b"));
    done("b");
    await batch.writeHead({ ...HEAD, counter: 2 });
    done("counted");
    await batch.writeItem(photoItem("a", 1, { read: "reading", sentIn: "session-1" }));
    done("reading");
    await batch.dropFull(
      photoItem("a", 1, {
        read: "read",
        sentIn: "session-1",
        result: reading("image-a", "Réserve"),
      }),
    );
    done("read");
    await batch.remove("b");
    done("b left out");
    await keep.clear();
    done("cleared");
  }

  it("and what was written before is there, whole; nothing is left that no record names", async () => {
    const whole = fakePhone();
    await work(whole, () => {});
    const seen = new Set<string>();
    for (let kill = 0; kill < whole.changes; kill += 1) {
      const phone = fakePhone();
      phone.dieAfter(kill);
      const done = new Set<string>();
      await work(phone, (step) => done.add(step)).catch(() => undefined);
      phone.restart();
      const keep = launch(phone);
      const found = await keep.open(A);
      if (found.status !== "open") {
        // only before it was begun, or while it was being thrown away: then all of it is gone
        expect(found.status).toBe("none");
        expect(!done.has("begun") || done.has("b left out")).toBe(true);
        expect(phone.empty).toBe(true);
        seen.add("none");
        continue;
      }
      const { items, damaged, batch } = found;
      expect(damaged).toBe(0);
      const a = items.find(({ item }) => item.key === "a");
      const b = items.find(({ item }) => item.key === "b");
      if (done.has("a")) expect(a).toBeDefined();
      if (done.has("b") && !done.has("read")) expect(b).toBeDefined();
      if (done.has("b left out")) expect(b).toBeUndefined();
      // sent before the kill: never "waiting", so never simply read a second time
      if (done.has("reading")) expect(a!.item.read).not.toBe("waiting");
      if (done.has("read")) expect(a!.item.result).not.toBeNull();
      for (const { item, full, small } of items) {
        // a photo without its answer still has its picture
        if (item.result === null) expect(full).not.toBeNull();
        expect(small).toBe(true);
        expect(await batch.picture(item.key, "small")).toEqual(bytesOf(`small ${item.key}`));
        seen.add(`${item.key} ${item.read}`);
      }
      const named = items.flatMap(({ item, full }) => [
        `${item.key}.photo`,
        `${item.key}.small`,
        ...(full ? [`${item.key}.full`] : []),
      ]);
      expect([...phone.files.keys()].sort()).toEqual(["batch", ...named].sort());
    }
    // the kills did come at all of these moments
    expect([...seen].sort()).toEqual(["a read", "a reading", "a waiting", "b waiting", "none"]);
  });

  it("while it is thrown away: the next start finishes it, for anyone", async () => {
    const whole = await withBatch();
    const from = whole.phone.changes;
    await whole.keep.clear();
    for (let kill = 0; kill < whole.phone.changes - from; kill += 1) {
      const { phone, keep } = await withBatch();
      phone.dieAfter(kill);
      await keep.clear().catch(() => undefined);
      phone.restart();
      // the key goes first: from the first change on it can never be read again
      if (kill > 0) expect(phone.items.size).toBe(0);
      const next = launch(phone);
      if (kill > 0) expect(await next.look(A)).toEqual({ status: "none" });
      else await next.clear();
      expect(phone.empty).toBe(true);
    }
  });
});
