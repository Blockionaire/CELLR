"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { KnownAdd, KnownAdds, ScanResult, ScanSessionItems } from "@cellr/domain";
import { api, ApiError } from "@/lib/api";
import {
  keepsPhoto,
  parseSnapshot,
  photosOf,
  ScanQueue,
  summarize,
  type AddedSummary,
  type QueueDeps,
  type QueueItem,
  type QueueSnapshot,
  type ReadItem,
  type SnapshotItem,
} from "./queue";
import {
  openSessionStore,
  openWriterLock,
  purgeExpired,
  RECORD_VERSION,
  type SessionDraft,
  type SessionStore,
  type WriterLock,
} from "./session-store";

/**
 * A BULK SCAN SESSION: the batch queue (queue.ts) together with its copy on the device (session-store.ts), so a
 * batch survives a reload, a closed tab, or a phone that put the browser to sleep.
 *
 * `BulkSession` is plain TypeScript (tested in use-series.test.ts); `useBulkSession` at the bottom is the thin
 * React binding. The rules:
 *
 * - The stored batch is looked up once, when the session opens. Photos added before that wait for it (`add`):
 *   none is lost, and none can push the stored batch aside.
 * - Restoring sends nothing: restored photos that still have to be read come back paused (see
 *   `ScanQueue.restore`). The person resumes.
 * - Every change of the queue is written after a short pause (`SAVE_DELAY_MS`), and at once when the page is
 *   hidden or left. A photo that still has to be read is written the moment it is added, and deleted as soon as
 *   its item has an answer or left the batch.
 * - Writes go one after the other, in order, and never fail loudly: a device that cannot keep the batch still
 *   scans, it just cannot resume.
 *
 * ONE TAB WRITES (`role`). A batch belongs to a person in a household, not to a tab, so two tabs can have it open.
 * The tab that holds the scope's writer lock (session-store.ts `openWriterLock`) is the WRITER: it reads photos,
 * adds bottles and saves. Every other tab is a READER: it shows the batch as stored, follows the writer's saves,
 * changes nothing (its queue refuses every change), sends nothing, and says so (`role`, `readerReason`). A reader
 * becomes the writer when the writer's tab goes away, or when the person asks (`takeOver`): the writer then
 * finishes what it was sending, saves, and becomes a reader itself.
 *
 * THE SESSION OUTLIVES THE SCREEN. A reading that is on its way when the scanner is left (a navigation inside the
 * app) is paid for; its answer is applied and saved although no screen is there. The session is let go only once
 * nothing is on its way any more. Nothing NEW is sent without a screen: photos still waiting stay waiting, and
 * come back paused. Only a page that is really unloaded loses an answer in flight; that answer is then asked of the
 * server again when the batch is picked up, instead of read again (`recover`).
 *
 * NOTHING PAID IS REPEATED SILENTLY. Picking a batch up asks the server what it already answered for the photos
 * that have no answer here (free), and which adds already went through; only what the server never answered stays
 * paused, for the person to resume.
 */

/** How long the queue has to be quiet before it is written. */
export const SAVE_DELAY_MS = 300;
/** How long a restore waits for the server's answers before it goes on without them (they are asked again later). */
export const RECOVERY_TIMEOUT_MS = 4000;
/** When a reading was still being worked on by the server at restore: when to ask again (ms after the restore). */
export const RECHECK_DELAYS_MS: readonly number[] = [4000, 12_000, 30_000, 60_000];
/** How long a writer that was asked to hand over waits for the readings it has on their way. */
export const HAND_OVER_GRACE_MS = 4000;
/** How long `takeOver` waits for the writer to hand over before it takes the lock anyway. */
export const TAKE_OVER_WAIT_MS = 6000;

/**
 * `writer`: this tab reads, adds and saves the batch. `reader`: another tab does; this one shows the stored batch
 * and changes nothing. `unknown`: not decided yet (the batch is still being looked up).
 */
export type SessionRole = "writer" | "reader" | "unknown";
/**
 * Why this tab is a reader: `other-tab`, the batch was already open in another tab when this one opened;
 * `handed-over`, this tab was the writer and another tab took over (asked, or by force); `superseded`, this tab
 * thought it was the writer but found a newer batch stored by another tab, and stepped back without overwriting it.
 */
export type ReaderReason = "other-tab" | "handed-over" | "superseded";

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
  /** Whether this tab may change the batch. Only a `writer` reads photos, adds bottles and saves. */
  role: SessionRole;
  /** Why this tab is a reader; null while it is not. */
  readerReason: ReaderReason | null;
  /** `takeOver` is under way (the other tab is finishing what it was sending). */
  takingOver: boolean;
  /**
   * What picking the batch up got back from the server without a new reading: answers of photos that had none
   * here, and photos whose bottles turned out to be added already. Null when nothing was; cleared by `reset` and
   * `dismissRestored`.
   */
  recovered: { readings: number; adds: number } | null;
}

/** What the server still knows of a batch (the routes of server/scan-sessions and server/cellar/add-lookup). */
export interface RecoveryApi {
  /**
   * The photos of the server's session with the answers kept for them (GET /scan-sessions/{id}/items). "gone":
   * the server does not know this session (any more). Anything else that goes wrong is thrown.
   */
  items(sessionId: string): Promise<ScanSessionItems | "gone">;
  /** Of these add keys, the ones whose bottles are already in (POST /bottles/lookup). */
  adds(keys: string[]): Promise<KnownAdd[]>;
}

/** The app's own server. */
export const serverRecovery: RecoveryApi = {
  async items(sessionId) {
    try {
      return await api.get<ScanSessionItems>(`/scan-sessions/${sessionId}/items`);
    } catch (error) {
      if (error instanceof ApiError && error.code === "NOT_FOUND") return "gone";
      throw error;
    }
  },
  adds: async (keys) => (await api.post<KnownAdds>("/bottles/lookup", { keys })).adds,
};

