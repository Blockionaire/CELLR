import { headOf, type KeptHead } from "./batch-format";
import {
  BATCH_LIMIT,
  sinceLaunch,
  stopOver,
  type Batch,
  type BatchItem,
  type BatchStop,
} from "./batch-item";
import {
  overdue,
  type Asker,
  type BatchKeep,
  type Gone,
  type KeptBatch,
  type NewPicture,
  type OpenedItem,
} from "./batch-keep";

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
 *   household is active: a saved copy that names another one is no reason to say anything. A switch made in this app says
 *   it beforehand (`left`), and the batch goes with it (`abandon`).
 * - A PHOTO THAT WAITS LIES THERE ONCE: its working file goes when it is sealed (`sealedOnly`), and it is opened in memory
 *   when it is its turn.
 * - THE COUNT IS NEVER TOO LOW: it is written before a photo comes in, and after one is done.
 * - Never in the way: without room on the device the batch goes on in memory, and says so (`Batch.kept`). What could not
 *   be written is tried again with the next new photo or after a while (`RETRY_MS`), not at every change: each try opens
 *   and seals a whole photo. However much changes meanwhile, one round of writing waits at most.
 */

/** How long a change waits for the next one. */
export const SOON_MS = 400;
/** How long what the device had no room for waits for the next try. */
export const RETRY_MS = 30_000;

/** A picture that lies sealed in the kept batch, as a photo names it. */
const KEPT = "kept:";
export const isKept = (uri: string): boolean => uri.startsWith(KEPT);

/** What there is of this person's to go on with, as the scanner says it. */
export type KeptAnswer =
  | { status: "none" }
  | { status: "newer" }
  /** `replaced`: only of one scan (scan/kept-scan.ts). */
  | { status: "gone"; why: Gone | "replaced" }
  /** Of another household than the active one. Null: a newer app made it. */
  | { status: "household"; photos: number | null; bottles: number | null }
  /** `startedAt`: when it was begun, which tells it from any other. */
  | { status: "kept"; startedAt: number; photos: number; bottles: number };

/** What is neither added nor left out of a batch. */
export type Left = Pick<KeptHead, "photos" | "bottles">;

/** What a person would lose by leaving a household, and exactly which batch that is. */
export interface Unfinished extends Left {
  userId: string;
  householdId: string;
  /** Of the batch in memory (`Batch.id`); null when it is not one of that household. */
  inMemory: number | null;
  /** When the one on the device was begun; null when there is none of that household, or it could not be kept. */
  onDevice: number | null;
}

/** `unsure`: which household is active was said by a saved copy, without a connection. */
export interface Someone extends Asker {
  unsure?: boolean;
}

