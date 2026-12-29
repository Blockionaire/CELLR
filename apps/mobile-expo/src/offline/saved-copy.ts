import type { CellarView, Me, RackView } from "@cellr/domain";
import { hashKey, type Query, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { fetchCellar, fetchMe } from "../api/cellar";
import { fetchRacks } from "../api/bottles";
import { ApiError, type ApiClient } from "../api/client";
import { cellarKey, meKey, racksKey } from "../api/keys";
import type { SessionManager } from "../auth/session";
import { createBusy, type Busy } from "./busy";
import { lateOf, type Connection } from "./connection";
import {
  buildList,
  bulkOf,
  changedWines,
  COPY_MAX_AGE_MS,
  COPY_MAX_BYTES,
  COPY_PAGE_UNCONFIRMED_MS,
  copyFrom,
  listEntries,
  parseList,
  pricedAnew,
  serializeList,
  slimWine,
  unconfirmed,
  wineEntries,
  type CopyEntry,
  type Saved,
  type SavedList,
  type SavedWine,
} from "./copy-format";
import { createFiller, isThere, type FillView, type HeldCopy, type LabelPictures } from "./filler";
import {
  bytesOf,
  changeShelf,
  EMPTY_SHELF,
  filesOf,
  INDEX,
  oldestOf,
  parseShelf,
  readWine,
  shelfBytes,
  tooOld,
  type Kept,
  type Shelf,
} from "./pages";
import type { ProgressStore } from "./progress";
import type { CopyVault } from "./vault";

/**
 * THE SAVED COPY OF THE CELLAR: when it is written, shown and thrown away (docs/mobile/SAVED-CELLAR.md). It listens to
 * the session and to the cache of API answers; no screen calls it to save anything.
 *
 * 1. THE SERVER FIRST. The copy is opened only when `GET /me` cannot be reached (`NETWORK`, `INTERNAL`), has not
 *    answered after `ASK_FIRST_MS`, or the iPhone says it has no connection; or later, when a page on screen cannot be
 *    loaded and the copy has it. Once the iPhone says there is no connection such a page is not waited for: a request over
 *    a connection that just went can hang, and leaving the page stops it before it fails. It is put in the cache of API answers, only where that holds nothing, with the time each
 *    part was fetched: the screens need not know where an answer came from. The list and the places at once, a wine's
 *    page when it is opened: there can be thousands (pages.ts).
 * 2. ONE PERSON, ONE HOUSEHOLD. It is opened only for the person whose session this is. The first real `GET /me` decides:
 *    when it names another household as the active one, or none, the copy goes at once, with the pictures. When nobody
 *    knows whose pictures the phone has, they go too. What waits in the queue is for the household it was asked for, and
 *    does nothing when that is not the active one any more; the copy in memory only serves its own household (`copyOf`).
 * 3. READ ONLY WHILE IT IS SHOWN (offline/connection.ts): until `GET /me` has answered AND everything on screen that came
 *    from the copy has been fetched again. On a weak signal the small answer comes and the large one does not: then it is
 *    still a copy, says so, and nothing can be written from it. A copy is never a permission: `aiConsent` is not in it.
 * 4. WRITTEN FROM ANSWERS THE APP GETS ANYWAY, `SAVE_AFTER_MS` after one came (`FIRST_SAVE_AFTER_MS` at a start) and when the app leaves the foreground, only
 *    when they say something new (`SAME_FOR_MS`), and only while the server has confirmed who this is. Who this is,
 *    the list and the places are asked for once more when older than a day, the last two also after a change, and the pages
 *    of all wines are fetched a few at a time (filler.ts). A wine's page that was fetched before a list which says
 *    something else about that wine is not kept: it may hold words that were taken back.
 * 5. ONE QUEUE. Reading, writing and deleting never overlap, and work for a session that has ended writes nothing: a
 *    sign-out's `forget` (wipe.ts) is always the last word. The pages are written before the list they belong to: killed in
 *    between, the older list is there with fewer pages, never the newer list with a page it takes something back from.
 *    Only reading a page to show it does not wait for its turn (`readAhead`): a save can take seconds, and no file is ever
 *    changed. When the file went meanwhile, or a newer list waits to be compared (rule 4), it waits for its turn after all.
 * 6. A WINE'S PAGE DOES NOT WAIT FOR THE IPHONE TO NOTICE. In the seconds before it says that the connection went, a
 *    request can hang. So a page that has nothing `AHEAD_AFTER_MS` after it was opened is shown as it was saved
 *    (`goAhead`), and cannot change anything; its request goes on, and the page's own answer takes its place and ends
 *    this. Online that is mostly within a second, so the page says nothing of it until `AHEAD_SAID_MS` later, and a press
 *    in that time waits for the answer (ui/held-press.ts). When the server cannot be reached, or the iPhone says there is
 *    no connection, it becomes the copy of rule 3. When the server only refuses for now (a limit), this one page says that
 *    it is a saved one and is asked for again; a profile or extras that fail say nothing about the page. No page goes
 *    ahead while a newer list, or a change made on this phone, has not been compared yet: it could show what was changed.
 */

/** After the last page from the copy came from the server: this long until it counts, so that it is on screen by then. */
export const SETTLE_MS = 50;
/** How long the server gets before the copy is shown. */
export const ASK_FIRST_MS = 4_000;
/** How long the server gets for a wine's page before the saved one is shown. Longer, and one waits; shorter, and every page changes twice. */
export const AHEAD_AFTER_MS = 300;
/** How long such a page says nothing of it: an answer within this time changes nothing around it. */
export const AHEAD_SAID_MS = 2_000;
/** How long the launch scene waits for the copy to be read from the phone. */
export const LOOK_AT_MOST_MS = 5_000;
export const SAVE_AFTER_MS = 10_000;
/** The first time after a start: the pages of all wines are fetched after it, and the person may go down to the cellar. */
export const FIRST_SAVE_AFTER_MS = 3_000;
/** While the copy is shown and the app is in front: how often the server is asked again by itself. */
export const ASK_AGAIN_MS = 30_000;
/** The same answers again are not written again within this time: the copy then says it is a little older than it is. */
export const SAME_FOR_MS = 5 * 60_000;
/** Older than this, who this is, the list and the places are asked for once. */
export const TOP_UP_AFTER_MS = 86_400_000;

export interface SavedCopies {
  /** A wipe's cleaner: the key and every file go. Rejects when anything may still be there. */
  forget(): Promise<void>;
  /** The app leaves the foreground: what is waiting to be written is written now. */
  leaving(): Promise<void>;
  /** The app is in front again: when the server has not said who this is since, it is asked again. */
  askAgain(): void;
  /** A screen crashed: when the copy was on screen it may be the reason, so it goes. */
  crashed(): void;
}

/** The copy as it lies on the phone. */
interface Copy {
  list: SavedList;
  /** How large the list is. */
  bytes: number;
  shelf: Shelf;
}

/** One session of one person: from signing in (or the restored session) until it ends. */
interface Visit {
  epoch: number;
  userId: string;
  /**
   * What the server said since the copy was last shown: the active household, or null for none. Undefined while it has
   * not answered, which is something else.
   */
  household: string | null | undefined;
  /** The copy as last read or written; undefined while the files have not been read. */
  copy: Copy | null | undefined;
  /** The household the server named last, also while a copy is shown since: `pagesFrom` is about that one. */
  last: string | null | undefined;
  /** Another household was active before this moment: no page fetched before it is kept. */
  pagesFrom: number;
  /** When the server could be asked, in this session (`count`); the last one is still going on when it has no `to`. */
  online: { from: number; to?: number }[];
  /** By wine: the answers of the app itself that are in the copy, to see that the next one says nothing new. */
  written: Map<string, Partial<SavedWine>>;
  /** The keys filled from the copy and not fetched since. */
  filled: Map<string, QueryKey>;
  opening: boolean;
  /** Something was saved, or tried to be, in this session. */
  begun: boolean;
  /** The copy made a screen crash: not shown again in this session. */
  distrusted: boolean;
  /** When something in the cellar last changed (the answers were called out of date). */
  changedAt: number;
  /** The last list from the server that was held against the one before it. */
  list: Saved<CellarView> | null;
  /** By wine: a page fetched before this moment is not kept (rule 4). */
  notBefore: Map<string, number>;
  /** By wine: the list that had another price than the one before. Its page is fetched again soon (filler.ts). */
  due: Map<string, number>;
  /** What the server refused since it last gave it (gone, or not theirs): not shown from the copy. */
  refused: Set<string>;
  /** How much the cellar held when it was too large for a copy (`bulkOf`): not tried again until that changes. */
  tooLarge: string | null;
}

const newest = <T>(a: Saved<T> | undefined, b: Saved<T> | undefined) =>
  a && b ? (a.at > b.at ? a : b) : (a ?? b);

/** The same answer again keeps its object (query-core), and is not worth writing for this long. */
const newer = (a: Saved<unknown> | undefined, b: Saved<unknown> | undefined) =>
  a?.data !== b?.data || (b?.at ?? 0) - (a?.at ?? 0) > SAME_FOR_MS;
/** Whether `next` says something `last` did not. */
const saysMore = (last: SavedList | undefined, next: SavedList): boolean =>
  !last ||
  newer(last.cellar, next.cellar) ||
  newer(last.racks, next.racks) ||
  JSON.stringify(last.me.data) !== JSON.stringify(next.me.data);

const PARTS = ["page", "insight", "extras"] as const;
/** The newest of each part. Null without a page. */
function together(
  a: Partial<SavedWine> | null | undefined,
  b: Partial<SavedWine> | null | undefined,
): SavedWine | null {
  const page = newest(a?.page, b?.page);
  const insight = newest(a?.insight, b?.insight);
  const extras = newest(a?.extras, b?.extras);
  return page ? { page, ...(insight && { insight }), ...(extras && { extras }) } : null;
}

/** The server's own no: what is shown is not there any more, or not theirs. */
const refused = (error: unknown) =>
  error instanceof ApiError && (error.code === "NOT_FOUND" || error.code === "FORBIDDEN");
const unreachable = (error: unknown) =>
  error instanceof ApiError && (error.code === "NETWORK" || error.code === "INTERNAL");

export function createSavedCopies(deps: {
  client: QueryClient;
  session: Pick<SessionManager, "getSnapshot" | "epoch" | "subscribe">;
  api: ApiClient;
  vault: CopyVault;
  connection: Connection;
  /** The pictures of a household that is not theirs any more (device/image-cache.ts). */
  clearPictures: () => Promise<void>;
  /**
   * The label pictures of the wines and their bottle pictures of the shared library, for without internet
   * (device/label-pictures.ts). Left out: none are fetched.
   */
  labelPictures?: LabelPictures;
  /** Calls the listener each time a screen has fetched a picture (picture-came.ts). */
  onPicture?: (listener: () => void) => unknown;
  /** The person waits for an answer or is using the camera: nothing is fetched for the copy then. */
  busy?: Busy;
  progress?: Pick<ProgressStore, "set">;
  /** A press that waits for a page's own answer (ui/held-press.ts) must not go on: that answer will not come. */
  dropPress?: () => void;
  now?: () => number;
}): SavedCopies {
  const { client, session, api, vault, connection, progress } = deps;
  const now = deps.now ?? Date.now;
  const dropPress = deps.dropPress ?? (() => undefined);
  const cache = client.getQueryCache();
  let visit: Visit | null = null;
  /** The copy is being put in the cache now (synchronously): what comes in is not the server's. */
  let filling = false;
  /** A label picture is being put in the picture cache now. */
  let storing = false;
  /** One was, when a session ended: it may have landed after the picture cache was emptied (`forget`). */
  let stored = false;
  /** The app is in front. */
  let inFront = true;
  /** How many newer lists wait to be held against the one before (rule 4). */
  let comparing = 0;
  /** When a wine's page was opened with nothing on it. */
  const opened = new WeakMap<Query, number>();
  /** Rule 6: by wine, until its page says that it is a saved one. */
  const silent = new Map<string, ReturnType<typeof setTimeout>>();

  /** Rule 5. */
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  };
  const alive = (mine: Visit) => visit === mine && session.epoch() === mine.epoch;
  const ownerOf = ({ list }: Copy) => ({ userId: list.userId, householdId: list.householdId });
  /** The copy in memory, when it is this household's. */
  const copyOf = (mine: Visit, household: string): Copy | null =>
    mine.copy?.list.householdId === household ? mine.copy : null;
  /** The parts of the copy are read and written for its owner only. */
  const readPart = (copy: Copy) => (name: string) => vault.readPart(ownerOf(copy), name);

  type Timer = ReturnType<typeof setTimeout>;
  const timers: { first?: Timer; save?: Timer; again?: Timer; settle?: Timer } = {};
  const stop = (name: keyof typeof timers) => {
    clearTimeout(timers[name]);
    delete timers[name];
  };

  const stateOf = <T>(key: QueryKey) => client.getQueryState<T>(key);
  const savedOf = <T>(key: QueryKey): Saved<T> | undefined => {
    const state = stateOf<T>(key);
    return state?.data === undefined ? undefined : { at: state.dataUpdatedAt, data: state.data };
  };

  /**
   * Rule 4: the time in which pages could be fetched again: the server has said who this is, nothing is shown from the
   * copy, the iPhone does not say it is offline, and the app is in front. Called when one of those changes.
   */
  const count = (mine: Visit) => {
    const on = inFront && mine.household !== undefined && !connection.readOnly();
    const last = mine.online.at(-1);
    const going = last !== undefined && last.to === undefined;
    if (on === going) return;
    if (on) mine.online.push({ from: now() });
    else if (last) last.to = now();
    // older than this nobody asks for (`unconfirmed`)
    mine.online = mine.online.filter(({ to }) => !to || now() - to < COPY_PAGE_UNCONFIRMED_MS);
  };
  const connected = (mine: Visit) => (since: number) =>
    mine.online.reduce(
      (sum, { from, to = now() }) => sum + Math.max(0, to - Math.max(from, since)),
      0,
    );

  /** The list and the index, once per visit. Null: none, or none that may be used. Rejects when the phone did not answer. */
  const load = async (mine: Visit): Promise<Copy | null> => {
    if (mine.copy !== undefined) return mine.copy;
    const found = await vault.read(mine.userId);
    const list = found && parseList(found.text, mine.userId, now());
    if (!found || !list || list.householdId !== found.householdId) {
      if (found) {
        // With its pictures. Those first: when they cannot go now, the copy is still there, and the next look tries again.
        await deps.clearPictures();
        await vault.delete();
        filler.stop({ forget: true }); // nothing that was fetched is there any more
      }
      mine.copy = null;
      return null;
    }
    const copy: Copy = { list, bytes: found.bytes, shelf: EMPTY_SHELF };
    copy.shelf = parseShelf(await readPart(copy)(INDEX));
    mine.copy = copy;
    // what a kill halfway left, or an older version of the app
    await vault.keepOnly(filesOf(copy.shelf)).catch(() => undefined);
    return copy;
  };

  /** What the copy has of a wine, when that may be shown (rule 4). */
  const keptOf = (mine: Visit, copy: Copy, id: string): Kept | null => {
    const kept = copy.shelf.wines.get(id);
    if (!kept || tooOld(kept, now()) || oldestOf(kept) < (mine.notBefore.get(id) ?? 0)) return null;
    return kept;
  };
  /** A wine's saved answers, as far as they may be shown. In the queue: its file may be replaced. */
  const pageFrom = async (mine: Visit, copy: Copy, id: string): Promise<CopyEntry[]> => {
    if (!keptOf(mine, copy, id)) return [];
    const wine = await readWine(copy.shelf, id, readPart(copy));
    // not readable: then it is fetched again
    if (!wine) mine.notBefore.set(id, now());
    return wine ? wineEntries(copy.list, wine) : [];
  };

  /**
   * The same without waiting for its turn (rule 5). Null when that did not work: then the queue decides. What happened
   * while the file was read counts: another household, a copy that went, words that were taken back, or a newer list that
   * may have taken some back and has not been compared yet.
   */
  const readAhead = async (
    mine: Visit,
    id: string,
  ): Promise<{ copy: Copy; page: CopyEntry[] } | null> => {
    const { copy } = mine;
    if (comparing > 0 || !copy || !keptOf(mine, copy, id)) return null;
    const wine = await readWine(copy.shelf, id, readPart(copy)).catch(() => null);
    if (!wine || !alive(mine) || !copyOf(mine, copy.list.householdId)) return null;
    if (comparing > 0 || !keptOf(mine, copy, id)) return null;
    return { copy, page: wineEntries(copy.list, wine) };
  };
  /** A wine's saved page: at once, or when its turn comes, after every list that came in before that. */
  const savedPage = async (
    mine: Visit,
    id: string,
  ): Promise<{ copy: Copy; page: CopyEntry[] } | null> => {
    for (;;) {
      const ready = await readAhead(mine, id);
      if (ready) return ready;
      const found = await inOrder(async () => {
        const copy = await load(mine);
        return copy && { copy, page: await pageFrom(mine, copy, id) };
      }).catch(() => null);
      // a list that came in during it: once more, after that one
      if (comparing === 0 || !alive(mine)) return found;
    }
  };

  /** Rule 1: what the cache does not have comes from the copy, but nothing the server refused since. */
  const fill = (mine: Visit, entries: CopyEntry[]) => {
    filling = true;
    for (const { key, at, data } of entries) {
      if (client.getQueryData(key) !== undefined || mine.refused.has(hashKey(key))) continue;
      // Kept for as long as the copy is on screen: nothing could fetch it again.
      cache.build(client, { queryKey: key, gcTime: Infinity });
      client.setQueryData(key, data, { updatedAt: at });
      mine.filled.set(hashKey(key), key);
    }
    filling = false;
  };
  const wineOf = ([kind, , , id]: QueryKey) =>
    kind === "wine" && typeof id === "string" ? id : null;
  /** While the copy is shown: the page that was just opened, before the server fails to answer. */
  const bring = async (mine: Visit, id: string) => {
    const found = await savedPage(mine, id);
    if (found && alive(mine) && connection.get().copy === "shown") fill(mine, found.page);
  };

  /** What the copy may have of a page, and the page itself has not. */
  const isEmpty = (mine: Visit, { queryKey, state }: Query) =>
    queryKey[1] === mine.userId &&
    state.data === undefined &&
    // a wine's other parts come with its page
    (queryKey[0] === "wine"
      ? queryKey.length === 4
      : queryKey[0] === "cellar" || queryKey[0] === "racks");
  /** The pages that are open and have nothing. */
  const emptyPages = (mine: Visit) =>
    cache.findAll({ type: "active", predicate: (query) => isEmpty(mine, query) });
  /** The profiles and extras that are on screen and have nothing, under a page that has. */
  const emptyParts = (mine: Visit) =>
    cache.findAll({
      type: "active",
      queryKey: ["wine", mine.userId],
      predicate: ({ queryKey, state }) => queryKey.length > 4 && state.data === undefined,
    });

  const show = (mine: Visit, copy: Copy, more: CopyEntry[] = []) => {
    fill(mine, [...listEntries(copy.list), ...more]);
    mine.household = undefined;
    filler.stop();
    connection.showCopy(copyFrom(copy.list));
    for (const { queryKey } of emptyPages(mine)) {
      const id = wineOf(queryKey);
      if (id !== null) void bring(mine, id);
    }
    tell(mine);
    waitAndAsk(mine);
  };

  const open = async (mine: Visit): Promise<void> => {
    if (!alive(mine) || mine.household !== undefined || mine.opening || mine.distrusted) return;
    if (connection.get().copy === "shown") return;
    mine.opening = true;
    stop("first");
    connection.setCopy("looking");
    const late = setTimeout(() => {
      if (alive(mine) && connection.get().copy === "looking") connection.setCopy("none");
    }, LOOK_AT_MOST_MS);
    let tooLarge = false;
    const copy = await inOrder(async () => {
      const found = await load(mine);
      const owner = found ? null : await vault.owner();
      tooLarge = owner?.userId === mine.userId && owner.tooLarge;
      return found;
    }).catch(() => null);
    clearTimeout(late);
    mine.opening = false;
    if (!alive(mine)) return;
    // the server answered while the file was read: what it says counts
    const waiting = mine.household === undefined && !mine.distrusted;
    if (copy && waiting) show(mine, copy);
    else if (tooLarge && waiting) connection.copyTooLarge();
    else if (connection.get().copy === "looking") connection.setCopy("none");
  };

  /** The connection went while the app was open, and no copy can come on screen: when the cellar is too large for one, why. */
  const whyNone = async (mine: Visit) => {
    const owner = await inOrder(() => vault.owner()).catch(() => null);
    if (!owner?.tooLarge || owner.userId !== mine.userId || owner.householdId !== mine.household)
      return;
    const { phoneOffline, copy } = connection.get();
    if (alive(mine) && phoneOffline && copy === "none") connection.copyTooLarge();
  };

  const ask = (mine: Visit) => {
    if (!alive(mine)) return;
    void client
      .fetchQuery({
        queryKey: meKey(mine.userId),
        queryFn: ({ signal }) => fetchMe(api, signal),
        staleTime: 0,
      })
      .catch(() => undefined);
  };
  /** Back to the start: a page that still shows it asks the server, and says so when that cannot be reached. */
  const drop = (mine: Visit, keys: QueryKey[]) => {
    for (const queryKey of keys) {
      mine.filled.delete(hashKey(queryKey));
      void client.resetQueries({ queryKey, exact: true }).catch(() => undefined);
    }
  };
  /** What is on screen from the copy grows older too: past `COPY_MAX_AGE_MS` it goes, also without a connection. */
  const expire = (mine: Visit) => {
    if (connection.get().copy !== "shown") return;
    const old = [...mine.filled.values()].filter(
      (key) => now() - (stateOf(key)?.dataUpdatedAt ?? 0) > COPY_MAX_AGE_MS,
    );
    if (old.every(([kind]) => kind === "wine")) {
      if (old.length === 0) return;
      drop(mine, old);
      tell(mine);
      return settle(mine);
    }
    // The list, the places or who this is: then the whole copy is over, as when it is read from the phone (`parseList`).
    // One of them alone cannot go: without who this is the app has no screen for the others.
    mine.copy = undefined;
    const all = [...mine.filled.values()];
    connection.setCopy("none");
    drop(mine, all);
    void inOrder(() => load(mine))
      .catch(() => null)
      .then(() => alive(mine) && tell(mine));
  };
  const waitAndAsk = (mine: Visit) => {
    stop("again");
    timers.again = setTimeout(() => {
      if (!alive(mine)) return;
      expire(mine);
      if (connection.get().copy !== "shown") return;
      if (!connection.get().phoneOffline) ask(mine);
      waitAndAsk(mine);
    }, ASK_AGAIN_MS);
  };

  /** The answers from the copy that a page shows now: only these can be fetched again, and must be. */
  const onScreen = (mine: Visit) =>
    [...mine.filled.values()].filter((key) =>
      cache.find({ queryKey: key, exact: true })?.isActive(),
    );

  /** Asks the server for these again; one that is on its way already is left alone. */
  const askFor = (mine: Visit, keys: QueryKey[]) => {
    const { changedAt } = mine;
    for (const queryKey of keys)
      void client
        .invalidateQueries({ queryKey, exact: true }, { cancelRefetch: false })
        .catch(() => undefined);
    mine.changedAt = changedAt; // asked again, not changed
  };
  /** Rule 3: what is on screen from the copy is asked for again. */
  const refetchShown = (mine: Visit) => {
    askFor(mine, onScreen(mine));
    settle(mine);
  };

  /** These go from the cache: no page shows them, and they are fetched when one does. */
  const takeOut = (mine: Visit, keys: QueryKey[]) => {
    for (const queryKey of keys) {
      const query = cache.find({ queryKey, exact: true });
      if (query) cache.remove(query);
      mine.filled.delete(hashKey(queryKey));
    }
  };
  /** Rule 6: no page is ahead any more, whatever came: another household is active. */
  const endAhead = (mine: Visit) => {
    if (connection.get().copy === "shown") return;
    dropPress(); // before the page is an ordinary one: that is what a press waits for
    takeOut(mine, savedParts(mine));
    connection.setAhead([]);
  };

  /** The copy leaves the screen, and what is left of it the cache. */
  const putAway = (mine: Visit) => {
    stop("again");
    stop("settle");
    takeOut(mine, [...mine.filled.values()]);
    connection.setCopy("none");
  };

  /** Rule 3: whether the copy is still needed, a moment after something was fetched or a page was closed. */
  const settle = (mine: Visit) => {
    stop("settle");
    timers.settle = setTimeout(() => {
      if (!alive(mine)) return;
      if (connection.get().copy !== "shown") return tidyAhead(mine);
      if (typeof mine.household !== "string" || onScreen(mine).length > 0) return;
      putAway(mine);
      saveSoon(mine);
    }, SETTLE_MS);
  };

  /** Rule 6: the answers from the copy of the wines whose page went ahead of the server. */
  const savedParts = (mine: Visit) => [...mine.filled.values()].filter(([kind]) => kind === "wine");
  /** Which pages are ahead from now on, and with it which parts of the others are still from the copy. */
  const setAhead = (mine: Visit, ahead: readonly string[]) =>
    connection.setAhead(
      ahead,
      savedParts(mine)
        .filter((key) => key.length > 4 && !ahead.includes(String(key[3])))
        .map((key) => lateOf(String(key[3]), String(key[4]))),
    );
  const isAhead = (id: string | null): id is string =>
    id !== null && connection.get().ahead.includes(id);
  /** Rule 6: a page that has been open for a moment, and has nothing yet. */
  const goAhead = async (mine: Visit, query: Query) => {
    const id = wineOf(query.queryKey);
    const waits = () => {
      const { copy, phoneOffline } = connection.get();
      if (!alive(mine) || mine.distrusted || typeof mine.household !== "string") return false;
      if (comparing > 0 || mine.changedAt > (mine.list?.at ?? 0)) return false;
      if (mine.refused.has(query.queryHash)) return false;
      return copy === "none" && !phoneOffline && isEmpty(mine, query) && query.isActive();
    };
    if (id === null || !waits()) return;
    const ready = await savedPage(mine, id);
    if (!ready || !waits() || ready.copy.list.householdId !== mine.household) return;
    if (!ready.page.some(({ key }) => hashKey(key) === query.queryHash)) return;
    // first that it is a saved one: never on screen as if it came from the server
    setAhead(mine, [...connection.get().ahead.filter((other) => other !== id), id]);
    fill(mine, ready.page);
    clearTimeout(silent.get(id));
    silent.set(
      id,
      setTimeout(() => {
        silent.delete(id);
        connection.sayAhead(id);
      }, AHEAD_SAID_MS),
    );
  };
  /** Rule 6: a page could not go ahead while a list was being compared. It can now, when it still has nothing. */
  const goOnAhead = (mine: Visit) => {
    for (const query of emptyPages(mine))
      if (now() - (opened.get(query) ?? Infinity) >= AHEAD_AFTER_MS) void goAhead(mine, query);
  };
  /**
   * Rule 6: the page's own answer came. It is an ordinary page from now on. Its other parts are asked for again at once;
   * until they came they are named (`late`), so that no form is filled from them.
   */
  const caughtUp = (mine: Visit, id: string) => {
    askFor(
      mine,
      onScreen(mine).filter((key) => key[3] === id && key.length > 4),
    );
    setAhead(
      mine,
      connection.get().ahead.filter((other) => other !== id),
    );
  };
  /** Rule 6: the server would not give the page for now. It says that it is a saved one, and is asked for again. */
  const askLater = (mine: Visit, id: string, key: QueryKey, error: unknown) => {
    connection.sayAhead(id);
    const seconds = error instanceof ApiError ? (error.retryAfterSeconds ?? 0) : 0;
    setTimeout(
      () => alive(mine) && isAhead(id) && askFor(mine, [key]),
      Math.max(ASK_AGAIN_MS, seconds * 1000),
    );
  };
  /** Rule 6: a page that was closed is not ahead any more, and nothing saved is left that looks fetched. */
  const tidyAhead = (mine: Visit) => {
    const shown = new Set(onScreen(mine).map((key) => hashKey(key)));
    const { ahead } = connection.get();
    const still = ahead.filter((id) =>
      savedParts(mine).some((key) => key[3] === id && key.length === 4 && shown.has(hashKey(key))),
    );
    takeOut(
      mine,
      savedParts(mine).filter((key) => !shown.has(hashKey(key))),
    );
    setAhead(mine, still);
  };

  /** Rule 2: `GET /me` answered. */
  const confirmed = (mine: Visit, me: Me) => {
    stop("first");
    const household = me.userId === mine.userId ? me.activeHouseholdId : null;
    mine.filled.delete(hashKey(meKey(mine.userId)));
    if (mine.household !== household) {
      const another = mine.last !== undefined && mine.last !== household;
      filler.stop({ forget: another });
      mine.household = mine.last = household;
      mine.tooLarge = null;
      count(mine);
      endAhead(mine);
      if (another) {
        // the lists of two households are not held against each other, so nothing says what changed meanwhile
        mine.list = null;
        mine.pagesFrom = now();
        mine.begun = false; // all of its wines are still to come
      }
      void inOrder(async () => {
        const owner = mine.copy ? ownerOf(mine.copy) : await vault.owner();
        if (owner?.userId === mine.userId && owner.householdId === household) return;
        // Another household's, or nobody knows whose: the pictures on this phone may be of a household that is not theirs.
        mine.copy = null;
        tell(mine);
        await Promise.allSettled([vault.delete(), deps.clearPictures()]);
      }).catch(() => undefined);
    }
    const copy = connection.get().copy;
    if (copy === "shown") {
      const of = [...mine.filled.values()].find(([kind]) => kind !== "me")?.[2];
      if (household === null || (of !== undefined && of !== household)) putAway(mine);
      else refetchShown(mine);
    } else if (copy === "looking" || connection.get().tooLarge) connection.setCopy("none");
    if (household !== null) saveSoon(mine);
  };

  /**
   * Rule 4: a newer list was fetched. Which wines does it say something else about than the one before? Their pages from
   * before it are not kept, except one read again after a change made on this phone, which is that change.
   */
  const compare = async (mine: Visit, household: string, next: Saved<CellarView>) => {
    const last = mine.list ?? copyOf(mine, household)?.list.cellar;
    if (last && next.at < last.at) return;
    mine.list = next;
    if (!last || last.data === next.data) return;
    for (const id of pricedAnew(last.data, next.data)) mine.due.set(id, next.at);
    const own = mine.changedAt > last.at ? mine.changedAt : Infinity;
    for (const id of await changedWines(last.data, next.data))
      mine.notBefore.set(id, Math.min(next.at, own));
  };

  /** Rule 4: who this is, the list and the places once more, when what is known of them is too old. */
  const topUp = async (mine: Visit, household: string) => {
    const old = (key: QueryKey, kept: number | undefined, since: number) => {
      const at = Math.max(stateOf(key)?.dataUpdatedAt ?? 0, kept ?? 0);
      return now() - at > TOP_UP_AFTER_MS || at < since;
    };
    const { changedAt } = mine;
    const list = copyOf(mine, household)?.list;
    const parts = [
      // Its age is the copy's as well (`parseList`), and an app that stays open asks it by itself only now and then. A
      // change in the cellar says nothing about it.
      { key: meKey(mine.userId), fetch: fetchMe, at: undefined, since: 0 },
      {
        ...{ key: cellarKey(mine.userId, household), fetch: fetchCellar },
        ...{ at: list?.cellar.at, since: changedAt },
      },
      {
        ...{ key: racksKey(mine.userId, household), fetch: fetchRacks },
        ...{ at: list?.racks.at, since: changedAt },
      },
    ];
    for (const { key, fetch, at, since } of parts) {
      if (!alive(mine) || mine.household !== household || connection.readOnly()) return;
      if (!old(key, at, since)) continue;
      await client
        .fetchQuery<unknown>({
          queryKey: key,
          queryFn: ({ signal }) => fetch(api, signal),
          staleTime: 0,
        })
        .catch(() => undefined);
    }
  };

  /** The list and the places the cache has now, or else the copy. Null: not enough for a copy yet. */
  const listNow = (mine: Visit, household: string): SavedList | null => {
    const { userId } = mine;
    const copy = copyOf(mine, household);
    const me = savedOf<Me>(meKey(userId));
    const cellar = newest(savedOf<CellarView>(cellarKey(userId, household)), copy?.list.cellar);
    const racks = newest(savedOf<RackView>(racksKey(userId, household)), copy?.list.racks);
    return me && cellar && racks ? buildList({ me, householdId: household, cellar, racks }) : null;
  };

  /** The pages with what the app fetched since, and without what may not be kept (rule 4). Writes them. */
  const pagesNow = async (
    mine: Visit,
    list: SavedList,
    bytes: number,
    fetched: ReadonlyMap<string, SavedWine>,
    stillOurs: () => boolean,
  ): Promise<Shelf> => {
    const { userId, householdId } = list;
    const owner = { userId, householdId };
    const shelf = copyOf(mine, householdId)?.shelf ?? EMPTY_SHELF;
    const read = (name: string) => vault.readPart(owner, name);
    const listed = new Set(list.cellar.data.items.map((item) => item.vintageId));
    const good = (id: string, at: number) =>
      at >= Math.max(mine.notBefore.get(id) ?? 0, mine.pagesFrom) &&
      !unconfirmed(at, now(), connected(mine));
    const drop = new Set<string>();
    for (const [id, kept] of shelf.wines)
      if (!listed.has(id) || !good(id, oldestOf(kept))) drop.add(id);

    const own = new Map<string, Partial<SavedWine>>();
    for (const { queryKey } of cache.findAll({ queryKey: ["wine", userId, householdId] })) {
      const id = wineOf(queryKey);
      const part = PARTS.find((p) => p === (queryKey[4] ?? "page"));
      const saved = savedOf<never>(queryKey);
      if (id !== null && part && saved) own.set(id, { ...own.get(id), [part]: saved });
    }
    const put = new Map<string, SavedWine>();
    for (const id of new Set([...own.keys(), ...fetched.keys()])) {
      if (!listed.has(id)) continue;
      const kept: Kept | undefined = drop.has(id) ? undefined : shelf.wines.get(id);
      const from = together(own.get(id), fetched.get(id)) ?? own.get(id)!;
      const before = mine.written.get(id);
      const fresh: Partial<SavedWine> = {};
      let news = false;
      let rest = false;
      for (const part of PARTS) {
        const saved = from[part];
        const at = kept?.[part] ?? 0;
        if (saved && saved.at >= at && good(id, saved.at)) {
          Object.assign(fresh, { [part]: saved });
          const same = before?.[part]?.data === saved.data && saved.at - at <= SAME_FOR_MS;
          if (saved.at > at && !same) news = true;
        } else if (at > 0) rest = true;
      }
      if (!news) continue;
      const wine = together(fresh, rest ? await readWine(shelf, id, read) : null);
      if (!wine) continue;
      put.set(id, slimWine(wine));
      if (own.has(id)) mine.written.set(id, fresh);
    }
    if (put.size === 0 && drop.size === 0) return shelf;
    const next = await changeShelf({
      shelf,
      put,
      drop,
      maxBytes: COPY_MAX_BYTES - bytes,
      read,
      write: (name, file) => vault.writePart(owner, name, file, stillOurs),
    });
    if (!stillOurs()) return shelf;
    await vault.writePart(owner, INDEX, shelfBytes(next), stillOurs);
    const copy = copyOf(mine, householdId);
    if (copy) mine.copy = { ...copy, shelf: next };
    await vault.keepOnly(filesOf(next)).catch(() => undefined); // else at the next change, or the next start
    return next;
  };

  /** `household`: whose answers these are. When its turn comes and another one is active, it writes nothing (rule 2). */
  const save = (
    mine: Visit,
    household: string,
    fetched: ReadonlyMap<string, SavedWine> = new Map(),
  ): Promise<void> => {
    if (fetched.size === 0) stop("save");
    return inOrder(async () => {
      const stillOurs = () => alive(mine) && mine.household === household;
      if (!stillOurs()) return;
      await load(mine);
      // A newer list can come in while two are compared. The one that is saved must have been compared: saved with pages
      // of before it, no later list would show any more that something in them was taken back.
      const cached = () => savedOf<CellarView>(cellarKey(mine.userId, household));
      let compared: CellarView | undefined;
      for (let list = cached(); list && list.data !== compared; list = cached()) {
        compared = list.data;
        await compare(mine, household, list);
        if (!stillOurs()) return;
      }
      const next = listNow(mine, household);
      if (!next || !stillOurs()) return;
      const owner = { userId: mine.userId, householdId: household };
      const last = copyOf(mine, household);
      let text: Uint8Array | null = null;
      if (!last || saysMore(last.list, next)) {
        const bulk = bulkOf(next);
        if (mine.tooLarge === bulk) return;
        text = await serializeList(next);
        if (!stillOurs()) return;
        if (!text) {
          await vault.write(owner, null, stillOurs);
          mine.copy = null;
          mine.tooLarge = bulk;
          return;
        }
      }
      const list = text || !last ? next : last.list;
      const bytes = text?.length ?? last?.bytes ?? 0;
      const shelf = await pagesNow(mine, list, bytes, fetched, stillOurs);
      if (!stillOurs()) return;
      if (text) await vault.write(owner, text, stillOurs);
      if (!stillOurs()) return;
      mine.copy = { list, bytes, shelf };
      mine.tooLarge = null;
    })
      .catch(() => undefined) // the disk or the Keychain said no: the copy stays as it was, the next answer tries again
      .then(() => {
        if (!alive(mine)) return;
        tell(mine);
        filler.wake();
      });
  };

  /** What the filler works from: null while the server has not said who this is, or a copy is shown. */
  const viewNow = (): FillView | null => {
    const mine = visit;
    if (!mine?.copy || !alive(mine) || connection.readOnly()) return null;
    const { list, bytes, shelf } = mine.copy;
    if (mine.household !== list.householdId) return null;
    const room = COPY_MAX_BYTES - bytes - bytesOf(shelf);
    const { householdId } = list;
    return {
      visit: mine,
      householdId,
      list,
      shelf,
      notBefore: mine.notBefore,
      due: mine.due,
      room,
    };
  };
  /** The copy on this phone, also while it is on screen: its pictures are put back from the phone itself. */
  const heldNow = (): HeldCopy | null => {
    const mine = visit;
    if (!mine?.copy || !alive(mine)) return null;
    const { list } = mine.copy;
    if (mine.household !== undefined && mine.household !== list.householdId) return null;
    return { visit: mine, householdId: list.householdId, list };
  };
  const filler = createFiller({
    api,
    now,
    wifi: () => connection.get().wifi,
    busy: deps.busy ?? createBusy([]),
    view: viewNow,
    held: heldNow,
    async keep(view, wines, missing, at) {
      const mine = visit;
      if (!mine || mine !== view.visit || mine.household !== view.householdId) return;
      for (const id of missing)
        mine.notBefore.set(id, Math.max(mine.notBefore.get(id) ?? 0, at + 1));
      await save(
        mine,
        view.householdId,
        new Map(wines.map((wine) => [wine.page.data.vintageId, wine])),
      );
    },
    stopped: () => visit && tell(visit),
    pictures: deps.labelPictures,
    write: (view, work) =>
      inOrder(async () => {
        const mine = visit;
        if (mine !== view.visit || !mine || !alive(mine)) return null;
        const { household = mine.copy?.list.householdId } = mine;
        if (household !== view.householdId) return null;
        storing = true;
        return work().finally(() => (storing = false));
      }),
  });
  deps.onPicture?.(() => filler.pictureCame());
  /** The line that says how many wines can be opened without internet. */
  const tell = (mine: Visit) => {
    const { copy } = mine;
    if (!copy) return progress?.set(null);
    const { items } = copy.list.cellar.data;
    const at = now();
    const saved = items.filter(({ vintageId: id }) => {
      const kept = copy.shelf.wines.get(id);
      return kept !== undefined && !tooOld(kept, at) && isThere(copy, id);
    }).length;
    const view = viewNow();
    const more = view ? filler.progress(view) : { filling: false, full: false };
    progress?.set({ wines: items.length, saved, ...more });
  };

  const saveSoon = (mine: Visit) => {
    stop("save");
    timers.save = setTimeout(
      () => {
        delete timers.save;
        const household = mine.household;
        if (!alive(mine) || typeof household !== "string") return;
        mine.begun = true;
        void inOrder(() => load(mine))
          .catch(() => null)
          .then(() => topUp(mine, household))
          .then(() => save(mine, household));
      },
      mine.begun ? SAVE_AFTER_MS : FIRST_SAVE_AFTER_MS,
    );
  };

  const begin = () => {
    const { status, userId } = session.getSnapshot();
    const epoch = session.epoch();
    if (status === "signedIn" && userId !== null) {
      if (visit?.epoch === epoch && visit.userId === userId) return;
      end();
      const mine: Visit = {
        epoch,
        userId,
        household: undefined,
        copy: undefined,
        last: undefined,
        pagesFrom: 0,
        online: [],
        written: new Map(),
        filled: new Map(),
        opening: false,
        begun: false,
        distrusted: false,
        changedAt: 0,
        list: null,
        notBefore: new Map(),
        due: new Map(),
        refused: new Set(),
        tooLarge: null,
      };
      visit = mine;
      if (connection.get().phoneOffline) void open(mine);
      else timers.first = setTimeout(() => void open(mine), ASK_FIRST_MS);
    } else end();
  };
  const end = () => {
    // Now: when the wipe comes to `forget` it may be done, after the picture cache was emptied.
    stored ||= storing;
    visit = null;
    stop("first");
    stop("save");
    stop("again");
    stop("settle");
    filler.stop({ forget: true });
    progress?.set(null);
    dropPress();
    connection.setAhead([]);
    connection.setCopy("none");
  };

  /** The kinds a copy is made of. */
  const KEPT = new Set(["me", "cellar", "racks", "wine"]);
  cache.subscribe((event) => {
    const mine = visit;
    if (!mine || !alive(mine)) return;
    // a page was closed: perhaps the last one that showed the copy
    if (event.type === "observerRemoved" && mine.filled.has(event.query.queryHash)) settle(mine);
    if (event.type === "observerAdded" && isEmpty(mine, event.query)) {
      const id = wineOf(event.query.queryKey);
      const { copy, phoneOffline } = connection.get();
      const { query } = event;
      if (copy !== "shown" && phoneOffline) void fallBack(mine, query.queryKey);
      else if (copy === "shown" && id !== null) void bring(mine, id);
      else if (id !== null) {
        opened.set(query, now());
        setTimeout(() => void goAhead(mine, query), AHEAD_AFTER_MS);
      }
    }
    if (event.type !== "updated") return;
    const { queryKey, queryHash, state } = event.query;
    const [kind, userId] = queryKey;
    if (userId !== mine.userId || typeof kind !== "string" || !KEPT.has(kind)) return;
    const { action } = event;
    if (action.type === "invalidate") {
      if (kind !== "me") mine.changedAt = now();
    } else if (action.type === "success" && !filling) {
      // Whatever the app puts in as `GET /me` is an answer of the server's (a household chosen, a name saved). A screen
      // may put in what it expects of the others (a heart): those count when they are fetched.
      if (kind === "me") return confirmed(mine, state.data as Me);
      if (action.manual) return;
      mine.refused.delete(queryHash);
      if (mine.filled.delete(queryHash)) {
        const id = wineOf(queryKey);
        if (isAhead(id) && queryKey.length === 4) caughtUp(mine, id);
        else if (id !== null && connection.get().copy !== "shown")
          setAhead(mine, connection.get().ahead);
        settle(mine);
      }
      if (kind === "cellar") {
        const list = { at: state.dataUpdatedAt, data: state.data as CellarView };
        comparing += 1;
        const compared = inOrder(async () => {
          await load(mine).catch(() => null); // not readable now: then there is only the list of this start
          const of = mine.household;
          if (alive(mine) && typeof of === "string" && queryKey[2] === of)
            await compare(mine, of, list);
        });
        void compared
          .catch(() => undefined)
          .then(() => {
            comparing -= 1;
            if (comparing === 0 && alive(mine)) goOnAhead(mine);
          });
      }
      // the server answers again while the copy is shown (a page pulled down): then it can say who this is, too
      if (mine.household === undefined)
        return void (connection.get().copy === "shown" && ask(mine));
      if (queryKey[2] === mine.household && !timers.save) saveSoon(mine);
    } else if (action.type === "error" && refused(action.error)) {
      // Gone, or not theirs: then the copy of it is not shown either, not when the next answer fails, and is not kept.
      if (kind !== "me") mine.refused.add(queryHash);
      if (kind === "wine" && queryKey.length === 4) {
        mine.notBefore.set(String(queryKey[3]), now());
        if (!timers.save) saveSoon(mine);
      }
      if (!mine.filled.delete(queryHash)) return;
      void client.resetQueries({ queryKey, exact: true }).catch(() => undefined);
      settle(mine);
    } else if (action.type === "error") {
      const { error } = action;
      const id = wineOf(queryKey);
      // A profile or extras that fail say nothing about the connection: their own part of the page says so. Only when the
      // iPhone says that there is none, they come from the copy as well.
      const part = id !== null && queryKey.length > 4 && !connection.get().phoneOffline;
      if (kind === "me") {
        if (unreachable(error) && mine.household === undefined) void open(mine);
      } else if (event.query.getObserversCount() === 0) return;
      else if (isAhead(id)) {
        // rule 6: the page itself decides
        if (part) return;
        if (unreachable(error)) void fallBack(mine, queryKey);
        else askLater(mine, id, queryKey, error);
      } else if (!part && state.data === undefined && unreachable(error))
        void fallBack(mine, queryKey);
    }
  });
  /** A page on screen could not be loaded, or will not be: when the copy has it, the copy is shown after all. */
  const fallBack = async (mine: Visit, key: QueryKey) => {
    if (mine.distrusted) return;
    const id = wineOf(key);
    const listOnly = async () => {
      const copy = mine.copy ?? (await inOrder(() => load(mine)).catch(() => null));
      return copy && { copy, page: [] };
    };
    const found = id === null ? await listOnly() : await savedPage(mine, id);
    if (!found || !alive(mine) || mine.distrusted) return;
    const { copy, page } = found;
    if (mine.household !== undefined && mine.household !== copy.list.householdId) return;
    const hash = hashKey(key);
    if (mine.refused.has(hash)) return;
    if (![...listEntries(copy.list), ...page].some((entry) => hashKey(entry.key) === hash)) return;
    if (connection.get().copy === "shown") return fill(mine, page);
    show(mine, copy, page);
    // Perhaps only that page fails: once, at once, and after that at the usual pace. No answer leads back here.
    if (!connection.get().phoneOffline) ask(mine);
  };

  let { phoneOffline: wasOffline, wifi: wasOnWifi, copy: wasCopy } = connection.get();
  connection.subscribe(() => {
    const { phoneOffline, wifi, copy } = connection.get();
    if (wifi && !wasOnWifi) filler.onWifi();
    wasOnWifi = wifi;
    if (copy !== wasCopy || phoneOffline !== wasOffline) {
      wasCopy = copy;
      if (visit) count(visit);
      if (connection.readOnly()) filler.stop();
      filler.wake();
      if (visit) tell(visit);
    }
    if (phoneOffline === wasOffline) return;
    wasOffline = phoneOffline;
    if (!visit) return;
    if (phoneOffline) {
      void open(visit);
      if (visit.household !== undefined) void whyNone(visit);
      for (const { queryKey } of [...emptyPages(visit), ...emptyParts(visit)])
        void fallBack(visit, queryKey);
      for (const key of savedParts(visit).filter((one) => one.length === 4 && isAhead(wineOf(one))))
        void fallBack(visit, key);
    } else if (visit.household === undefined || connection.get().copy === "shown") ask(visit);
    else if (connection.get().tooLarge) connection.setCopy("none");
  });
  session.subscribe(begin);
  begin();

  return {
    forget() {
      // The picture cache is emptied before this (wipe.ts): a picture that was just being put there may come after.
      end();
      return inOrder(async () => {
        const pictures = stored ? deps.clearPictures() : undefined;
        await Promise.all([vault.delete(), pictures]);
        stored = false; // when it could not be done, the next wipe does it
      });
    },
    async leaving() {
      inFront = false;
      filler.setActive(false);
      const mine = visit;
      if (!mine) return;
      count(mine);
      if (timers.save && typeof mine.household === "string") await save(mine, mine.household);
    },
    askAgain() {
      inFront = true;
      if (visit) count(visit);
      filler.setActive(true);
      if (visit && (visit.household === undefined || connection.get().copy === "shown")) ask(visit);
    },
    crashed() {
      const mine = visit;
      if (!mine || (connection.get().copy !== "shown" && connection.get().ahead.length === 0))
        return;
      mine.distrusted = true;
      mine.copy = null;
      progress?.set(null);
      const filled = [...mine.filled.values()];
      dropPress();
      connection.setAhead([]);
      connection.setCopy("none");
      drop(mine, filled);
      void inOrder(() => vault.delete()).catch(() => undefined);
    },
  };
}
