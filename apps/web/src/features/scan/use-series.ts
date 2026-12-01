"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { ScanResult } from "@cellr/domain";
import {
  keepsPhoto,
  ScanQueue,
  summarize,
  type QueueDeps,
  type QueueItem,
  type ReadItem,
} from "./queue";
import {
  openSessionStore,
  purgeExpired,
  RECORD_VERSION,
  type SessionRecord,
  type SessionStore,
} from "./session-store";

/**
 * A BULK SCAN SESSION: the batch queue (queue.ts) together with its copy on the device (session-store.ts), so a
 * batch survives a reload, a closed tab, or a phone that put the browser to sleep.
 *
 * `BulkSession` is plain TypeScript (tested in use-series.test.ts); `useBulkSession` at the bottom is the thin
 * React binding. The rules:
 *
 * - The stored batch is looked up once, when the session opens. Until that is done the queue holds back photos
 *   that are added (`ScanQueue.holdUntil`): they are kept and added right after, behind the restored ones. No
 *   photo taken while the store is opening is lost, and none can push the stored batch aside.
 * - Restoring sends nothing: restored photos that still have to be read come back paused (see
 *   `ScanQueue.restore`). The person resumes.
 * - Every change of the queue is written after a short pause (`SAVE_DELAY_MS`), and at once when the page is
 *   hidden or left. A photo that still has to be read is written the moment it is added, and deleted as soon as
 *   its item has an answer or left the batch.
 * - Writes go one after the other, in order, and never fail loudly: a device that cannot keep the batch still
 *   scans, it just cannot resume.
 */

/** How long the queue has to be quiet before it is written. */
export const SAVE_DELAY_MS = 300;

export interface BulkSessionState {
  /** "loading" until the stored batch was looked up (and restored, when there was one). */
  status: "loading" | "ready";
  /** Set when a stored batch was picked up again: how many photos it has. Null otherwise, and after `reset`. */
  restored: { items: number } | null;
  /** Where the bottles of this batch go by default: an id, null for "no place", undefined while not chosen. */
  defaultPlaceId: string | null | undefined;
  /** The server's bulk session of this batch, once there is one. */
  serverSessionId: string | null;
  /** What the browser says about the connection. True where it does not say. */
  online: boolean;
  /** Whether this device keeps the batch (false: not resumable; scanning itself is unaffected). */
  durable: boolean;
}

export interface BulkSessionOptions {
  /** `<userId>:<householdId>`: whose batch this is. */
  scope: string;
  read: (file: File, item: ReadItem) => Promise<ScanResult>;
  describe: (error: unknown) => string;
  /** For tests: the store, the clock, the pause before a write, and the queue's own test seams. */
  openStore?: (scope: string) => Promise<SessionStore>;
  purge?: () => Promise<unknown>;
  now?: () => number;
  saveDelayMs?: number;
  queue?: Partial<QueueDeps>;
}

const browserOnline = () =>
  typeof navigator === "undefined" || typeof navigator.onLine !== "boolean"
    ? true
    : navigator.onLine;

export class BulkSession {
  readonly scope: string;
  readonly queue: ScanQueue;

  private state: BulkSessionState = {
    status: "loading",
    restored: null,
    defaultPlaceId: undefined,
    serverSessionId: null,
    online: true,
    durable: false,
  };
  private listeners = new Set<() => void>();
  private store: SessionStore | null = null;
  private startedAt: number;
  private opening: Promise<void> | null = null;
  private opened!: () => void;
  /** Store writes, one after the other. */
  private chain: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  /** The photos this session wrote (or found) in the store, by item id. */
  private kept = new Set<string>();
  private connections = 0;
  private leaving: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private restoredNow = false;
  private readonly now: () => number;
  private readonly delay: number;
  private readonly openStore: (scope: string) => Promise<SessionStore>;
  private readonly purge: () => Promise<unknown>;

