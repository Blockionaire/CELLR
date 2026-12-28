import type { CellarView, Me, RackView, VintageDetail, VintageInsightView } from "@cellr/domain";
import { hashKey, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { fetchCellar, fetchMe } from "../api/cellar";
import { fetchRacks } from "../api/bottles";
import { ApiError, type ApiClient } from "../api/client";
import type { ExtrasView } from "../api/extras";
import { cellarKey, meKey, racksKey, wineExtrasKey, wineInsightKey, wineKey } from "../api/keys";
import type { SessionManager } from "../auth/session";
import type { Connection } from "./connection";
import {
  buildCopy,
  bulkOf,
  changedWines,
  copyEntries,
  copyFrom,
  parseCopy,
  serializeCopy,
  type Saved,
  type SavedCopy,
  type SavedWine,
} from "./copy-format";
import type { CopyVault } from "./vault";

/**
 * THE SAVED COPY OF THE CELLAR: when it is written, shown and thrown away (docs/mobile/SAVED-CELLAR.md). It listens to
 * the session and to the cache of API answers; no screen calls it to save anything.
 *
 * 1. THE SERVER FIRST. The copy is opened only when `GET /me` cannot be reached (`NETWORK`, `INTERNAL`), has not
 *    answered after `ASK_FIRST_MS`, or the iPhone says it has no connection; or later, when a page on screen cannot be
 *    loaded and the copy has it. It is put in the cache of API answers, only where that holds nothing, with the time each
 *    part was fetched: the screens need not know where an answer came from.
 * 2. ONE PERSON, ONE HOUSEHOLD. It is opened only for the person whose session this is. The first real `GET /me` decides:
 *    when it names another household as the active one, or none, the copy goes at once, with the pictures. When nobody
 *    knows whose pictures the phone has, they go too.
 * 3. READ ONLY WHILE IT IS SHOWN (offline/connection.ts): until `GET /me` has answered AND everything on screen that came
 *    from the copy has been fetched again. On a weak signal the small answer comes and the large one does not: then it is
 *    still a copy, says so, and nothing can be written from it. A copy is never a permission: `aiConsent` is not in it.
 * 4. WRITTEN FROM ANSWERS THE APP GETS ANYWAY, `SAVE_AFTER_MS` after one came and when the app leaves the foreground, only
 *    when they say something new (`SAME_FOR_MS`), and only while the server has confirmed who this is. The list and the
 *    places are asked for once more when what is known of them is older than a day or than the last change. A wine's page
 *    that was fetched before a list which says something else about that wine is not kept: it may hold words that were
 *    taken back.
 * 5. ONE QUEUE. Reading, writing and deleting never overlap, and work for a session that has ended writes nothing: a
 *    sign-out's `forget` (wipe.ts) is always the last word.
 */

/** After the last page from the copy came from the server: this long until it counts, so that it is on screen by then. */
export const SETTLE_MS = 50;
/** How long the server gets before the copy is shown. */
export const ASK_FIRST_MS = 4_000;
/** How long the launch scene waits for the copy to be read from the phone. */
export const LOOK_AT_MOST_MS = 5_000;
export const SAVE_AFTER_MS = 10_000;
/** While the copy is shown and the app is in front: how often the server is asked again by itself. */
export const ASK_AGAIN_MS = 30_000;
/** The same answers again are not written again within this time: the copy then says it is a little older than it is. */
export const SAME_FOR_MS = 5 * 60_000;
/** Older than this, the list and the places are asked for once. */
export const TOP_UP_AFTER_MS = 86_400_000;

export interface SavedCopies {
  /** A wipe's cleaner: the key and the file go. Rejects when anything may still be there. */
  forget(): Promise<void>;
  /** The app leaves the foreground: what is waiting to be written is written now. */
  leaving(): Promise<void>;
  /** The app is in front again: when the server has not said who this is since, it is asked again. */
  askAgain(): void;
  /** A screen crashed: when the copy was on screen it may be the reason, so it goes. */
  crashed(): void;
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
  /** The copy as last read or written; undefined while the file has not been read. */
  copy: SavedCopy | null | undefined;
  /** The keys filled from the copy and not fetched since. */
  filled: Map<string, QueryKey>;
  opening: boolean;
  /** The copy made a screen crash: not shown again in this session. */
  distrusted: boolean;
  /** When something in the cellar last changed (the answers were called out of date). */
  changedAt: number;
  /** The last list from the server that was held against the one before it. */
  list: Saved<CellarView> | null;
  /** By wine: a page fetched before this moment is not kept (rule 4). */
  notBefore: Map<string, number>;
  /** What the server refused since it last gave it (gone, or not theirs): not shown from the copy. */
  refused: Set<string>;
  /** How much the cellar held when it was too large for a copy (`bulkOf`): not tried again until that changes. */
  tooLarge: string | null;
}

const newest = <T>(a: Saved<T> | undefined, b: Saved<T> | undefined) =>
  a && b ? (a.at > b.at ? a : b) : (a ?? b);

/** Whether `next` says something `last` did not. Answers that did not change keep their object (query-core). */
function saysMore(last: SavedCopy | null | undefined, next: SavedCopy): boolean {
  if (!last || last.wines.length !== next.wines.length) return true;
  const newer = (a: Saved<unknown> | undefined, b: Saved<unknown> | undefined) =>
    a?.data !== b?.data || (b?.at ?? 0) - (a?.at ?? 0) > SAME_FOR_MS;
  if (newer(last.cellar, next.cellar) || newer(last.racks, next.racks)) return true;
  if (JSON.stringify(last.me.data) !== JSON.stringify(next.me.data)) return true;
  const pages = new Map(last.wines.map((w) => [w.page.data.vintageId, w]));
  return next.wines.some((wine) => {
    const before = pages.get(wine.page.data.vintageId);
    return (
      newer(before?.page, wine.page) ||
      newer(before?.insight, wine.insight) ||
      newer(before?.extras, wine.extras)
    );
  });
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
  now?: () => number;
}): SavedCopies {
  const { client, session, api, vault, connection } = deps;
  const now = deps.now ?? Date.now;
  const cache = client.getQueryCache();
  let visit: Visit | null = null;
  /** The copy is being put in the cache now (synchronously): what comes in is not the server's. */
  let filling = false;

  /** Rule 5. */
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  };
  const alive = (mine: Visit) => visit === mine && session.epoch() === mine.epoch;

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

  /** The file, once per visit. Null: none, or none that may be used. Rejects when the phone did not answer. */
  const load = async (mine: Visit): Promise<SavedCopy | null> => {
    if (mine.copy !== undefined) return mine.copy;
    const found = await vault.read(mine.userId);
    const copy = found && parseCopy(found.text, mine.userId, now());
    const good = copy !== null && copy.householdId === found?.householdId;
    if (found && !good) await vault.delete();
    mine.copy = good ? copy : null;
    return mine.copy;
  };

  /** What of the copy may be shown: nothing the server refused since, nor a page that would not be kept (rule 4). */
  const usable = (mine: Visit, copy: SavedCopy) => {
    const wines = copy.wines.filter(
      ({ page }) => page.at >= (mine.notBefore.get(page.data.vintageId) ?? 0),
    );
    return copyEntries({ ...copy, wines }).filter(({ key }) => !mine.refused.has(hashKey(key)));
  };

  /** Rule 1: what the cache does not have comes from the copy. */
  const show = (mine: Visit, copy: SavedCopy) => {
    filling = true;
    for (const { key, at, data } of usable(mine, copy)) {
      if (client.getQueryData(key) !== undefined) continue;
      // Kept for as long as the copy is on screen: nothing could fetch it again.
      cache.build(client, { queryKey: key, gcTime: Infinity });
      client.setQueryData(key, data, { updatedAt: at });
      mine.filled.set(hashKey(key), key);
    }
    filling = false;
    mine.household = undefined;
    connection.showCopy(copyFrom(copy));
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
  const waitAndAsk = (mine: Visit) => {
    stop("again");
    timers.again = setTimeout(() => {
      if (!alive(mine) || connection.get().copy !== "shown") return;
      if (!connection.get().phoneOffline) ask(mine);
      waitAndAsk(mine);
    }, ASK_AGAIN_MS);
  };

  /** The answers from the copy that a page shows now: only these can be fetched again, and must be. */
  const onScreen = (mine: Visit) =>
    [...mine.filled.values()].filter((key) =>
      cache.find({ queryKey: key, exact: true })?.isActive(),
    );

  /** Rule 3: what is on screen from the copy is asked for again; one that is on its way already is left alone. */
  const refetchShown = (mine: Visit) => {
    const { changedAt } = mine;
    for (const queryKey of onScreen(mine))
      void client
        .invalidateQueries({ queryKey, exact: true }, { cancelRefetch: false })
        .catch(() => undefined);
    mine.changedAt = changedAt; // asked again, not changed
    settle(mine);
  };

  /** The copy leaves the screen, and what is left of it the cache: no page shows that, and it is fetched when one does. */
  const putAway = (mine: Visit) => {
    stop("again");
    stop("settle");
    for (const queryKey of mine.filled.values()) {
      const query = cache.find({ queryKey, exact: true });
      if (query) cache.remove(query);
    }
    mine.filled.clear();
    connection.setCopy("none");
  };

  /** Rule 3: whether the copy is still needed, a moment after something was fetched or a page was closed. */
  const settle = (mine: Visit) => {
    stop("settle");
    timers.settle = setTimeout(() => {
      if (!alive(mine) || connection.get().copy !== "shown") return;
      if (typeof mine.household !== "string" || onScreen(mine).length > 0) return;
      putAway(mine);
      saveSoon(mine);
    }, SETTLE_MS);
  };

  /** Rule 2: `GET /me` answered. */
  const confirmed = (mine: Visit, me: Me) => {
    stop("first");
    const household = me.userId === mine.userId ? me.activeHouseholdId : null;
    mine.filled.delete(hashKey(meKey(mine.userId)));
    if (mine.household !== household) {
      mine.household = household;
      mine.tooLarge = null;
      void inOrder(async () => {
        const owner = mine.copy ?? (await vault.owner());
        if (owner?.userId === mine.userId && owner.householdId === household) return;
        // Another household's, or nobody knows whose: the pictures on this phone may be of a household that is not theirs.
        mine.copy = null;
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
  const compare = async (mine: Visit, next: Saved<CellarView>) => {
    const last = mine.list ?? mine.copy?.cellar;
    if (last && next.at < last.at) return;
    mine.list = next;
    if (!last || last.data === next.data) return;
    const own = mine.changedAt > last.at ? mine.changedAt : Infinity;
    for (const id of await changedWines(last.data, next.data))
      mine.notBefore.set(id, Math.min(next.at, own));
  };

  /** Rule 4: the list and the places once more, when what is known of them is too old. */
  const topUp = async (mine: Visit, household: string) => {
    const old = (key: QueryKey, kept: number | undefined) => {
      const at = Math.max(stateOf(key)?.dataUpdatedAt ?? 0, kept ?? 0);
      return now() - at > TOP_UP_AFTER_MS || at < mine.changedAt;
    };
    const lists = [
      { key: cellarKey(mine.userId, household), fetch: fetchCellar, at: mine.copy?.cellar.at },
      { key: racksKey(mine.userId, household), fetch: fetchRacks, at: mine.copy?.racks.at },
    ];
    for (const { key, fetch, at } of lists) {
      if (!alive(mine) || mine.household !== household || connection.readOnly()) return;
      if (!old(key, at)) continue;
      await client
        .fetchQuery<unknown>({
          queryKey: key,
          queryFn: ({ signal }) => fetch(api, signal),
          staleTime: 0,
        })
        .catch(() => undefined);
    }
  };

  /** What the cache has now, over what the copy had. Null: not enough for a copy yet. */
  const collect = (mine: Visit, household: string): SavedCopy | null => {
    const { userId, copy } = mine;
    const me = savedOf<Me>(meKey(userId));
    const cellar = newest(savedOf<CellarView>(cellarKey(userId, household)), copy?.cellar);
    const racks = newest(savedOf<RackView>(racksKey(userId, household)), copy?.racks);
    if (!me || !cellar || !racks) return null;
    const wines = new Map<string, SavedWine>(copy?.wines.map((w) => [w.page.data.vintageId, w]));
    for (const { queryKey } of cache.findAll({ queryKey: ["wine", userId, household] })) {
      const id = queryKey[3];
      if (typeof id !== "string" || queryKey.length !== 4) continue;
      const before = wines.get(id);
      const page = newest(savedOf<VintageDetail>(wineKey(userId, household, id)), before?.page);
      if (!page) continue;
      const insight = newest(
        savedOf<VintageInsightView>(wineInsightKey(userId, household, id)),
        before?.insight,
      );
      const extras = newest(
        savedOf<ExtrasView>(wineExtrasKey(userId, household, id)),
        before?.extras,
      );
      wines.set(id, { page, ...(insight && { insight }), ...(extras && { extras }) });
    }
    const { notBefore } = mine;
    for (const [id, { page }] of wines) if (page.at < (notBefore.get(id) ?? 0)) wines.delete(id);
    return buildCopy({ me, householdId: household, cellar, racks, wines }, now());
  };

  const save = (mine: Visit): Promise<void> => {
    stop("save");
    return inOrder(async () => {
      const { household } = mine;
      if (typeof household !== "string") return;
      const stillOurs = () => alive(mine) && mine.household === household;
      if (!stillOurs()) return;
      await load(mine);
      // A newer list can come in while two are compared. The one that is saved must have been compared: saved with pages
      // of before it, no later list would show any more that something in them was taken back.
      const listNow = () => savedOf<CellarView>(cellarKey(mine.userId, household));
      let compared: CellarView | undefined;
      for (let list = listNow(); list && list.data !== compared; list = listNow()) {
        compared = list.data;
        await compare(mine, list);
        if (!stillOurs()) return;
      }
      const next = collect(mine, household);
      if (!next || !saysMore(mine.copy, next)) return;
      const bulk = bulkOf(next);
      if (mine.tooLarge === bulk) return;
      const bytes = await serializeCopy(next);
      if (!stillOurs()) return;
      await vault.write({ userId: mine.userId, householdId: household }, bytes, stillOurs);
      if (!stillOurs()) return;
      mine.copy = bytes && next;
      mine.tooLarge = bytes ? null : bulk;
    }).catch(() => undefined); // the disk or the Keychain said no: the copy stays as it was, the next answer tries again
  };
  const saveSoon = (mine: Visit) => {
    stop("save");
    timers.save = setTimeout(() => {
      delete timers.save;
      const household = mine.household;
      if (!alive(mine) || typeof household !== "string") return;
      void inOrder(() => load(mine))
        .catch(() => null)
        .then(() => topUp(mine, household))
        .then(() => save(mine));
    }, SAVE_AFTER_MS);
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
        filled: new Map(),
        opening: false,
        distrusted: false,
        changedAt: 0,
        list: null,
        notBefore: new Map(),
        refused: new Set(),
        tooLarge: null,
      };
      visit = mine;
      if (connection.get().phoneOffline) void open(mine);
      else timers.first = setTimeout(() => void open(mine), ASK_FIRST_MS);
    } else end();
  };
  const end = () => {
    visit = null;
    stop("first");
    stop("save");
    stop("again");
    stop("settle");
    connection.setCopy("none");
  };

  /** The kinds a copy is made of. */
  const KEPT = new Set(["me", "cellar", "racks", "wine"]);
  cache.subscribe((event) => {
    const mine = visit;
    if (!mine || !alive(mine)) return;
    // a page was closed: perhaps the last one that showed the copy
    if (event.type === "observerRemoved" && mine.filled.has(event.query.queryHash)) settle(mine);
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
      if (mine.filled.delete(queryHash)) settle(mine);
      if (kind === "cellar") {
        const list = { at: state.dataUpdatedAt, data: state.data as CellarView };
        void inOrder(async () => {
          await load(mine).catch(() => null); // not readable now: then there is only the list of this start
          if (alive(mine) && queryKey[2] === mine.household) await compare(mine, list);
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
    } else if (action.type === "error" && unreachable(action.error)) {
      if (kind === "me") {
        if (mine.household === undefined) void open(mine);
      } else if (state.data === undefined && event.query.getObserversCount() > 0)
        void fallBack(mine, queryHash);
    }
  });
  /** A page on screen could not be loaded: when the copy has it, the copy is shown after all. */
  const fallBack = async (mine: Visit, hash: string) => {
    if (mine.distrusted) return;
    const copy = await inOrder(() => load(mine)).catch(() => null);
    if (!copy || !alive(mine) || mine.distrusted) return;
    if (mine.household !== undefined && mine.household !== copy.householdId) return;
    if (!usable(mine, copy).some(({ key }) => hashKey(key) === hash)) return;
    show(mine, copy);
    // Perhaps only that page fails: once, at once, and after that at the usual pace. No answer leads back here.
    if (!connection.get().phoneOffline) ask(mine);
  };

  let wasOffline = connection.get().phoneOffline;
  connection.subscribe(() => {
    const { phoneOffline } = connection.get();
    if (phoneOffline === wasOffline) return;
    wasOffline = phoneOffline;
    if (!visit) return;
    if (phoneOffline) void open(visit);
    else if (visit.household === undefined || connection.get().copy === "shown") ask(visit);
  });
  session.subscribe(begin);
  begin();

  return {
    forget() {
      end();
      return inOrder(() => vault.delete());
    },
    async leaving() {
      const mine = visit;
      if (mine && timers.save) await save(mine);
    },
    askAgain() {
      if (visit && (visit.household === undefined || connection.get().copy === "shown")) ask(visit);
    },
    crashed() {
      const mine = visit;
      if (!mine || connection.get().copy !== "shown") return;
      mine.distrusted = true;
      mine.copy = null;
      const filled = [...mine.filled.values()];
      mine.filled.clear();
      connection.setCopy("none");
      // back to the start: what is still on screen asks the server, and says so when it cannot be reached
      for (const queryKey of filled)
        void client.resetQueries({ queryKey, exact: true }).catch(() => undefined);
      void inOrder(() => vault.delete()).catch(() => undefined);
    },
  };
}