/** Between the tabs of one scope: "I saved", and "please hand the batch over". */
export interface TabChannel {
  post(message: unknown): void;
  listen(fn: (message: unknown) => void): void;
  close(): void;
}
type TabMessage = { t: "saved" | "release"; tabId: string };

const browserChannel = (name: string): TabChannel | null => {
  try {
    if (typeof BroadcastChannel === "undefined") return null;
    const channel = new BroadcastChannel(name);
    return {
      post: (message) => channel.postMessage(message),
      listen: (fn) => {
        channel.onmessage = (event: MessageEvent) => fn(event.data);
      },
      close: () => channel.close(),
    };
  } catch {
    return null;
  }
};

/**
 * Given to `describe` for a reading that was asked of a tab that is not the writer (it is refused, never sent), so
 * the screen can word it ("this batch is open in another tab").
 */
export class NotWriterError extends Error {
  constructor() {
    super("This batch is being changed in another tab.");
    this.name = "NotWriterError";
  }
}

export interface SessionDeps {
  read: (file: File, item: ReadItem) => Promise<ScanResult>;
  describe: (error: unknown) => string;
  /**
   * The sentence on a photo that turned out to be added already when the batch was picked up ("Added 2 bottles of
   * …"); `null`: its bottles were added and have been removed since. Without it the wine's name is shown.
   */
  describeAdded?: ((added: AddedSummary | null) => string) | undefined;
}

export interface BulkSessionOptions extends SessionDeps {
  /** `<userId>:<householdId>`: whose batch this is. */
  scope: string;
  /** What to ask the server when a batch is picked up; null: nothing is asked (the batch is restored as stored). */
  recovery?: RecoveryApi | null;
  /** Called once, when the session is let go for good. */
  onClosed?: () => void;
  /** For tests: the store, the lock, the channel, the clock, the waits, and the queue's own test seams. */
  openStore?: (scope: string) => Promise<SessionStore>;
  openLock?: (scope: string, tabId: string) => Promise<WriterLock>;
  channel?: (name: string) => TabChannel | null;
  tabId?: string;
  purge?: () => Promise<unknown>;
  now?: () => number;
  saveDelayMs?: number;
  recoveryTimeoutMs?: number;
  recheckDelaysMs?: readonly number[];
  handOverGraceMs?: number;
  takeOverWaitMs?: number;
  queue?: Partial<QueueDeps>;
}

const browserOnline = () =>
  typeof navigator === "undefined" || typeof navigator.onLine !== "boolean"
    ? true
    : navigator.onLine;

