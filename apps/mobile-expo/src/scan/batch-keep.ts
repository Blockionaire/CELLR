import type { SecureStorage } from "../auth/token-store";
import { utf8Text } from "../features/import/read";
import type { Cipher, CopyOwner } from "../offline/vault";
import { BATCH_LIMIT, type BatchItem } from "./batch-item";
import {
  filesOf,
  headText,
  itemText,
  KEPT_VERSION,
  leftOf,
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
 * folder of its own (device/batch-files.ts), and in the Keychain their one key with whose batch it is and when it began.
 * One batch, of one person in one household.
 *
 * - EVERY BATCH HAS ITS OWN KEY, and the key goes first: whatever stays of a batch that was thrown away is noise.
 * - ONE FILE FOR THE BATCH, ONE FOR EACH PHOTO'S RECORD, and its pictures. A change writes one small file, whole or not
 *   at all (scan/batch-disk.ts), and a damaged one costs one photo. A photo's record is written after its pictures and
 *   deleted before them, so a kill halfway leaves files no record names: they go when the batch is opened. The batch's own
 *   file can be made again from the photos'.
 * - ONE QUEUE. Nothing here overlaps, and a write for a batch that was thrown away meanwhile writes nothing: `clear` is
 *   always the last word.
 * - THE KEY STAYS IN MEMORY while the batch is open, so that it can still be written when the phone is locked.
 * - OF ANOTHER PERSON: deleted without a word. OF ANOTHER HOUSEHOLD OF THEIRS: never opened there, and not deleted before
 *   they were told: `look` says what there is, and whoever tells them calls `clear`.
 * - ONE THAT HAD TO GO LEAVES A NOTE, until its person was told (`told`): whose it was and why, and nothing of what was in
 *   it. The note takes the place of the key in one step, so the batch never goes without it.
 * - A BATCH OF A NEWER APP is neither opened, nor deleted, nor written over; only a wipe, another person or its age ends
 *   it.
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
  /** Ends what a kill cut off, and clears away what is left of it. */
  list(): Promise<string[]>;
  read(name: string): Promise<Uint8Array | null>;
  write(name: string, bytes: Uint8Array): Promise<void>;
  delete(name: string): Promise<void>;
  /** All of them, whatever wrote them. */
  clear(): Promise<void>;
}

/**
 * Why a batch that was there is not any more: to be said, never left out. `restored`: its files were there without the
 * key, as a back-up puts them on another phone. Whose they were cannot be told, so nor is that said.
 */
const GONE = ["old", "clock", "damaged", "restored"] as const;
export type Gone = (typeof GONE)[number];

export type NotThere =
  | { status: "none" }
  /** Answered until they were told. */
  | { status: "gone"; why: Gone }
  /** Made by a newer version of the app. */
  | { status: "newer" }
  /** Theirs, and of another household than the active one. How much is left in it; null when a newer app made it. */
  | { status: "household"; photos: number | null; bottles: number | null }
  /** There is one of theirs, and which household is active is not known: nothing more is said of it, or done to it. */
  | { status: "unknown" };

/** The household active for someone, `id` null when they have none; or that it is not known (yet). */
export type ActiveHousehold = { id: string | null } | "unknown";

export interface Asker {
  userId: string;
  household: ActiveHousehold;
}

export type Found = NotThere | { status: "kept"; startedAt: number; head: KeptHead };

/** What came of a change: it is on the device; the batch is gone from it; or that photo has no record on it. */
export type Wrote = "done" | "gone" | "no-record";

/** A photo of the batch that was opened, and which of its pictures are there. */
export interface OpenedItem {
  item: BatchItem;
  full: { width: number; height: number } | null;
  small: boolean;
}

