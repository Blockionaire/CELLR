import type { QueueSnapshot } from "./queue";

/**
 * WHERE A BATCH IS KEPT ON THE DEVICE, so a closed tab, a reload or a phone that put the browser to sleep does not
 * lose it. IndexedDB, behind a small promise wrapper; nothing here knows React.
 *
 * - One batch per scope (`<userId>:<householdId>`) on a device. A record of another scope is never returned.
 * - Two object stores: `sessions` (the batch as plain data, see `QueueSnapshot`) and `photos` (the prepared JPEG of
 *   a photo that still has to be read, by scope and item). A photo is deleted as soon as its item has an answer
 *   or left the batch; a read photo is shown from the server by its id.
 * - A batch nobody touched for `RETENTION_MS`, or that was started more than `MAX_AGE_MS` ago however recently it
 *   was touched, is deleted when it is found, not resumed.
 * - ONE TAB WRITES. The same batch can be open in two tabs; if both wrote, the last one would silently win. So a
 *   scope has one writer at a time (`openWriterLock`, at the foot of this file), and as a second line every stored
 *   record carries a revision (`rev`) and the tab that wrote it: `save` and `clear` are refused, in the same
 *   transaction that would write, when the stored revision is newer than the one the caller last saw. A refusal is
 *   answered, never thrown and never a quiet overwrite.
 * - NOTHING HERE THROWS OR REJECTS. Private browsing, a full disk, a blocked upgrade, a browser without IndexedDB:
 *   the store is then `available: false`, every call resolves to "nothing", and the scanner works as before, only
 *   not resumable.
 *
 * What is stored is the person's own data on their own device (wine names, label readings, photos): no secrets,
 * and never sent anywhere from here. `deleteAllSessions` removes all of it (signing out).
 */

export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * The most a batch may be old, counted from when it was STARTED, however recently it was touched: past this it is
 * deleted when found, exactly like one nobody touched. A batch carries the idempotency keys of its adds, and the
 * server forgets a key after 30 days; a batch kept alive by a touch every week would outlive its keys, and a late
 * retry of an add would then add the bottles twice. 14 days stays well inside the 30.
 */
export const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
export const RECORD_VERSION = 1;
export const DB_NAME = "cellr-scan";
const DB_VERSION = 1;
const SESSIONS = "sessions";
const PHOTOS = "photos";
/** A browser that never answers `open` (seen in private modes) must not keep the scanner waiting. */
const OPEN_TIMEOUT_MS = 2000;

export interface SessionRecord {
  v: 1;
  /** `<userId>:<householdId>` */
  scope: string;
  /**
   * How often this batch was written: one more with every save. A save that was made from an older revision than
   * the stored one is refused (another tab wrote in between).
   */
  rev: number;
  /** The tab that wrote this revision (a random id per open scanner), for telling "mine" from "another tab's". */
  tabId: string | null;
  /** The server's bulk session this batch belongs to, once there is one. */
  serverSessionId: string | null;
  startedAt: number;
  updatedAt: number;
  /** Where the bottles go by default: an id, null for "no place", undefined while not chosen. */
  defaultPlaceId: string | null | undefined;
  queue: QueueSnapshot;
}

interface PhotoRecord {
  scope: string;
  itemId: string;
  file: Blob;
  name: string;
  type: string;
  savedAt: number;
}

/** A batch about to be written: the store gives it its revision. */
export type SessionDraft = Omit<SessionRecord, "rev" | "tabId">;

/** Who writes, and from which revision: the one this tab last loaded or saved (0: none was stored). */
export interface WriteBase {
  base: number;
  tabId: string;
}

export type SaveResult =
  /** Written, as revision `rev`. */
  | { ok: true; rev: number }
  /**
   * `stale`: NOT written. The stored batch is at `rev`, newer than the caller's base: another tab wrote it.
   * `failed`: not written because the device could not (quota, private mode); this batch cannot be resumed.
   */
  | { ok: false; reason: "stale"; rev: number }
  | { ok: false; reason: "failed" };

