import { afterEach, describe, expect, it, vi } from "vitest";
import type { QueueSnapshot } from "./queue";
import { fake } from "./idb.testkit";
import {
  deleteAllSessions,
  LEASE_BEAT_MS,
  LEASE_MS,
  lockName,
  MAX_AGE_MS,
  openSessionStore,
  openWriterLock,
  purgeExpired,
  RETENTION_MS,
  type LockManagerLike,
  type SessionDraft,
} from "./session-store";

const NOW = 1_800_000_000_000;
const queue: QueueSnapshot = { v: 1, counter: 0, stopped: false, items: [] };
/** Written by one tab, from whatever is stored: a save that is not about revisions. */
const ANY = { base: 1_000_000, tabId: "tab-1" };
const record = (scope: string, over: Partial<SessionDraft> = {}): SessionDraft => ({
  v: 1,
  scope,
  serverSessionId: null,
  startedAt: NOW,
  updatedAt: NOW,
  defaultPlaceId: undefined,
  queue,
  ...over,
});
const jpeg = (bytes: string) => new File([bytes], `${bytes}.jpg`, { type: "image/jpeg" });
const MINE = "user-1:household-1";
const THEIRS = "user-2:household-1";

afterEach(() => vi.useRealTimers());

describe("the batch kept on the device", () => {
  it("keeps one batch per scope, and gives it back as it was", async () => {
    const { as } = fake();
    const store = await openSessionStore(MINE, { idb: as, now: () => NOW });
    expect(store.available).toBe(true);
    expect(await store.load()).toBeNull();
    const mine = record(MINE, {
      serverSessionId: "session-9",
      defaultPlaceId: null,
      queue: { ...queue, counter: 4, stopped: true },
    });
    expect(await store.save(mine, { base: 0, tabId: "tab-1" })).toEqual({ ok: true, rev: 1 });
    expect(await store.load()).toEqual({ ...mine, rev: 1, tabId: "tab-1" });
    // A later save replaces it: there is one batch.
    const later = { ...mine, updatedAt: NOW + 5, defaultPlaceId: "place-1" };
    expect(await store.save(later, { base: 1, tabId: "tab-1" })).toEqual({ ok: true, rev: 2 });
    expect(await store.load()).toEqual({ ...later, rev: 2, tabId: "tab-1" });
    // It is still there for a new visit.
    const again = await openSessionStore(MINE, { idb: as, now: () => NOW });
    expect(await again.load()).toEqual({ ...later, rev: 2, tabId: "tab-1" });
  });

  it("never returns, changes or deletes the batch of another scope", async () => {
    const { idb, as } = fake();
    const mine = await openSessionStore(MINE, { idb: as, now: () => NOW });
    const theirs = await openSessionStore(THEIRS, { idb: as, now: () => NOW });
    const otherHousehold = await openSessionStore("user-1:household-2", { idb: as });
    await mine.save(record(MINE, { serverSessionId: "mine" }), ANY);
    await mine.putBlob("item-1", jpeg("mine"));
    expect(await theirs.load()).toBeNull();
    expect(await otherHousehold.load()).toBeNull();
    expect((await theirs.loadBlobs()).size).toBe(0);
    // A record is only written under its own scope.
    expect(await theirs.save(record(MINE), ANY)).toEqual({ ok: false, reason: "failed" });
    await theirs.save(record(THEIRS, { serverSessionId: "theirs" }), ANY);
    await theirs.putBlob("item-1", jpeg("theirs"));
    await theirs.deleteBlob("item-1");
    expect(await (await mine.loadBlobs()).get("item-1")!.text()).toBe("mine");
    await theirs.clear();
    expect((await mine.load())?.serverSessionId).toBe("mine");
    expect((await mine.loadBlobs()).size).toBe(1);
    expect(idb.store("sessions").size).toBe(1);
  });

  it("keeps the photos that still have to be read, until they are deleted", async () => {
    const { idb, as } = fake();
    const store = await openSessionStore(MINE, { idb: as, now: () => NOW });
    const a = jpeg("a");
    expect(await store.putBlob("item-1", a)).toBe(true);
    expect(await store.putBlob("item-2", jpeg("b"))).toBe(true);
    const blobs = await store.loadBlobs();
    expect([...blobs.keys()].sort()).toEqual(["item-1", "item-2"]);
    expect(blobs.get("item-1")).toBeInstanceOf(File);
    expect(await blobs.get("item-1")!.text()).toBe("a");
    expect(blobs.get("item-1")!.type).toBe("image/jpeg");
    await store.deleteBlob("item-1");
    await store.deleteBlob("never-there");
    expect([...(await store.loadBlobs()).keys()]).toEqual(["item-2"]);
    expect(idb.store("photos").size).toBe(1);
  });

  it("a photo that came back as a bare blob is a file again", async () => {
    const { idb, as } = fake();
    const store = await openSessionStore(MINE, { idb: as, now: () => NOW });
    await store.putBlob("item-1", jpeg("a"));
    const key = [...idb.store("photos").keys()][0]!;
    const kept = idb.store("photos").get(key) as { file: Blob };
    kept.file = new Blob(["a"], { type: "image/jpeg" });
    const file = (await store.loadBlobs()).get("item-1")!;
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("a.jpg");
    expect(await file.text()).toBe("a");
  });

  it("clear removes the batch and its photos", async () => {
    const { idb, as } = fake();
    const store = await openSessionStore(MINE, { idb: as, now: () => NOW });
    await store.save(record(MINE), ANY);
    await store.putBlob("item-1", jpeg("a"));
    await store.clear();
    expect(await store.load()).toBeNull();
    expect((await store.loadBlobs()).size).toBe(0);
    expect(idb.store("sessions").size + idb.store("photos").size).toBe(0);
  });

  it("a batch nobody touched for a week is deleted when found, photos and all", async () => {
    const { idb, as } = fake();
    let now = NOW;
    const store = await openSessionStore(MINE, { idb: as, now: () => now });
    await store.save(record(MINE), ANY);
    await store.putBlob("item-1", jpeg("a"));
    now = NOW + RETENTION_MS;
    expect(await store.load()).not.toBeNull(); // exactly a week: still there
    now = NOW + RETENTION_MS + 1;
    expect(await store.load()).toBeNull();
    expect(idb.store("sessions").size + idb.store("photos").size).toBe(0);
    expect(RETENTION_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("a batch started more than two weeks ago is deleted when found, however recently it was touched", async () => {
    const { idb, as } = fake();
    let now = NOW + MAX_AGE_MS;
    const store = await openSessionStore(MINE, { idb: as, now: () => now });
    // Touched a moment ago, every time: only its start counts here.
    await store.save(record(MINE, { startedAt: NOW, updatedAt: now }), ANY);
    await store.putBlob("item-1", jpeg("a"));
    expect(await store.load()).not.toBeNull(); // exactly 14 days: still there
    now += 1;
    expect(await store.peek()).toBeNull(); // a tab that only looks does not show it, and deletes nothing
    expect(idb.store("sessions").size).toBe(1);
    expect(await store.load()).toBeNull();
    expect(idb.store("sessions").size + idb.store("photos").size).toBe(0);
    expect(MAX_AGE_MS).toBe(14 * 24 * 60 * 60 * 1000);
    // The purge finds such a batch too, of any scope.
    idb
      .store("sessions")
      .set(THEIRS, { ...record(THEIRS, { startedAt: NOW, updatedAt: now }), rev: 1 });
    expect(await purgeExpired({ idb: as, now: () => now })).toBe(1);
    expect(idb.store("sessions").size).toBe(0);
  });

  it("something that is not a record of this version is deleted, not returned", async () => {
    const { idb, as } = fake();
    const store = await openSessionStore(MINE, { idb: as, now: () => NOW });
    for (const bad of [
      { ...record(MINE), v: 2 },
      { ...record(MINE), scope: THEIRS },
      { ...record(MINE), queue: null },
      { ...record(MINE), updatedAt: "yesterday" },
      "nonsense",
    ]) {
      idb.store("sessions").set(MINE, bad);
      expect(await store.load()).toBeNull();
      expect(idb.store("sessions").size).toBe(0);
    }
  });

  it("purging removes the expired batches of anyone on this device, and photos left behind", async () => {
    const { idb, as } = fake();
    const old = NOW - RETENTION_MS - 1;
    const mine = await openSessionStore(MINE, { idb: as, now: () => NOW });
    const theirs = await openSessionStore(THEIRS, { idb: as, now: () => old });
    const gone = await openSessionStore("user-3:household-3", { idb: as, now: () => old });
    const fresh = await openSessionStore("user-4:household-4", { idb: as, now: () => NOW });
    await mine.save(record(MINE), ANY);
    await mine.putBlob("item-1", jpeg("mine"));
    await theirs.save(record(THEIRS, { updatedAt: old }), ANY);
    await theirs.putBlob("item-1", jpeg("theirs"));
    await gone.putBlob("item-1", jpeg("left behind long ago"));
    await fresh.putBlob("item-1", jpeg("its batch is about to be written"));
    // A photo of a live batch stays however old it is itself.
    const early = await openSessionStore(MINE, { idb: as, now: () => old });
    await early.putBlob("item-0", jpeg("early"));
    expect(await purgeExpired({ idb: as, now: () => NOW })).toBe(1);
    expect([...idb.store("sessions").keys()]).toEqual([MINE]);
    expect([...idb.store("photos").keys()].sort()).toEqual([
      `${MINE}/item-0`,
      `${MINE}/item-1`,
      "user-4:household-4/item-1",
    ]);
    expect(await purgeExpired({ idb: as, now: () => NOW })).toBe(0);
  });

  it("signing out can remove everything", async () => {
    const { idb, as } = fake();
    for (const scope of [MINE, THEIRS]) {
      const store = await openSessionStore(scope, { idb: as, now: () => NOW });
      await store.save(record(scope), ANY);
      await store.putBlob("item-1", jpeg(scope));
    }
    await deleteAllSessions({ idb: as });
    expect(idb.store("sessions").size + idb.store("photos").size).toBe(0);
  });
});

describe("a device that cannot keep the batch", () => {
  const useless = async (store: Awaited<ReturnType<typeof openSessionStore>>) => {
    expect(store.available).toBe(false);
    expect(await store.load()).toBeNull();
    expect(await store.loadBlobs()).toEqual(new Map());
    expect(await store.save(record(MINE), ANY)).toEqual({ ok: false, reason: "failed" });
    expect(await store.peek()).toBeNull();
    expect(await store.putBlob("item-1", jpeg("a"))).toBe(false);
    await expect(store.deleteBlob("item-1")).resolves.toBeUndefined();
    await expect(store.clear()).resolves.toBe(false);
  };

  it("has no IndexedDB at all", async () => {
    await useless(await openSessionStore(MINE, { idb: null }));
    // Node has none either: the default is the same answer.
    await useless(await openSessionStore(MINE));
    expect(await purgeExpired({ idb: null })).toBe(0);
    await expect(deleteAllSessions({ idb: null })).resolves.toBeUndefined();
  });

  it.each(["throw", "error", "blocked"])("cannot open it (%s)", async (how) => {
    const { idb, as } = fake();
    idb.fail = how;
    await useless(await openSessionStore(MINE, { idb: as }));
    expect(await purgeExpired({ idb: as })).toBe(0);
    await expect(deleteAllSessions({ idb: as })).resolves.toBeUndefined();
  });

  it("never answers: the scanner does not wait for it", async () => {
    vi.useFakeTimers();
    const { idb, as } = fake();
    idb.fail = "hang";
    const opening = openSessionStore(MINE, { idb: as });
    await vi.advanceTimersByTimeAsync(2000);
    const store = await opening;
    expect(store.available).toBe(false);
  });

  it("has no scope to keep it under", async () => {
    const { idb, as } = fake();
    await useless(await openSessionStore("", { idb: as }));
    await useless(await openSessionStore("a/b", { idb: as }));
    expect(idb.opened).toBe(0);
  });

  it("is full, or fails halfway: the call says no and nothing is thrown", async () => {
    const { idb, as } = fake();
    const store = await openSessionStore(MINE, { idb: as, now: () => NOW });
    await store.save(record(MINE, { serverSessionId: "kept" }), ANY);
    idb.fail = "put";
    const next = { base: ANY.base + 1, tabId: ANY.tabId };
    expect(await store.save(record(MINE, { serverSessionId: "lost" }), next)).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(await store.putBlob("item-1", jpeg("a"))).toBe(false);
    idb.fail = "delete";
    await expect(store.deleteBlob("item-1")).resolves.toBeUndefined();
    await expect(store.clear()).resolves.toBe(false);
    expect(await purgeExpired({ idb: as, now: () => NOW + RETENTION_MS + 1 })).toBe(0);
    idb.fail = "clear";
    await expect(deleteAllSessions({ idb: as })).resolves.toBeUndefined();
    // The store works again once the device does, and what was kept is intact.
    idb.fail = null;
    expect((await store.load())?.serverSessionId).toBe("kept");
    expect((await store.loadBlobs()).size).toBe(0);
  });
});

describe("two tabs on one batch: the stored revision", () => {
  it("every save is one revision further, and says which tab wrote it", async () => {
    const { as } = fake();
    const store = await openSessionStore(MINE, { idb: as, now: () => NOW });
    expect(await store.save(record(MINE), { base: 0, tabId: "tab-a" })).toEqual({
      ok: true,
      rev: 1,
    });
    expect(await store.save(record(MINE), { base: 1, tabId: "tab-a" })).toEqual({
      ok: true,
      rev: 2,
    });
    expect(await store.load()).toMatchObject({ rev: 2, tabId: "tab-a" });
    expect(await store.peek()).toMatchObject({ rev: 2, tabId: "tab-a" });
  });

  it("a save made from an older revision than the stored one is refused, and nothing is overwritten", async () => {
    const { as } = fake();
    const a = await openSessionStore(MINE, { idb: as, now: () => NOW });
    const b = await openSessionStore(MINE, { idb: as, now: () => NOW });
    await a.save(record(MINE, { serverSessionId: "from-a" }), { base: 0, tabId: "tab-a" });
    // Tab B read revision 1 and writes; tab A, which also has revision 1, writes after it.
    expect(
      await b.save(record(MINE, { serverSessionId: "from-b" }), { base: 1, tabId: "tab-b" }),
    ).toEqual({ ok: true, rev: 2 });
    expect(
      await a.save(record(MINE, { serverSessionId: "late-a" }), { base: 1, tabId: "tab-a" }),
    ).toEqual({ ok: false, reason: "stale", rev: 2 });
    expect(await a.load()).toMatchObject({ serverSessionId: "from-b", rev: 2, tabId: "tab-b" });
  });

  it("of two saves from the same revision at the same moment exactly one is written", async () => {
    const { as } = fake();
    const a = await openSessionStore(MINE, { idb: as, now: () => NOW });
    const b = await openSessionStore(MINE, { idb: as, now: () => NOW });
    await a.save(record(MINE), { base: 0, tabId: "tab-a" });
    const both = await Promise.all([
      a.save(record(MINE, { serverSessionId: "a" }), { base: 1, tabId: "tab-a" }),
      b.save(record(MINE, { serverSessionId: "b" }), { base: 1, tabId: "tab-b" }),
    ]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(both.filter((r) => !r.ok)).toEqual([{ ok: false, reason: "stale", rev: 2 }]);
    expect((await a.load())?.rev).toBe(2);
  });

  it("a batch that was deleted meanwhile is written again from where the tab was; clearing is guarded too", async () => {
    const { as } = fake();
    const store = await openSessionStore(MINE, { idb: as, now: () => NOW });
    await store.save(record(MINE), { base: 0, tabId: "tab-a" });
    await store.save(record(MINE), { base: 1, tabId: "tab-a" });
    // A tab that only saw revision 1 may not clear what is at revision 2.
    expect(await store.clear(1)).toBe(false);
    expect((await store.load())?.rev).toBe(2);
    expect(await store.clear(2)).toBe(true);
    expect(await store.load()).toBeNull();
    expect(await store.save(record(MINE), { base: 2, tabId: "tab-a" })).toEqual({
      ok: true,
      rev: 3,
    });
  });

  it("a batch stored before revisions existed is revision 0, and looking does not delete anything", async () => {
    const { idb, as } = fake();
    const store = await openSessionStore(MINE, { idb: as, now: () => NOW });
    idb.store("sessions").set(MINE, record(MINE, { serverSessionId: "old" }));
    expect(await store.peek()).toMatchObject({ serverSessionId: "old", rev: 0, tabId: null });
    expect(await store.save(record(MINE), { base: 0, tabId: "tab-a" })).toEqual({
      ok: true,
      rev: 1,
    });
    // `peek` leaves what it does not understand alone (`load` deletes it).
    idb.store("sessions").set(MINE, "nonsense");
    expect(await store.peek()).toBeNull();
    expect(idb.store("sessions").get(MINE)).toBe("nonsense");
  });
});

/**
 * The Web Locks API as far as the lock uses it: one holder per name, waiters in order, `ifAvailable`, `steal` (the
 * holder's request is rejected) and a wait that can be called off. `die()` is a tab that goes away while it holds
 * the lock: the browser frees it without that tab doing anything.
 */
function fakeLocks() {
  type Holder = { reject: (error: unknown) => void };
  let holder: Holder | null = null;
  const waiters: Array<() => void> = [];
  const names: string[] = [];
  const next = () => waiters.shift()?.();
  const locks: LockManagerLike = {
    request(name, options, callback) {
      names.push(name);
      return new Promise((resolve, reject) => {
        const grant = () => {
          const mine: Holder = { reject };
          holder = mine;
          void Promise.resolve(callback({ name })).then((value) => {
            if (holder === mine) {
              holder = null;
              next();
            }
            resolve(value);
          });
        };
        if (options.steal) {
          const old = holder;
          holder = null;
          old?.reject(new DOMException("stolen", "AbortError"));
          return grant();
        }
        if (!holder) return grant();
        if (options.ifAvailable) return void Promise.resolve(callback(null)).then(resolve);
        waiters.push(grant);
        options.signal?.addEventListener("abort", () => {
          const at = waiters.indexOf(grant);
          if (at < 0) return;
          waiters.splice(at, 1);
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    },
  };
  return {
    locks,
    names,
    held: () => holder !== null,
    die() {
      holder = null;
      next();
    },
  };
}
const turn = () => new Promise((r) => setTimeout(r, 0));

describe("one writer per batch: the browser's own locks", () => {
  it("the first tab holds the lock, the second does not, under the scope's name", async () => {
    const { locks, names } = fakeLocks();
    const a = await openWriterLock(MINE, { tabId: "a", locks });
    const b = await openWriterLock(MINE, { tabId: "b", locks });
    expect(a.kind).toBe("web-locks");
    expect(await a.acquire("try")).toBe(true);
    expect(await a.acquire("try")).toBe(true); // it already has it
    expect(await b.acquire("try")).toBe(false);
    expect([a.held(), b.held()]).toEqual([true, false]);
    expect(new Set(names)).toEqual(new Set([lockName(MINE)]));
  });

  it("a waiting tab gets the lock when the holder lets go, or when the holder's tab dies", async () => {
    const world = fakeLocks();
    const a = await openWriterLock(MINE, { tabId: "a", locks: world.locks });
    const b = await openWriterLock(MINE, { tabId: "b", locks: world.locks });
    await a.acquire("try");
    let got: boolean | null = null;
    void b.acquire("wait").then((g) => (got = g));
    await turn();
    expect(got).toBeNull();
    await a.release();
    await turn();
    expect([got, a.held(), b.held()]).toEqual([true, false, true]);

    // The holder's tab goes away: nothing of it runs, and the lock is free all the same.
    void a.acquire("wait").then((g) => (got = g));
    got = null;
    await turn();
    world.die();
    await turn();
    expect([got, a.held()]).toEqual([true, true]);
  });

  it("a wait that is called off answers false and takes nothing later", async () => {
    const world = fakeLocks();
    const a = await openWriterLock(MINE, { tabId: "a", locks: world.locks });
    const b = await openWriterLock(MINE, { tabId: "b", locks: world.locks });
    await a.acquire("try");
    const waited = b.acquire("wait");
    await turn();
    await b.release();
    expect(await waited).toBe(false);
    await a.release();
    await turn();
    expect([world.held(), b.held()]).toEqual([false, false]);
  });

  it("a stolen lock goes to the taker, and the tab it was taken from is told once", async () => {
    const world = fakeLocks();
    const a = await openWriterLock(MINE, { tabId: "a", locks: world.locks });
    const b = await openWriterLock(MINE, { tabId: "b", locks: world.locks });
    const lost = vi.fn();
    a.onLost(lost);
    await a.acquire("try");
    const waited = b.acquire("wait");
    await turn();
    expect(await b.acquire("steal")).toBe(true);
    expect(await waited).toBe(false); // the wait was called off: it cannot be granted a second lock later
    await turn();
    expect(lost).toHaveBeenCalledTimes(1);
    expect([a.held(), b.held()]).toEqual([false, true]);
    // Letting go is not "lost": nobody is told.
    const lostB = vi.fn();
    b.onLost(lostB);
    await b.release();
    await turn();
    expect(lostB).not.toHaveBeenCalled();
    expect(world.held()).toBe(false);
  });
});

describe("one writer per batch without Web Locks: a lease in IndexedDB", () => {
  it("one tab takes the lease, the other does not, and letting go frees it", async () => {
    const { idb, as } = fake();
    let now = NOW;
    const options = { idb: as, locks: null, now: () => now };
    const a = await openWriterLock(MINE, { ...options, tabId: "a" });
    const b = await openWriterLock(MINE, { ...options, tabId: "b" });
    expect(a.kind).toBe("lease");
    expect(await a.acquire("try")).toBe(true);
    expect(await b.acquire("try")).toBe(false);
    expect(idb.store("sessions").get(`lock/${MINE}`)).toMatchObject({ tabId: "a" });
    // Another scope is another lease.
    const other = await openWriterLock(THEIRS, { ...options, tabId: "b" });
    expect(await other.acquire("try")).toBe(true);
    await a.release();
    expect(idb.store("sessions").has(`lock/${MINE}`)).toBe(false);
    expect(await b.acquire("try")).toBe(true);
    now += 1;
    await b.release();
    await other.release();
  });

  it("two tabs asking at the same moment: exactly one gets it", async () => {
    const { as } = fake();
    const options = { idb: as, locks: null, now: () => NOW };
    const a = await openWriterLock(MINE, { ...options, tabId: "a" });
    const b = await openWriterLock(MINE, { ...options, tabId: "b" });
    const got = await Promise.all([a.acquire("try"), b.acquire("try")]);
    expect(got.filter(Boolean)).toHaveLength(1);
    await a.release();
    await b.release();
  });

  it("the heartbeat keeps the lease; a writer that went away without letting go loses it after the lease time", async () => {
    vi.useFakeTimers({ now: NOW });
    const { as } = fake();
    const options = { idb: as, locks: null };
    const a = await settle(openWriterLock(MINE, { ...options, tabId: "a" }));
    const b = await settle(openWriterLock(MINE, { ...options, tabId: "b" }));
    const beats = vi.spyOn(globalThis, "setInterval");
    expect(await settle(a.acquire("try"))).toBe(true);
    const heartbeat = beats.mock.results.map((r) => r.value as ReturnType<typeof setInterval>);
    beats.mockRestore();
    // Well past the lease time, with the heartbeat running: still the writer's.
    await vi.advanceTimersByTimeAsync(LEASE_MS * 3 + 100);
    expect(await settle(b.acquire("try"))).toBe(false);
    // The writer's tab is gone (its timers with it); nobody deleted the lease.
    heartbeat.forEach((timer) => clearInterval(timer));
    await vi.advanceTimersByTimeAsync(LEASE_MS - LEASE_BEAT_MS);
    expect(await settle(b.acquire("try"))).toBe(false);
    await vi.advanceTimersByTimeAsync(LEASE_BEAT_MS + 500);
    expect(await settle(b.acquire("try"))).toBe(true);
    await settle(b.release());
  });

  it("a waiting tab takes over by itself once the lease is free, and a wait can be called off", async () => {
    vi.useFakeTimers({ now: NOW });
    const { as } = fake();
    const options = { idb: as, locks: null };
    const a = await settle(openWriterLock(MINE, { ...options, tabId: "a" }));
    const b = await settle(openWriterLock(MINE, { ...options, tabId: "b" }));
    await settle(a.acquire("try"));
    let got: boolean | null = null;
    void b.acquire("wait").then((g) => (got = g));
    await vi.advanceTimersByTimeAsync(LEASE_BEAT_MS * 2);
    expect(got).toBeNull();
    await settle(a.release());
    await vi.advanceTimersByTimeAsync(LEASE_BEAT_MS + 50);
    expect([got, b.held()]).toEqual([true, true]);
    // Called off: answers false, and takes nothing later.
    got = null;
    void a.acquire("wait").then((g) => (got = g));
    await vi.advanceTimersByTimeAsync(50);
    await settle(a.release());
    await settle(b.release());
    await vi.advanceTimersByTimeAsync(LEASE_BEAT_MS * 2);
    expect([got, a.held()]).toEqual([false, false]);
  });

  it("a lease that was taken away is noticed at the next heartbeat, and said once", async () => {
    vi.useFakeTimers({ now: NOW });
    const { as } = fake();
    const options = { idb: as, locks: null };
    const a = await settle(openWriterLock(MINE, { ...options, tabId: "a" }));
    const b = await settle(openWriterLock(MINE, { ...options, tabId: "b" }));
    const lost = vi.fn();
    a.onLost(lost);
    await settle(a.acquire("try"));
    expect(await settle(b.acquire("steal"))).toBe(true);
    expect(a.held()).toBe(true); // THE RESIDUAL GAP: until its next heartbeat the old writer does not know
    await vi.advanceTimersByTimeAsync(LEASE_BEAT_MS + 50);
    expect([a.held(), b.held()]).toEqual([false, true]);
    expect(lost).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(LEASE_BEAT_MS * 3);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(await settle(a.acquire("try"))).toBe(false);
    await settle(b.release());
  });

  it("an abandoned lease is tidied with the old batches, and is not counted as one", async () => {
    const { idb, as } = fake();
    const a = await openWriterLock(MINE, { idb: as, locks: null, tabId: "a", now: () => NOW });
    await a.acquire("try");
    const store = await openSessionStore(MINE, { idb: as, now: () => NOW });
    await store.save(record(MINE), ANY);
    // The lease is not a batch: loading and clearing the batch leave it alone.
    expect(await store.load()).toMatchObject({ scope: MINE });
    await store.clear();
    expect(idb.store("sessions").has(`lock/${MINE}`)).toBe(true);
    expect(await purgeExpired({ idb: as, now: () => NOW + 1000 })).toBe(0);
    expect(idb.store("sessions").has(`lock/${MINE}`)).toBe(true);
    expect(await purgeExpired({ idb: as, now: () => NOW + RETENTION_MS + 1 })).toBe(0);
    expect(idb.store("sessions").size).toBe(0);
  });

  it("without IndexedDB nothing is kept, so there is nothing to guard: the lock is simply held", async () => {
    const lock = await openWriterLock(MINE, { idb: null, locks: null, tabId: "a" });
    expect(lock.kind).toBe("none");
    expect(await lock.acquire("try")).toBe(true);
    expect(lock.held()).toBe(true);
    await lock.release();
    expect((await openWriterLock("", { idb: null, locks: null, tabId: "a" })).kind).toBe("none");
  });
});

/** With fake timers: lets the in-memory IndexedDB (which answers through timers) get on with it. */
async function settle<T>(work: Promise<T>): Promise<T> {
  let done = false;
  void work.then(
    () => (done = true),
    () => (done = true),
  );
  for (let i = 0; i < 200 && !done; i++) await vi.advanceTimersByTimeAsync(1);
  return work;
}