export interface Opened {
  status: "open";
  batch: KeptBatch;
  startedAt: number;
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
 * The batch being worked on. A change rejects when the device could not make it (a full disk): what was there before still
 * is. It is `gone` when it was thrown away meanwhile. It does not get too old while it is open: only the next look does that.
 */
export interface KeptBatch {
  /** The batch's own record. `touchedAt` in it is what keeps the batch: no other write moves that. */
  writeHead(head: KeptHead): Promise<Wrote>;
  /** A photo with its pictures; null when they are not there any more. */
  add(item: BatchItem, picture: NewPicture | null): Promise<Wrote>;
  /** Its record again. Its full picture goes when the photo has none any more (`photo` is null). */
  writeItem(item: BatchItem): Promise<Wrote>;
  /** A picture's bytes; null when it is not there (any more) or cannot be opened. */
  picture(key: string, size: "full" | "small"): Promise<Uint8Array | null>;
  /** Deletes a photo, record and pictures. */
  remove(key: string): Promise<Wrote>;
}

export interface BatchKeep {
  /**
   * What is kept for this person. Reads one small file. A batch of anyone else, and one that is too old, is deleted: so
   * it is asked at every start of the app.
   */
  look(owner: Asker): Promise<Found>;
  /** The kept batch, to go on with. */
  open(owner: Asker): Promise<Opened | NotThere>;
  /**
   * A new batch, begun at `startedAt`. Null, and nothing is kept, while `look` finds anything: one that is there is opened
   * or cleared first, and its person is told first (`told`) of one that is not. Neither is ever written over.
   */
  begin(owner: CopyOwner, startedAt: number, head: KeptHead): Promise<KeptBatch | null>;
  /** The household of what is kept for this person; null when nothing is, or it cannot be told. Changes nothing. */
  householdOf(userId: string): Promise<string | null>;
  /** This person has been told that their batch is gone: the note of it goes. */
  told(userId: string): Promise<void>;
  /** The key, or the note, then every file. Rejects when anything may still be there. */
  clear(): Promise<void>;
}

/** The Keychain item's name, per environment as every other item (auth/token-store.ts). */
export const keptBatchKey = (environment: string): string => `cellr.batch.${environment}`;
/** The one scan that is not saved (scan/kept-scan.ts). */
export const keptScanKey = (environment: string): string => `cellr.scan.${environment}`;
/** That one made room for a newer scan although it may have been saved (scan/kept-scan.ts). */
export const replacedScanKey = (environment: string): string =>
  `cellr.scan.${environment}.replaced`;

const HEAD = "batch";
const RECORD = ".photo";
const recordName = (key: string) => `${key}${RECORD}`;

interface Item extends CopyOwner {
  key: string;
  /** Written once. Here, so that a batch of a newer app, or one whose own file is lost, still goes in time. */
  startedAt: number;
}
/** These stay where they are in every version: whose a batch is, and how old, can always be told. `gone`: only a note. */
type Label = { [K in "v" | "gone" | keyof Item]?: unknown };
function labelOf(raw: string | null): Label | null {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    return typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}
const whyGone = (label: Label | null): Gone | undefined => GONE.find((why) => why === label?.gone);
const isNewer = ({ v }: Label) => typeof v === "number" && v > KEPT_VERSION;
function itemOf({ key, userId, householdId, startedAt }: Label): Item | null {
  const texts = [key, userId, householdId].every((part) => typeof part === "string" && part !== "");
  return texts && typeof startedAt === "number"
    ? ({ key, userId, householdId, startedAt } as Item)
    : null;
}

/** Why a batch from then must go, if it must. `touchedAt` null: when it was last touched is not known. */
export function overdue(startedAt: number, touchedAt: number | null, at: number): Gone | null {
  if (Math.max(startedAt, touchedAt ?? startedAt) - at > CLOCK_BACK_MS) return "clock";
  if (at - startedAt > KEEP_AT_MOST_MS) return "old";
  return touchedAt !== null && at - touchedAt > KEEP_MS ? "old" : null;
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
  const seal = (item: Item, file: string, plain: Uint8Array | string) =>
    cipher.seal(
      typeof plain === "string" ? new TextEncoder().encode(plain) : plain,
      item.key,
      context(item, file),
    );
  const unseal = async (item: Item, file: string): Promise<Uint8Array | null> => {
    const sealed = await files.read(file);
    return sealed && cipher.open(sealed, item.key, context(item, file)).catch(() => null);
  };

  const remove = async () => {
    current = null;
    const failures: unknown[] = [];
    // the batch's own file right after the key: without both, nothing takes the rest for a batch (`find`)
    for (const part of [
      () => storage.deleteItem(name),
      () => files.delete(HEAD),
      () => files.clear(),
    ])
      await part().catch((error: unknown) => failures.push(error));
    if (failures.length > 0) throw failures[0];
  };
  /** Not to be kept any longer: thrown away, with the note in the place of its key. */
  const gone = async (why: Gone, { userId }: Asker): Promise<NotThere> => {
    current = null;
    await storage.setItem(name, JSON.stringify({ v: KEPT_VERSION, userId, gone: why }));
    await files.clear();
    return { status: "gone", why };
  };

  /** Every photo's record that can be read, and how many cannot. */
  const recordsOf = async (item: Item, names: readonly string[]) => {
    const records: Read<KeptItem>[] = [];
    let damaged = 0;
    for (const file of names) {
      if (!file.endsWith(RECORD)) continue;
      const plain = await unseal(item, file);
      const record = plain && readItem(utf8Text(plain));
      if (record === NEWER) return NEWER;
      if (record && recordName(record.value.item.key) === file) records.push(record);
      else damaged += 1;
    }
    return { records, damaged };
  };
  /** The batch's own record made again from its photos'. Null when there is none to make it from. */
  const madeAgain = async (item: Item, names: readonly string[]) => {
    const read = await recordsOf(item, names);
    if (read === NEWER) return NEWER;
    const items = read.records.map((record) => record.value.item);
    if (items.length === 0) return null;
    const head: KeptHead = {
      // not known: from now on, and never longer than its start allows
      touchedAt: now(),
      // a new one is started when it is needed. Without a sign that this server keeps any, there is said to be none:
      // then a photo that was being read is not taken for one that was never sent
      sessionId: items.some((i) => i.sentIn !== null) ? undefined : null,
      counter: Math.max(...items.map((i) => i.n)),
      limit: BATCH_LIMIT,
      stop: null,
      ...leftOf(items),
    };
    const sealed = await seal(item, HEAD, headText(head));
    await files.write(HEAD, sealed).catch(() => undefined); // then it is made again the next time
    return { value: head, extra: {} };
  };

  const find = async (
    owner: Asker,
  ): Promise<
    NotThere | { status: "kept"; item: Item; head: KeptHead; extra: Record<string, unknown> }
  > => {
    const raw = await storage.getItem(name);
    const label = labelOf(raw);
    if (typeof label?.userId === "string" && label.userId !== owner.userId) {
      await remove();
      return { status: "none" };
    }
    const noted = whyGone(label);
    if (noted) {
      if ((await files.list()).length > 0) await files.clear(); // a kill came in between
      return { status: "gone", why: noted };
    }
    const unknown = owner.household === "unknown";
    const elsewhere = owner.household !== "unknown" && label?.householdId !== owner.household.id;
    /** Made by a newer app: nothing in it is looked at, but its age is the same in every version. */
    const newer = async (): Promise<NotThere> => {
      const at = label?.startedAt;
      const why = typeof at === "number" ? overdue(at, null, now()) : null;
      if (why) return gone(why, owner);
      if (unknown) return { status: "unknown" };
      return elsewhere ? { status: "household", photos: null, bottles: null } : { status: "newer" };
    };
    if (label && isNewer(label)) return newer();
    const item = label && itemOf(label);
    if (!item) {
      // no key: noise
      const names = await files.list();
      if (raw === null && names.includes(HEAD)) return gone("restored", owner);
      if (raw !== null || names.length > 0) await remove();
      return { status: "none" };
    }
    const sealed = await unseal(item, HEAD);
    let head = sealed && readHead(utf8Text(sealed));
    if (!head) {
      const names = await files.list();
      head = await madeAgain(item, names);
      if (!head) {
        if (names.length > 0) return gone("damaged", owner);
        // killed between its key and its first file: there was no batch yet
        await remove();
        return { status: "none" };
      }
    }
    if (head === NEWER) return newer();
    const { touchedAt, photos, bottles } = head.value;
    const why = overdue(item.startedAt, touchedAt, now());
    // nothing was left to do in it: nothing to say either
    if (photos === 0 && (why || elsewhere)) {
      await remove();
      return { status: "none" };
    }
    if (why) return gone(why, owner);
    if (unknown) return { status: "unknown" };
    if (elsewhere) return { status: "household", photos, bottles };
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
    /** Runs a change of a batch that is still there. */
    const change = (work: () => Promise<Wrote>) =>
      inOrder(async () => {
        // however old it is, or whatever the clock says: photos of a batch that is open may lie nowhere else
        return alive() ? work() : "gone";
      });
    const write = async (file: string, plain: Uint8Array | string): Promise<Wrote> => {
      const sealed = await seal(item, file, plain);
      if (!alive()) return "gone";
      await files.write(file, sealed);
      return "done";
    };
    const writeRecord = async (of: BatchItem, picture: KeptPicture | null) => {
      const extra = known.get(of.key)?.extra ?? {};
      const wrote = await write(recordName(of.key), itemText(of, picture, extra));
      if (wrote === "done") known.set(of.key, { picture, extra });
      return wrote;
    };
    return {
      writeHead: (head) => change(() => write(HEAD, headText(head, headExtra))),
      add: (of, picture) =>
        change(async () => {
          const file = `${of.key}.full`;
          const small = picture?.small ? `${of.key}.small` : null;
          const { width, height } = picture ?? {};
          try {
            if (picture && (await write(file, picture.full)) === "gone") return "gone";
            if (small && (await write(small, picture!.small!)) === "gone") return "gone";
            return await writeRecord(
              of,
              picture && { file, width: width!, height: height!, small },
            );
          } catch (error) {
            // a full disk: nothing of it stays to fill it further
            if (!known.has(of.key))
              for (const made of [recordName(of.key), file, `${of.key}.small`])
                await files.delete(made).catch(() => undefined);
            throw error;
          }
        }),
      writeItem: (of) =>
        change(async () => {
          const record = known.get(of.key);
          if (!record) return "no-record";
          const file = record.picture?.file;
          if (of.photo || !file) return writeRecord(of, record.picture);
          // the record first: it never names a picture that is not there
          const wrote = await writeRecord(of, { ...record.picture!, file: null });
          if (wrote === "done") await files.delete(file);
          return wrote;
        }),
      picture: (key, size) =>
        inOrder(async () => {
          const picture = known.get(key)?.picture;
          const file = size === "full" ? picture?.file : picture?.small;
          return alive() && file ? unseal(item, file) : null;
        }),
      remove: (key) =>
        change(async () => {
          const record = known.get(key);
          if (!record) return "no-record";
          await files.delete(recordName(key));
          known.delete(key);
          for (const file of filesOf({ value: { picture: record.picture }, extra: record.extra }))
            await files.delete(file);
          return "done";
        }),
    };
  };

  return {
    look: (owner) =>
      inOrder(async () => {
        const found = await find(owner);
        if (found.status !== "kept") return found;
        return { status: "kept", startedAt: found.item.startedAt, head: found.head };
      }),

    householdOf: (userId) =>
      inOrder(async () => {
        const label = labelOf(await storage.getItem(name));
        return label?.userId === userId && typeof label.householdId === "string"
          ? label.householdId
          : null;
      }),
    open(owner) {
      const asked = clears;
      return inOrder(async () => {
        const found = await find(owner);
        if (found.status !== "kept") return found;
        const names = await files.list();
        const there = new Set(names);
        const read = await recordsOf(found.item, names);
        if (read === NEWER) return { status: "newer" };
        const { records, damaged } = read;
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
          startedAt: found.item.startedAt,
          head: { ...found.head, counter },
          items,
          damaged,
        };
      });
    },

    begin({ userId, householdId }, startedAt, head) {
      const asked = clears;
      return inOrder(async () => {
        const found = await find({ userId, household: { id: householdId } });
        if (found.status !== "none") return null;
        await files.clear();
        const item: Item = { key: await cipher.newKey(), userId, householdId, startedAt };
        if (clears !== asked) return null;
        await storage.setItem(name, JSON.stringify({ v: KEPT_VERSION, ...item }));
        const sealed = await seal(item, HEAD, headText(head));
        // thrown away meanwhile: the `clear` that waits its turn takes the key with it
        if (clears !== asked) return null;
        await files.write(HEAD, sealed);
        return clears === asked ? handle(item, {}, new Map()) : null;
      });
    },

    told: (userId) =>
      inOrder(async () => {
        const label = labelOf(await storage.getItem(name));
        if (label?.userId === userId && whyGone(label)) await storage.deleteItem(name);
      }),

    clear() {
      current = null;
      clears += 1;
      return inOrder(remove);
    },
  };
}
