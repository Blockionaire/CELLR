import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScanResult } from "@cellr/domain";
import type { ReadItem } from "./queue";
import type { SessionRecord, SessionStore } from "./session-store";
import { BulkSession, SAVE_DELAY_MS } from "./use-series";

/** What a device keeps, in memory: one record and its photos, with every call written down. */
function device(over: { available?: boolean; putFails?: boolean } = {}) {
  const kept = {
    record: null as SessionRecord | null,
    blobs: new Map<string, File>(),
    calls: [] as string[],
    putFails: over.putFails ?? false,
  };
  const store: SessionStore = {
    available: over.available ?? true,
    load: async () => kept.record && (JSON.parse(JSON.stringify(kept.record)) as SessionRecord),
    loadBlobs: async () => new Map(kept.blobs),
    save: async (record) => {
      kept.calls.push("save");
      kept.record = JSON.parse(JSON.stringify(record)) as SessionRecord;
      return true;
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
    clear: async () => {
      kept.calls.push("clear");
      kept.record = null;
      kept.blobs.clear();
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
/** A session on a device; readings are answered by hand. */
function session(
  on: ReturnType<typeof device>,
  over: { openStore?: () => Promise<SessionStore>; scope?: string } = {},
) {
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
    read,
    describe: () => "No connection",
    openStore: over.openStore ?? (async () => on.store),
    purge: async () => 0,
    now: () => (clock += 1000),
    saveDelayMs: 0,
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
      expect([...listeners.keys()].sort()).toEqual(["offline", "online", "pagehide"]);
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
