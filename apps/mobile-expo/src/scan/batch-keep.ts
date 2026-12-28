import type { SecureStorage } from "../auth/token-store";
import { utf8Text } from "../features/import/read";
import type { Cipher, CopyOwner } from "../offline/vault";
import type { BatchItem } from "./batch-item";
import {
  filesOf,
  headText,
  itemText,
  KEPT_VERSION,
  NEWER,
  readHead,
  readItem,
  type KeptHead,
  type KeptItem,
  type KeptPicture,
  type Read,
} from "./batch-format";

/**
 * WHERE A BATCH SCAN IS KEPT ON THE DEVICE (docs/mobile/KEPT-BATCH.md), so that it outlives the app: sealed files in a
 * folder of its own (device/batch-files.ts), and in the Keychain their one key with whose batch it is. One batch, of one
 * person in one household.
 *
 * - EVERY BATCH HAS ITS OWN KEY, and the key goes first: whatever stays of a batch that was thrown away is noise.
 * - ONE FILE FOR THE BATCH, ONE FOR EACH PHOTO'S RECORD, and its pictures. A change writes one small file, whole or not
 *   at all, and a damaged one costs one photo. A photo's record is written after its pictures and deleted before them,
 *   so a kill halfway leaves files no record names: they go when the batch is opened.
 * - ONE QUEUE. Nothing here overlaps, and a write for a batch that was thrown away meanwhile writes nothing: `clear` is
 *   always the last word.
 * - THE KEY STAYS IN MEMORY while the batch is open, so that it can still be written when the phone is locked.
 * - A BATCH OF A NEWER APP is neither opened, nor deleted, nor written over; only a wipe, or another person or household,
 *   ends it.
 * - The disk or the Keychain not answering says nothing about the batch: that rejects, and nothing is deleted.
 */

/** Not touched for this long, or started this long ago: gone when it is found. The web's own limits, for one reason:
 * the server knows the key of an add for 30 days, and no add may ever be sent again after that. */
export const KEEP_MS = 7 * 86_400_000;
export const KEEP_AT_MOST_MS = 14 * 86_400_000;
/** A clock this far before the last write was put back: the batch's age cannot be known any more. */
export const CLOCK_BACK_MS = 86_400_000;

/** The files, by name. `write` replaces one whole or not at all. */
export interface BatchFiles {
  list(): Promise<string[]>;
  read(name: string): Promise<Uint8Array | null>;
  write(name: string, bytes: Uint8Array): Promise<void>;
  delete(name: string): Promise<void>;
  /** All of them, whatever wrote them. */
  clear(): Promise<void>;
}

/** Why a batch of this person that was there is not any more: to be said, never left out. */
export type Gone = "old" | "clock" | "damaged";

export type NotThere =
  | { status: "none" }
  | { status: "gone"; why: Gone }
  /** Made by a newer version of the app. */
  | { status: "newer" };

export type Found = NotThere | { status: "kept"; head: KeptHead };

/** A photo of the batch that was opened, and which of its pictures are there. */
export interface OpenedItem {
  item: BatchItem;
  full: { width: number; height: number } | null;
  small: boolean;
}

export interface Opened {
  status: "open";
  batch: KeptBatch;
  head: KeptHead;
  items: OpenedItem[];
  /** Photos whose record could not be read: they are gone. */
  damaged: number;
}

/** The pictures of a photo just taken. */
export interface NewPicture {
  full: Uint8Array;
  width: number;
  height: number;
  small: Uint8Array | null;
}

/**
 * The batch being worked on. Every write answers whether it was written: false when the batch was thrown away meanwhile.
 * It rejects when the device could not (a full disk): what was written before is still there.
 */
export interface KeptBatch {
  writeHead(head: KeptHead): Promise<boolean>;
  add(item: BatchItem, picture: NewPicture): Promise<boolean>;
  writeItem(item: BatchItem): Promise<boolean>;
  /** A picture's bytes; null when it is not there (any more) or cannot be opened. */
  picture(key: string, size: "full" | "small"): Promise<Uint8Array | null>;
  /** Deletes the full picture of a photo that cannot be read again. */
  dropFull(item: BatchItem): Promise<boolean>;
  /** Deletes a photo, record and pictures. */
  remove(key: string): Promise<boolean>;
}

export interface BatchKeep {
  /**
   * What is kept for this person in the household the server says is active (null: none). Reads one small file. A batch
   * of anyone else, or of another household, is deleted.
   */
  look(owner: { userId: string; householdId: string | null }): Promise<Found>;
  /** The kept batch, to go on with. */
  open(owner: CopyOwner): Promise<Opened | NotThere>;
  /**
   * A new batch. Null, and nothing is kept, while there is one that `look` finds: it is opened or cleared first, never
   * written over.
   */
  begin(owner: CopyOwner, head: KeptHead): Promise<KeptBatch | null>;
  /** The key, then every file. Rejects when anything may still be there. */
  clear(): Promise<void>;
}

