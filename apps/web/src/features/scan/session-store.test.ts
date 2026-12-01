import { afterEach, describe, expect, it, vi } from "vitest";
import type { QueueSnapshot } from "./queue";
import {
  DB_NAME,
  deleteAllSessions,
  openSessionStore,
  purgeExpired,
  RETENTION_MS,
  type SessionRecord,
} from "./session-store";

/**
 * A small IndexedDB in memory: just what the store uses (open with an upgrade, object stores with out-of-line keys,
 * get / put / delete / clear / getAllKeys, and transactions that complete when their requests are done). Like the
 * real one it answers later, never at once, and refuses a request on a transaction that is already over. It can be
 * told to fail in the ways browsers do.
 */
type Handler = (() => void) | null;
class FakeRequest<T = unknown> {
  result!: T;
  error: Error | null = null;
  onsuccess: Handler = null;
  onerror: Handler = null;
  onupgradeneeded: Handler = null;
  onblocked: Handler = null;
}
class FakeTransaction {
  oncomplete: Handler = null;
  onerror: Handler = null;
  onabort: Handler = null;
  error: Error | null = null;
  private pending = 0;
  private over = false;
  constructor(
    private readonly idb: FakeIdb,
    private readonly stores: Map<string, Map<string, unknown>>,
    private readonly mode: string,
  ) {
    this.settle();
  }
  objectStore(name: string) {
    const data = this.stores.get(name)!;
    const write = <T>(what: string, work: () => T) => {
      if (this.mode !== "readwrite") throw new Error("ReadOnlyError");
      return this.run(work, this.idb.fail === what);
    };
    return {
      get: (key: string) => this.run(() => data.get(key)),
      getAllKeys: () => this.run(() => [...data.keys()]),
      put: (value: unknown, key: string) =>
        write("put", () => {
          // records are copied, as a real store would; photos are kept as they are
          const copy = name === "sessions" ? (JSON.parse(JSON.stringify(value)) as unknown) : value;
          data.set(key, copy);
          return key;
        }),
      delete: (key: string) => write("delete", () => void data.delete(key)),
      clear: () => write("clear", () => data.clear()),
    };
  }
  private run<T>(work: () => T, fail = false) {
    if (this.over) throw new Error("TransactionInactiveError");
    const req = new FakeRequest<T>();
    this.pending += 1;
    setTimeout(() => {
      this.pending -= 1;
      if (this.over) return;
      if (fail) {
        req.error = new Error("QuotaExceededError");
        req.onerror?.();
        this.over = true;
        this.error = req.error;
        this.onabort?.();
        return;
      }
      req.result = work();
      req.onsuccess?.();
      this.settle();
    }, 0);
    return req;
  }
  /** Over once nothing is pending after the handlers (and their promises) had their turn. */
  private settle() {
    setTimeout(() => {
      if (this.over || this.pending > 0) return;
      this.over = true;
      this.oncomplete?.();
    }, 0);
  }
}
class FakeIdb {
  /** How the next calls fail: at `open` ("throw", "error", "blocked", "hang"), or on a request ("put", ...). */
  fail: string | null = null;
  readonly dbs = new Map<string, Map<string, Map<string, unknown>>>();
  opened = 0;
  closed = 0;
  open(name: string) {
    this.opened += 1;
    if (this.fail === "throw") throw new Error("SecurityError");
    const req = new FakeRequest<unknown>();
    if (this.fail === "hang") return req;
    setTimeout(() => {
      if (this.fail === "error") return req.onerror?.();
      if (this.fail === "blocked") return req.onblocked?.();
      const fresh = !this.dbs.has(name);
      const stores = this.dbs.get(name) ?? new Map<string, Map<string, unknown>>();
      this.dbs.set(name, stores);
      req.result = {
        objectStoreNames: { contains: (store: string) => stores.has(store) },
        createObjectStore: (store: string) => stores.set(store, new Map()),
        transaction: (_names: string[], mode: string) => new FakeTransaction(this, stores, mode),
        close: () => {
          this.closed += 1;
        },
      };
      if (fresh) req.onupgradeneeded?.();
      req.onsuccess?.();
    }, 0);
    return req;
  }
  store(name: "sessions" | "photos") {
    return this.dbs.get(DB_NAME)?.get(name) ?? new Map<string, unknown>();
  }
}
const fake = () => {
  const idb = new FakeIdb();
  return { idb, as: idb as unknown as IDBFactory };
};