export interface SessionStore {
  /** False: nothing is kept on this device, and every call below does nothing. */
  readonly available: boolean;
  /** The batch of this scope, unless there is none or it is too old (then it is deleted, photos and all). */
  load(): Promise<SessionRecord | null>;
  /** The same, for a tab that only looks: nothing is deleted, whatever is found. */
  peek(): Promise<SessionRecord | null>;
  /** The photos kept for this scope, by item id. */
  loadBlobs(): Promise<Map<string, File>>;
  /**
   * Writes the batch as the next revision, unless the stored one is newer than `by.base` (then nothing is written
   * and the answer says `stale`). Check and write are one transaction, so two tabs cannot both pass.
   */
  save(record: SessionDraft, by: WriteBase): Promise<SaveResult>;
  /** True when it was written; false means only that this photo cannot be resumed. */
  putBlob(itemId: string, file: File): Promise<boolean>;
  deleteBlob(itemId: string): Promise<void>;
  /**
   * Removes the batch of this scope and all its photos. With `base`: only when the stored batch is not newer than
   * that revision (false, and nothing removed, when it is).
   */
  clear(base?: number): Promise<boolean>;
}

export interface StoreOptions {
  /** The IndexedDB to use: the browser's by default; an in-memory one in tests. */
  idb?: IDBFactory | null | undefined;
  now?: () => number;
}

/** A stored revision; a batch written before revisions existed counts as 0. */
const revOf = (value: unknown): number => {
  const rev = (value as { rev?: unknown } | null | undefined)?.rev;
  return typeof rev === "number" && Number.isInteger(rev) && rev > 0 ? rev : 0;
};

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });

const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });

function browserIdb(): IDBFactory | null {
  try {
    return typeof indexedDB === "undefined" ? null : indexedDB;
  } catch {
    return null; // some privacy modes throw on the very mention of it
  }
}

/** Opens (and on first use creates) the database; null when that is not possible, for whatever reason. */
function openDb(idb: IDBFactory | null | undefined): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (!idb) return resolve(null);
    let settled = false;
    const done = (db: IDBDatabase | null) => {
      if (settled) {
        // answered after we gave up: do not keep a connection nobody uses
        try {
          db?.close();
        } catch {}
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(db);
    };
    const timer = setTimeout(() => done(null), OPEN_TIMEOUT_MS);
    try {
      const req = idb.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SESSIONS)) db.createObjectStore(SESSIONS);
        if (!db.objectStoreNames.contains(PHOTOS)) db.createObjectStore(PHOTOS);
      };
      req.onsuccess = () => {
        const db = req.result;
        // another tab upgrades the database: step aside instead of blocking it
        db.onversionchange = () => db.close();
        done(db);
      };
      req.onerror = () => done(null);
      req.onblocked = () => done(null);
    } catch {
      done(null);
    }
  });
}

/** Where a writer lease is kept in `sessions`: a scope never contains a slash, so it is never a batch's key. */
const LEASE_PREFIX = "lock/";
const photoKey = (scope: string, itemId: string) => `${scope}/${itemId}`;
const photoPrefix = (scope: string) => `${scope}/`;

/** One transaction over both stores; resolves to `fallback` whenever anything about it fails. */
async function transact<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  fallback: T,
  work: (sessions: IDBObjectStore, photos: IDBObjectStore) => Promise<T>,
): Promise<T> {
  try {
    const tx = db.transaction([SESSIONS, PHOTOS], mode);
    const done = finished(tx);
    // the work's own failure is what counts; the transaction's then follows and must not go unheard
    done.catch(() => undefined);
    const value = await work(tx.objectStore(SESSIONS), tx.objectStore(PHOTOS));
    await done;
    return value;
  } catch {
    return fallback;
  }
}

async function deletePhotos(photos: IDBObjectStore, keep: (key: string) => boolean) {
  const keys = await request(photos.getAllKeys());
  await Promise.all(
    keys
      .filter((k): k is string => typeof k === "string" && !keep(k))
      .map((k) => request(photos.delete(k))),
  );
}

/** The record as this version reads it: one written before revisions existed is revision 0, by nobody. */
const withRev = (r: SessionRecord): SessionRecord => ({
  ...r,
  rev: revOf(r),
  tabId: typeof r.tabId === "string" ? r.tabId : null,
});