const newId = () => {
  try {
    return crypto.randomUUID();
  } catch {
    return `tab-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
  }
};

/**
 * WHAT A READER SHOWS: the batch as it is stored, which nothing in this tab can change. Every change is refused
 * here, whatever the screen calls, so that what a reader shows is the writer's batch and nothing the person does
 * in this tab can be believed to have happened and then be lost.
 */
class ReaderQueue extends ScanQueue {
  override async add(files: readonly File[]) {
    return { added: 0, refused: files.length };
  }
  override resume() {
    return 0;
  }
  override retry() {
    return false;
  }
  override readAnyway() {
    return false;
  }
  override remove() {}
  override skip() {
    return false;
  }
  override finish() {
    return false;
  }
  override setQuantity() {
    return false;
  }
  override setBottles() {
    return false;
  }
  override approve() {
    return false;
  }
  override unapprove() {
    return false;
  }
  override merge() {
    return false;
  }
  override unmerge() {
    return false;
  }
  override beginAdd() {
    return false;
  }
  override failAdd() {
    return false;
  }
  override clear() {
    return false;
  }
}

/** A photo that has no usable answer here, and may have one on the server: it was sent, or may have been. */
const unanswered = (item: SnapshotItem) =>
  item.status === "waiting" ||
  item.status === "reading" ||
  item.status === "paused" ||
  item.status === "failed";

/** What the server said when a batch was picked up; null where it was not asked or did not answer. */
interface Found {
  session: ScanSessionItems | "gone" | null;
  adds: KnownAdd[] | null;
}

/**
 * THE SERVER'S ANSWERS, PUT INTO A STORED BATCH. Pure: a snapshot in, a snapshot out (the queue is then restored
 * from it as from any stored batch, so every rule of `ScanQueue.hydrate` holds).
 *
 * - A photo without a usable answer here (waiting, being read, paused, or failed) whose reading the server DID
 *   settle gets that answer and is `ready`. "Did settle" is: the server keeps an answer for the photo's key, and it
 *   is not the answer the photo already has (an answer names the stored photo it was read from, and every reading
 *   stores a new one). Nothing is sent for this and nothing is paid.
 * - A read photo whose add key the server knows had its bottles added already (the tab went away between the add
 *   and its answer): it is `done`, with what was really added. It can then not be added again.
 * - Everything else is left exactly as it was: a photo the server never answered stays to be resumed by the person.
 *
 * The wines in a recovered answer are those of the moment it was read; the screen matches a reading again against
 * the wines as they are now when it is opened or added (`current()` in scan-screen.tsx), as for any stored reading.
 */
export function applyRecovery(
  snapshot: QueueSnapshot,
  found: Found,
  describeAdded: (added: AddedSummary | null) => string,
): { snapshot: QueueSnapshot; readings: number; adds: number } {
  let readings = 0;
  let adds = 0;
  const kept = new Map(
    found.session && found.session !== "gone" ? found.session.items.map((e) => [e.item, e]) : [],
  );
  const known = new Map((found.adds ?? []).map((a) => [a.key, a]));
  // `photosOf` only looks at numbers, states and merges, which a stored item has too.
  const rows = snapshot.items.map((i): QueueItem => ({ ...i, file: null, preview: null }));
  const items = snapshot.items.map((item, index): SnapshotItem => {
    if (unanswered(item)) {
      const result = kept.get(item.addKey)?.result ?? null;
      if (!result || item.result?.image.id === result.image.id) return item;
      readings += 1;
      return {
        ...item,
        status: "ready",
        result,
        error: null,
        reviewed: false,
        addError: null,
        photoLost: false,
      };
    }
    const add = item.status === "ready" ? known.get(item.addKey) : undefined;
    if (!add) return item;
    adds += 1;
    const r = add.result;
    const added: AddedSummary | null = r && {
      wineId: r.wine.id,
      vintageId: r.vintageId,
      wine: `${r.wine.producer} ${r.wine.name}`,
      year: r.year,
      bottles: r.bottleIds.length,
      placeLabel: r.placeLabel,
      unplaced: r.unplaced,
      photos: photosOf(rows, rows[index]!),
      // `serverProfiles` is left out: whether the server profiled this add is not known here, so the batch's
      // profile queue treats it as yes and pays for nothing unasked
    };
    return {
      ...item,
      status: "done",
      outcome: describeAdded(added),
      added,
      addError: null,
      reviewed: false,
    };
  });
  if (readings + adds === 0) return { snapshot, readings: 0, adds: 0 };
  // The queue must understand what it is given: a batch it would refuse is not worth one recovered answer.
  const patched = parseSnapshot({ ...snapshot, items });
  return patched ? { snapshot: patched, readings, adds } : { snapshot, readings: 0, adds: 0 };
}

const initial: BulkSessionState = {
  status: "loading",
  restored: null,
  defaultPlaceId: undefined,
  serverSessionId: null,
  online: true,
  durable: false,
  role: "unknown",
  readerReason: null,
  takingOver: false,
  recovered: null,
};

export class BulkSession {
  readonly scope: string;
  readonly tabId: string;

  private current: ScanQueue;
  /** Counts the queues made: a reading belongs to one of them and is refused once that one is replaced. */
  private generation = 0;
  private state: BulkSessionState = initial;
  private listeners = new Set<() => void>();
  private itemListeners = new Set<() => void>();
  private deps: SessionDeps;
  private store: SessionStore | null = null;
  private lock: WriterLock | null = null;
  private channel: TabChannel | null = null;
  /** The revision of the stored batch this tab last loaded or wrote (0: none). */
  private rev = 0;
  /** What a reader shows: the stored revision and who wrote it. */
  private shown: { rev: number; tabId: string | null } | null = null;
  private startedAt: number;
  private opening: Promise<void> | null = null;
  /** Store writes, one after the other. */
  private chain: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  /** The photos this session wrote (or found) in the store, by item id. */
  private kept = new Set<string>();
  private connections = 0;
  private leaving: ReturnType<typeof setTimeout> | null = null;
  /** No screen is mounted: what is on its way finishes, nothing new is sent. */
  private detached = false;
  /** Another tab asked for the batch: what is on its way finishes, nothing new is sent. */
  private handingOver = false;
  /** Readings really on their way to the server. */
  private inflight = 0;
  /** Readings held back (no screen, or handing over): released when a screen is back. */
  private parked: Array<() => void> = [];
  private idleWaiters: Array<() => void> = [];
  private writerWaiters: Array<() => void> = [];
  private waitingForLock = false;
  private taking: Promise<boolean> | null = null;
  private promoting: Promise<void> | null = null;
  private recovering: Promise<number> | null = null;
  private rechecks: ReturnType<typeof setTimeout>[] = [];
  private closed = false;
  private readonly now: () => number;
  private readonly delay: number;
  private readonly recoveryTimeout: number;
  private readonly recheckDelays: readonly number[];
  private readonly grace: number;
  private readonly takeOverWait: number;
  private readonly openStore: (scope: string) => Promise<SessionStore>;
  private readonly openLock: (scope: string, tabId: string) => Promise<WriterLock>;
  private readonly openChannel: (name: string) => TabChannel | null;
  private readonly purge: () => Promise<unknown>;
  private readonly recovery: RecoveryApi | null;
  private readonly queueDeps: Partial<QueueDeps>;
  private readonly onClosed: () => void;

  constructor(options: BulkSessionOptions) {
    this.scope = options.scope;
    this.tabId = options.tabId ?? newId();
    this.now = options.now ?? Date.now;
    this.delay = options.saveDelayMs ?? SAVE_DELAY_MS;
    this.recoveryTimeout = options.recoveryTimeoutMs ?? RECOVERY_TIMEOUT_MS;
    this.recheckDelays = options.recheckDelaysMs ?? RECHECK_DELAYS_MS;
    this.grace = options.handOverGraceMs ?? HAND_OVER_GRACE_MS;
    this.takeOverWait = options.takeOverWaitMs ?? TAKE_OVER_WAIT_MS;
    this.openStore = options.openStore ?? ((scope) => openSessionStore(scope));
    this.openLock =
      options.openLock ?? ((scope, tabId) => openWriterLock(scope, { tabId, now: this.now }));
    this.openChannel = options.channel ?? browserChannel;
    this.purge = options.purge ?? (() => purgeExpired());
    this.recovery = options.recovery === undefined ? serverRecovery : options.recovery;
    this.queueDeps = options.queue ?? {};
    this.onClosed = options.onClosed ?? (() => undefined);
    this.deps = {
      read: options.read,
      describe: options.describe,
      describeAdded: options.describeAdded,
    };
    this.startedAt = this.now();
    this.current = this.makeQueue(false);
  }

  /** The batch's queue as it is now. It is replaced when the stored batch is read in again: never keep it. */
  get queue(): ScanQueue {
    return this.current;
  }
  /** Let go for good: nothing is written, sent or shown by it any more. */
  get isClosed() {
    return this.closed;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;
  /** The photos of the batch, across every queue this session has had. */
  subscribeItems = (fn: () => void) => {
    this.itemListeners.add(fn);
    return () => this.itemListeners.delete(fn);
  };
  getItems = () => this.current.getSnapshot();

  private set(patch: Partial<BulkSessionState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }
  private emitItems() {
    for (const fn of this.itemListeners) fn();
  }

  /** Swapped in on every render, so the latest translations and API are used. */
  setDeps(deps: SessionDeps) {
    this.deps = { ...this.deps, ...deps };
  }

  private describeAdded = (added: AddedSummary | null) =>
    this.deps.describeAdded?.(added) ??
    (added ? `${added.wine}${added.year === null ? "" : ` ${added.year}`}` : "");

  // ---- The queue, and the readings it asks for -----------------------------------------------------------------

  private makeQueue(reader: boolean): ScanQueue {
    const generation = ++this.generation;
    const deps: QueueDeps = {
      ...this.queueDeps,
      read: (file, item) => this.send(generation, file, item),
      describe: (error) => this.deps.describe(error),
    };
    const queue = reader ? new ReaderQueue(deps) : new ScanQueue(deps);
    queue.subscribe(() => {
      if (this.current !== queue) return;
      this.emitItems();
      this.changed();
    });
    return queue;
  }

  /** Puts another queue in the place of the current one (the stored batch was read in again). */
  private swap(queue: ScanQueue) {
    const old = this.current;
    this.current = queue;
    old.dispose();
    // A reading that was held back belonged to the old queue: it is let go, and refused (see `send`).
    this.unpark();
    this.emitItems();
  }

  private unpark() {
    for (const go of this.parked.splice(0)) go();
  }

  /**
   * One reading, for the queue. THE SESSION, not a screen, owns it: the request runs to its end and its answer is
   * applied and saved whether or not a screen is still mounted. It is sent only by the writer, only for the queue
   * it was asked by, and only while a screen is there: without one (and while handing the batch over) a reading
   * that was not sent yet waits, unsent and unpaid.
   */
  private async send(generation: number, file: File, item: ReadItem): Promise<ScanResult> {
    const mine = () => generation === this.generation && this.state.role === "writer";
    if (!mine()) throw new NotWriterError();
    if (this.detached || this.handingOver) {
      await new Promise<void>((go) => this.parked.push(go));
      if (!mine() || this.closed) throw new NotWriterError();
    }
    this.inflight += 1;
    try {
      return await this.deps.read(file, item);
    } finally {
      this.inflight -= 1;
      // After the queue has applied the answer (it does so in a later microtask), not before.
      setTimeout(() => this.idle(), 0);
    }
  }

  /** Nothing is on its way (any more): whoever waited for that goes on, and a session without a screen ends. */
  private idle() {
    if (this.inflight > 0) return;
    for (const go of this.idleWaiters.splice(0)) go();
    if (this.detached && this.connections === 0) void this.close();
  }

  /** Resolves once nothing is on its way, or after `ms` at the latest. */
  private whenIdle(ms: number): Promise<void> {
    if (this.inflight === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.idleWaiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  // ---- Opening: who writes, and what was stored -----------------------------------------------------------------

  /**
   * Looks up the stored batch and restores it. Once per session, however often it is called (a StrictMode
   * double mount opens once). Always resolves, and always ends with `status: "ready"` and a decided `role`.
   */
  open(): Promise<void> {
    this.opening ??= this.load().finally(() => {
      this.set({
        status: "ready",
        role: this.state.role === "unknown" ? "writer" : this.state.role,
      });
      if (this.dirty) this.schedule();
      // let go while it was opening: the lock it may have got meanwhile goes to the next tab
      if (this.closed) void this.lock?.release();
    });
    return this.opening;
  }

  private async load() {
    try {
      // Old batches of anyone on this device go first; whether that worked does not matter here.
      await this.purge().catch(() => undefined);
      const store = await this.openStore(this.scope);
      // Nothing is kept on this device: there is nothing two tabs could overwrite, so this tab simply writes.
      if (this.closed || !store.available) return;
      const lock = await this.openLock(this.scope, this.tabId);
      if (this.closed) return void lock.release();
      this.store = store;
      this.lock = lock;
      lock.onLost(() => this.lost());
      this.channel = this.openChannel(`cellr-scan:${this.scope}`);
      this.channel?.listen((message) => this.heard(message));
      if (await lock.acquire("try")) await this.becomeWriter();
      else {
        await this.becomeReader("other-tab");
        this.waitForLock();
      }
    } catch {
      // A store that misbehaves is a store we do not have.
      this.store = null;
      void this.lock?.release();
      this.set({ durable: false, role: "writer", readerReason: null });
    }
  }

  /**
   * This tab holds the lock: the stored batch is read in as the batch to work on. Before an interrupted photo is
   * left paused the server is asked what it already answered (`applyRecovery`); nothing is sent to be read.
   */
  private async becomeWriter() {
    const store = this.store;
    if (!store) return;
    const record = await store.load();
    const blobs = await store.loadBlobs();
    if (this.closed) return;
    this.rev = record?.rev ?? 0;
    this.shown = null;
    this.kept = new Set(blobs.keys());
    this.cancelRechecks();
    const writer = { durable: true, role: "writer", readerReason: null } as const;
    const stored = record ? parseSnapshot(record.queue) : null;
    if (!record || !stored) {
      if (record) {
        // Not a batch this version understands: start clean, on the device too.
        this.kept.clear();
        this.enqueue(async () => {
          if (await store.clear(this.rev)) this.rev = 0;
        });
      }
      this.set({ ...writer, restored: null, recovered: null, serverSessionId: null });
      this.swap(this.makeQueue(false));
      this.syncBlobs(); // photos without a batch are leftovers
      return;
    }
    const found = await this.ask(stored, record.serverSessionId, true);
    if (this.closed) return;
    const { snapshot, readings, adds } = applyRecovery(stored, found, this.describeAdded);
    const queue = this.makeQueue(false);
    if (!queue.hydrate(snapshot, blobs)) queue.hydrate(stored, blobs);
    this.startedAt = record.startedAt;
    const items = queue.items.length;
    // The server no longer has this session (or closed it): the batch goes on here, under a new one when needed.
    const session = found.session;
    const stale = session === "gone" || (session !== null && session.status !== "open");
    this.set({
      ...writer,
      defaultPlaceId: record.defaultPlaceId,
      serverSessionId: stale ? null : record.serverSessionId,
      restored: items > 0 ? { items } : null,
      recovered: readings + adds > 0 ? { readings, adds } : null,
    });
    this.swap(queue);
    // Photos whose item no longer needs them, and the batch as it came back (interrupted readings now paused).
    this.syncBlobs();
    this.dirty = true;
    if (this.state.status === "ready") this.schedule();
    if (session && session !== "gone" && session.pending > 0) this.recheckLater();
  }

  /** Another tab writes: this one shows what is stored, and nothing of its own is written or sent any more. */
  private async becomeReader(reason: ReaderReason) {
    this.set({ role: "reader", readerReason: reason });
    this.cancelTimer();
    this.cancelRechecks();
    this.dirty = false;
    this.shown = null;
    await this.refresh();
  }

  /** A reader reads the stored batch in again, when it is another one than it shows. */
  private async refresh() {
    const store = this.store;
    if (!store || this.state.role !== "reader") return;
    const record = await store.peek();
    const blobs = await store.loadBlobs();
    if (this.closed || this.state.role !== "reader") return;
    const first = this.shown === null;
    const now = { rev: record?.rev ?? 0, tabId: record?.tabId ?? null };
    if (this.shown && this.shown.rev === now.rev && this.shown.tabId === now.tabId) return;
    this.shown = now;
    const queue = this.makeQueue(true);
    if (record) queue.hydrate(record.queue, blobs);
    const items = queue.items.length;
    this.set({
      durable: true,
      defaultPlaceId: record ? record.defaultPlaceId : this.state.defaultPlaceId,
      serverSessionId: record?.serverSessionId ?? null,
      restored: first ? (items > 0 ? { items } : null) : items > 0 ? this.state.restored : null,
      recovered: null,
    });
    this.swap(queue);
  }

  private waitForLock() {
    const lock = this.lock;
    if (!lock || this.waitingForLock || this.closed) return;
    this.waitingForLock = true;
    void lock.acquire("wait").then((got) => {
      this.waitingForLock = false;
      if (got) void this.promote();
    });
  }

  /**
   * The lock is this tab's now (the writer went away, handed over, or it was taken): from reader to writer. Once
   * at a time, however it was reached.
   */
  private promote(): Promise<void> {
    this.promoting ??= (async () => {
      if (this.closed) return void this.lock?.release();
      if (this.state.role !== "writer") {
        try {
          await this.becomeWriter();
        } catch {
          // The device stopped answering: this tab cannot keep the batch, and lets another one try.
          void this.lock?.release();
          return;
        }
      }
      for (const go of this.writerWaiters.splice(0)) go();
    })().finally(() => {
      this.promoting = null;
    });
    return this.promoting;
  }

  /** The lock was taken from this tab (stolen, or its lease ran out): it steps back without writing anything. */
  private lost() {
    if (this.closed || this.state.role !== "writer") return;
    void this.becomeReader("handed-over").then(() => this.waitForLock());
  }

  /** A save was refused: the stored batch is newer than this tab's. It is not overwritten; this tab steps back. */
  private async superseded() {
    if (this.closed || this.state.role !== "writer") return;
    this.set({ role: "reader", readerReason: "superseded" });
    await this.lock?.release();
    await this.becomeReader("superseded");
    this.waitForLock();
  }

  private heard(message: unknown) {
    const m = message as Partial<TabMessage> | null;
    if (!m || typeof m !== "object" || m.tabId === this.tabId || this.closed) return;
    if (m.t === "saved" && this.state.role === "reader") void this.refresh();
    if (m.t === "release" && this.state.role === "writer") void this.handOver();
  }

  private post(t: TabMessage["t"]) {
    try {
      this.channel?.post({ t, tabId: this.tabId } satisfies TabMessage);
    } catch {
      // a closed channel: the other tabs find out when they look again
    }
  }

  /**
   * Another tab asked for the batch. Nothing new is sent from here on; what is on its way gets a moment to come
   * back (it was paid for); the batch is saved; then the lock is let go and this tab is a reader.
   */
  private async handOver() {
    if (this.handingOver || this.state.role !== "writer") return;
    this.handingOver = true;
    try {
      await this.whenIdle(this.grace);
      await this.flush();
      if (this.closed || this.state.role !== "writer") return;
      // Reader first, so that nothing of this tab is written after the lock is let go.
      this.set({ role: "reader", readerReason: "handed-over" });
      await this.lock?.release();
      await this.becomeReader("handed-over");
      this.waitForLock();
    } finally {
      this.handingOver = false;
    }
  }

  /**
   * Makes this tab the writer. Asks the tab that writes to hand the batch over and waits for it (it first finishes
   * what it is sending and saves); a tab that does not answer in time (frozen, or closed without the browser
   * noticing) has the lock taken from it. True once this tab writes; the batch it then shows is the stored one,
   * with photos that still have to be read paused. False only where the lock could not be had.
   */
  async takeOver(): Promise<boolean> {
    await this.open();
    if (this.state.role === "writer") return true;
    if (this.closed || !this.lock) return false;
    this.taking ??= (async () => {
      this.set({ takingOver: true });
      try {
        const writing = new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => resolve(false), this.takeOverWait);
          this.writerWaiters.push(() => {
            clearTimeout(timer);
            resolve(true);
          });
        });
        this.post("release");
        this.waitForLock();
        if (!(await writing) && !this.closed && this.state.role !== "writer") {
          // Taking the lock also calls off the wait for it. (Already this tab's: the batch is being read in.)
          if (await this.lock?.acquire("steal")) await this.promote();
        }
        return this.state.role === "writer";
      } finally {
        this.taking = null;
        this.set({ takingOver: false });
      }
    })();
    return this.taking;
  }

  // ---- What the server still knows -----------------------------------------------------------------------------

  /** Asks the server about a stored batch. Never throws and never waits longer than the recovery timeout. */
  private async ask(
    snapshot: QueueSnapshot,
    sessionId: string | null,
    withAdds: boolean,
  ): Promise<Found> {
    const none: Found = { session: null, adds: null };
    const server = this.recovery;
    if (!server || !browserOnline()) return none;
    const bounded = <T>(work: Promise<T>): Promise<T | null> =>
      new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), this.recoveryTimeout);
        work.then(
          (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          () => {
            clearTimeout(timer);
            resolve(null);
          },
        );
      });
    const wantsSession = sessionId !== null && snapshot.items.some(unanswered);
    const keys = withAdds
      ? snapshot.items.filter((i) => i.status === "ready").map((i) => i.addKey)
      : [];
    const [session, adds] = await Promise.all([
      wantsSession ? bounded(Promise.resolve().then(() => server.items(sessionId))) : null,
      keys.length > 0 ? bounded(Promise.resolve().then(() => server.adds(keys))) : null,
    ]);
    return { session, adds };
  }

  /**
   * Asks the server once more what it answered for the photos that have no answer here, and applies it: free, and
   * nothing is sent to be read. Worth calling before anything that would pay for a reading again (`resume` and
   * `retry` below do). Returns how many photos got their answer. Does nothing while a photo is being read (its
   * answer must arrive in the queue it was asked by), in a reader, or without a server session.
   */
  recover(): Promise<number> {
    this.recovering ??= this.recoverNow().finally(() => {
      this.recovering = null;
    });
    return this.recovering;
  }

  private async recoverNow(): Promise<number> {
    await this.open();
    const usable = () =>
      !this.closed &&
      this.state.role === "writer" &&
      !this.current.items.some((i) => i.status === "reading");
    const sessionId = this.state.serverSessionId;
    if (!usable() || sessionId === null) return 0;
    const before = parseSnapshot(this.current.snapshot());
    if (!before || !before.items.some(unanswered)) return 0;
    const found = await this.ask(before, sessionId, false);
    // Whatever happened meanwhile (a photo approved, a number changed) is in the queue: the answers are applied to
    // the batch as it is NOW, in one go.
    if (!usable() || this.state.serverSessionId !== sessionId) return 0;
    const session = found.session;
    if (session === "gone" || (session && session.status !== "open")) this.setServerSessionId(null);
    const now = parseSnapshot(this.current.snapshot());
    if (!now) return 0;
    const { snapshot, readings } = applyRecovery(now, found, this.describeAdded);
    if (readings === 0) return 0;
    const files = new Map<string, File>();
    for (const item of this.current.items) if (item.file) files.set(item.id, item.file);
    const queue = this.makeQueue(false);
    if (!queue.hydrate(snapshot, files)) return 0;
    this.swap(queue);
    this.set({
      recovered: {
        readings: (this.state.recovered?.readings ?? 0) + readings,
        adds: this.state.recovered?.adds ?? 0,
      },
    });
    this.changed();
    return readings;
  }

  /** The server was still working on a reading when the batch was picked up: its answer is asked for again. */
  private recheckLater() {
    this.cancelRechecks();
    this.rechecks = this.recheckDelays.map((ms) =>
      setTimeout(() => {
        if (this.closed || this.state.role !== "writer") return;
        void this.recover();
      }, ms),
    );
  }

  private cancelRechecks() {
    for (const timer of this.rechecks) clearTimeout(timer);
    this.rechecks = [];
  }

  /**
   * Sends the paused photos (each a paid reading), after asking the server what it already answered: a photo whose
   * answer only got lost on the way is not read a second time. Returns how many photos were sent.
   */
  async resume(): Promise<number> {
    await this.recover();
    return this.state.role === "writer" ? this.current.resume() : 0;
  }

  /** Reads one photo again (`ScanQueue.retry`), unless the server turns out to have its answer already. */
  async retry(id: string): Promise<boolean> {
    if (this.current.items.find((i) => i.id === id)?.status === "failed") await this.recover();
    return this.state.role === "writer" ? this.current.retry(id) : false;
  }

  // ---- What the screen does ------------------------------------------------------------------------------------

  /**
   * Adds photos; while the stored batch is still being looked up they wait for it, and none is lost. In a tab that
   * is not the writer NOTHING is added and every photo is counted as refused, with `reason: "not-writer"`: the
   * person is told at once, while the bottle is still in their hand, instead of the photo being held in a tab that
   * may not keep it (a reload would lose it without a word).
   */
  async add(
    files: readonly File[],
  ): Promise<{ added: number; refused: number; reason?: "not-writer" }> {
    await this.open();
    if (this.closed || this.state.role !== "writer")
      return { added: 0, refused: files.length, reason: "not-writer" };
    return this.current.add(files);
  }

  setDefaultPlaceId(defaultPlaceId: string | null | undefined) {
    if (this.state.role === "reader" || this.state.defaultPlaceId === defaultPlaceId) return;
    this.set({ defaultPlaceId });
    this.schedule();
  }

  setServerSessionId(serverSessionId: string | null) {
    if (this.state.role === "reader" || this.state.serverSessionId === serverSessionId) return;
    this.set({ serverSessionId });
    this.schedule();
  }

  /** The "your batch was restored" notice was seen. */
  dismissRestored() {
    if (this.state.restored || this.state.recovered) this.set({ restored: null, recovered: null });
  }

  /**
   * A new batch: the queue is emptied and the stored batch and its photos are deleted. The default place stays:
   * the next batch most likely goes to the same cellar. False (and nothing changes) while a photo is being read,
   * and in a tab that is not the writer.
   */
  reset(): boolean {
    if (this.state.role !== "writer") return false;
    if (!this.current.clear()) return false;
    this.startedAt = this.now();
    this.set({ restored: null, recovered: null, serverSessionId: null });
    this.cancelTimer();
    this.cancelRechecks();
    this.dirty = false;
    this.kept.clear();
    const store = this.store;
    if (store) this.enqueue(() => this.erase(store));
    return true;
  }

  private enqueue(work: () => Promise<unknown>) {
    this.chain = this.chain.then(work).catch(() => undefined);
  }

  private async erase(store: SessionStore) {
    if (this.state.role !== "writer") return;
    if (await store.clear(this.rev)) {
      this.rev = 0;
      this.post("saved");
    }
  }

  /** The queue changed: keep the photos in step now, the record after a short pause. */
  private changed() {
    if (this.state.status !== "ready" || this.state.role !== "writer") return;
    this.syncBlobs();
    this.schedule();
  }

  private syncBlobs() {
    const store = this.store;
    if (!store || this.state.role !== "writer") return;
    const needed = new Map<string, File>();
    for (const item of this.current.items) if (keepsPhoto(item)) needed.set(item.id, item.file!);
    for (const [id, file] of needed) {
      if (this.kept.has(id)) continue;
      this.kept.add(id);
      this.enqueue(async () => {
        if (this.state.role !== "writer") return;
        // Not written (quota, private mode): this one photo cannot be resumed, the rest can.
        if (!(await store.putBlob(id, file))) this.kept.delete(id);
      });
    }
    for (const id of [...this.kept]) {
      if (needed.has(id)) continue;
      this.kept.delete(id);
      this.enqueue(async () => {
        if (this.state.role === "writer") await store.deleteBlob(id);
      });
    }
  }

  private schedule() {
    this.dirty = true;
    if (!this.store || this.state.status !== "ready" || this.state.role !== "writer") return;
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

  private record(): SessionDraft {
    return {
      v: RECORD_VERSION,
      scope: this.scope,
      serverSessionId: this.state.serverSessionId,
      startedAt: this.startedAt,
      updatedAt: this.now(),
      defaultPlaceId: this.state.defaultPlaceId,
      queue: this.current.snapshot(),
    };
  }

  /**
   * Writes what is pending now (the page is being hidden or left). Resolves when the store has it. Only the writer
   * writes; a save the store refuses because another tab wrote a newer batch is not forced: this tab steps back
   * (`readerReason: "superseded"`).
   */
  flush(): Promise<void> {
    this.cancelTimer();
    const store = this.store;
    if (store && this.dirty && this.state.status === "ready" && this.state.role === "writer") {
      this.dirty = false;
      // The record is made now, not when its turn comes: it is what the page looked like when it was hidden.
      const record = this.record();
      // An empty batch that belongs to nothing on the server is no batch: nothing is kept for it.
      const empty = record.queue.items.length === 0 && record.serverSessionId === null;
      this.enqueue(async () => {
        if (empty) return this.erase(store);
        if (this.state.role !== "writer") return;
        const saved = await store.save(record, { base: this.rev, tabId: this.tabId });
        if (saved.ok) {
          this.rev = saved.rev;
          this.post("saved");
        } else if (saved.reason === "stale") await this.superseded();
      });
    }
    return this.chain.then(() => undefined);
  }

  /**
   * The screen is mounted: opens the store (once) and listens to the page and the connection. The returned
   * function undoes it. Mounting twice (React StrictMode) is fine: the session only notices that the screen left
   * when nothing connected again right after the last one did.
   */
  connect(): () => void {
    this.connections += 1;
    if (this.leaving !== null) clearTimeout(this.leaving);
    this.leaving = null;
    if (this.detached) {
      // The screen is back while the last readings were still on their way: the batch simply goes on.
      this.detached = false;
      this.unpark();
    }
    void this.open();

    const online = () => this.set({ online: browserOnline() });
    const looked = () => {
      if (this.state.role === "reader") void this.refresh();
    };
    const hidden = () => {
      if (typeof document === "undefined") return;
      if (document.visibilityState === "hidden") void this.flush();
      else looked();
    };
    const left = () => void this.flush();
    online();
    const page = typeof window === "undefined" ? null : window;
    const doc = typeof document === "undefined" ? null : document;
    page?.addEventListener("online", online);
    page?.addEventListener("offline", online);
    page?.addEventListener("pagehide", left);
    page?.addEventListener("focus", looked);
    doc?.addEventListener("visibilitychange", hidden);

    let connected = true;
    return () => {
      if (!connected) return;
      connected = false;
      page?.removeEventListener("online", online);
      page?.removeEventListener("offline", online);
      page?.removeEventListener("pagehide", left);
      page?.removeEventListener("focus", looked);
      doc?.removeEventListener("visibilitychange", hidden);
      this.connections -= 1;
      void this.flush();
      if (this.connections === 0) this.leaving = setTimeout(() => this.detach(), 0);
    };
  }

  /**
   * No screen shows this batch any more. What is on its way to the server finishes and is saved; nothing new is
   * sent; when nothing is on its way the session ends and lets the batch go to whoever opens it next.
   */
  private detach() {
    this.leaving = null;
    if (this.closed || this.connections > 0) return;
    this.detached = true;
    setTimeout(() => this.idle(), 0);
  }

  /** Ends the session once its last write is done, unless a screen came back meanwhile. */
  private async close() {
    await this.flush();
    if (this.connections > 0 || this.inflight > 0) return;
    this.dispose();
  }

  /**
   * The session is let go at once: what is pending is written, the lock goes to the next tab, the previews are
   * released. An answer still on its way is not waited for (`connect`'s clean-up does wait).
   */
  dispose() {
    if (this.closed) return;
    const written = this.flush();
    this.closed = true;
    this.cancelTimer();
    this.cancelRechecks();
    if (this.leaving !== null) clearTimeout(this.leaving);
    const lock = this.lock;
    void written.then(() => lock?.release());
    try {
      this.channel?.close();
    } catch {
      // already closed
    }
    this.channel = null;
    this.current.dispose();
    this.unpark();
    for (const go of this.idleWaiters.splice(0)) go();
    // whoever still looks at it hears that it is over (`isClosed`), once
    for (const fn of this.listeners) fn();
    this.listeners.clear();
    this.itemListeners.clear();
    this.onClosed();
  }
}

// ---- One session per scope in a tab --------------------------------------------------------------------------

const live = new Map<string, BulkSession>();

/**
 * The session of a scope in this tab: the one that is alive (also when its screen was left a moment ago and its
 * last readings are still on their way), or a new one. A tab never has two for one scope, so coming back to the
 * scanner finds the batch as it is, not a second copy competing for it.
 */
export function bulkSessionFor(scope: string, deps: SessionDeps): BulkSession {
  const found = live.get(scope);
  if (found && !found.isClosed) {
    found.setDeps(deps);
    return found;
  }
  const session: BulkSession = new BulkSession({
    ...deps,
    scope,
    onClosed: () => {
      if (live.get(scope) === session) live.delete(scope);
    },
  });
  live.set(scope, session);
  return session;
}

export interface BulkSessionApi extends BulkSessionState {
  /** The queue as it is NOW: read it from here on every use, it is replaced when the stored batch is read in. */
  queue: ScanQueue;
  items: readonly QueueItem[];
  summary: ReturnType<typeof summarize>;
  /** The scan limit or budget stopped the batch, or it was restored: photos wait until `resume()`. */
  paused: boolean;
  /** When an hourly limit stopped the batch and the server said when it ends: that moment (ms); else null. */
  resumeAt: number | null;
  /** The household's photos are full: that, not a limit, stopped the batch. */
  storageFull: boolean;
  /** `reason: "not-writer"`: nothing was added, this tab only shows the batch (offer `takeOver`). */
  add: (
    files: readonly File[],
  ) => Promise<{ added: number; refused: number; reason?: "not-writer" }>;
  setDefaultPlaceId: (placeId: string | null | undefined) => void;
  setServerSessionId: (id: string | null) => void;
  dismissRestored: () => void;
  reset: () => boolean;
  flush: () => Promise<void>;
  /** Makes this tab the writer (see `BulkSession.takeOver`). */
  takeOver: () => Promise<boolean>;
  /** Asks the server for answers that never arrived; free. How many photos got one. */
  recover: () => Promise<number>;
  /** `queue.resume()` after `recover()`: use this one for "Resume". */
  resume: () => Promise<number>;
  /** `queue.retry(id)` after `recover()` for a failed photo: use this one for "Try again". */
  retry: (id: string) => Promise<boolean>;
}

/**
 * The batch of one person in one household on this device, resumable. `scope` is `<userId>:<householdId>`; when it
 * changes (another household), the hook moves on to that scope's own batch and lets the other go, stored as it was.
 */
export function useBulkSession({
  read,
  describe,
  describeAdded,
  scope,
}: SessionDeps & { scope: string }): BulkSessionApi {
  const [session, setSession] = useState(() =>
    bulkSessionFor(scope, { read, describe, describeAdded }),
  );
  // A session ends once its screen is gone and nothing is on its way. A component that kept one across that (its
  // effects were taken down and set up again much later) moves on to the scope's live session.
  const closed = useSyncExternalStore(
    session.subscribe,
    () => session.isClosed,
    () => false,
  );
  // Another scope is another batch: decided while rendering, so no render ever shows the wrong household's photos.
  if (session.scope !== scope || closed)
    setSession(bulkSessionFor(scope, { read, describe, describeAdded }));

  useEffect(
    () => session.setDeps({ read, describe, describeAdded }),
    [session, read, describe, describeAdded],
  );
  useEffect(() => session.connect(), [session]);

  const items = useSyncExternalStore(session.subscribeItems, session.getItems, session.getItems);
  const state = useSyncExternalStore(session.subscribe, session.getState, () => initial);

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
  const takeOver = useCallback(() => session.takeOver(), [session]);
  const recover = useCallback(() => session.recover(), [session]);
  const resume = useCallback(() => session.resume(), [session]);
  const retry = useCallback((id: string) => session.retry(id), [session]);

  return {
    ...state,
    queue: session.queue,
    items,
    summary: summarize(items),
    paused: session.queue.paused,
    resumeAt: session.queue.resumeAt,
    storageFull: session.queue.storageFull,
    add,
    setDefaultPlaceId,
    setServerSessionId,
    dismissRestored,
    reset,
    flush,
    takeOver,
    recover,
    resume,
    retry,
  };
}
