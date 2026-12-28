import type { ScanResult } from "@cellr/domain";
import type { SecureStorage } from "../auth/token-store";
import type { BatchFiles } from "../scan/batch-keep";
import { newItem, type BatchItem } from "../scan/batch-item";

/**
 * A phone for the kept batch (scan/batch-keep.ts): its Keychain and its files, which outlive the app. `dieAfter(n)`
 * kills the app once `n` more things were changed on it: nothing of that app is written or deleted after that, until
 * `restart`.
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
  const batchFiles: BatchFiles = {
    async list() {
      alive();
      return [...files.keys()];
    },
    async read(name) {
      alive();
      if (failing.read) throw new Error("disk read failed");
      return files.get(name) ?? null;
    },
    async write(name, bytes) {
      if (failing.write) throw new Error("disk full");
      change(() => files.set(name, bytes));
    },
    async delete(name) {
      if (failing.delete) throw new Error("disk delete failed");
      change(() => files.delete(name));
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
    batchFiles,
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
    image: { id: imageId, width: 1200, height: 1600 },
    outcome: "new",
    facts: { producer: "Château Alpha", name, vintage: 2019, grapes: ["Merlot"], confidence: {} },
    matches: [],
    reason: null,
    labelCorners: null,
  }) as unknown as ScanResult;
