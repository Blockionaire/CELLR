import { headOf, type KeptHead } from "./batch-format";
import type { Batch, BatchItem, BatchStop } from "./batch-item";
import type { Asker, BatchKeep, Gone, KeptBatch, NewPicture, OpenedItem } from "./batch-keep";

/**
 * THE BATCH IN MEMORY, KEPT ON THE DEVICE (docs/mobile/KEPT-BATCH.md): it listens to the batch (scan/batch.ts) and writes
 * what changed of it to the store (scan/batch-keep.ts), and brings a kept one back.
 *
 * - WHAT IS KEPT IS THE BATCH IN MEMORY. A photo is written when it is there, any other change a moment after it
 *   (`SOON_MS`), and all of it when the app leaves the foreground. When that batch ends, the kept one goes.
 * - NO PHOTO IS READ TWICE: right before a photo is sent its record says so (`beforeReading`). When that cannot be
 *   written the photo is taken out of the kept batch first, and when that fails too, or it lies nowhere else, it is not
 *   sent. So a photo the device says is waiting was never sent.
 * - NO BOTTLE IS ADDED TWICE: a photo's key is in its record from the start, and the server adds once for a key. What an
 *   add sends is written before it goes (`written`), but a full disk does not hold it up.
 * - NOTHING IS SENT BY OPENING IT. Photos not read yet wait for a tap; one that was being read is a lost answer, which is
 *   asked for, for free.
 * - ANOTHER HOUSEHOLD is active: the batch leaves the memory at once and stays on the device, unopened, until its person
 *   was told (`look`) and it is thrown away (`discard`), or its household is active again. Only the server says which
 *   household is active: a saved copy that names another one is no reason to say anything.
 * - THE COUNT IS NEVER TOO LOW: it is written before a photo comes in, and after one is done.
 * - Never in the way: without room on the device the batch goes on in memory, and says so (`Batch.kept`).
 */

/** How long a change waits for the next one. */
export const SOON_MS = 400;

/** A picture that lies sealed in the kept batch, as a photo names it. */
const KEPT = "kept:";
export const isKept = (uri: string): boolean => uri.startsWith(KEPT);

/** What there is of this person's to go on with, as the scanner says it. */
export type KeptAnswer =
  | { status: "none" }
  | { status: "newer" }
  | { status: "gone"; why: Gone }
  /** Of another household than the active one. Null: a newer app made it. */
  | { status: "household"; photos: number | null; bottles: number | null }
  | { status: "kept"; photos: number; bottles: number };

/** `unsure`: which household is active was said by a saved copy, without a connection. */
export interface Someone extends Asker {
  unsure?: boolean;
}

export interface KeptBatches {
  /** What is kept for who is signed in now. That a batch had to go is said once. */
  look(): Promise<KeptAnswer>;
  /** Throws away what is of anyone else, or too old: at every start, and when the person or household changes. */
  tidy(): Promise<void>;
  /** The batch in memory is about to go, and stays on the device: another household is active. */
  leave(): void;
  /** The kept batch as one in memory, with `id`; it is put in the store by `adopt`. Null when there is none. */
  open(id: number): Promise<{ batch: Batch; damaged: number; adopt: () => boolean } | null>;
  /** Deletes the kept batch that is not the one in memory. */
  discard(): Promise<void>;
  /** Everything that changed is written, as far as the device can. */
  written(): Promise<void>;
  /** Whether this photo may be sent to be read now. */
  beforeReading(key: string): Promise<boolean>;
  /** The bytes of a picture `isKept`. */
  read(uri: string): Promise<Uint8Array>;
}