/** The Keychain item's name, per environment as every other item (auth/token-store.ts). */
export const keptBatchKey = (environment: string): string => `cellr.batch.${environment}`;

const HEAD = "batch";
const RECORD = ".photo";
const recordName = (key: string) => `${key}${RECORD}`;

interface Item extends CopyOwner {
  key: string;
}
/** `userId` and `householdId` stay where they are in every version: whose it is can always be told. */
function itemOf(raw: string | null): Item | typeof NEWER | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as (Partial<Item> & { v?: unknown }) | null;
    if (typeof value?.v === "number" && value.v > KEPT_VERSION) return NEWER;
    if (!value?.key || !value.userId || !value.householdId) return null;
    return { key: value.key, userId: value.userId, householdId: value.householdId };
  } catch {
    return null;
  }
}
/** Whether it says that it is someone else's. */
function foreign(raw: string | null, owner: { userId: string; householdId: string | null }) {
  try {
    const value = JSON.parse(raw ?? "null") as Partial<Item> | null;
    const other = (known: unknown, asked: string | null) =>
      typeof known === "string" && known !== asked;
    return other(value?.userId, owner.userId) || other(value?.householdId, owner.householdId);
  } catch {
    return false;
  }
}

export function createBatchKeep(deps: {
  storage: SecureStorage;
  key: string;
  files: BatchFiles;
  cipher: Cipher;
  now?: () => number;
}): BatchKeep {
  const { storage, key: name, files, cipher } = deps;
  const now = deps.now ?? Date.now;
  /** The batch being worked on. */
  let current: object | null = null;
  /** How often everything was thrown away: a batch asked for before that is not begun after it. */
  let clears = 0;

  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  };

  // the file's name too: a file is only what it is called
  const context = ({ userId, householdId }: CopyOwner, file: string) =>
    new TextEncoder().encode(`${name}:${userId}:${householdId}:${file}`);
  const unseal = async (item: Item, file: string): Promise<Uint8Array | null> => {
    const sealed = await files.read(file);
    return sealed && cipher.open(sealed, item.key, context(item, file)).catch(() => null);
  };

  const remove = async () => {
    current = null;
    const failures: unknown[] = [];
    for (const part of [() => storage.deleteItem(name), () => files.clear()])
      await part().catch((error: unknown) => failures.push(error));
    if (failures.length > 0) throw failures[0];
  };
  /** Not to be kept any longer: thrown away, and said. */
  const gone = async (why: Gone): Promise<NotThere> => {
    await remove();
    return { status: "gone", why };
  };

  const find = async (owner: {
    userId: string;
    householdId: string | null;
  }): Promise<
    NotThere | { status: "kept"; item: Item; head: KeptHead; extra: Record<string, unknown> }
  > => {
    const raw = await storage.getItem(name);
    if (foreign(raw, owner)) {
      await remove();
      return { status: "none" };
    }
    const item = itemOf(raw);
    if (item === NEWER) return { status: "newer" };
    if (item === null) {
      // no key: noise, also what a back-up put on another phone
      if (raw !== null || (await files.list()).length > 0) await remove();
      return { status: "none" };
    }
    const sealed = await unseal(item, HEAD);
    const head = sealed && readHead(utf8Text(sealed));
    if (head === NEWER) return { status: "newer" };
    if (!head) {
      // killed between its key and its first file, there was no batch yet
      const started = (await files.list()).length > 0;
      const said = await gone("damaged");
      return started ? said : { status: "none" };
    }
    const { startedAt, touchedAt } = head.value;
    const at = now();
    if (touchedAt - at > CLOCK_BACK_MS) return gone("clock");
    if (at - touchedAt > KEEP_MS || at - startedAt > KEEP_AT_MOST_MS) return gone("old");
    return { status: "kept", item, head: head.value, extra: head.extra };
  };

  /** The writes of a batch, over what is known of its records (`known`, by key). */
  const handle = (
    item: Item,
    headExtra: Record<string, unknown>,
    known: Map<string, { picture: KeptPicture | null; extra: Record<string, unknown> }>,
  ): KeptBatch => {
    const mine = {};
    current = mine;
    const alive = () => current === mine;
    const write = async (file: string, bytes: Uint8Array): Promise<boolean> => {
      if (!alive()) return false;
      const sealed = await cipher.seal(bytes, item.key, context(item, file));
      if (!alive()) return false;
      await files.write(file, sealed);
      return true;
    };
    const writeText = (file: string, words: string) => write(file, new TextEncoder().encode(words));
    const writeRecord = async (of: BatchItem, picture: KeptPicture | null) => {
      const extra = known.get(of.key)?.extra ?? {};
      const written = await writeText(recordName(of.key), itemText(of, picture, extra));
      if (written) known.set(of.key, { picture, extra });
      return written;
    };
    return {
      writeHead: (head) => inOrder(() => writeText(HEAD, headText(head, headExtra))),
      add: (of, { full, width, height, small }) =>
        inOrder(async () => {
          const file = `${of.key}.full`;
          const smallFile = small && `${of.key}.small`;
          if (!(await write(file, full))) return false;
          if (small && smallFile && !(await write(smallFile, small))) return false;
          return writeRecord(of, { file, width, height, small: smallFile });
        }),
      // one that was removed meanwhile does not come back
      writeItem: (of) =>
        inOrder(async () => {
          const record = known.get(of.key);
          return record ? writeRecord(of, record.picture) : false;
        }),
      picture: (key, size) =>
        inOrder(async () => {
          const picture = known.get(key)?.picture;
          const file = size === "full" ? picture?.file : picture?.small;
          return alive() && file ? unseal(item, file) : null;
        }),
      dropFull: (of) =>
        inOrder(async () => {
          const picture = known.get(of.key)?.picture;
          if (!picture?.file) return alive() && known.has(of.key);
          if (!(await writeRecord(of, { ...picture, file: null }))) return false;
          await files.delete(picture.file);
          return true;
        }),
      remove: (key) =>
        inOrder(async () => {
          const record = known.get(key);
          if (!alive() || !record) return false;
          await files.delete(recordName(key));
          known.delete(key);
          for (const file of filesOf({ value: { picture: record.picture }, extra: record.extra }))
            await files.delete(file);
          return true;
        }),
    };
  };

  return {
    look: (owner) =>
      inOrder(async () => {
        const found = await find(owner);
        return found.status === "kept" ? { status: "kept", head: found.head } : found;
      }),

    open(owner) {
      const asked = clears;
      return inOrder(async () => {
        const found = await find(owner);
        if (found.status !== "kept") return found;
        const names = await files.list();
        const there = new Set(names);
        const records: Read<KeptItem>[] = [];
        let damaged = 0;
        for (const file of names) {
          if (!file.endsWith(RECORD)) continue;
          const plain = await unseal(found.item, file);
          const record = plain && readItem(utf8Text(plain));
          if (record === NEWER) return { status: "newer" };
          if (record && recordName(record.value.item.key) === file) records.push(record);
          else damaged += 1;
        }
        // Nothing of a newer app is in it: now what no record names can go.
        const named = new Set([HEAD, ...records.map((r) => recordName(r.value.item.key))]);
        for (const file of records.flatMap(filesOf)) named.add(file);
        for (const file of names) if (!named.has(file)) await files.delete(file);

        const keys = new Set(records.map((r) => r.value.item.key));
        const known = new Map<
          string,
          { picture: KeptPicture | null; extra: Read<KeptItem>["extra"] }
        >();
        const items = records
          .sort((a, b) => a.value.item.n - b.value.item.n)
          .map(({ value: { item, picture }, extra }): OpenedItem => {
            const file = picture?.file && there.has(picture.file) ? picture.file : null;
            const small = picture?.small && there.has(picture.small) ? picture.small : null;
            known.set(item.key, { picture: picture && { ...picture, file, small }, extra });
            // the photo it was counted with is gone: it stands on its own, and is looked at again
            const alone = item.mergedInto !== null && !keys.has(item.mergedInto);
            return {
              item: alone ? { ...item, mergedInto: null, confirmed: false } : item,
              full: picture && file ? { width: picture.width, height: picture.height } : null,
              small: small !== null,
            };
          });
        const counter = Math.max(found.head.counter, ...items.map(({ item }) => item.n));
        if (clears !== asked) return { status: "none" };
        return {
          status: "open",
          batch: handle(found.item, found.extra, known),
          head: { ...found.head, counter },
          items,
          damaged,
        };
      });
    },

    begin(owner, head) {
      const asked = clears;
      return inOrder(async () => {
        const found = await find(owner);
        if (found.status === "kept" || found.status === "newer") return null;
        await files.clear();
        const item: Item = {
          key: await cipher.newKey(),
          userId: owner.userId,
          householdId: owner.householdId,
        };
        if (clears !== asked) return null;
        await storage.setItem(name, JSON.stringify({ v: KEPT_VERSION, ...item }));
        const sealed = await cipher.seal(
          new TextEncoder().encode(headText(head)),
          item.key,
          context(item, HEAD),
        );
        // thrown away meanwhile: the `clear` that waits its turn takes the key with it
        if (clears !== asked) return null;
        await files.write(HEAD, sealed);
        return clears === asked ? handle(item, {}, new Map()) : null;
      });
    },

    clear() {
      current = null;
      clears += 1;
      return inOrder(remove);
    },
  };
}