const isRecord = (v: unknown, scope: string): v is SessionRecord => {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Partial<SessionRecord>;
  return (
    r.v === RECORD_VERSION &&
    r.scope === scope &&
    typeof r.startedAt === "number" &&
    typeof r.updatedAt === "number" &&
    (r.serverSessionId === null || typeof r.serverSessionId === "string") &&
    (r.defaultPlaceId === undefined ||
      r.defaultPlaceId === null ||
      typeof r.defaultPlaceId === "string") &&
    typeof r.queue === "object" &&
    r.queue !== null
  );
};

const expired = (updatedAt: unknown, now: number) =>
  typeof updatedAt !== "number" || now - updatedAt > RETENTION_MS || updatedAt - now > RETENTION_MS;
/** Not touched for too long, or started too long ago (`MAX_AGE_MS`). A writer lease has no start and no such cap. */
const outdated = (record: { updatedAt?: unknown; startedAt?: unknown } | undefined, now: number) =>
  expired(record?.updatedAt, now) ||
  (typeof record?.startedAt === "number" && now - record.startedAt > MAX_AGE_MS);

const asFile = (p: PhotoRecord): File | null => {
  if (typeof File !== "undefined" && p.file instanceof File) return p.file;
  if (typeof Blob !== "undefined" && p.file instanceof Blob)
    return new File([p.file], p.name || "photo.jpg", { type: p.type || p.file.type });
  return null;
};

const unavailable: SessionStore = {
  available: false,
  load: async () => null,
  peek: async () => null,
  loadBlobs: async () => new Map(),
  save: async () => ({ ok: false, reason: "failed" }),
  putBlob: async () => false,
  deleteBlob: async () => undefined,
  clear: async () => false,
};

/** The store of one scope. Always resolves; `available` says whether anything is really kept. */
export async function openSessionStore(
  scope: string,
  options: StoreOptions = {},
): Promise<SessionStore> {
  const now = options.now ?? Date.now;
  // a scope is "<userId>:<householdId>"; without both there is nobody to keep a batch for
  if (!scope || scope.includes("/")) return unavailable;
  const db = await openDb(options.idb === undefined ? browserIdb() : options.idb);
  if (!db) return unavailable;
  const prefix = photoPrefix(scope);

  return {
    available: true,

    load: () =>
      transact(db, "readwrite", null, async (sessions, photos) => {
        const found: unknown = await request(sessions.get(scope));
        if (found === undefined) return null;
        if (isRecord(found, scope) && !outdated(found, now())) return withRev(found);
        // too old, or not a record this version wrote: gone, with its photos
        await request(sessions.delete(scope));
        await deletePhotos(photos, (k) => !k.startsWith(prefix));
        return null;
      }),

    peek: () =>
      transact(db, "readonly", null, async (sessions) => {
        const found: unknown = await request(sessions.get(scope));
        return isRecord(found, scope) && !outdated(found, now()) ? withRev(found) : null;
      }),

    loadBlobs: () =>
      transact(db, "readonly", new Map<string, File>(), async (_sessions, photos) => {
        const keys = (await request(photos.getAllKeys())).filter(
          (k): k is string => typeof k === "string" && k.startsWith(prefix),
        );
        const found = await Promise.all(
          keys.map((k) => request(photos.get(k) as IDBRequest<PhotoRecord | undefined>)),
        );
        const blobs = new Map<string, File>();
        for (const p of found) {
          const file = p && p.scope === scope ? asFile(p) : null;
          if (p && file) blobs.set(p.itemId, file);
        }
        return blobs;
      }),

    save: (record, by) =>
      record.scope !== scope
        ? Promise.resolve<SaveResult>({ ok: false, reason: "failed" })
        : transact<SaveResult>(
            db,
            "readwrite",
            { ok: false, reason: "failed" },
            async (sessions) => {
              // Compare and write in one transaction: IndexedDB runs the write transactions of every tab one after
              // the other, so of two tabs saving from the same revision only the first is written.
              const stored = revOf(await request(sessions.get(scope)));
              if (stored > by.base) return { ok: false, reason: "stale", rev: stored };
              const rev = Math.max(stored, by.base) + 1;
              const next: SessionRecord = { ...record, rev, tabId: by.tabId };
              await request(sessions.put(next, scope));
              return { ok: true, rev };
            },
          ),

    putBlob: (itemId, file) =>
      transact(db, "readwrite", false, async (_sessions, photos) => {
        const value: PhotoRecord = {
          scope,
          itemId,
          file,
          name: file.name,
          type: file.type,
          savedAt: now(),
        };
        await request(photos.put(value, photoKey(scope, itemId)));
        return true;
      }),

    deleteBlob: (itemId) =>
      transact(db, "readwrite", undefined, async (_sessions, photos) => {
        await request(photos.delete(photoKey(scope, itemId)));
      }),

    clear: (base) =>
      transact(db, "readwrite", false, async (sessions, photos) => {
        if (base !== undefined && revOf(await request(sessions.get(scope))) > base) return false;
        await request(sessions.delete(scope));
        await deletePhotos(photos, (k) => !k.startsWith(prefix));
        return true;
      }),
  };
}