  constructor(options: BulkSessionOptions) {
    this.scope = options.scope;
    this.now = options.now ?? Date.now;
    this.delay = options.saveDelayMs ?? SAVE_DELAY_MS;
    this.openStore = options.openStore ?? ((scope) => openSessionStore(scope));
    this.purge = options.purge ?? (() => purgeExpired());
    this.startedAt = this.now();
    this.queue = new ScanQueue({
      ...options.queue,
      read: options.read,
      describe: options.describe,
    });
    // Photos added before the stored batch was looked up wait for it (see the top of this file).
    this.queue.holdUntil(new Promise<void>((resolve) => (this.opened = resolve)));
    this.queue.subscribe(() => this.changed());
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;

  private set(patch: Partial<BulkSessionState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Swapped in on every render, so the latest translations and API are used. */
  setDeps(deps: Pick<QueueDeps, "read" | "describe">) {
    this.queue.setDeps(deps);
  }

  /**
   * Looks up the stored batch and restores it. Once per session, however often it is called (a StrictMode
   * double mount opens once). Always resolves, and always ends with `status: "ready"`.
   */
  open(): Promise<void> {
    this.opening ??= this.load().finally(() => {
      this.set({ status: "ready" });
      this.opened();
      if (this.restoredNow) this.schedule();
    });
    return this.opening;
  }

  private async load() {
    try {
      // Old batches of anyone on this device go first; whether that worked does not matter here.
      await this.purge().catch(() => undefined);
      const store = await this.openStore(this.scope);
      if (this.disposed || !store.available) return;
      this.store = store;
      const record = await store.load();
      const blobs = await store.loadBlobs();
      if (this.disposed) return;
      this.kept = new Set(blobs.keys());
      if (!record) {
        this.set({ durable: true });
        this.syncBlobs(); // photos without a batch are leftovers
        return;
      }
      const restored = this.queue.hydrate(record.queue, blobs);
      if (!restored) {
        // Not a batch this version understands: start clean, on the device too.
        this.kept.clear();
        this.enqueue(() => store.clear());
        this.set({ durable: true });
        return;
      }
      this.startedAt = record.startedAt;
      const items = this.queue.items.length;
      this.set({
        durable: true,
        defaultPlaceId: record.defaultPlaceId,
        serverSessionId: record.serverSessionId,
        restored: items > 0 ? { items } : null,
      });
      // Photos whose item no longer needs them, and the batch as it came back (interrupted readings now paused).
      this.syncBlobs();
      this.restoredNow = true;
    } catch {
      // A store that misbehaves is a store we do not have.
      this.store = null;
      this.set({ durable: false });
    }
  }

  /** Adds photos; while the stored batch is still being looked up they wait for it, and none is lost. */
  add(files: readonly File[]) {
    return this.queue.add(files);
  }

  setDefaultPlaceId(defaultPlaceId: string | null | undefined) {
    if (this.state.defaultPlaceId === defaultPlaceId) return;
    this.set({ defaultPlaceId });
    this.schedule();
  }

  setServerSessionId(serverSessionId: string | null) {
    if (this.state.serverSessionId === serverSessionId) return;
    this.set({ serverSessionId });
    this.schedule();
  }

  /** The "your batch was restored" notice was seen. */
  dismissRestored() {
    if (this.state.restored) this.set({ restored: null });
  }

  /**
   * A new batch: the queue is emptied and the stored batch and its photos are deleted. The default place stays:
   * the next batch most likely goes to the same cellar. False (and nothing changes) while a photo is being read.
   */
  reset(): boolean {
    if (!this.queue.clear()) return false;
    this.startedAt = this.now();
    this.set({ restored: null, serverSessionId: null });
    this.cancelTimer();
    this.dirty = false;
    this.kept.clear();
    const store = this.store;
    if (store) this.enqueue(() => store.clear());
    return true;
  }

  private enqueue(work: () => Promise<unknown>) {
    this.chain = this.chain.then(work).catch(() => undefined);
  }

  /** The queue changed: keep the photos in step now, the record after a short pause. */
  private changed() {
    if (this.state.status !== "ready") return; // being restored: nothing new to write yet
    this.syncBlobs();
    this.schedule();
  }

  private syncBlobs() {
    const store = this.store;
    if (!store) return;
    const needed = new Map<string, File>();
    for (const item of this.queue.items) if (keepsPhoto(item)) needed.set(item.id, item.file!);
    for (const [id, file] of needed) {
      if (this.kept.has(id)) continue;
      this.kept.add(id);
      this.enqueue(async () => {
        // Not written (quota, private mode): this one photo cannot be resumed, the rest can.
        if (!(await store.putBlob(id, file))) this.kept.delete(id);
      });
    }
    for (const id of [...this.kept]) {
      if (needed.has(id)) continue;
      this.kept.delete(id);
      this.enqueue(() => store.deleteBlob(id));
    }
  }

  private schedule() {
    if (!this.store || this.state.status !== "ready") return;
    this.dirty = true;
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.delay);
  }

  private cancelTimer() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private record(): SessionRecord {
    return {
      v: RECORD_VERSION,
      scope: this.scope,
      serverSessionId: this.state.serverSessionId,
      startedAt: this.startedAt,
      updatedAt: this.now(),
      defaultPlaceId: this.state.defaultPlaceId,
      queue: this.queue.snapshot(),
    };
  }

  /** Writes what is pending now (the page is being hidden or left). Resolves when the store has it. */
  flush(): Promise<void> {
    this.cancelTimer();
    const store = this.store;
    if (store && this.dirty && this.state.status === "ready") {
      this.dirty = false;
      // The record is made now, not when its turn comes: it is what the page looked like when it was hidden.
      const record = this.record();
      // An empty batch that belongs to nothing on the server is no batch: nothing is kept for it.
      const empty = record.queue.items.length === 0 && record.serverSessionId === null;
      this.enqueue(() => (empty ? store.clear() : store.save(record)));
    }
    return this.chain.then(() => undefined);
  }

  /**
   * The screen is mounted: opens the store (once) and listens to the page and the connection. The returned
   * function undoes it. Mounting twice (React StrictMode) is fine: the session is only let go when nothing
   * connected again right after the last one left.
   */
  connect(): () => void {
    this.connections += 1;
    if (this.leaving !== null) clearTimeout(this.leaving);
    this.leaving = null;
    void this.open();

    const online = () => this.set({ online: browserOnline() });
    const hidden = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden")
        void this.flush();
    };
    const left = () => void this.flush();
    online();
    const page = typeof window === "undefined" ? null : window;
    const doc = typeof document === "undefined" ? null : document;
    page?.addEventListener("online", online);
    page?.addEventListener("offline", online);
    page?.addEventListener("pagehide", left);
    doc?.addEventListener("visibilitychange", hidden);

    let connected = true;
    return () => {
      if (!connected) return;
      connected = false;
      page?.removeEventListener("online", online);
      page?.removeEventListener("offline", online);
      page?.removeEventListener("pagehide", left);
      doc?.removeEventListener("visibilitychange", hidden);
      this.connections -= 1;
      void this.flush();
      if (this.connections === 0) this.leaving = setTimeout(() => this.dispose(), 0);
    };
  }

