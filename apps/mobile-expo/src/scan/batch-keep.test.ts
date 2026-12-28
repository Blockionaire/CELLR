import { describe, expect, it } from "vitest";
import { nodeCipher } from "../test/fake-copy";
import { bytesOf, fakePhone, photoItem, reading } from "../test/fake-batch";
import type { KeptHead } from "./batch-format";
import { BATCH_LIMIT } from "./batch-item";
import {
  CLOCK_BACK_MS,
  createBatchKeep,
  KEEP_AT_MOST_MS,
  KEEP_MS,
  keptBatchKey,
  type Asker,
  type BatchKeep,
  type NewPicture,
  type Opened,
} from "./batch-keep";

const KEY = keptBatchKey("staging");
const OWNER = { userId: "user-a", householdId: "house-a" };
/** That person, with this household active. */
const inHouse = (id: string | null, userId = "user-a"): Asker => ({ userId, household: { id } });
const A = inHouse("house-a");
const T = 1_800_000_000_000;
const HEAD: KeptHead = {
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
/** What is left on it: a note for this person of why their batch went, and nothing else. */
const onlyNoted = (phone: Phone, why: string) => {
  expect(phone.files.size).toBe(0);
  expect([...phone.items]).toEqual([[KEY, JSON.stringify({ v: 1, userId: "user-a", gone: why })]]);
};
/** A phone with a batch of two photos on it. */
async function withBatch() {
  const phone = fakePhone();
  const keep = launch(phone);
  const batch = (await keep.begin(OWNER, T, HEAD))!;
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
      startedAt: T,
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
    // it cannot be told whose it was: whoever looks is told that it is gone
    expect(await launch(other).look(A)).toEqual({ status: "gone", why: "restored" });
    onlyNoted(other, "restored");
  });

  it("deletes a photo's full picture once it is read, and a photo that is left out whole", async () => {
    const { phone, batch } = await withBatch();
    expect(await batch.writeItem(photoItem("a", 1, { read: "read", photo: null }))).toBe("done");
    expect(await batch.remove("b")).toBe("done");
    expect([...phone.files.keys()].sort()).toEqual(["a.photo", "a.small", "batch"]);
    // removed is removed: a write that comes after it does not bring it back
    expect(await batch.writeItem(photoItem("b", 2))).toBe("no-record");
    expect(await batch.remove("b")).toBe("no-record");
    const { items } = await opened(launch(phone));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ full: null, small: true });
  });

  it("is never written over by a new one", async () => {
    const { phone } = await withBatch();
    const keep = launch(phone);
    const before = new Map(phone.files);
    expect(await keep.begin(OWNER, T, { ...HEAD, sessionId: "session-2" })).toBeNull();
    expect(phone.files).toEqual(before);
    await keep.clear();
    expect(await keep.begin(OWNER, T, HEAD)).not.toBeNull();
  });

  it("gets a key of its own, so what is left of an older one stays noise", async () => {
    const { phone, keep } = await withBatch();
    const old = phone.files.get("a.photo")!;
    const key = phone.items.get(KEY);
    await keep.clear();
    await keep.begin(OWNER, T, HEAD);
    expect(phone.items.get(KEY)).not.toBe(key);
    phone.files.set("a.photo", old);
    expect(await opened(launch(phone))).toMatchObject({ items: [], damaged: 1 });
    expect([...phone.files.keys()]).toEqual(["batch"]);
  });
});