/**
 * Deletes every batch nobody touched for `RETENTION_MS`, of ANY scope on this device (someone who signed in here
 * once and never came back), with its photos; and photos that old without a batch. Called when the scanner opens.
 * Returns how many batches went.
 */
export async function purgeExpired(options: StoreOptions = {}): Promise<number> {
  const now = (options.now ?? Date.now)();
  const db = await openDb(options.idb === undefined ? browserIdb() : options.idb);
  if (!db) return 0;
  const purged = await transact(db, "readwrite", 0, async (sessions, photos) => {
    const scopes = (await request(sessions.getAllKeys())).filter(
      (k): k is string => typeof k === "string",
    );
    const gone: string[] = [];
    for (const scope of scopes) {
      const record = (await request(sessions.get(scope))) as
        { updatedAt?: unknown; startedAt?: unknown } | undefined;
      if (!outdated(record, now)) continue;
      await request(sessions.delete(scope));
      gone.push(scope);
    }
    const kept = new Set(scopes.filter((s) => !gone.includes(s)));
    for (const key of await request(photos.getAllKeys())) {
      if (typeof key !== "string") continue;
      const photo = (await request(photos.get(key))) as Partial<PhotoRecord> | undefined;
      const owned = typeof photo?.scope === "string" && kept.has(photo.scope);
      // a photo of a live batch stays; one without a batch stays only while it is fresh (its batch may be about
      // to be written for the first time)
      if (owned || !expired(photo?.savedAt, now)) continue;
      await request(photos.delete(key));
    }
    // an abandoned writer lease (`lock/<scope>`, see `openWriterLock`) goes the same way, and is not a batch
    return gone.filter((key) => !key.startsWith(LEASE_PREFIX)).length;
  });
  try {
    db.close();
  } catch {}
  return purged;
}

/** Removes every batch and photo kept on this device, of every scope: for signing out. */
export async function deleteAllSessions(options: StoreOptions = {}): Promise<void> {
  const db = await openDb(options.idb === undefined ? browserIdb() : options.idb);
  if (!db) return;
  await transact(db, "readwrite", undefined, async (sessions, photos) => {
    await request(sessions.clear());
    await request(photos.clear());
  });
  try {
    db.close();
  } catch {}
}

// ---- One writer per batch ------------------------------------------------------------------------------------

