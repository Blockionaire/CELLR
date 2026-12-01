import type { QueueSnapshot } from "./queue";

/**
 * WHERE A BATCH IS KEPT ON THE DEVICE, so a closed tab, a reload or a phone that put the browser to sleep does not
 * lose it. IndexedDB, behind a small promise wrapper; nothing here knows React.
 *
 * - One batch per scope (`<userId>:<householdId>`) on a device. A record of another scope is never returned.
 * - Two object stores: `sessions` (the batch as plain data, see `QueueSnapshot`) and `photos` (the prepared JPEG of
 *   a photo that still has to be read, by scope and item). A photo is deleted as soon as its item has an answer
 *   or left the batch; a read photo is shown from the server by its id.
 * - A batch nobody touched for `RETENTION_MS` is deleted when it is found, not resumed.
 * - NOTHING HERE THROWS OR REJECTS. Private browsing, a full disk, a blocked upgrade, a browser without IndexedDB:
 *   the store is then `available: false`, every call resolves to "nothing", and the scanner works as before, only
 *   not resumable.
 *
 * What is stored is the person's own data on their own device (wine names, label readings, photos): no secrets,
 * and never sent anywhere from here. `deleteAllSessions` removes all of it (signing out).
 */

export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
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

export interface SessionStore {
  /** False: nothing is kept on this device, and every call below does nothing. */
  readonly available: boolean;
  /** The batch of this scope, unless there is none or it is too old (then it is deleted, photos and all). */
  load(): Promise<SessionRecord | null>;
  /** The photos kept for this scope, by item id. */
  loadBlobs(): Promise<Map<string, File>>;
  /** True when it was written. */
  save(record: SessionRecord): Promise<boolean>;
  /** True when it was written; false means only that this photo cannot be resumed. */
  putBlob(itemId: string, file: File): Promise<boolean>;
  deleteBlob(itemId: string): Promise<void>;
  /** Removes the batch of this scope and all its photos. */
  clear(): Promise<void>;
}

export interface StoreOptions {
  /** The IndexedDB to use: the browser's by default; an in-memory one in tests. */
  idb?: IDBFactory | null | undefined;
  now?: () => number;
}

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

const asFile = (p: PhotoRecord): File | null => {
  if (typeof File !== "undefined" && p.file instanceof File) return p.file;
  if (typeof Blob !== "undefined" && p.file instanceof Blob)
    return new File([p.file], p.name || "photo.jpg", { type: p.type || p.file.type });
  return null;
};

const unavailable: SessionStore = {
  available: false,
  load: async () => null,
  loadBlobs: async () => new Map(),
  save: async () => false,
  putBlob: async () => false,
  deleteBlob: async () => undefined,
  clear: async () => undefined,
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
        if (isRecord(found, scope) && !expired(found.updatedAt, now())) return found;
        // too old, or not a record this version wrote: gone, with its photos
        await request(sessions.delete(scope));
        await deletePhotos(photos, (k) => !k.startsWith(prefix));
        return null;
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

    save: (record) =>
      record.scope !== scope
        ? Promise.resolve(false)
        : transact(db, "readwrite", false, async (sessions) => {
            await request(sessions.put(record, scope));
            return true;
          }),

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

    clear: () =>
      transact(db, "readwrite", undefined, async (sessions, photos) => {
        await request(sessions.delete(scope));
        await deletePhotos(photos, (k) => !k.startsWith(prefix));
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
      const record = (await request(sessions.get(scope))) as { updatedAt?: unknown } | undefined;
      if (!expired(record?.updatedAt, now)) continue;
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
    return gone.length;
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