describe("whose it is", () => {
  it.each([
    ["another person", inHouse("house-b", "user-b")],
    ["another person of the same household", inHouse("house-a", "user-b")],
    ["another person whose household is not known yet", { userId: "user-b", household: "unknown" }],
  ] as [string, Asker][])(
    "%s: it is gone, key and files, and they are told nothing of it",
    async (_, owner) => {
      const { phone } = await withBatch();
      expect(await launch(phone).look(owner)).toEqual({ status: "none" });
      expect(phone.empty).toBe(true);
    },
  );

  it.each([
    ["another household of theirs", "house-b"],
    ["no household any more", null],
  ])("%s: never opened there, and only gone once they were told", async (_, id) => {
    const { phone } = await withBatch();
    const keep = launch(phone);
    const there = { status: "household", photos: 2, bottles: 7 };
    expect(await keep.look(inHouse(id))).toEqual(there);
    expect(await keep.open(inHouse(id))).toEqual(there);
    if (id) expect(await keep.begin({ userId: "user-a", householdId: id }, T, HEAD)).toBeNull();
    // back in its own household it is simply there
    expect(await keep.look(A)).toMatchObject({ status: "kept" });
    await keep.clear(); // told
    expect(phone.empty).toBe(true);
  });

  it("another household, with nothing left to do in it: gone, and there is nothing to say", async () => {
    const { phone, batch } = await withBatch();
    await batch.writeHead(HEAD);
    expect(await launch(phone).look(inHouse("house-b"))).toEqual({ status: "none" });
    expect(phone.empty).toBe(true);
  });

  it("which household is active is not known: there is one, and nothing is done with it", async () => {
    const { phone } = await withBatch();
    const keep = launch(phone);
    const before = [new Map(phone.items), new Map(phone.files)];
    const asker: Asker = { userId: "user-a", household: "unknown" };
    expect(await keep.look(asker)).toEqual({ status: "unknown" });
    expect(await keep.open(asker)).toEqual({ status: "unknown" });
    expect([phone.items, phone.files]).toEqual(before);
    expect(await launch(fakePhone()).look(asker)).toEqual({ status: "none" });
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
    expect(await Promise.all(late)).toEqual(["gone", "gone", "gone"]);
    expect(await after).toBe("gone");
    expect(await batch.picture("a", "full")).toBeNull();
    expect(phone.empty).toBe(true);
  });

  it("a wipe while a batch is being begun or opened: there is none after it", async () => {
    const phone = fakePhone();
    const keep = launch(phone);
    const [begun] = await Promise.all([keep.begin(OWNER, T, HEAD), keep.clear()]);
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
    const keep = launch(phone, T + KEEP_AT_MOST_MS);
    expect(await keep.look(A)).toEqual({ status: "newer" });
    expect(await keep.open(A)).toEqual({ status: "newer" });
    expect(await keep.begin(OWNER, T, HEAD)).toBeNull();
    expect(await keep.look(inHouse("house-b"))).toEqual({
      status: "household",
      photos: null,
      bottles: null,
    });
    expect([phone.items, phone.files]).toEqual(before);
    // how old it is, it says in every version; whose it is as well
    expect(await launch(phone, T + KEEP_AT_MOST_MS + 1).look(A)).toEqual({
      status: "gone",
      why: "old",
    });
    onlyNoted(phone, "old");
    phone.items.set(KEY, JSON.stringify({ ...item, v: 2 }));
    expect(await launch(phone).look(inHouse("house-a", "user-b"))).toEqual({ status: "none" });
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
    const keep = launch(phone, T + over);
    expect(await keep.look(A)).toEqual(gone);
    onlyNoted(phone, gone.why!);
    // at every start until they were told, whatever the clock says by then
    expect(await launch(phone).look(A)).toEqual(gone);
    expect(await launch(phone).open(A)).toEqual(gone);
    await launch(phone).told("user-a");
    expect(phone.empty).toBe(true);
    expect(await launch(phone).look(A)).toEqual({ status: "none" });
  });

  it("the note of a batch that went is for its person only, and a wipe takes it too", async () => {
    const late = T + KEEP_MS + 1;
    for (const end of ["look", "wipe", "begin"] as const) {
      const { phone } = await withBatch();
      await launch(phone, late).look(A);
      const keep = launch(phone, late);
      await keep.told("user-b"); // not theirs to be told
      onlyNoted(phone, "old");
      if (end === "look")
        expect(await keep.look(inHouse(null, "user-b"))).toEqual({ status: "none" });
      if (end === "wipe") await keep.clear();
      if (end !== "begin") {
        expect(phone.empty).toBe(true);
        continue;
      }
      // a new batch does not take its place before they were told, and being told of the old one does not touch it
      const head = { ...HEAD, touchedAt: late, photos: 1 };
      expect(await keep.begin(OWNER, late, head)).toBeNull();
      onlyNoted(phone, "old");
      await keep.told("user-a");
      expect(await keep.begin(OWNER, late, head)).not.toBeNull();
      await keep.told("user-a");
      expect(await keep.look(A)).toMatchObject({ status: "kept" });
    }
  });

  it("is not deleted while the note of it cannot be written", async () => {
    const { phone } = await withBatch();
    const files = phone.files.size;
    const set = phone.storage.setItem;
    phone.storage.setItem = () => Promise.reject(new Error("keychain write failed"));
    await expect(launch(phone, T + KEEP_MS + 1).look(A)).rejects.toThrow();
    expect([phone.items.size, phone.files.size]).toEqual([1, files]);
    phone.storage.setItem = set;
    expect(await launch(phone, T + KEEP_MS + 1).look(A)).toEqual({ status: "gone", why: "old" });
  });

  it("one that was begun two weeks ago, however lately it was touched", async () => {
    const { phone, batch } = await withBatch();
    const now = T + KEEP_AT_MOST_MS + 1;
    await batch.writeHead({ ...HEAD, touchedAt: now, photos: 1 });
    expect(await launch(phone, now - 1).look(A)).toMatchObject({ status: "kept" });
    expect(await launch(phone, now).look(A)).toEqual({ status: "gone", why: "old" });
  });

  it("one with nothing left to do that is too old: gone, and there is nothing to say", async () => {
    const { phone, batch } = await withBatch();
    await batch.writeHead(HEAD);
    expect(await launch(phone, T + KEEP_MS + 1).look(A)).toEqual({ status: "none" });
    expect(phone.empty).toBe(true);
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

  it.each(["damaged", "gone"])(
    "a batch file that is %s is made again from its photos",
    async (how) => {
      const { phone, batch } = await withBatch();
      await batch.writeItem(photoItem("b", 2, { read: "reading", sentIn: "session-1" }));
      if (how === "gone") phone.files.delete("batch");
      else phone.files.get("batch")![20]! ^= 1;
      const now = T + KEEP_MS;
      const made = {
        touchedAt: now,
        sessionId: undefined,
        counter: 2,
        limit: BATCH_LIMIT,
        stop: null,
        photos: 2,
        bottles: 7,
      };
      // also while the disk is full: then it is only not written
      phone.failing.write = true;
      expect(await launch(phone, now).look(A)).toEqual({
        status: "kept",
        startedAt: T,
        head: made,
      });
      phone.failing.write = false;
      expect(await launch(phone, now).look(A)).toEqual({
        status: "kept",
        startedAt: T,
        head: made,
      });
      const { head, items, damaged } = await opened(launch(phone, now));
      expect([head, items.length, damaged]).toEqual([made, 2, 0]);
      // no older than its start allows, however often it was made again
      expect(await launch(phone, T + KEEP_AT_MOST_MS + 1).look(A)).toEqual({
        status: "gone",
        why: "old",
      });
    },
  );

  it("a batch file made again does not say that a server keeps batches when nothing shows it", async () => {
    const { phone } = await withBatch();
    phone.files.delete("batch");
    expect(await launch(phone).look(A)).toMatchObject({ head: { sessionId: null } });
  });

  it("nothing of it can be read: gone, and said", async () => {
    const { phone } = await withBatch();
    for (const file of ["batch", "a.photo", "b.photo"]) phone.files.get(file)![20]! ^= 1;
    expect(await launch(phone).look(A)).toEqual({ status: "gone", why: "damaged" });
    onlyNoted(phone, "damaged");
  });

  it("one that is open never goes by its age or the clock: only the next look says so", async () => {
    const phone = fakePhone();
    let now = T;
    const keep = createBatchKeep({
      storage: phone.storage,
      key: KEY,
      files: phone.batchFiles,
      cipher: nodeCipher,
      now: () => now,
    });
    const batch = (await keep.begin(OWNER, T, HEAD))!;
    expect(await batch.add(photoItem("a", 1), picture("a"))).toBe("done");
    for (const at of [T + KEEP_AT_MOST_MS + 1, T - CLOCK_BACK_MS - 1]) {
      now = at;
      expect(await batch.writeItem(photoItem("a", 1))).toBe("done");
      expect(await batch.picture("a", "full")).toEqual(picture("a").full);
    }
    now = T + KEEP_AT_MOST_MS + 1;
    expect(await batch.add(photoItem("b", 2), picture("b"))).toBe("done");
    expect(await batch.writeHead({ ...HEAD, touchedAt: now, photos: 2 })).toBe("done");
    expect(await launch(phone, now).look(A)).toEqual({ status: "gone", why: "old" });
    onlyNoted(phone, "old");
  });

  it("when the Keychain or the disk does not answer nothing is known, and nothing is deleted", async () => {
    const { phone } = await withBatch();
    const files = phone.files.size;
    for (const what of ["get", "read"] as const) {
      phone.failing[what] = true;
      await expect(launch(phone).look(A)).rejects.toThrow();
      await expect(launch(phone).open(A)).rejects.toThrow();
      await expect(launch(phone).begin(OWNER, T, HEAD)).rejects.toThrow();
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
    // and nothing of the new one stays to fill it further
    expect([...phone.files.keys()].filter((name) => name.startsWith("c"))).toEqual([]);
    phone.failing.write = false;
    expect(await batch.writeItem(photoItem("c", 3))).toBe("no-record");
    const { items } = await opened(launch(phone));
    expect(items.map(({ item }) => item.quantity)).toEqual([6, 1]);
    expect(await batch.writeItem(photoItem("a", 1, { quantity: 12 }))).toBe("done");
  });
});

describe("the app is killed at any moment", () => {
  /** Each step, and what a photo can be at the start after it: as before the step, or as after it. */
  async function work(phone: Phone, done: (step: string) => void) {
    const keep = launch(phone);
    const batch = (await keep.begin(OWNER, T, HEAD))!;
    done("begun");
    await batch.add(photoItem("a", 1), picture("a"));
    done("a");
    await batch.add(photoItem("b", 2), picture("b"));
    done("b");
    await batch.writeHead({ ...HEAD, counter: 2 });
    done("counted");
    await batch.writeItem(photoItem("a", 1, { read: "reading", sentIn: "session-1" }));
    done("reading");
    await batch.writeItem(
      photoItem("a", 1, {
        photo: null,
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
      const keyless = phone.items.size === 0 && phone.files.has("batch");
      const keep = launch(phone);
      const found = await keep.open(A);
      if (found.status !== "open") {
        // only before it was begun, or while it was being thrown away: then all of it is gone. Right after its key it
        // looks like a batch from a back-up
        expect(found).toEqual(keyless ? { status: "gone", why: "restored" } : { status: "none" });
        expect(keyless && !done.has("b left out")).toBe(false);
        await keep.told("user-a");
        expect(!done.has("begun") || done.has("b left out")).toBe(true);
        expect(phone.empty).toBe(true);
        seen.add("none");
        continue;
      }
      const { items, damaged, batch, head } = found;
      expect(damaged).toBe(0);
      // the batch's own file was there, and did not have to be made again
      expect(head).toMatchObject({ sessionId: "session-1", touchedAt: T });
      if (done.has("counted")) expect(head.counter).toBe(2);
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

  it("while one that is too old goes: the reason is never lost, and nothing else stays", async () => {
    const late = T + KEEP_MS + 1;
    const whole = await withBatch();
    const from = whole.phone.changes;
    await launch(whole.phone, late).look(A);
    expect(whole.phone.changes - from).toBeGreaterThan(5);
    for (let kill = 0; kill < whole.phone.changes - from; kill += 1) {
      const { phone } = await withBatch();
      phone.dieAfter(kill);
      await expect(launch(phone, late).look(A)).rejects.toThrow();
      phone.restart();
      expect(await launch(phone, late).look(A)).toEqual({ status: "gone", why: "old" });
      onlyNoted(phone, "old");
    }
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
      // killed right after the key, it looks like a batch from a back-up: that is what is said then
      const like = phone.files.has("batch")
        ? { status: "gone", why: "restored" }
        : { status: "none" };
      if (kill > 0) expect(await next.look(A)).toEqual(like);
      else await next.clear();
      expect(kill > 1 && like.status === "gone").toBe(false);
      await next.told("user-a");
      expect(phone.empty).toBe(true);
    }
  });
});
