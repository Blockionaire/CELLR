import type { ScanResult } from "@cellr/domain";
import type { SecureStorage } from "../auth/token-store";
import { wholeFiles, type Disk } from "../scan/batch-disk";
import { newItem, type BatchItem } from "../scan/batch-item";

/**
 * A phone for the kept batch (scan/batch-keep.ts): its Keychain and its files, which outlive the app. `dieAfter(n)`
 * kills the app once `n` more things were changed on it: nothing of that app is written or deleted after that, until
 * `restart`. Its disk promises as little as the real one: a file is there before it is whole, and nothing is replaced
 * in one step, so a kill comes in between as well.
 */
export function fakePhone() {
  const items = new Map<string, string>();
  const files = new Map<string, Uint8Array>();
  const failing: { get?: boolean; read?: boolean; write?: boolean; delete?: boolean } = {};
  let left = Infinity;
  let changes = 0;
  const change = (make: () => void) => {
    if (left <= 0) throw new Error("the app was killed");
    left -= 1;
    changes += 1;
    make();
  };
  const alive = () => {
    if (left <= 0) throw new Error("the app was killed");
  };
  const storage: SecureStorage = {
    async getItem(key) {
      alive();
      if (failing.get) throw new Error("keychain read failed");
      return items.get(key) ?? null;
    },
    setItem: async (key, value) => change(() => items.set(key, value)),
    deleteItem: async (key) => change(() => items.delete(key)),
  };
  const part = (bytes: Uint8Array) => bytes.slice(0, Math.ceil(bytes.length / 2));
  const disk: Disk = {
    async list() {
      alive();
      return [...files.keys()];
    },
    async has(name) {
      alive();
      return files.has(name);
    },
    async read(name) {
      alive();
      if (failing.read) throw new Error("disk read failed");
      return files.get(name) ?? null;
    },
    async write(name, bytes) {
      change(() => files.set(name, part(bytes)));
      if (failing.write) throw new Error("disk full");
      change(() => files.set(name, bytes));
    },
    async move(from, to) {
      const bytes = files.get(from);
      if (!bytes || files.has(to)) throw new Error(`cannot move ${from} to ${to}`);
      change(() => {
        files.delete(from);
        files.set(to, bytes);
      });
    },
    async delete(name) {
      if (failing.delete) throw new Error("disk delete failed");
      if (files.has(name)) change(() => files.delete(name));
      else alive();
    },
    async clear() {
      if (failing.delete) throw new Error("disk delete failed");
      // one after another, as a folder goes
      for (const name of [...files.keys()]) change(() => files.delete(name));
    },
  };
  return {
    items,
    files,
    failing,
    storage,
    disk,
    batchFiles: wholeFiles(disk),
    dieAfter: (n: number) => void (left = n),
    restart: () => void (left = Infinity),
    get dead() {
      return left <= 0;
    },
    get changes() {
      return changes;
    },
    get empty() {
      return items.size === 0 && files.size === 0;
    },
  };
}

export const photoItem = (key: string, n: number, change: Partial<BatchItem> = {}): BatchItem => ({
  ...newItem(key, n, { uri: `file:///${key}.jpg`, width: 1200, height: 1600, thumbUri: null }),
  ...change,
});

export const bytesOf = (words: string) => new TextEncoder().encode(words);

/** A label that was read, with grapes and all else this app has no field for. */
export const reading = (imageId: string, name: string): ScanResult =>
  ({
    image: { id: imageId, width: 1200, height: 1600, blurColor: null },
    outcome: "new",
    facts: {
      producer: "Château Alpha",
      name,
      year: 2019,
      nonVintage: false,
      type: "red",
      countryCode: "FR",
      region: null,
      appellation: null,
      grapes: ["Merlot"],
      abv: null,
      volumeMl: null,
      confidence: { producer: "high", name: "high", year: "high" },
    },
    matches: [],
    reason: null,
    labelCorners: null,
  }) satisfies ScanResult;