  /** The screen is gone for good: what is pending is written, the previews are let go. */
  dispose() {
    if (this.disposed) return;
    void this.flush();
    this.disposed = true;
    this.queue.dispose();
    this.listeners.clear();
  }
}

export interface BulkSessionApi extends BulkSessionState {
  queue: ScanQueue;
  items: readonly QueueItem[];
  summary: ReturnType<typeof summarize>;
  /** The scan limit or budget stopped the batch, or it was restored: photos wait until `queue.resume()`. */
  paused: boolean;
  add: (files: readonly File[]) => Promise<{ added: number; refused: number }>;
  setDefaultPlaceId: (placeId: string | null | undefined) => void;
  setServerSessionId: (id: string | null) => void;
  dismissRestored: () => void;
  reset: () => boolean;
  flush: () => Promise<void>;
}

const serverState: BulkSessionState = {
  status: "loading",
  restored: null,
  defaultPlaceId: undefined,
  serverSessionId: null,
  online: true,
  durable: false,
};

/**
 * The batch of one person in one household on this device, resumable. `scope` is `<userId>:<householdId>`; when it
 * changes (another household), the hook moves on to that scope's own batch and lets the other go, stored as it was.
 */
export function useBulkSession({
  read,
  describe,
  scope,
}: {
  read: (file: File, item: ReadItem) => Promise<ScanResult>;
  describe: (error: unknown) => string;
  scope: string;
}): BulkSessionApi {
  const [session, setSession] = useState(() => new BulkSession({ scope, read, describe }));
  // Another scope is another batch: decided while rendering, so no render ever shows the wrong household's photos.
  if (session.scope !== scope) setSession(new BulkSession({ scope, read, describe }));

  useEffect(() => session.setDeps({ read, describe }), [session, read, describe]);
  useEffect(() => session.connect(), [session]);

  const items = useSyncExternalStore(
    session.queue.subscribe,
    session.queue.getSnapshot,
    session.queue.getSnapshot,
  );
  const state = useSyncExternalStore(session.subscribe, session.getState, () => serverState);

  const add = useCallback((files: readonly File[]) => session.add(files), [session]);
  const setDefaultPlaceId = useCallback(
    (placeId: string | null | undefined) => session.setDefaultPlaceId(placeId),
    [session],
  );
  const setServerSessionId = useCallback(
    (id: string | null) => session.setServerSessionId(id),
    [session],
  );
  const dismissRestored = useCallback(() => session.dismissRestored(), [session]);
  const reset = useCallback(() => session.reset(), [session]);
  const flush = useCallback(() => session.flush(), [session]);

  return {
    ...state,
    queue: session.queue,
    items,
    summary: summarize(items),
    paused: session.queue.paused,
    add,
    setDefaultPlaceId,
    setServerSessionId,
    dismissRestored,
    reset,
    flush,
  };
}