/**
 * WHO MAY WRITE THE BATCH OF A SCOPE. One tab at a time; the others only look (use-series.ts shows them the stored
 * batch and offers to take over).
 *
 * - With the Web Locks API (`navigator.locks`) the browser itself keeps the lock: one tab holds it, and it is
 *   released the moment that tab is closed, crashes or is discarded. There is no stale lock to clean up, and
 *   nothing to keep alive.
 * - WITHOUT Web Locks (older browsers), a LEASE in IndexedDB stands in: a small record `lock/<scope>` naming the
 *   tab and when its claim ends, renewed by a heartbeat. Taking it is one IndexedDB transaction, so two tabs can
 *   never both take a free lease. What remains is the lease's nature: a writer whose timers were stopped for longer
 *   than the lease (a frozen background tab, a sleeping device) loses it to another tab without knowing, until its
 *   next heartbeat or save. In that gap its photos may be written beside the new writer's; its RECORD cannot be:
 *   `save` refuses the older revision. A writer that is closed leaves its lease behind for at most `LEASE_MS`.
 * - Without IndexedDB nothing is kept, so there is nothing to guard: the lock is simply held.
 *
 * `acquire("try")` answers at once; `acquire("wait")` resolves true when the lock comes free (false when `release`
 * was called first); `acquire("steal")` takes it from whoever holds it (the holder is told through `onLost`). A
 * stolen lock is only safe together with the revision check: the tab it was taken from may still be mid-write.
 */
export interface WriterLock {
  readonly kind: "web-locks" | "lease" | "none";
  acquire(how: "try" | "wait" | "steal"): Promise<boolean>;
  /** Lets go of the lock and of any wait for it. */
  release(): Promise<void>;
  held(): boolean;
  /** Called when the lock was held and was taken away (stolen, or the lease was lost). Not after `release`. */
  onLost(fn: () => void): void;
}

/** How long a lease is good for without a heartbeat, and how often it is renewed (and a waiting tab looks). */
export const LEASE_MS = 12_000;
export const LEASE_BEAT_MS = 3_000;

