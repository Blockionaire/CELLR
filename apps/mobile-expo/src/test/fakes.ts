import type { QueryClient } from "@tanstack/react-query";
import { createUnsureWithdrawals } from "../api/consent";
import type { SecureStorage } from "../auth/token-store";
import type { TokenSet } from "../auth/tokens";
import { createPhotoFileRegistry, type PhotoFileSystem } from "../scan/photo-files";
import { createInsightAsks } from "../features/cellar/insight-asks";
import { createHint, type HintMarker } from "../features/cellar/once-hint";
import { createRecommendings } from "../features/friends/recommend-store";
import { Entrances } from "../features/home/tonight-motion";
import { ListWish } from "../features/onboarding/list-wish";
import { createImportMarks } from "../features/import/marks";
import { createPriceRounds, type TextFile } from "../features/insights/price-rounds";
import { createLanguage } from "../i18n/language";
import { createBatchStore } from "../scan/batch";
import { fakePhone } from "./fake-batch";
import { MovedNotes } from "../features/places/moved";
import { createScanStore } from "../scan/store";
import type { WipeParts } from "../wipe";
import { fakeCopyFiles } from "./fake-copy";

/** Test doubles. The token values are plain words on purpose: nothing here should look like a real credential. */

export interface FakeStorage extends SecureStorage {
  items: Map<string, string>;
  /** Every call, in order: "get key", "set key", "delete key". */
  calls: string[];
  /** Make the next calls of one kind fail. */
  failing: { get?: boolean; set?: boolean; delete?: boolean };
}

export function fakeStorage(initial: Record<string, string> = {}): FakeStorage {
  const items = new Map(Object.entries(initial));
  const calls: string[] = [];
  const failing: FakeStorage["failing"] = {};
  return {
    items,
    calls,
    failing,
    async getItem(key) {
      calls.push(`get ${key}`);
      if (failing.get) throw new Error("keychain read failed");
      return items.get(key) ?? null;
    },
    async setItem(key, value) {
      calls.push(`set ${key}`);
      if (failing.set) throw new Error("keychain write failed");
      items.set(key, value);
    },
    async deleteItem(key) {
      calls.push(`delete ${key}`);
      if (failing.delete) throw new Error("keychain delete failed");
      items.delete(key);
    },
  };
}

export const tokens = (n: number, overrides: Partial<TokenSet> = {}): TokenSet => ({
  accessToken: `access-${n}`,
  refreshToken: `refresh-${n}`,
  expiresAt: 10_000,
  userId: "user-a",
  ...overrides,
});

/** A promise settled from outside, to hold a request "in flight" for as long as a test needs. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets every already-queued microtask and promise callback run. */
export const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

export function jsonResponse(status: number, body?: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => {
      if (body === undefined) throw new Error("no body");
      return body;
    },
  } as Response;
}

/**
 * An error of the hosting platform's own (a function cut off, a route that is not there): the shape of our errors, with
 * a code that is none of ours. Seen for a 404; taken to be the same for its other statuses.
 */
export const platformAnswer = (status: number, headers: Record<string, string> = {}): Response =>
  new Response(
    JSON.stringify({ error: { code: String(status), message: "A platform's own sentence" } }),
    { status, headers: { "content-type": "application/json", ...headers } },
  );

/** What a fake photo file holds: its own name, as bytes, so a test can tell which file was sent. */
export const contentOf = (uri: string) => new TextEncoder().encode(`jpeg bytes of ${uri}`);

/** A device's files, in memory: the photo files the camera wrote, and the modules' folders. */
export function fakeFiles(initial: string[] = []) {
  const files = new Set(initial);
  const failing: { delete?: boolean; read?: boolean; list?: boolean } = {};
  const fs: PhotoFileSystem = {
    async readFile(uri) {
      if (failing.read || !files.has(uri)) throw new Error(`cannot read ${uri}`);
      return contentOf(uri);
    },
    deleteFile(uri) {
      if (failing.delete) throw new Error("file delete failed");
      files.delete(uri);
    },
    deleteModuleFolders() {
      if (failing.delete) throw new Error("folder delete failed");
      for (const uri of [...files])
        if (/\/(ImagePicker|ImageManipulator|Camera)\//.test(uri)) files.delete(uri);
    },
    listPhotoFiles() {
      if (failing.list) throw new Error("folder list failed");
      return [...files].filter((uri) => /\.(jpe?g|png|heic|heif)$/i.test(uri));
    },
  };
  return { files, failing, fs, copy: fakeCopyFiles(), batch: fakePhone(), scan: fakePhone() };
}

/** A small text file of the app's own (device/price-rounds-file.ts), in memory. */
export function fakeTextFile(initial: string | null = null): TextFile & { text: string | null } {
  const file = {
    text: initial,
    read: () => file.text,
    write: (text: string) => void (file.text = text),
    remove: () => void (file.text = null),
  };
  return file;
}

/** Everything wipe.ts clears besides the query cache, with stand-ins for the device's files and image caches. */
/** The empty file that says a hint was shown. */
export function fakeHintMarker(): HintMarker & { there: boolean } {
  const marker = {
    there: false,
    exists: async () => marker.there,
    write: async () => void (marker.there = true),
    remove: async () => void (marker.there = false),
  };
  return marker;
}

export function fakeWipeParts(queryClient: QueryClient) {
  const disk = fakeFiles();
  const photoFiles = createPhotoFileRegistry(disk.fs);
  const imageCache = { cleared: 0, clear: async () => void (imageCache.cleared += 1) };
  const savedCopy = { forgotten: 0, forget: async () => void (savedCopy.forgotten += 1) };
  const unsureWithdrawals = createUnsureWithdrawals();
  const review = { forgotten: 0, forget: () => void (review.forgotten += 1) };
  const parts: WipeParts = {
    queryClient,
    scans: createScanStore(),
    batches: createBatchStore(),
    photoFiles,
    imageCache,
    unsureWithdrawals,
    insightAsks: createInsightAsks(),
    recommendings: createRecommendings(() => "recommendation-key"),
    importMarks: createImportMarks({ storage: fakeStorage(), key: "imports" }),
    entrances: new Entrances(),
    lastTaken: new Map(),
    movedNotes: new MovedNotes(),
    savedCopy,
    swipeHint: createHint(fakeHintMarker()),
    turnHint: createHint(fakeHintMarker()),
    priceRounds: createPriceRounds(fakeTextFile()),
    keptBatch: { clear: async () => undefined },
    keptScan: { wipe: async () => undefined },
    listWish: new ListWish(),
    review,
    language: createLanguage(fakeTextFile(), () => "en", fakeTextFile()),
  };
  return { parts, disk, photoFiles, imageCache, unsureWithdrawals, savedCopy, review };
}
