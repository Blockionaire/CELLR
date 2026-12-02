import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScanResult } from "@cellr/domain";
import { fake } from "./idb.testkit";
import type { AddedSummary, ReadItem } from "./queue";
import {
  openWriterLock,
  type LockManagerLike,
  type SessionRecord,
  type SessionStore,
  type WriterLock,
} from "./session-store";
import {
  applyRecovery,
  bulkSessionFor,
  BulkSession,
  NotWriterError,
  SAVE_DELAY_MS,
  type RecoveryApi,
  type TabChannel,
} from "./use-series";

/**
 * The Web Locks API as far as the lock uses it (one holder per name, waiters in order, `ifAvailable`, `steal`, a
 * wait that can be called off), and a BroadcastChannel between the tabs. `die()`: the tab holding the lock goes
 * away, and the browser frees the lock without that tab doing anything.
 */
function fakeLocks() {
  type Holder = { reject: (error: unknown) => void };
  let holder: Holder | null = null;
  const waiters: Array<() => void> = [];
  const next = () => waiters.shift()?.();
  const locks: LockManagerLike = {
    request(_name, options, callback) {
      return new Promise((resolve, reject) => {
        const grant = () => {
          const mine: Holder = { reject };
          holder = mine;
          void Promise.resolve(callback({})).then((value) => {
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
    die() {
      holder = null;
      next();
    },
  };
}

interface Browser {
  lock: (scope: string, tabId: string) => Promise<WriterLock>;
  channel: (name: string) => TabChannel | null;
  /** The tab that holds the lock is gone. */
  die: () => void;
  posted: unknown[];
}
/** One browser with several tabs. `channels: false`: one without BroadcastChannel. `lease`: one without Web Locks. */
function browser(over: { channels?: boolean; lease?: IDBFactory } = {}): Browser {
  const world = fakeLocks();
  const members = new Set<{ fn: ((m: unknown) => void) | null }>();
  const posted: unknown[] = [];
  return {
    lock: (scope, tabId) =>
      over.lease
        ? openWriterLock(scope, { tabId, locks: null, idb: over.lease, leaseMs: 400, beatMs: 20 })
        : openWriterLock(scope, { tabId, locks: world.locks }),
    channel: () => {
      if (over.channels === false) return null;
      const me = { fn: null as ((m: unknown) => void) | null };
      members.add(me);
      return {
        post: (message) => {
          posted.push(message);
          for (const other of members)
            if (other !== me) setTimeout(() => other.fn?.(JSON.parse(JSON.stringify(message))), 0);
        },
        listen: (fn) => {
          me.fn = fn;
        },
        close: () => void members.delete(me),
      };
    },
    die: world.die,
    posted,
  };
}
/** Lets promises, the stand-in timers and the in-memory store get on with it. */
const wait = (ms = 15) => new Promise((r) => setTimeout(r, ms));

/** What a device keeps, in memory: one record and its photos, with every call written down. Shared by its tabs. */
function device(over: { available?: boolean; putFails?: boolean } = {}) {
  const kept = {
    record: null as SessionRecord | null,
    blobs: new Map<string, File>(),
    calls: [] as string[],
    putFails: over.putFails ?? false,
  };
  const copy = () => kept.record && (JSON.parse(JSON.stringify(kept.record)) as SessionRecord);
  const store: SessionStore = {
    available: over.available ?? true,
    load: async () => copy(),
    peek: async () => copy(),
    loadBlobs: async () => new Map(kept.blobs),
    // as the real store: one revision further, unless the stored one is newer than the writer's
    save: async (record, by) => {
      const stored = kept.record?.rev ?? 0;
      if (stored > by.base) {
        kept.calls.push(`stale ${by.tabId}`);
        return { ok: false, reason: "stale", rev: stored };
      }
      kept.calls.push("save");
      const rev = Math.max(stored, by.base) + 1;
      kept.record = JSON.parse(
        JSON.stringify({ ...record, rev, tabId: by.tabId }),
      ) as SessionRecord;
      return { ok: true, rev };
    },
    putBlob: async (id, file) => {
      kept.calls.push(`put ${id}`);
      if (kept.putFails) return false;
      kept.blobs.set(id, file);
      return true;
    },
    deleteBlob: async (id) => {
      kept.calls.push(`delete ${id}`);
      kept.blobs.delete(id);
    },
    clear: async (base) => {
      if (base !== undefined && (kept.record?.rev ?? 0) > base) return false;
      kept.calls.push("clear");
      kept.record = null;
      kept.blobs.clear();
      return true;
    },
  };
  return { kept, store };
}

let images = 0;
const answer = (over: Partial<ScanResult> = {}): ScanResult => ({
  image: { id: `img-${++images}`, blurColor: null, width: 600, height: 800 },
  outcome: "new",
  facts: {
    producer: "Château Margaux",
    name: `Wine ${images}`,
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
  },
  matches: [],
  reason: null,
  labelCorners: null,
  ...over,
});

let files = 0;
const photo = () => new File([`photo-${++files}`], `photo-${files}.jpg`);
const tick = () => new Promise((r) => setTimeout(r, 0));

const SCOPE = "user-1:household-1";
let sessions = 0;
interface Over {
  openStore?: () => Promise<SessionStore>;
  scope?: string;
  /** The tabs of one browser: its locks and the channel between them. Without it the tab is alone. */
  browser?: Browser;
  recovery?: RecoveryApi | null;
  describeAdded?: (added: AddedSummary | null) => string;
  takeOverWaitMs?: number;
  handOverGraceMs?: number;
  recheckDelaysMs?: number[];
  recoveryTimeoutMs?: number;
}
/** A session (a tab) on a device; readings are answered by hand. */
function session(on: ReturnType<typeof device>, over: Over = {}) {
  const pending: Array<{
    file: File;
    item: ReadItem;
    resolve: (r: ScanResult) => void;
    reject: (e: unknown) => void;
  }> = [];
  const read = vi.fn(
    (file: File, item: ReadItem) =>
      new Promise<ScanResult>((resolve, reject) => pending.push({ file, item, resolve, reject })),
  );
  const tag = ++sessions;
  let ids = 0;
  let clock = 1_800_000_000_000;
  const s = new BulkSession({
    scope: over.scope ?? SCOPE,
    tabId: `tab-${tag}`,
    read,
    describe: (e) => (e instanceof NotWriterError ? "Open in another tab" : "No connection"),
    ...(over.describeAdded ? { describeAdded: over.describeAdded } : {}),
    openStore: over.openStore ?? (async () => on.store),
    openLock: (scope, tabId) =>
      over.browser
        ? over.browser.lock(scope, tabId)
        : openWriterLock(scope, { tabId, idb: null, locks: null }),
    channel: (name) => over.browser?.channel(name) ?? null,
    recovery: over.recovery ?? null,
    purge: async () => 0,
    now: () => (clock += 1000),
    saveDelayMs: 0,
    takeOverWaitMs: over.takeOverWaitMs ?? 50,
    handOverGraceMs: over.handOverGraceMs ?? 20,
    recheckDelaysMs: over.recheckDelaysMs ?? [],
    ...(over.recoveryTimeoutMs === undefined ? {} : { recoveryTimeoutMs: over.recoveryTimeoutMs }),
    queue: {
      preview: () => "blob:p",
      revoke: () => {},
      fingerprint: async (f) => f.text(),
      id: () => `s${tag}-item-${++ids}`,
    },
  });
  return { s, read, pending };
}

afterEach(() => vi.useRealTimers());

describe("a bulk session kept on the device", () => {
  it("starts loading, and is ready and empty when nothing was kept", async () => {
    const on = device();
    const { s } = session(on);
    expect(s.getState()).toMatchObject({ status: "loading", restored: null, durable: false });
    await s.open();
    expect(s.getState()).toMatchObject({
      status: "ready",
      restored: null,
      durable: true,
      defaultPlaceId: undefined,
      serverSessionId: null,
    });
    await s.flush();
    expect(on.kept.record).toBeNull();
  });

  it("writes a photo the moment it is added, and the batch after a short pause", async () => {
    const on = device();
    const { s, pending } = session(on);
    await s.open();
    await s.add([photo(), photo()]);
    await s.flush();
    const [a, b] = s.queue.items;
    expect([...on.kept.blobs.keys()]).toEqual([a!.id, b!.id]);
    expect(on.kept.record).toMatchObject({ v: 1, scope: SCOPE, serverSessionId: null });
    expect(on.kept.record!.queue.items.map((i) => i.status)).toEqual(["reading", "reading"]);
    // Read: the server has the photo, the device lets go of it.
    pending[0]!.resolve(answer());
    await tick();
    await s.flush();
    expect([...on.kept.blobs.keys()]).toEqual([b!.id]);
    expect(on.kept.record!.queue.items[0]).toMatchObject({ status: "ready" });
    // Failed: it may be tried again, so it stays. Removed: gone.
    pending[1]!.reject(new Error("offline"));
    await tick();
    await s.flush();
    expect([...on.kept.blobs.keys()]).toEqual([b!.id]);
    s.queue.remove(b!.id);
    await s.flush();
    expect(on.kept.blobs.size).toBe(0);
    expect(on.kept.record!.queue.items).toHaveLength(1);
    expect(on.kept.record!.updatedAt).toBeGreaterThan(on.kept.record!.startedAt);
  });

  it("waits for the queue to be quiet, then writes once", async () => {
    vi.useFakeTimers();
    const on = device();
    const made = new BulkSession({
      scope: SCOPE,
      read: () => new Promise<ScanResult>(() => {}),
      describe: () => "",
      openStore: async () => on.store,
      purge: async () => 0,
      queue: { preview: () => "blob:p", revoke: () => {}, fingerprint: async () => null },
    });
    await made.open();
    await made.add([photo()]);
    made.setDefaultPlaceId("place-1");
    made.setServerSessionId("server-1");
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1);
    expect(on.kept.calls.filter((c) => c === "save")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(on.kept.calls.filter((c) => c === "save")).toHaveLength(1);
    expect(on.kept.record).toMatchObject({
      defaultPlaceId: "place-1",
      serverSessionId: "server-1",
    });
    // Nothing changed: nothing is written again, also not by a flush.
    await made.flush();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 3);
    expect(on.kept.calls.filter((c) => c === "save")).toHaveLength(1);
    // Hidden or left before the pause is over: written at once.
    made.setDefaultPlaceId(null);
    await made.flush();
    expect(on.kept.record!.defaultPlaceId).toBeNull();
    expect(on.kept.calls.filter((c) => c === "save")).toHaveLength(2);
  });

  it("picks the batch up again after the tab went away, and sends nothing by itself", async () => {
    const on = device();
    const first = session(on);
    await first.s.open();
    const taken = [photo(), photo(), photo()];
    await first.s.add(taken);
    first.pending[0]!.resolve(answer());
    await tick();
    first.s.setDefaultPlaceId("place-1");
    first.s.setServerSessionId("server-1");
    first.s.queue.setQuantity(first.s.queue.items[0]!.id, 4);
    await first.s.flush();
    const before = first.s.queue.items;
    expect(before.map((i) => i.status)).toEqual(["ready", "reading", "reading"]);
    const startedAt = on.kept.record!.startedAt;

    // A new visit: another session on the same device.
    const second = session(on);
    await second.s.open();
    expect(second.s.getState()).toMatchObject({
      status: "ready",
      restored: { items: 3 },
      defaultPlaceId: "place-1",
      serverSessionId: "server-1",
      durable: true,
    });
    const after = second.s.queue.items;
    expect(after.map((i) => i.status)).toEqual(["ready", "paused", "paused"]);
    expect(after.map((i) => i.id)).toEqual(before.map((i) => i.id));
    expect(after.map((i) => i.addKey)).toEqual(before.map((i) => i.addKey));
    expect(after[0]!.quantity).toBe(4);
    expect(second.s.queue.paused).toBe(true);
    await tick();
    expect(second.read).not.toHaveBeenCalled();
    // The batch as it came back is written (the interrupted readings are paused now), under the same start.
    await second.s.flush();
    expect(on.kept.record!.queue.items.map((i) => i.status)).toEqual(["ready", "paused", "paused"]);
    expect(on.kept.record!.startedAt).toBe(startedAt);
    // The person resumes: the same photos, under the same keys.
    expect(second.s.queue.resume()).toBe(2);
    expect(second.read.mock.calls.map((c) => [c[0], c[1].addKey])).toEqual([
      [taken[1], before[1]!.addKey],
      [taken[2], before[2]!.addKey],
    ]);
    second.s.dismissRestored();
    expect(second.s.getState().restored).toBeNull();
  });

  it("a photo taken while the store is still opening is kept, and comes after the restored ones", async () => {
    const on = device();
    const first = session(on);
    await first.s.open();
    await first.s.add([photo()]);
    first.pending[0]!.resolve(answer());
    await tick();
    await first.s.flush();

    let opened!: (store: SessionStore) => void;
    const second = session(on, {
      openStore: () => new Promise<SessionStore>((resolve) => (opened = resolve)),
    });
    const opening = second.s.open();
    const taken = photo();
    const adding = second.s.add([taken]);
    await tick();
    expect(second.s.getState().status).toBe("loading");
    expect(second.s.queue.items).toHaveLength(0);
    opened(on.store);
    await opening;
    expect(await adding).toEqual({ added: 1, refused: 0 });
    expect(second.s.queue.items.map((i) => [i.n, i.status])).toEqual([
      [1, "ready"],
      [2, "reading"],
    ]);
    expect(second.read.mock.calls[0]![0]).toBe(taken);
    await second.s.flush();
    expect(on.kept.blobs.get(second.s.queue.items[1]!.id)).toBe(taken);
    expect(on.kept.record!.queue.items).toHaveLength(2);
  });

  it("opens once, however often it is mounted", async () => {
    const on = device();
    const openStore = vi.fn(async () => on.store);
    const { s } = session(on, { openStore });
    const leave = s.connect();
    leave();
    const leaveAgain = s.connect(); // React StrictMode mounts twice
    await s.open();
    await tick();
    expect(openStore).toHaveBeenCalledTimes(1);
    // The first leave did not let go of the session: it still takes photos.
    expect(await s.add([photo()])).toEqual({ added: 1, refused: 0 });
    expect(s.queue.items).toHaveLength(1);
    // Leaving for good writes what is pending.
    leaveAgain();
    leaveAgain();
    await tick();
    await s.flush();
    expect(on.kept.record!.queue.items).toHaveLength(1);
  });

  it("a photo whose item no longer needs it is deleted when the batch is restored", async () => {
    const on = device();
    const first = session(on);
    await first.s.open();
    await first.s.add([photo()]);
    await first.s.flush();
    const id = first.s.queue.items[0]!.id;
    // The answer came and was written, but the tab went away before the photo was deleted; and a photo was
    // written whose batch never was.
    first.pending[0]!.resolve(answer());
    await tick();
    await first.s.flush();
    on.kept.blobs.set(id, photo());
    on.kept.blobs.set("left-behind", photo());
    const second = session(on);
    await second.s.open();
    await second.s.flush();
    expect(on.kept.blobs.size).toBe(0);
    expect(second.s.queue.items[0]).toMatchObject({ status: "ready", file: null });
  });

  it("a restored photo that is gone from the device is failed and said so", async () => {
    const on = device();
    const first = session(on);
    await first.s.open();
    await first.s.add([photo()]);
    await first.s.flush();
    on.kept.blobs.clear();
    const second = session(on);
    await second.s.open();
    expect(second.s.queue.items[0]).toMatchObject({ status: "failed", photoLost: true });
    expect(second.s.getState().restored).toEqual({ items: 1 });
    expect(second.read).not.toHaveBeenCalled();
  });

  it("a new batch clears the device, and keeps where the bottles go", async () => {
    const on = device();
    const { s, pending } = session(on);
    await s.open();
    await s.add([photo(), photo()]);
    s.setDefaultPlaceId("place-1");
    s.setServerSessionId("server-1");
    await s.flush();
    expect(s.reset()).toBe(false); // still reading
    expect(on.kept.record).not.toBeNull();
    pending[0]!.resolve(answer());
    pending[1]!.reject(new Error("x"));
    await tick();
    expect(s.reset()).toBe(true);
    await s.flush();
    expect(s.queue.items).toEqual([]);
    expect(on.kept.record).toBeNull();
    expect(on.kept.blobs.size).toBe(0);
    expect(s.getState()).toMatchObject({
      defaultPlaceId: "place-1",
      serverSessionId: null,
      restored: null,
    });
    // The next batch is kept again, with that place.
    await s.add([photo()]);
    await s.flush();
    expect(on.kept.record).toMatchObject({ defaultPlaceId: "place-1", serverSessionId: null });
    expect(on.kept.blobs.size).toBe(1);
  });

  it("a stored batch it does not understand is cleared, and the scanner starts clean", async () => {
    const on = device();
    on.kept.record = {
      v: 1,
      scope: SCOPE,
      rev: 3,
      tabId: null,
      serverSessionId: "server-1",
      startedAt: 1,
      updatedAt: 2,
      defaultPlaceId: "place-1",
      queue: { v: 99, counter: 0, stopped: false, items: [] } as never,
    };
    on.kept.blobs.set("x", photo());
    const { s } = session(on);
    await s.open();
    await s.flush();
    expect(s.getState()).toMatchObject({ status: "ready", restored: null, serverSessionId: null });
    expect(on.kept.record).toBeNull();
    expect(on.kept.blobs.size).toBe(0);
    expect(await s.add([photo()])).toEqual({ added: 1, refused: 0 });
  });

  it("works without a store: nothing is kept, nothing breaks", async () => {
    for (const openStore of [
      async () => device({ available: false }).store,
      async () => {
        throw new Error("no storage here");
      },
    ]) {
      const on = device();
      const { s, read, pending } = session(on, { openStore });
      await s.open();
      expect(s.getState()).toMatchObject({ status: "ready", durable: false, restored: null });
      expect(await s.add([photo()])).toEqual({ added: 1, refused: 0 });
      expect(read).toHaveBeenCalledTimes(1);
      pending[0]!.resolve(answer());
      await tick();
      s.setDefaultPlaceId("place-1");
      await s.flush();
      expect(s.reset()).toBe(true);
      expect(on.kept.calls).toEqual([]);
    }
  });

  it("a photo the device cannot keep is still read; only it cannot be resumed", async () => {
    const on = device({ putFails: true });
    const { s, read } = session(on);
    await s.open();
    await s.add([photo()]);
    await s.flush();
    expect(read).toHaveBeenCalledTimes(1);
    expect(on.kept.blobs.size).toBe(0);
    expect(on.kept.record!.queue.items).toHaveLength(1);
    const second = session(on);
    await second.s.open();
    expect(second.s.queue.items[0]).toMatchObject({ status: "failed", photoLost: true });
  });

  it("the batch of another scope is its own", async () => {
    const mine = device();
    const { s } = session(mine);
    await s.open();
    await s.add([photo()]);
    await s.flush();
    expect(mine.kept.record!.scope).toBe(SCOPE);
    const scopes: string[] = [];
    const asked = new BulkSession({
      scope: "user-1:household-2",
      read: async () => answer(),
      describe: () => "",
      purge: async () => 0,
      openStore: async (scope) => {
        scopes.push(scope);
        return device().store;
      },
    });
    await asked.open();
    expect(scopes).toEqual(["user-1:household-2"]);
    expect(asked.queue.items).toEqual([]);
  });

  it("says what the browser says about the connection", async () => {
    const on = device();
    const { s } = session(on);
    const listeners = new Map<string, () => void>();
    vi.stubGlobal("window", {
      addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
      removeEventListener: (type: string) => listeners.delete(type),
    });
    vi.stubGlobal("navigator", { onLine: false });
    try {
      const leave = s.connect();
      expect(s.getState().online).toBe(false);
      vi.stubGlobal("navigator", { onLine: true });
      listeners.get("online")!();
      expect(s.getState().online).toBe(true);
      expect([...listeners.keys()].sort()).toEqual(["focus", "offline", "online", "pagehide"]);
      // Leaving the page writes what is pending, at once.
      await s.open();
      await s.add([photo()]);
      listeners.get("pagehide")!();
      await tick();
      expect(on.kept.record!.queue.items).toHaveLength(1);
      leave();
      expect(listeners.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/** What the server still knows, scripted; every question it is asked is written down. */
function server(
  over: {
    items?: (sessionId: string, asked: number) => ReturnType<RecoveryApi["items"]>;
    adds?: RecoveryApi["adds"];
  } = {},
) {
  const asked = { items: [] as string[], adds: [] as string[][] };
  const api: RecoveryApi = {
    items: async (sessionId) => {
      asked.items.push(sessionId);
      return over.items
        ? over.items(sessionId, asked.items.length)
        : { status: "open", pending: 0, items: [] };
    },
    adds: async (keys) => {
      asked.adds.push(keys);
      return over.adds ? over.adds(keys) : [];
    },
  };
  return { api, asked };
}

/** A batch left behind by a tab that went away: photo 1 read, photos 2 and 3 on their way to the server. */
async function interrupted(on: ReturnType<typeof device>) {
  const first = session(on);
  await first.s.open();
  const taken = [photo(), photo(), photo()];
  await first.s.add(taken);
  first.pending[0]!.resolve(answer());
  await tick();
  first.s.setServerSessionId("server-1");
  await first.s.flush();
  const items = first.s.queue.items;
  expect(items.map((i) => i.status)).toEqual(["ready", "reading", "reading"]);
  return { taken, items, keys: items.map((i) => i.addKey) };
}

describe("two tabs on one batch", () => {
  it("both open it; only the first writes, and the second says so and changes nothing", async () => {
    const on = device();
    const net = browser();
    const a = session(on, { browser: net });
    await a.s.open();
    await a.s.add([photo(), photo()]);
    a.pending[0]!.resolve(answer());
    await tick();
    await a.s.flush();
    expect(a.s.getState()).toMatchObject({ role: "writer", readerReason: null });

    const b = session(on, { browser: net });
    expect(b.s.getState().role).toBe("unknown");
    await b.s.open();
    expect(b.s.getState()).toMatchObject({
      status: "ready",
      role: "reader",
      readerReason: "other-tab",
      restored: { items: 2 },
    });
    // It shows the batch as stored (a photo still being read elsewhere is not "being read" here).
    expect(b.s.queue.items.map((i) => i.status)).toEqual(["ready", "paused"]);
    const calls = on.kept.calls.length;
    const rev = on.kept.record!.rev;

    // A photo taken in the reader tab is refused out loud, not held in a tab that may not keep it.
    expect(await b.s.add([photo()])).toEqual({ added: 0, refused: 1, reason: "not-writer" });
    // Nothing the screen may call changes anything, sends anything or starts an add.
    const [one, two] = b.s.queue.items;
    expect(b.s.queue.resume()).toBe(0);
    expect(await b.s.resume()).toBe(0);
    expect(b.s.queue.retry(two!.id)).toBe(false);
    expect(b.s.queue.beginAdd(one!.id)).toBe(false);
    expect(b.s.queue.finish(one!.id, "Added")).toBe(false);
    expect(b.s.queue.setQuantity(one!.id, 6)).toBe(false);
    expect(b.s.queue.skip(two!.id)).toBe(false);
    b.s.queue.remove(two!.id);
    expect(b.s.reset()).toBe(false);
    b.s.setDefaultPlaceId("place-9");
    b.s.setServerSessionId("server-9");
    await b.s.flush();
    await wait();
    expect(b.read).not.toHaveBeenCalled();
    expect(b.s.queue.items.map((i) => i.status)).toEqual(["ready", "paused"]);
    expect(on.kept.calls).toHaveLength(calls);
    expect(on.kept.record).toMatchObject({ rev, tabId: a.s.tabId, serverSessionId: null });
    a.s.dispose();
    b.s.dispose();
  });

  it("the reader follows what the writer saves", async () => {
    const on = device();
    const net = browser();
    const a = session(on, { browser: net });
    const b = session(on, { browser: net });
    await a.s.open();
    await b.s.open();
    expect(b.s.queue.items).toHaveLength(0);
    await a.s.add([photo()]);
    a.s.setDefaultPlaceId("place-1");
    await a.s.flush();
    await wait();
    expect(b.s.queue.items.map((i) => i.status)).toEqual(["paused"]);
    expect(b.s.getState()).toMatchObject({ role: "reader", defaultPlaceId: "place-1" });
    a.pending[0]!.resolve(answer({ outcome: "new" }));
    await tick();
    await a.s.flush();
    await wait();
    expect(b.s.queue.items.map((i) => i.status)).toEqual(["ready"]);
    expect(b.s.queue.items[0]!.result).toEqual(a.s.queue.items[0]!.result);
    // The writer starts a new batch: the reader's is empty too.
    a.s.queue.skip(a.s.queue.items[0]!.id);
    expect(a.s.reset()).toBe(true);
    await a.s.flush();
    await wait();
    expect(b.s.queue.items).toHaveLength(0);
    expect(b.read).not.toHaveBeenCalled();
    a.s.dispose();
    b.s.dispose();
  });

  it("taking over: the writer finishes what it was sending, saves, and becomes the reader", async () => {
    const on = device();
    const net = browser();
    const a = session(on, { browser: net, handOverGraceMs: 500 });
    await a.s.open();
    await a.s.add([photo(), photo()]);
    a.pending[0]!.resolve(answer());
    await tick();
    await a.s.flush();
    const b = session(on, { browser: net, takeOverWaitMs: 2000 });
    await b.s.open();
    expect(b.s.getState().role).toBe("reader");

    const taking = b.s.takeOver();
    await wait();
    // Photo 2 is still on its way (it was paid for): the writer waits for it before it lets go.
    expect(b.s.getState()).toMatchObject({ role: "reader", takingOver: true });
    expect(a.s.getState().role).toBe("writer");
    a.pending[1]!.resolve(answer());
    expect(await taking).toBe(true);
    expect(b.s.getState()).toMatchObject({ role: "writer", readerReason: null, takingOver: false });
    // The new writer has both answers, and read nothing itself.
    expect(b.s.queue.items.map((i) => i.status)).toEqual(["ready", "ready"]);
    expect(b.read).not.toHaveBeenCalled();
    await wait();
    expect(a.s.getState()).toMatchObject({ role: "reader", readerReason: "handed-over" });
    expect(a.s.queue.items.map((i) => i.status)).toEqual(["ready", "ready"]);
    expect(await a.s.add([photo()])).toEqual({ added: 0, refused: 1, reason: "not-writer" });

    // Now the other way round is what holds: B writes, A follows.
    expect(await b.s.add([photo()])).toEqual({ added: 1, refused: 0 });
    await b.s.flush();
    await wait();
    expect(a.s.queue.items).toHaveLength(3);
    expect(on.kept.record!.tabId).toBe(b.s.tabId);
    expect(a.read).toHaveBeenCalledTimes(2);
    expect(b.read).toHaveBeenCalledTimes(1);
    // …and the batch can be taken back.
    b.pending[0]!.resolve(answer());
    expect(await a.s.takeOver()).toBe(true);
    await wait();
    expect([a.s.getState().role, b.s.getState().role]).toEqual(["writer", "reader"]);
    expect(a.s.queue.items.map((i) => i.status)).toEqual(["ready", "ready", "ready"]);
    a.s.dispose();
    b.s.dispose();
  });

  it("taking over does not wait for ever: a reading that is not back in time comes over paused, never re-sent", async () => {
    const on = device();
    const net = browser();
    const a = session(on, { browser: net, handOverGraceMs: 20 });
    await a.s.open();
    await a.s.add([photo()]);
    await a.s.flush();
    const b = session(on, { browser: net, takeOverWaitMs: 2000 });
    await b.s.open();
    expect(await b.s.takeOver()).toBe(true);
    expect(b.s.queue.items.map((i) => i.status)).toEqual(["paused"]);
    expect(b.s.queue.paused).toBe(true);
    // The answer arrives in the tab that handed over: it is no longer that tab's batch, and nothing is written.
    const saves = on.kept.calls.filter((c) => c === "save").length;
    a.pending[0]!.resolve(answer());
    await wait();
    expect(a.s.getState().role).toBe("reader");
    await a.s.flush();
    expect(on.kept.calls.filter((c) => c === "save").length).toBe(saves + 1); // B's own restore, nothing of A's
    expect(on.kept.record!.tabId).toBe(b.s.tabId);
    expect(b.read).not.toHaveBeenCalled();
    a.s.dispose();
    b.s.dispose();
  });

  it("the writer's tab dies: the reader becomes the writer by itself, and sends nothing", async () => {
    const on = device();
    const net = browser();
    const a = session(on, { browser: net });
    await a.s.open();
    await a.s.add([photo(), photo()]);
    a.pending[0]!.resolve(answer());
    await tick();
    await a.s.flush();
    const b = session(on, { browser: net });
    await b.s.open();
    expect(b.s.getState().role).toBe("reader");
    net.die(); // tab A is gone; nothing of it runs any more
    await wait();
    expect(b.s.getState()).toMatchObject({ role: "writer", readerReason: null });
    expect(b.s.queue.items.map((i) => i.status)).toEqual(["ready", "paused"]);
    expect(b.read).not.toHaveBeenCalled();
    // It writes from where the dead tab left the batch.
    expect(await b.s.add([photo()])).toEqual({ added: 1, refused: 0 });
    await b.s.flush();
    expect(on.kept.record).toMatchObject({ tabId: b.s.tabId });
    expect(on.kept.record!.queue.items).toHaveLength(3);
    b.s.dispose();
  });

  it("a writer that does not answer (frozen, or no channel between the tabs) has the lock taken from it", async () => {
    const on = device();
    const net = browser({ channels: false });
    const a = session(on, { browser: net });
    await a.s.open();
    await a.s.add([photo()]);
    a.pending[0]!.resolve(answer());
    await tick();
    await a.s.flush();
    const b = session(on, { browser: net, takeOverWaitMs: 30 });
    await b.s.open();
    expect(b.s.getState().role).toBe("reader");
    expect(await b.s.takeOver()).toBe(true);
    expect(b.s.getState().role).toBe("writer");
    await wait();
    // The tab it was taken from is told by the browser, steps back, and writes nothing more.
    expect(a.s.getState()).toMatchObject({ role: "reader", readerReason: "handed-over" });
    const before = JSON.stringify(on.kept.record);
    a.s.setDefaultPlaceId("place-a");
    expect(await a.s.add([photo()])).toMatchObject({ added: 0, reason: "not-writer" });
    await a.s.flush();
    expect(JSON.stringify(on.kept.record)).toBe(before);
    a.s.dispose();
    b.s.dispose();
  });

  it("saves interleaved (the lock failed): the older one is refused and said, never a silent overwrite", async () => {
    const on = device();
    // A lock that tells every tab it is the writer: the second line of defence has to hold on its own.
    const broken = (): WriterLock => ({
      kind: "web-locks",
      acquire: async (how) => how === "try",
      release: async () => undefined,
      held: () => true,
      onLost: () => undefined,
    });
    const a = session(on, { browser: { ...browser(), lock: async () => broken() } });
    const b = session(on, { browser: { ...browser(), lock: async () => broken() } });
    await a.s.open();
    await b.s.open();
    expect([a.s.getState().role, b.s.getState().role]).toEqual(["writer", "writer"]);
    await a.s.add([photo()]);
    a.s.setDefaultPlaceId("place-a");
    await a.s.flush();
    expect(on.kept.record).toMatchObject({ rev: 1, tabId: a.s.tabId });
    await b.s.add([photo(), photo()]);
    b.s.setDefaultPlaceId("place-b");
    await b.s.flush();
    await wait();
    // B wrote from an older revision than the stored one: refused, and B says it is not the writer.
    expect(on.kept.calls).toContain(`stale ${b.s.tabId}`);
    expect(on.kept.record).toMatchObject({ rev: 1, tabId: a.s.tabId, defaultPlaceId: "place-a" });
    expect(on.kept.record!.queue.items).toHaveLength(1);
    expect(b.s.getState()).toMatchObject({ role: "reader", readerReason: "superseded" });
    // …and shows the stored batch, not its own.
    expect(b.s.queue.items.map((i) => i.id)).toEqual(a.s.queue.items.map((i) => i.id));
    // A goes on writing, from its own revision.
    a.s.setDefaultPlaceId(null);
    await a.s.flush();
    expect(on.kept.record).toMatchObject({ rev: 2, tabId: a.s.tabId, defaultPlaceId: null });
    a.s.dispose();
    b.s.dispose();
  });

  it("without Web Locks (a lease in IndexedDB): one writes, and the other takes over when it leaves or asks", async () => {
    const on = device();
    const net = browser({ lease: fake().as });
    const a = session(on, { browser: net });
    const b = session(on, { browser: net, takeOverWaitMs: 2000 });
    await a.s.open();
    await b.s.open();
    expect([a.s.getState().role, b.s.getState().role]).toEqual(["writer", "reader"]);
    await a.s.add([photo()]);
    a.pending[0]!.resolve(answer());
    await tick();
    await a.s.flush();
    expect(await b.s.add([photo()])).toMatchObject({ added: 0, reason: "not-writer" });
    // Asked: the writer hands over, and the waiting tab finds the lease free at its next look.
    expect(await b.s.takeOver()).toBe(true);
    await wait(60);
    expect([a.s.getState().role, b.s.getState().role]).toEqual(["reader", "writer"]);
    expect(b.s.queue.items.map((i) => i.status)).toEqual(["ready"]);
    // The writer leaves the scanner: the other tab becomes the writer by itself.
    b.s.dispose();
    await wait(120);
    expect(a.s.getState()).toMatchObject({ role: "writer", readerReason: null });
    expect(a.read).toHaveBeenCalledTimes(1);
    a.s.dispose();
    await wait(30);
  });
});

describe("an answer that arrives after the scanner was left", () => {
  it("is applied and saved although no screen is there; then the session ends and lets the batch go", async () => {
    const on = device();
    const net = browser();
    const { s, pending, read } = session(on, { browser: net });
    const leave = s.connect();
    await s.open();
    await s.add([photo()]);
    await s.flush();
    expect(on.kept.record!.queue.items.map((i) => i.status)).toEqual(["reading"]);
    leave(); // the person navigates away inside the app
    await wait();
    expect(s.isClosed).toBe(false); // the reading is on its way: the session waits for it
    const result = answer();
    pending[0]!.resolve(result);
    await wait();
    expect(on.kept.record!.queue.items[0]).toMatchObject({ status: "ready", result });
    expect(on.kept.blobs.size).toBe(0); // read: the photo is no longer kept on the device
    expect(s.isClosed).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
    // Coming back finds it read, as the writer (the lock was let go), and pays for nothing.
    const back = session(on, { browser: net });
    await back.s.open();
    expect(back.s.getState()).toMatchObject({ role: "writer", restored: { items: 1 } });
    expect(back.s.queue.items[0]).toMatchObject({ status: "ready", result });
    expect(back.read).not.toHaveBeenCalled();
    back.s.dispose();
  });

  it("a reading that fails after the scanner was left is kept as failed, to try again when asked", async () => {
    const on = device();
    const { s, pending } = session(on);
    const leave = s.connect();
    await s.open();
    await s.add([photo()]);
    leave();
    await wait();
    pending[0]!.reject(new Error("offline"));
    await wait();
    expect(on.kept.record!.queue.items[0]).toMatchObject({ status: "failed" });
    expect(on.kept.blobs.size).toBe(1);
    expect(s.isClosed).toBe(true);
  });

  it("nothing new is sent without a screen: photos still waiting come back paused", async () => {
    const on = device();
    const { s, pending, read } = session(on);
    const leave = s.connect();
    await s.open();
    await s.add([photo(), photo(), photo()]); // two at a time: the third waits
    expect(read).toHaveBeenCalledTimes(2);
    leave();
    await wait();
    pending[0]!.resolve(answer());
    pending[1]!.resolve(answer());
    await wait();
    expect(read).toHaveBeenCalledTimes(2);
    expect(s.isClosed).toBe(true);
    expect(on.kept.blobs.size).toBe(1);
    const back = session(on);
    await back.s.open();
    expect(back.s.queue.items.map((i) => i.status)).toEqual(["ready", "ready", "paused"]);
    await wait();
    expect(back.read).not.toHaveBeenCalled();
    back.s.dispose();
  });

  it("the screen comes back while a reading is still on its way: the same batch goes on", async () => {
    const on = device();
    const { s, pending, read } = session(on);
    const leave = s.connect();
    await s.open();
    await s.add([photo(), photo(), photo()]);
    leave();
    await wait();
    pending[0]!.resolve(answer());
    await wait();
    expect(read).toHaveBeenCalledTimes(2); // the third is held back, unsent
    const leaveAgain = s.connect();
    await wait();
    expect(s.isClosed).toBe(false);
    expect(read).toHaveBeenCalledTimes(3);
    pending[1]!.resolve(answer());
    pending[2]!.resolve(answer());
    await wait();
    expect(s.queue.items.map((i) => i.status)).toEqual(["ready", "ready", "ready"]);
    leaveAgain();
    await wait();
    expect(s.isClosed).toBe(true);
    expect(on.kept.record!.queue.items.map((i) => i.status)).toEqual(["ready", "ready", "ready"]);
  });

  it("a session that is let go at once (not left) writes what it has and frees the batch", async () => {
    const on = device();
    const net = browser();
    const a = session(on, { browser: net });
    await a.s.open();
    await a.s.add([photo()]);
    a.s.dispose();
    await wait();
    expect(on.kept.record!.queue.items.map((i) => i.status)).toEqual(["reading"]);
    const b = session(on, { browser: net });
    await b.s.open();
    expect(b.s.getState().role).toBe("writer");
    b.s.dispose();
  });
});

describe("picking a batch up: what the server already answered is not paid for again", () => {
  it("the server's answers are applied before anything is left paused, and nothing is read", async () => {
    const on = device();
    const { keys, items } = await interrupted(on);
    const kept = answer({ outcome: "new" });
    const net = server({
      items: async () => ({
        status: "open",
        pending: 0,
        items: [
          { item: keys[0]!, readings: 1, result: items[0]!.result },
          { item: keys[1]!, readings: 1, result: kept },
          { item: keys[2]!, readings: 1, result: null },
        ],
      }),
    });
    const { s, read, pending } = session(on, { recovery: net.api });
    await s.open();
    expect(net.asked.items).toEqual(["server-1"]);
    expect(s.queue.items.map((i) => i.status)).toEqual(["ready", "ready", "paused"]);
    expect(s.queue.items[1]).toMatchObject({ result: kept, error: null, reviewed: false });
    expect(s.getState()).toMatchObject({
      restored: { items: 3 },
      recovered: { readings: 1, adds: 0 },
      serverSessionId: "server-1",
    });
    await wait();
    expect(read).not.toHaveBeenCalled();
    // The recovered photo is no longer kept on the device; the batch is stored as it now is.
    await s.flush();
    expect([...on.kept.blobs.keys()]).toEqual([items[2]!.id]);
    expect(on.kept.record!.queue.items.map((i) => i.status)).toEqual(["ready", "ready", "paused"]);
    // Only the photo the server never answered is sent, and only when the person resumes.
    expect(await s.resume()).toBe(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0]![1].addKey).toBe(keys[2]);
    pending[0]!.resolve(answer());
    await tick();
    s.dispose();
  });

  it("without an answer on the server the photos stay paused, exactly as before", async () => {
    const on = device();
    const { keys } = await interrupted(on);
    const net = server({
      items: async () => ({
        status: "open",
        pending: 0,
        items: keys.map((item) => ({ item, readings: 1, result: null })),
      }),
    });
    const { s, read } = session(on, { recovery: net.api });
    await s.open();
    expect(s.queue.items.map((i) => i.status)).toEqual(["ready", "paused", "paused"]);
    expect(s.getState()).toMatchObject({ recovered: null, serverSessionId: "server-1" });
    expect(s.queue.paused).toBe(true);
    await wait();
    expect(read).not.toHaveBeenCalled();
    s.dispose();
  });

  it("the server's session is gone or closed: the batch goes on here, the stale id is dropped, nothing is read", async () => {
    const answers: Array<Awaited<ReturnType<RecoveryApi["items"]>>> = [
      "gone",
      { status: "expired", pending: 0, items: [] },
    ];
    for (const gone of answers) {
      const on = device();
      await interrupted(on);
      const net = server({ items: async () => gone });
      const { s, read } = session(on, { recovery: net.api });
      await s.open();
      expect(s.getState()).toMatchObject({ serverSessionId: null, restored: { items: 3 } });
      expect(s.queue.items.map((i) => i.status)).toEqual(["ready", "paused", "paused"]);
      await s.flush();
      expect(on.kept.record!.serverSessionId).toBeNull();
      await wait();
      expect(read).not.toHaveBeenCalled();
      s.dispose();
    }
  });

  it("a server that fails or does not answer in time does not hold the batch up: it is restored as stored", async () => {
    for (const items of [
      async () => Promise.reject(new Error("offline")),
      () => new Promise<never>(() => {}),
    ]) {
      const on = device();
      await interrupted(on);
      const { s, read } = session(on, {
        recovery: server({ items }).api,
        recoveryTimeoutMs: 20,
      });
      await s.open();
      expect(s.getState()).toMatchObject({ serverSessionId: "server-1", recovered: null });
      expect(s.queue.items.map((i) => i.status)).toEqual(["ready", "paused", "paused"]);
      expect(read).not.toHaveBeenCalled();
      s.dispose();
    }
  });

  it("a batch that never had a server session, or has nothing unanswered, asks nothing", async () => {
    const on = device();
    const first = session(on);
    await first.s.open();
    await first.s.add([photo()]);
    await first.s.flush();
    const net = server();
    const { s } = session(on, { recovery: net.api });
    await s.open();
    expect(net.asked).toEqual({ items: [], adds: [] });
    expect(s.queue.items.map((i) => i.status)).toEqual(["paused"]);
    expect(await s.recover()).toBe(0);
    s.dispose();
  });

  it("the server was still reading when the batch was picked up: its answer is fetched a moment later, unpaid", async () => {
    const on = device();
    const { keys } = await interrupted(on);
    const late = answer();
    const net = server({
      items: async (_id, asked) => ({
        status: "open",
        pending: asked === 1 ? 1 : 0,
        items: [{ item: keys[1]!, readings: 1, result: asked === 1 ? null : late }],
      }),
    });
    const { s, read } = session(on, { recovery: net.api, recheckDelaysMs: [30] });
    await s.open();
    expect(s.queue.items.map((i) => i.status)).toEqual(["ready", "paused", "paused"]);
    await wait(80);
    expect(net.asked.items).toEqual(["server-1", "server-1"]);
    expect(s.queue.items.map((i) => i.status)).toEqual(["ready", "ready", "paused"]);
    expect(s.queue.items[1]!.result).toEqual(late);
    expect(s.getState().recovered).toEqual({ readings: 1, adds: 0 });
    expect(read).not.toHaveBeenCalled();
    await s.flush();
    expect(on.kept.record!.queue.items.map((i) => i.status)).toEqual(["ready", "ready", "paused"]);
    s.dispose();
  });

  it("an answer lost on the way back (the reading failed here, the server had settled it) is not read again", async () => {
    const on = device();
    const lost = answer();
    let key = "";
    const net = server({
      items: async () => ({
        status: "open",
        pending: 0,
        items: [{ item: key, readings: 1, result: lost }],
      }),
    });
    const { s, read, pending } = session(on, { recovery: net.api });
    await s.open();
    await s.add([photo()]);
    s.setServerSessionId("server-1");
    key = s.queue.items[0]!.addKey;
    pending[0]!.reject(new Error("connection dropped")); // the server answered; the answer never arrived
    await tick();
    expect(s.queue.items[0]).toMatchObject({ status: "failed" });
    // "Try again" asks the server first: the answer is there, so nothing is sent.
    expect(await s.retry(s.queue.items[0]!.id)).toBe(false);
    expect(s.queue.items[0]).toMatchObject({ status: "ready", result: lost, error: null });
    expect(read).toHaveBeenCalledTimes(1);
    await s.flush();
    expect(on.kept.record!.queue.items[0]).toMatchObject({ status: "ready" });
    expect(on.kept.blobs.size).toBe(0);
    s.dispose();
  });

  it("a retry the server has no answer for is sent, once, as asked", async () => {
    const on = device();
    const net = server();
    const { s, read, pending } = session(on, { recovery: net.api });
    await s.open();
    await s.add([photo()]);
    s.setServerSessionId("server-1");
    pending[0]!.reject(new Error("offline"));
    await tick();
    expect(await s.retry(s.queue.items[0]!.id)).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
    expect(net.asked.items).toEqual(["server-1"]);
    s.dispose();
  });

  it("recovering leaves what the person did meanwhile alone", async () => {
    const on = device();
    const { keys, items } = await interrupted(on);
    let release: (v: Awaited<ReturnType<RecoveryApi["items"]>>) => void = () => {};
    const late = answer();
    const net = server({
      items: (_id, asked) =>
        asked === 1
          ? Promise.resolve({ status: "open", pending: 0, items: [] })
          : new Promise((resolve) => (release = resolve)),
    });
    const { s, read } = session(on, { recovery: net.api, recoveryTimeoutMs: 500 });
    await s.open();
    const recovering = s.recover();
    await tick();
    // While the server is asked, the person sets how many bottles photo 1 stands for.
    expect(s.queue.setQuantity(items[0]!.id, 6)).toBe(true);
    release({ status: "open", pending: 0, items: [{ item: keys[2]!, readings: 1, result: late }] });
    expect(await recovering).toBe(1);
    expect(s.queue.items.map((i) => i.status)).toEqual(["ready", "paused", "ready"]);
    expect(s.queue.items[0]!.quantity).toBe(6);
    expect(read).not.toHaveBeenCalled();
    s.dispose();
  });
});

describe("picking a batch up: bottles that were already added", () => {
  /** A batch whose only photo was read and approved; the tab went away while its bottles were being added. */
  async function adding(on: ReturnType<typeof device>) {
    const first = session(on);
    await first.s.open();
    await first.s.add([photo()]);
    first.pending[0]!.resolve(
      answer({
        outcome: "found",
        matches: [
          {
            wine: {
              id: "wine-1",
              producer: "Château Margaux",
              name: "Pavillon Rouge",
              type: "red",
              countryCode: "FR",
              region: null,
            },
            score: 0.98,
          },
        ],
      }),
    );
    await tick();
    const item = first.s.queue.items[0]!;
    expect(first.s.queue.beginAdd(item.id)).toBe(true); // the add was sent…
    await first.s.flush(); // …and the tab went away before its answer
    return item;
  }
  const added = {
    wine: {
      id: "wine-1",
      producer: "Château Margaux",
      name: "Pavillon Rouge",
      type: "red" as const,
      countryCode: "FR",
      region: null,
    },
    vintageId: "vintage-1",
    year: 2015,
    bottleIds: ["b1", "b2", "b3"],
    placed: 2,
    unplaced: 1,
    placeLabel: "Rack A",
    replayed: true,
  };

  it("the photo comes back as added, with what was really added, and cannot be added a second time", async () => {
    const on = device();
    const item = await adding(on);
    const net = server({ adds: async (keys) => [{ key: keys[0]!, result: added }] });
    const { s, read } = session(on, {
      recovery: net.api,
      describeAdded: (a) => (a ? `Added ${a.bottles} bottles of ${a.wine} ${a.year}` : "Added"),
    });
    await s.open();
    expect(net.asked.adds).toEqual([[item.addKey]]);
    expect(net.asked.items).toEqual([]); // nothing was unanswered: the session is not asked
    expect(s.queue.items[0]).toMatchObject({
      id: item.id,
      status: "done",
      outcome: "Added 3 bottles of Château Margaux Pavillon Rouge 2015",
      addError: null,
      added: {
        wineId: "wine-1",
        vintageId: "vintage-1",
        wine: "Château Margaux Pavillon Rouge",
        year: 2015,
        bottles: 3,
        placeLabel: "Rack A",
        unplaced: 1,
        photos: 1,
      },
    });
    expect(s.getState().recovered).toEqual({ readings: 0, adds: 1 });
    // A second add is impossible: there is nothing left to add for it.
    expect(s.queue.beginAdd(item.id)).toBe(false);
    expect(s.queue.finish(item.id, "Added again")).toBe(false);
    expect(s.queue.reviewedItems()).toEqual([]);
    expect(s.queue.nextToReview()).toBeUndefined();
    await s.flush();
    expect(on.kept.record!.queue.items[0]).toMatchObject({ status: "done" });
    expect(read).not.toHaveBeenCalled();
    s.dispose();
  });

  it("bottles that were added and removed since: still added (the key is used up), with nothing to total", async () => {
    const on = device();
    const item = await adding(on);
    const net = server({ adds: async (keys) => [{ key: keys[0]!, result: null }] });
    const { s } = session(on, { recovery: net.api });
    await s.open();
    expect(s.queue.items[0]).toMatchObject({ status: "done", added: null, outcome: "" });
    expect(s.queue.beginAdd(item.id)).toBe(false);
    s.dispose();
  });

  it("a key the server does not know, or a server that does not answer: the photo stays to review, as stored", async () => {
    for (const adds of [async () => [], async () => Promise.reject(new Error("offline"))]) {
      const on = device();
      const item = await adding(on);
      const { s } = session(on, { recovery: server({ adds }).api });
      await s.open();
      expect(s.queue.items[0]).toMatchObject({ status: "ready", added: null });
      // Adding it again is safe: the add carries the same key, and the server answers with the first result.
      expect(s.queue.items[0]!.addKey).toBe(item.addKey);
      expect(s.queue.beginAdd(item.id)).toBe(true);
      s.dispose();
    }
  });
});

describe("the server's answers put into a stored batch", () => {
  it("leaves alone what has its answer, and an answer the photo already has", async () => {
    const on = device();
    const { keys, items } = await interrupted(on);
    const stored = on.kept.record!.queue;
    const same = applyRecovery(
      stored,
      {
        session: {
          status: "open",
          pending: 0,
          items: [{ item: keys[0]!, readings: 1, result: items[0]!.result }],
        },
        adds: null,
      },
      () => "",
    );
    expect(same).toEqual({ snapshot: stored, readings: 0, adds: 0 });
    expect(applyRecovery(stored, { session: "gone", adds: [] }, () => "").snapshot).toBe(stored);
    expect(applyRecovery(stored, { session: null, adds: null }, () => "").snapshot).toBe(stored);
  });

  it("an answer the queue would not understand is not put in: the batch is worth more than one answer", async () => {
    const on = device();
    const { keys } = await interrupted(on);
    const stored = on.kept.record!.queue;
    const broken = { outcome: "found", matches: "none" } as unknown as ScanResult;
    const out = applyRecovery(
      stored,
      {
        session: {
          status: "open",
          pending: 0,
          items: [
            { item: keys[1]!, readings: 1, result: { ...broken, image: { id: "x" } } as never },
          ],
        },
        adds: null,
      },
      () => "",
    );
    expect(out).toEqual({ snapshot: stored, readings: 0, adds: 0 });
  });
});

describe("one session per scope in a tab", () => {
  const deps = { read: async () => answer(), describe: () => "" };
  it("coming back finds the live session; a closed one is replaced", () => {
    const a = bulkSessionFor("user-9:household-9", deps);
    expect(bulkSessionFor("user-9:household-9", deps)).toBe(a);
    expect(bulkSessionFor("user-9:household-8", deps)).not.toBe(a);
    a.dispose();
    expect(a.isClosed).toBe(true);
    const b = bulkSessionFor("user-9:household-9", deps);
    expect(b).not.toBe(a);
    b.dispose();
    bulkSessionFor("user-9:household-8", deps).dispose();
  });
});