const NOW = 1_800_000_000_000;
const queue: QueueSnapshot = { v: 1, counter: 0, stopped: false, items: [] };
const record = (scope: string, over: Partial<SessionRecord> = {}): SessionRecord => ({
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
    expect(await store.save(mine)).toBe(true);
    expect(await store.load()).toEqual(mine);
    // A later save replaces it: there is one batch.
    const later = { ...mine, updatedAt: NOW + 5, defaultPlaceId: "place-1" };
    await store.save(later);
    expect(await store.load()).toEqual(later);
    // It is still there for a new visit.
    const again = await openSessionStore(MINE, { idb: as, now: () => NOW });
    expect(await again.load()).toEqual(later);
  });

  it("never returns, changes or deletes the batch of another scope", async () => {
    const { idb, as } = fake();
    const mine = await openSessionStore(MINE, { idb: as, now: () => NOW });
    const theirs = await openSessionStore(THEIRS, { idb: as, now: () => NOW });
    const otherHousehold = await openSessionStore("user-1:household-2", { idb: as });
    await mine.save(record(MINE, { serverSessionId: "mine" }));
    await mine.putBlob("item-1", jpeg("mine"));
    expect(await theirs.load()).toBeNull();
    expect(await otherHousehold.load()).toBeNull();
    expect((await theirs.loadBlobs()).size).toBe(0);
    // A record is only written under its own scope.
    expect(await theirs.save(record(MINE))).toBe(false);
    await theirs.save(record(THEIRS, { serverSessionId: "theirs" }));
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
    await store.save(record(MINE));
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
    await store.save(record(MINE));
    await store.putBlob("item-1", jpeg("a"));
    now = NOW + RETENTION_MS;
    expect(await store.load()).not.toBeNull(); // exactly a week: still there
    now = NOW + RETENTION_MS + 1;
    expect(await store.load()).toBeNull();
    expect(idb.store("sessions").size + idb.store("photos").size).toBe(0);
    expect(RETENTION_MS).toBe(7 * 24 * 60 * 60 * 1000);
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
    await mine.save(record(MINE));
    await mine.putBlob("item-1", jpeg("mine"));
    await theirs.save(record(THEIRS, { updatedAt: old }));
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
      await store.save(record(scope));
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
    expect(await store.save(record(MINE))).toBe(false);
    expect(await store.putBlob("item-1", jpeg("a"))).toBe(false);
    await expect(store.deleteBlob("item-1")).resolves.toBeUndefined();
    await expect(store.clear()).resolves.toBeUndefined();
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
    await store.save(record(MINE, { serverSessionId: "kept" }));
    idb.fail = "put";
    expect(await store.save(record(MINE, { serverSessionId: "lost" }))).toBe(false);
    expect(await store.putBlob("item-1", jpeg("a"))).toBe(false);
    idb.fail = "delete";
    await expect(store.deleteBlob("item-1")).resolves.toBeUndefined();
    await expect(store.clear()).resolves.toBeUndefined();
    expect(await purgeExpired({ idb: as, now: () => NOW + RETENTION_MS + 1 })).toBe(0);
    idb.fail = "clear";
    await expect(deleteAllSessions({ idb: as })).resolves.toBeUndefined();
    // The store works again once the device does, and what was kept is intact.
    idb.fail = null;
    expect((await store.load())?.serverSessionId).toBe("kept");
    expect((await store.loadBlobs()).size).toBe(0);
  });
});
