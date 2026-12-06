import { DB_NAME } from "./session-store";

/*
 * TEST SUPPORT, not part of the app: the in-memory IndexedDB that session-store.test.ts and use-series.test.ts
 * share (the store, and the writer lease that lives in it). Nothing outside tests imports this file.
 */

/**
 * A small IndexedDB in memory: just what the store uses (open with an upgrade, object stores with out-of-line keys,
 * get / put / delete / clear / getAllKeys, and transactions that complete when their requests are done). Like the
 * real one it answers later, never at once, refuses a request on a transaction that is already over, and runs
 * writing transactions one after the other, whichever "tab" (connection) they come from. It can be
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
  /** When this transaction may start: a writing one waits for the writing ones before it, as in a browser. */
  private readonly start: Promise<void>;
  private finish: () => void = () => undefined;
  constructor(
    private readonly idb: FakeIdb,
    private readonly stores: Map<string, Map<string, unknown>>,
    private readonly mode: string,
  ) {
    if (mode === "readwrite") {
      this.start = idb.writing;
      idb.writing = new Promise((done) => (this.finish = done));
    } else this.start = Promise.resolve();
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
    void this.start.then(() =>
      setTimeout(() => {
        this.pending -= 1;
        if (this.over) return;
        if (fail) {
          req.error = new Error("QuotaExceededError");
          req.onerror?.();
          this.over = true;
          this.error = req.error;
          this.finish();
          this.onabort?.();
          return;
        }
        req.result = work();
        req.onsuccess?.();
        this.settle();
      }, 0),
    );
    return req;
  }
  /** Over once nothing is pending after the handlers (and their promises) had their turn. */
  private settle() {
    void this.start.then(() =>
      setTimeout(() => {
        if (this.over || this.pending > 0) return;
        this.over = true;
        this.finish();
        this.oncomplete?.();
      }, 0),
    );
  }
}
export class FakeIdb {
  /** How the next calls fail: at `open` ("throw", "error", "blocked", "hang"), or on a request ("put", ...). */
  fail: string | null = null;
  readonly dbs = new Map<string, Map<string, Map<string, unknown>>>();
  /** The writing transaction now under way (of any tab: they share one database), for the next one to wait on. */
  writing: Promise<void> = Promise.resolve();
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
export const fake = () => {
  const idb = new FakeIdb();
  return { idb, as: idb as unknown as IDBFactory };
};