/** The part of the Web Locks API that is used; `navigator.locks` in a browser, a stand-in in tests. */
export interface LockManagerLike {
  request(
    name: string,
    options: { mode?: "exclusive"; ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => Promise<void> | void,
  ): Promise<unknown>;
}

export interface LockOptions extends StoreOptions {
  /** A random id of this tab's scanner. */
  tabId: string;
  /** The Web Locks to use: the browser's by default; null to use the lease (also what tests of the lease pass). */
  locks?: LockManagerLike | null | undefined;
  leaseMs?: number;
  beatMs?: number;
}

export const lockName = (scope: string) => `cellr-scan:${scope}`;
const leaseKey = (scope: string) => `${LEASE_PREFIX}${scope}`;

interface Lease {
  lock: true;
  tabId: string;
  expires: number;
  /** So `purgeExpired` treats an abandoned lease like any other old record. */
  updatedAt: number;
}
const isLease = (v: unknown): v is Lease =>
  typeof v === "object" &&
  v !== null &&
  (v as Lease).lock === true &&
  typeof (v as Lease).tabId === "string" &&
  typeof (v as Lease).expires === "number";

function browserLocks(): LockManagerLike | null {
  try {
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    return locks && typeof locks.request === "function"
      ? (locks as unknown as LockManagerLike)
      : null;
  } catch {
    return null;
  }
}

const alwaysHeld: WriterLock = {
  kind: "none",
  acquire: async () => true,
  release: async () => undefined,
  held: () => true,
  onLost: () => undefined,
};

function webLock(locks: LockManagerLike, name: string): WriterLock {
  type Grant = { letGo: () => void };
  /** The grant this tab holds now: letting go of it is resolving the promise the browser waits for. */
  let holding: Grant | null = null;
  let waiting: AbortController | null = null;
  let lost: () => void = () => undefined;

  const ask = (options: Parameters<LockManagerLike["request"]>[1]) =>
    new Promise<boolean>((resolve) => {
      const mine: { grant: Grant | null } = { grant: null };
      const asked = locks.request(name, options, (lock) => {
        if (!lock) return resolve(false); // `ifAvailable`, and it was not
        return new Promise<void>((letGo) => {
          mine.grant = { letGo };
          holding = mine.grant;
          resolve(true);
        });
      });
      asked.then(
        () => undefined,
        () => {
          // Rejected: the wait was called off, or (once granted) another tab stole the lock.
          if (!mine.grant) return resolve(false);
          if (holding !== mine.grant) return; // let go by this tab itself, or replaced by a newer grant
          holding = null;
          lost();
        },
      );
    });

  return {
    kind: "web-locks",
    held: () => holding !== null,
    onLost: (fn) => {
      lost = fn;
    },
    async acquire(how) {
      if (holding) return true;
      try {
        if (how === "try") return await ask({ mode: "exclusive", ifAvailable: true });
        // A wait left standing would be granted after a stolen lock is let go again: called off first.
        waiting?.abort();
        waiting = null;
        if (how === "steal") return await ask({ mode: "exclusive", steal: true });
        const mine = new AbortController();
        waiting = mine;
        const got = await ask({ mode: "exclusive", signal: mine.signal });
        if (waiting === mine) waiting = null;
        return got;
      } catch {
        return false;
      }
    },
    async release() {
      waiting?.abort();
      waiting = null;
      const mine = holding;
      holding = null;
      mine?.letGo();
    },
  };
}

function leaseLock(db: IDBDatabase, scope: string, options: LockOptions): WriterLock {
  const now = options.now ?? Date.now;
  const leaseMs = options.leaseMs ?? LEASE_MS;
  const beatMs = options.beatMs ?? LEASE_BEAT_MS;
  const key = leaseKey(scope);
  const { tabId } = options;
  let held = false;
  let beat: ReturnType<typeof setInterval> | null = null;
  let poll: ReturnType<typeof setInterval> | null = null;
  let stopWaiting: ((got: boolean) => void) | null = null;
  let lost: () => void = () => undefined;

  const mine = (): Lease => ({ lock: true, tabId, expires: now() + leaseMs, updatedAt: now() });
  /** Takes the lease when it is free, expired or this tab's own (or, forced, whoever has it): one transaction. */
  const take = (force: boolean) =>
    transact(db, "readwrite", false, async (sessions) => {
      const found: unknown = await request(sessions.get(key));
      if (!force && isLease(found) && found.tabId !== tabId && found.expires > now()) return false;
      await request(sessions.put(mine(), key));
      return true;
    });
  /** Renews the lease if it is still this tab's; false when another tab has it now. */
  const renew = () =>
    transact<boolean | null>(db, "readwrite", null, async (sessions) => {
      const found: unknown = await request(sessions.get(key));
      if (isLease(found) && found.tabId !== tabId) return false;
      await request(sessions.put(mine(), key));
      return true;
    });
  const stopBeat = () => {
    if (beat !== null) clearInterval(beat);
    beat = null;
  };
  const stopPoll = (got: boolean) => {
    if (poll !== null) clearInterval(poll);
    poll = null;
    const done = stopWaiting;
    stopWaiting = null;
    done?.(got);
  };
  const hold = () => {
    held = true;
    stopBeat();
    beat = setInterval(() => {
      void renew().then((still) => {
        // null: the device could not answer; the lease is tried again at the next beat
        if (still !== false || !held) return;
        held = false;
        stopBeat();
        lost();
      });
    }, beatMs);
    return true;
  };

  return {
    kind: "lease",
    held: () => held,
    onLost: (fn) => {
      lost = fn;
    },
    async acquire(how) {
      if (held) return true;
      stopPoll(false);
      if (how !== "wait") return (await take(how === "steal")) ? hold() : false;
      if (await take(false)) return hold();
      return new Promise<boolean>((resolve) => {
        stopWaiting = resolve;
        poll = setInterval(() => {
          void take(false).then((got) => {
            if (!got || stopWaiting !== resolve) return;
            hold();
            stopPoll(true);
          });
        }, beatMs);
      });
    },
    async release() {
      stopPoll(false);
      stopBeat();
      if (!held) return;
      held = false;
      await transact(db, "readwrite", undefined, async (sessions) => {
        const found: unknown = await request(sessions.get(key));
        if (isLease(found) && found.tabId === tabId) await request(sessions.delete(key));
      });
    },
  };
}

/** The writer lock of one scope. Always resolves; see `WriterLock` for what each kind promises. */
export async function openWriterLock(scope: string, options: LockOptions): Promise<WriterLock> {
  if (!scope || scope.includes("/")) return alwaysHeld;
  const locks = options.locks === undefined ? browserLocks() : options.locks;
  if (locks) return webLock(locks, lockName(scope));
  const db = await openDb(options.idb === undefined ? browserIdb() : options.idb);
  return db ? leaseLock(db, scope, options) : alwaysHeld;
}