export interface KeptBatches {
  /** What is kept for who is signed in now. That a batch had to go is answered until they read it (`told`). */
  look(): Promise<KeptAnswer>;
  /** They read that their batch is gone: it is not said again. */
  told(): Promise<void>;
  /** What is left to do in the kept batch of this household, whichever is active now. Null: there is none. */
  left(householdId: string): Promise<(Left & { startedAt: number }) | null>;
  /** Deletes the kept batch of this household begun at that moment, not opened. Any other stays. */
  abandon(householdId: string, startedAt: number): Promise<void>;
  /** When the batch in memory was begun on the device; null while it is not kept there. */
  startedAt(id: number): number | null;
  /** Throws away what is of anyone else, or too old: at every start, and when the person or household changes. */
  tidy(): Promise<void>;
  /** The batch in memory is about to go, and stays on the device: another household is active. */
  leave(): void;
  /** The kept batch as one in memory, with `id`; `adopt` puts it in the store. Null when there is none, or it is being opened. */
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
  /** Deletes a working file. */
  forgetFile: (uri: string) => Promise<void>;
  /** Puts a small picture where the list can show it, and answers where. */
  show: (key: string, small: Uint8Array) => Promise<string>;
  /**
   * Given for one scan (scan/kept-scan.ts), whose photo is on the screen: puts the full picture back in a working file, and
   * answers where. The working files then stay beside the sealed ones.
   */
  whole?: (key: string, full: Uint8Array) => Promise<string>;
  /** Who is signed in, and their active household. */
  who: () => Someone | null;
  now?: () => number;
  /** As in scan/batch.ts. */
  running?: () => number;
  later?: (run: () => void, ms: number) => void;
}): KeptBatches {
  const { keep, store } = deps;
  const now = deps.now ?? Date.now;
  const running = deps.running ?? sinceLaunch;
  const later = deps.later ?? ((run: () => void, ms: number) => void setTimeout(run, ms));

  /** The batch in memory, as far as it is on the device. */
  interface Mine {
    id: number;
    handle: KeptBatch | null;
    /** When it was begun there. */
    startedAt: number | null;
    /** Another one is kept there, this one has no household, or it was too old to stay: it is not kept (any more). */
    refused: boolean;
    /** Each photo as it was last written. */
    on: Map<string, BatchItem>;
    /** Photos that could not be put on it: see `RETRY_MS`. */
    failed: Set<string>;
    retrying: boolean;
    /** The batch's own record as last written, but for the time. */
    head: string;
    /** The server's batch in it. */
    sessionId: Batch["sessionId"];
  }
  let mine: Mine | null = null;
  let planned = false;
  let opening = false;

  let queue: Promise<void> = Promise.resolve();
  /** One after another: work asked for now sees everything as it is now, or newer. */
  const inOrder = (work: () => Promise<void>): Promise<void> => {
    queue = queue.then(work).catch(() => undefined);
    return queue;
  };

  /** The round of writing that did not begin yet: it will see everything as it is by then. */
  let waiting: Promise<void> | null = null;
  const write = (): Promise<void> =>
    (waiting ??= inOrder(async () => {
      waiting = null;
      await writeAll();
    }));
  const retryLater = (at: Mine) => {
    if (at.retrying) return;
    at.retrying = true;
    later(() => {
      at.retrying = false;
      if (mine !== at || at.refused) return;
      at.failed.clear();
      void write();
    }, RETRY_MS);
  };

  const leftOut = (item: BatchItem) => item.dropped && !item.mayHaveSaved && !item.saved;
  /** To be put on the device. */
  const coming = (at: Mine, item: BatchItem) =>
    !at.on.has(item.key) && !at.failed.has(item.key) && !leftOut(item);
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

  /**
   * A photo that waits lies on the device once: sealed, its working file is deleted, so that 150 of them do not take twice
   * the room. Not while it is being read, as that file is what is being sent.
   */
  const sealedOnly = async (at: Mine, key: string) => {
    if (deps.whole) return;
    const batch = store.get();
    const item = batch?.items.find((i) => i.key === key);
    if (batch?.id !== at.id || !item?.photo || isKept(item.photo.uri)) return;
    if (item.read === "reading" || at.on.get(key) !== item) return;
    const { uri } = item.photo;
    const sealed: BatchItem = { ...item, photo: { ...item.photo, uri: `${KEPT}${key}` } };
    at.on.set(key, sealed); // nothing to write: a record does not say where the working file is
    store.update(at.id, (b) => ({ ...b, items: b.items.map((i) => (i === item ? sealed : i)) }));
    await deps.forgetFile(uri).catch(() => undefined);
  };

  const writeAll = async () => {
    const at = mine;
    const current = () => {
      const batch = store.get();
      return at !== null && mine === at && batch?.id === at.id ? batch : null;
    };
    const batch = current();
    if (!at || !batch || at.refused) return;
    for (const item of batch.items) if (leftOut(item)) at.failed.delete(item.key);
    // a new photo: those before it are tried again too
    if (batch.items.some((item) => coming(at, item))) at.failed.clear();
    else if (!at.handle) return;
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
          const startedAt = now();
          at.handle = await keep.begin(owner, startedAt, headOf(batch, startedAt));
          at.startedAt = startedAt;
          at.refused = at.handle === null && current() !== null;
        });
      if (!at.handle) {
        for (const item of batch.items) if (coming(at, item)) at.failed.add(item.key);
        if (!at.refused) retryLater(at);
        return say(at, false);
      }
    }
    const handle = at.handle;
    const changed = batch.items.filter((item) =>
      at.on.has(item.key) ? at.on.get(item.key) !== item : coming(at, item),
    );
    const counted = !changed.some((item) => coming(at, item)) || (await writeHead(batch, false));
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
        // until it is there
        if (!at.on.has(key)) at.failed.add(key);
        if (!at.on.has(key) && !counted) return;
        const wrote = at.on.has(key)
          ? await handle.writeItem(item)
          : await handle.add(item, await pictureOf(item));
        if (wrote === "done") {
          at.on.set(key, item);
          at.failed.delete(key);
        } else {
          at.on.delete(key);
          at.failed.add(key);
        }
        if (wrote === "gone") over = true;
      });
      await sealedOnly(at, key);
    }
    const last = current();
    if (!last) return;
    await writeHead(last, changed.length > 0);
    if (over) {
      // thrown away meanwhile: it goes on in memory
      at.handle = null;
      at.refused = true;
      at.on.clear();
      at.failed.clear();
    }
    whole &&= at.failed.size === 0;
    if (!whole && !over) retryLater(at);
    // past its time, or with a clock put back, it stays while it is open and goes at the next start: that is said now
    const lasts = at.startedAt !== null && overdue(at.startedAt, null, now()) === null;
    say(at, whole && !over && lasts);
  };

  store.subscribe(() => {
    const batch = store.get();
    if (mine && batch?.id !== mine.id) {
      const ended = mine;
      mine = null;
      // a write that is under way ends first: then it is known whether anything of it is there. Whoever asks for one from
      // now on waits for this too
      waiting = null;
      void inOrder(async () => {
        if (ended.handle) await keep.clear();
      });
    }
    if (!batch) return;
    mine ??= {
      id: batch.id,
      handle: null,
      startedAt: null,
      refused: false,
      on: new Map(),
      failed: new Set(),
      retrying: false,
      head: "",
      sessionId: undefined,
    };
    const at = mine;
    if (at.refused || batch.items.length === 0) return;
    if (batch.items.some((item) => coming(at, item))) return void write();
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
      lostAt: lost ? running() : null,
      ...(item.mayHaveSaved && { addLostAt: running() }), // the same for an add
    };
  };
  const stopOf = (head: KeptHead, items: readonly BatchItem[]): BatchStop | null => {
    const has = (...reads: BatchItem["read"][]) =>
      items.some((i) => !i.dropped && reads.includes(i.read));
    const { stop } = head;
    const passed = stop && ["unreached", "unchecked", "device"].includes(stop.reason);
    if (stop && !passed && !stopOver(stop, now()) && has("waiting", "paused", "consent"))
      return stop;
    if (has("consent")) return { reason: "consent" };
    return has("waiting", "paused") ? { reason: "resumed" } : null;
  };

  const find = async (): Promise<KeptAnswer> => {
    const who = deps.who();
    if (!who || mine?.handle) return { status: "none" };
    const found = await keep.look(who);
    if (deps.who()?.userId !== who.userId) return { status: "none" };
    if (found.status === "newer" || found.status === "gone") return found;
    if (found.status === "household" && !who.unsure) return found;
    if (found.status !== "kept") return { status: "none" };
    const { photos, bottles } = found.head;
    if (photos > 0) return { status: "kept", startedAt: found.startedAt, photos, bottles };
    // everything of it was added or left out: there is nothing to go on with
    if (!mine?.handle) await keep.clear();
    return { status: "none" };
  };

  const openNow = async (id: number, who: Someone, householdId: string | null) => {
    const { userId } = who;
    const found = await keep.open(who);
    if (found.status !== "open") return null;
    const { head } = found;
    const items: BatchItem[] = [];
    for (const opened of found.items) {
      const { key } = opened.item;
      const small = opened.small ? await found.batch.picture(key, "small") : null;
      const thumbUri = small && (await deps.show(key, small).catch(() => null));
      if (!deps.whole) {
        items.push(restored(opened, thumbUri, head));
        continue;
      }
      const full = opened.full && (await found.batch.picture(key, "full"));
      const uri = full && (await deps.whole(key, full).catch(() => null));
      const item = restored(uri ? opened : { ...opened, full: null }, thumbUri, head);
      items.push(uri && item.photo ? { ...item, photo: { ...item.photo, uri } } : item);
    }
    const batch: Batch = {
      id,
      userId,
      householdId,
      sessionId: head.sessionId ?? undefined,
      items,
      counter: head.counter,
      // whatever the app that began it held
      limit: BATCH_LIMIT,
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
          startedAt: found.startedAt,
          refused: false,
          // what was made of a photo here is written with its next change: on the device it still says more
          on: new Map(items.map((item) => [item.key, item])),
          failed: new Set(),
          retrying: false,
          head: "",
          sessionId: head.sessionId,
        };
        store.set(batch);
        return true;
      },
    };
  };

  const left: KeptBatches["left"] = async (householdId) => {
    const who = deps.who();
    if (!who || mine?.handle) return null;
    const found = await keep.look({ userId: who.userId, household: { id: householdId } });
    if (found.status !== "kept" || found.head.photos === 0) return null;
    const { photos, bottles } = found.head;
    return { startedAt: found.startedAt, photos, bottles };
  };

  return {
    look: find,
    async told() {
      const userId = deps.who()?.userId;
      if (userId) await keep.told(userId);
    },
    left,
    async abandon(householdId, startedAt) {
      // after what is being written, so that no other batch is begun between the look and the delete
      let failed: unknown = null;
      await inOrder(async () => {
        try {
          if ((await left(householdId))?.startedAt === startedAt) await keep.clear();
        } catch (error) {
          failed = error ?? new Error("The kept batch could not be deleted.");
        }
      });
      if (failed) throw failed;
    },
    startedAt: (id) => (mine?.id === id && mine.handle ? mine.startedAt : null),
    tidy: async () => void (await find().catch(() => undefined)),
    leave: () => void (mine = null),
    async open(id) {
      const who = deps.who();
      if (!who || who.household === "unknown" || mine?.handle || opening) return null;
      opening = true;
      try {
        return await openNow(id, who, who.household.id);
      } finally {
        opening = false;
      }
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
        at.failed.add(key); // back on it with the next try
        retryLater(at);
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