export function createKeptBatches(deps: {
  keep: BatchKeep;
  store: {
    get(): Batch | null;
    set(batch: Batch | null): void;
    subscribe(listener: () => void): () => void;
    update(id: number, change: (batch: Batch) => Batch): boolean;
  };
  /** A working file's bytes. */
  readFile: (uri: string) => Promise<Uint8Array>;
  /** Puts a small picture where the list can show it, and answers where. */
  show: (key: string, small: Uint8Array) => Promise<string>;
  /** Who is signed in, and their active household. */
  who: () => Someone | null;
  now?: () => number;
  later?: (run: () => void, ms: number) => void;
}): KeptBatches {
  const { keep, store } = deps;
  const now = deps.now ?? Date.now;
  const later = deps.later ?? ((run: () => void, ms: number) => void setTimeout(run, ms));

  /** The batch in memory, as far as it is on the device. */
  interface Mine {
    id: number;
    handle: KeptBatch | null;
    /** Another one is kept there, this one has no household, or it was too old to stay: it is not kept (any more). */
    refused: boolean;
    /** Each photo as it was last written. */
    on: Map<string, BatchItem>;
    /** The batch's own record as last written, but for the time. */
    head: string;
    /** The server's batch in it. */
    sessionId: Batch["sessionId"];
  }
  let mine: Mine | null = null;
  /** That a batch of `userId` had to go, until it is said. */
  let gone: { userId: string; why: Gone } | null = null;
  let planned = false;

  let queue: Promise<void> = Promise.resolve();
  /** One after another: work asked for now sees everything as it is now, or newer. */
  const inOrder = (work: () => Promise<void>): Promise<void> => {
    queue = queue.then(work).catch(() => undefined);
    return queue;
  };

  const leftOut = (item: BatchItem) => item.dropped && !item.mayHaveSaved && !item.saved;
  const say = (at: Mine, kept: boolean) => {
    if (store.get()?.id === at.id && store.get()?.kept !== kept)
      store.update(at.id, (batch) => ({ ...batch, kept }));
  };

  const pictureOf = async ({ photo, thumbUri }: BatchItem): Promise<NewPicture | null> => {
    if (!photo) return null;
    const small = thumbUri ? await deps.readFile(thumbUri).catch(() => null) : null;
    const { width, height } = photo;
    return { full: await deps.readFile(photo.uri), width, height, small };
  };

  const writeAll = async () => {
    const at = mine;
    const current = () => {
      const batch = store.get();
      return at !== null && mine === at && batch?.id === at.id ? batch : null;
    };
    const batch = current();
    if (!at || !batch || at.refused || (batch.items.length === 0 && !at.handle)) return;
    let whole = true;
    let over = false;
    const attempt = async (work: () => Promise<unknown>): Promise<boolean> => {
      try {
        await work();
        return true;
      } catch {
        whole = false; // a full disk, a file that would not go: the rest is tried all the same
        return false;
      }
    };
    /** Again when it says something else, or when a photo was written: that is touching the batch. */
    const writeHead = (of: Batch, touched: boolean) =>
      attempt(async () => {
        const head = headOf(of, now());
        const text = JSON.stringify({ ...head, touchedAt: 0 });
        if (!touched && text === at.head) return;
        if ((await handle.writeHead(head)) === "gone") return void (over = true);
        at.head = text;
        at.sessionId = head.sessionId;
      });

    if (!at.handle) {
      if (batch.householdId === null) at.refused = true;
      else
        await attempt(async () => {
          const owner = { userId: batch.userId, householdId: batch.householdId! };
          at.handle = await keep.begin(owner, now(), headOf(batch, now()));
          at.refused = at.handle === null && current() !== null;
        });
      if (!at.handle) return say(at, false);
    }
    const handle = at.handle;
    const changed = batch.items.filter((item) => at.on.get(item.key) !== item);
    const coming = changed.some((item) => !at.on.has(item.key) && !leftOut(item));
    const counted = !coming || (await writeHead(batch, false));
    for (const { key } of changed) {
      // as it is by now, not as it was when this began
      const item = current()?.items.find((i) => i.key === key);
      if (!item) return;
      await attempt(async () => {
        if (leftOut(item)) {
          if (at.on.has(key) && (await handle.remove(key)) === "gone") over = true;
          at.on.delete(key);
          return;
        }
        if (!at.on.has(key) && !counted) return;
        const wrote = at.on.has(key)
          ? await handle.writeItem(item)
          : await handle.add(item, await pictureOf(item));
        if (wrote === "done") at.on.set(key, item);
        else at.on.delete(key);
        if (wrote === "gone") over = true;
      });
    }
    const last = current();
    if (!last) return;
    await writeHead(last, changed.length > 0);
    if (over) {
      // too old by now, and off the device: it goes on in memory
      at.handle = null;
      at.refused = true;
      at.on.clear();
    }
    say(at, whole && !over);
  };
  const write = () => inOrder(writeAll);

  store.subscribe(() => {
    const batch = store.get();
    if (mine && batch?.id !== mine.id) {
      const ended = mine;
      mine = null;
      // a write that is under way ends first: then it is known whether anything of it is there
      void inOrder(async () => {
        if (ended.handle) await keep.clear();
      });
    }
    if (!batch) return;
    mine ??= {
      id: batch.id,
      handle: null,
      refused: false,
      on: new Map(),
      head: "",
      sessionId: undefined,
    };
    const at = mine;
    if (at.refused || batch.items.length === 0) return;
    if (batch.items.some((item) => !at.on.has(item.key) && !leftOut(item))) return void write();
    if (planned) return;
    planned = true;
    later(() => {
      planned = false;
      void write();
    }, SOON_MS);
  });

  /** A kept photo as it goes on: what was under way is a question to the server, not a photo to send. */
  const restored = (
    { item, full }: OpenedItem,
    thumbUri: string | null,
    { sessionId }: KeptHead,
  ): BatchItem => {
    const photo = full && { uri: `${KEPT}${item.key}`, ...full, thumbUri };
    // not sent yet, unless this server keeps no batches: then nothing says so, and nothing can be asked
    const unsent = item.read === "reading" && item.sentIn === null && sessionId !== null;
    const lost = !unsent && (item.read === "reading" || item.read === "lost");
    const waits =
      unsent || item.read === "waiting" || item.read === "paused" || item.read === "consent";
    return {
      ...item,
      photo,
      thumbUri,
      read: lost ? "lost" : waits && !photo ? "failed" : unsent ? "waiting" : item.read,
      // the request may have left a moment before the app was closed: the second look is counted from now
      lostAt: lost ? now() : item.lostAt,
    };
  };
  const stopOf = (head: KeptHead, items: readonly BatchItem[]): BatchStop | null => {
    const has = (...reads: BatchItem["read"][]) =>
      items.some((i) => !i.dropped && reads.includes(i.read));
    const { stop } = head;
    const passed = stop?.reason === "unreached" || stop?.reason === "device";
    if (stop && !passed && has("waiting", "paused", "consent")) return stop;
    if (has("consent")) return { reason: "consent" };
    return has("waiting", "paused") ? { reason: "resumed" } : null;
  };

  const find = async (): Promise<KeptAnswer> => {
    const who = deps.who();
    if (!who || mine?.handle) return { status: "none" };
    const found = await keep.look(who);
    if (found.status === "gone") gone = { userId: who.userId, why: found.why };
    if (found.status === "newer") return found;
    if (found.status === "household" && !who.unsure) return found;
    if (found.status !== "kept") return { status: "none" };
    const { photos, bottles } = found.head;
    if (photos > 0) return { status: "kept", photos, bottles };
    // everything of it was added or left out: there is nothing to go on with
    if (!mine?.handle) await keep.clear();
    return { status: "none" };
  };

  return {
    async look() {
      const found = await find();
      const said = gone;
      if (found.status !== "none" || !said) return found;
      gone = null;
      return said.userId === deps.who()?.userId ? { status: "gone", why: said.why } : found;
    },
    tidy: async () => void (await find().catch(() => undefined)),
    leave: () => void (mine = null),
    async open(id) {
      const who = deps.who();
      if (!who || who.household === "unknown" || mine?.handle) return null;
      const { userId } = who;
      const householdId = who.household.id;
      const found = await keep.open(who);
      if (found.status === "gone") gone = { userId, why: found.why };
      if (found.status !== "open") return null;
      const { head } = found;
      const items: BatchItem[] = [];
      for (const opened of found.items) {
        const { key } = opened.item;
        const small = opened.small ? await found.batch.picture(key, "small") : null;
        items.push(
          restored(opened, small && (await deps.show(key, small).catch(() => null)), head),
        );
      }
      const batch: Batch = {
        id,
        userId,
        householdId,
        sessionId: head.sessionId ?? undefined,
        items,
        counter: head.counter,
        limit: head.limit,
        stop: stopOf(head, items),
        kept: true,
        saving: false,
        preparing: 0,
      };
      return {
        batch,
        damaged: found.damaged,
        adopt() {
          const still = deps.who();
          if (still?.userId !== userId || still.household === "unknown") return false;
          if (still.household.id !== householdId) return false;
          if (store.get()?.items.length) return false;
          mine = {
            id,
            handle: found.batch,
            refused: false,
            // what was made of a photo here is written with its next change: on the device it still says more
            on: new Map(items.map((item) => [item.key, item])),
            head: "",
            sessionId: head.sessionId,
          };
          store.set(batch);
          return true;
        },
      };
    },
    async discard() {
      if (!mine?.handle) await keep.clear();
    },
    written: write,
    async beforeReading(key) {
      await write();
      const at = mine;
      const written = at?.on.get(key);
      const item = store.get()?.items.find((i) => i.key === key);
      if (!at?.handle || !written || !item) return true;
      const said = written.read === item.read && written.sentIn === item.sentIn;
      // without a batch of the server's, only the batch's own record says that it may have been sent
      if (said && (item.sentIn !== null || at.sessionId === null)) return true;
      if (item.photo && isKept(item.photo.uri)) return false;
      try {
        await at.handle.remove(key);
        at.on.delete(key);
        return true;
      } catch {
        return false;
      }
    },
    async read(uri) {
      const bytes = await mine?.handle?.picture(uri.slice(KEPT.length), "full");
      if (!bytes) throw new Error("The kept photo is not there.");
      return bytes;
    },
  };
}
