import type { CellarItem } from "@cellr/domain";
import { fetchPages } from "../api/cellar";
import { ApiError, type ApiClient } from "../api/client";
import { marksOf, NO_BOTTLES, type SavedList, type SavedWine } from "./copy-format";
import type { Busy } from "./busy";
import { bytesOf, isWhole, oldestOf, type Kept, type Shelf } from "./pages";

/**
 * FILLS THE SAVED COPY WITH THE PAGES OF EVERY WINE (docs/mobile/SAVED-CELLAR.md), so that each bottle opens without
 * internet, also one whose page was never opened. Quietly, and never in the way:
 *
 * 1. NEED FIRST: a wine that is not there, then one that changed (its price too) or is half there, then the ones fetched longest ago.
 * 2. ONE QUESTION AT A TIME, for many wines at once (`GET /cellar/pages`), with a pause after each. The answer is
 *    stored pages: nothing here can start an AI call.
 * 3. ONLY WHILE the app is in front, the server has said who this is, and nobody waits for anything: no request of a
 *    screen is under way, no label is being scanned (busy.ts, which says when that is over). One that is on its way when
 *    the person asks something gets `GIVE_WAY_MS` more and is then stopped. Except the pictures that are on the phone:
 *    putting those back needs no internet and waits for nothing but the app being in front (`putBack`).
 * 4. LESS ON MOBILE DATA: what is new, changed or about to be thrown away, and no new pictures. Everything else on Wi-Fi.
 * 5. IT STEPS BACK when the server is busy, cannot be reached or is slow (`BACK_OFF_MS`, or as long as the server
 *    says, which joining Wi-Fi does not shorten), and stops for this start of the app when the server does
 *    not know the question (an older one).
 * 6. IT ENDS AT ONCE with the session, with another household, and when the app leaves the screen. What still comes
 *    in then is not kept (saved-copy.ts, rule 5).
 *
 * At rest it does nothing: no timer runs when there is nothing to fetch. saved-copy.ts wakes it when something changed.
 */

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** How many wines in one question. */
export const WINES_AT_ONCE = { wifi: 50, mobile: 20 };
/** From how old a page is fetched again: well before it goes (`COPY_PAGE_UNCONFIRMED_MS`, seven days). */
export const RENEW_AFTER_MS = { wifi: 4 * DAY_MS, mobile: 6 * DAY_MS };
/** Between two questions, and after the person was doing something. */
export const PAUSE_MS = 1_500;
export const GIVE_WAY_MS = 1_000;
const LOOK_EVERY_MS = 250;
/** After the first, the second and every later failure in a row. */
export const BACK_OFF_MS = [MINUTE_MS, 5 * MINUTE_MS, 30 * MINUTE_MS];
/** An answer that took longer is a weak signal: then a minute's rest. */
export const SLOW_MS = 8_000;
/** The same wine is not asked for again within this time, unless it changed since: no answer can make a loop. */
export const NOT_AGAIN_MS = 60 * MINUTE_MS;
/** A page is about this large while there is none to measure. */
const PAGE_BYTES = 5_000;

/**
 * Pictures of the wines, on Wi-Fi only, after the pages (device/label-pictures.ts): first the small label pictures, then
 * the bottle pictures of the shared library, until both together take this much. A label is fetched above it too.
 */
export const PICTURES_MAX_BYTES = 60 * 1024 * 1024;
/** iOS's picture cache drops one a week after it was put there: then it is put there again, from the phone itself. */
export const PICTURE_RENEW_MS = 4 * DAY_MS;
export const PICTURE_PAUSE_MS = 150;
/**
 * So many are put there again in one go: someone who opens the app now and then loses none to iOS in between. Fewer
 * while a request or a scan is under way, which can be for as long as there is no internet.
 */
export const RENEW_AT_ONCE = 20;
export const RENEW_NEXT_TO = 4;
/** After this much that is new, whether the picture cache is still within its bound (device/image-cache.ts). */
const ROOM_CHECK_BYTES = 10 * 1024 * 1024;
/** What a picture that a screen fetched counts for: it does not say how large it is. */
export const SEEN_BYTES = 1024 * 1024;

/**
 * A label photo of the household (its small one), or the finished bottle picture CELLR's shared library has of the wine.
 * A bottle picture that is only the household's own is never one: the server asks for that not to be stored.
 */
export interface PictureRef {
  kind: "label" | "bottle";
  id: string;
}

export interface LabelPictures {
  /** The one on this phone, or null. */
  find(picture: PictureRef): Promise<{ bytes: number; at: number } | null>;
  /** Fetches it to a file of its own; nothing is in the picture cache yet. */
  download(picture: PictureRef, signal: AbortSignal): Promise<void>;
  /** Puts what was downloaded in the picture cache, and says how large it is. */
  store(picture: PictureRef): Promise<number>;
  /** Puts the one that is there in again, so that it counts as new. */
  renew(picture: PictureRef): Promise<void>;
  /**
   * Brings the picture cache back within its bound: first goes what is not in `keep`, the oldest first, then the bottle
   * pictures of `keep`, the last ones first. Never a label picture of `keep`: small, and the person's own.
   */
  makeRoom(keep: readonly PictureRef[]): Promise<void>;
}

const nameOf = ({ kind, id }: PictureRef) => `${kind}:${id}`;
/** The pictures of a list, each once: every label first, they are small. */
const picturesOf = (items: readonly CellarItem[]): PictureRef[] => {
  const labels = items.flatMap(({ image }) =>
    image ? [{ kind: "label" as const, id: image.id }] : [],
  );
  const bottles = items.flatMap(({ art }) =>
    art?.shared === true ? [{ kind: "bottle" as const, id: art.id }] : [],
  );
  return [...new Map([...labels, ...bottles].map((one) => [nameOf(one), one])).values()];
};

/** What the copy on this phone holds, of one session in one household: also without internet. */
export interface HeldCopy {
  /** Another one with another session. */
  visit: object;
  householdId: string;
  list: SavedList;
}

/** What is there and what is known, for as long as the server can be asked. */
export interface FillView extends HeldCopy {
  shelf: Shelf;
  /** By wine: a page from before this moment is not kept. */
  notBefore: ReadonlyMap<string, number>;
  /** By wine: a profile and value from before this moment may be shown, and is fetched again soon. */
  due: ReadonlyMap<string, number>;
  /** How many bytes there still is room for. */
  room: number;
}

const marks = new WeakMap<object, ReadonlyMap<string, string>>();
/** Whether the places, fetched later, know other bottles of this wine than its page does. */
function otherBottles({ list }: Pick<FillView, "list">, id: string, kept: Kept): boolean {
  const { at, data } = list.racks;
  if (at <= kept.page) return false;
  let of = marks.get(data);
  if (!of) marks.set(data, (of = marksOf(data)));
  return (of.get(id) ?? NO_BOTTLES) !== kept.bottles;
}

/** Whether the whole page of this wine can be shown without internet. */
export const isThere = (view: Pick<FillView, "list" | "shelf">, id: string): boolean => {
  const kept = view.shelf.wines.get(id);
  return kept !== undefined && isWhole(kept) && !otherBottles(view, id, kept);
};

/** What to ask for, the most needed first; `full`: there are wines that do not fit any more. */
export function choose(
  view: FillView,
  { wifi, now, asked }: { wifi: boolean; now: number; asked: ReadonlyMap<string, number> },
): { ids: string[]; full: boolean } {
  const { list, shelf, notBefore, due, room } = view;
  const never: string[] = [];
  const changed: string[] = [];
  const old: { id: string; at: number }[] = [];
  const renewAfter = wifi ? RENEW_AFTER_MS.wifi : RENEW_AFTER_MS.mobile;
  for (const { vintageId: id } of list.cellar.data.items) {
    const kept = shelf.wines.get(id);
    const there = kept !== undefined && isThere(view, id);
    const last = asked.get(id);
    const priced = due.get(id) ?? 0;
    const news = Math.max(notBefore.get(id) ?? 0, priced, kept && !there ? list.racks.at : 0);
    if (last !== undefined && now - last < NOT_AGAIN_MS && news <= last) continue;
    if (!kept) never.push(id);
    else if (!there || kept.insight < priced) changed.push(id);
    else if (now - oldestOf(kept) > renewAfter) old.push({ id, at: oldestOf(kept) });
  }
  const { size } = shelf.wines;
  const fit = Math.max(0, Math.floor(room / (size > 0 ? bytesOf(shelf) / size : PAGE_BYTES)));
  old.sort((a, b) => a.at - b.at);
  return {
    ids: [...never.slice(0, fit), ...changed, ...old.map(({ id }) => id)],
    full: never.length > fit,
  };
}

export interface Filler {
  /** Something changed that may give it work: a copy was saved, the connection came back. */
  wake(): void;
  /** Stops what is under way. `forget`: with what it remembers of this session. */
  stop(options?: { forget?: boolean }): void;
  /** Whether the app is in front. */
  setActive(active: boolean): void;
  /** Wi-Fi came: what failed on mobile data is tried again now, unless the server said to wait. */
  onWifi(): void;
  /** A screen fetched a picture, which is in the picture cache now. */
  pictureCame(): void;
  /** Whether more pages are to come; `full`: not all of them fit. */
  progress(view: FillView): { filling: boolean; full: boolean };
}

export function createFiller(deps: {
  api: ApiClient;
  now: () => number;
  wifi: () => boolean;
  /** The person waits for something, or is busy with the camera. */
  busy: Busy;
  /** Null: nobody signed in, not confirmed by the server, or a copy on screen. */
  view: () => FillView | null;
  /** The copy itself, also while it is on screen without internet. Null: none, or another household's. */
  held: () => HeldCopy | null;
  /** Keeps the answered pages, fetched at `at`; what is `missing` goes. */
  keep: (view: FillView, wines: SavedWine[], missing: string[], at: number) => Promise<void>;
  /** It will not go on in this start of the app. */
  stopped: () => void;
  pictures?: LabelPictures | undefined;
  /** Does this in the one queue of the copy, and only while that session lasts (saved-copy.ts, rule 5). */
  write: <T>(view: HeldCopy, work: () => Promise<T>) => Promise<T | null>;
}): Filler {
  const {
    api,
    now,
    wifi,
    busy,
    view: viewNow,
    held: heldNow,
    keep,
    stopped,
    pictures,
    write,
  } = deps;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: AbortController | null = null;
  let active = true;
  let failures = 0;
  let restUntil = 0;
  /** Until when the server said to wait (`Retry-After`): that is about this person, not about the connection. */
  let toldUntil = 0;
  /** There is work, and it waits until the person is done. */
  let held = false;
  /** The server does not know the question. */
  let unknown = false;
  let visit: object | null = null;
  /** By wine: when it was last asked for. */
  const asked = new Map<string, number>();
  /**
   * By picture (`nameOf`): whether it is on the phone, how large, and when to look again: when it is due to be put back,
   * and at the latest after a day, since the app can stay in memory for weeks. `refused`: it could not be had now.
   */
  const looked = new Map<
    string,
    { there: boolean; bytes: number; again: number; refused?: boolean }
  >();
  /** How much came in the picture cache since its size was looked at; at a start and after a while away: who knows. */
  let unchecked = Infinity;

  const forget = () => {
    asked.clear();
    looked.clear();
    unchecked = Infinity;
    failures = 0;
    restUntil = 0;
    held = false;
    visit = null;
  };
  const plan = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void step();
    }, ms);
  };
  const failed = (error: unknown) => {
    const wait = BACK_OFF_MS[Math.min(failures, BACK_OFF_MS.length - 1)]!;
    const told = error instanceof ApiError ? (error.retryAfterSeconds ?? 0) * 1000 : 0;
    failures += 1;
    restUntil = now() + wait;
    toldUntil = Math.max(toldUntil, now() + told);
  };

  /** Runs `work` until it is done, is stopped, or the person has waited `GIVE_WAY_MS` next to it. */
  const giveWay = async (work: (signal: AbortSignal) => Promise<void>) => {
    const control = new AbortController();
    running = control;
    let since: number | null = null;
    const look = setInterval(() => {
      since = busy.now() ? (since ?? now()) : null;
      if (since !== null && now() - since >= GIVE_WAY_MS) control.abort();
    }, LOOK_EVERY_MS);
    try {
      await work(control.signal);
    } catch (error) {
      if (!control.signal.aborted) failed(error);
    } finally {
      clearInterval(look);
      if (running === control) running = null;
    }
  };

  const pages = (view: FillView, ids: string[]) =>
    giveWay(async (signal) => {
      const at = now();
      const answer = await fetchPages(api, ids, view.householdId, signal).catch((error) => {
        if (error instanceof ApiError && error.code === "NOT_FOUND") {
          unknown = true;
          stopped();
        }
        throw error;
      });
      if (signal.aborted) return;
      // An older server does not say whose pages these are, and will not in this start of the app.
      if (!answer.householdId) {
        unknown = true;
        return stopped();
      }
      // Another household became active after the server had checked which one was asked for.
      if (answer.householdId !== view.householdId) throw new Error("another household's pages");
      const slow = now() - at > SLOW_MS;
      const later = new Set(answer.more);
      for (const id of ids) if (!later.has(id)) asked.set(id, at);
      // what was kept of it goes as of `at + 1` (saved-copy.ts): that is no reason to ask again
      for (const id of answer.missing) asked.set(id, at + 1);
      await keep(
        view,
        answer.items.map(({ page, insight, extras }) => ({
          page: { at, data: page },
          insight: { at, data: insight },
          extras: { at, data: extras },
        })),
        answer.missing,
        at,
      );
      const kept = viewNow()?.shelf.wines;
      // the phone's disk said no: that is no reason to ask for all the others now
      if (answer.items.length > 0 && !answer.items.some(({ page }) => kept?.has(page.vintageId)))
        throw new Error("nothing was kept");
      failures = 0;
      if (slow) restUntil = now() + MINUTE_MS;
    });

  /** The pictures to look at now: never looked at, or not since they were due. */
  const picturesDue = ({ list }: HeldCopy): PictureRef[] =>
    pictures
      ? picturesOf(list.cellar.data.items).filter(
          (one) => (looked.get(nameOf(one))?.again ?? 0) <= now(),
        )
      : [];
  /**
   * What to fetch, once all were looked at, on Wi-Fi: every label, and bottle pictures only while all together do not
   * take as much as they may. Labels are small, and what a wine without a bottle picture shows without internet.
   */
  const picturesMissing = ({ list }: HeldCopy): PictureRef[] => {
    if (!pictures || !wifi()) return [];
    const all = picturesOf(list.cellar.data.items);
    const bytes = all.reduce((sum, one) => sum + (looked.get(nameOf(one))?.bytes ?? 0), 0);
    const full = bytes >= PICTURES_MAX_BYTES;
    return all.filter((one) => {
      if (full && one.kind === "bottle") return false;
      const known = looked.get(nameOf(one));
      return known !== undefined && !known.there && !known.refused;
    });
  };
  /**
   * Puts the pictures that are on the phone in the cache again before iOS drops them, from the phone itself: a picture's
   * id never gets another content, so what is there never has to be asked for again. It waits for no page, no rest after
   * a failure and no answer: without internet there would be no end to that.
   */
  const putBack = async (copy: HeldCopy, due: PictureRef[], of: LabelPictures) => {
    const control = new AbortController();
    running = control;
    const most = busy.now() ? RENEW_NEXT_TO : RENEW_AT_ONCE;
    let renewed = 0;
    for (const one of due) {
      if (control.signal.aborted || renewed >= most) break;
      const name = nameOf(one);
      const next = now() + DAY_MS;
      try {
        const there = await of.find(one);
        if (control.signal.aborted) break;
        const dueAt = there ? there.at + PICTURE_RENEW_MS : next;
        if (there && dueAt <= now()) {
          renewed += 1;
          await write(copy, () => of.renew(one));
          if (control.signal.aborted) break;
        }
        const again = dueAt > now() ? Math.min(dueAt, next) : next;
        looked.set(name, { there: there !== null, bytes: there?.bytes ?? 0, again });
      } catch {
        // the phone's disk said no: this one later, the others now
        const { there = true, bytes = 0 } = looked.get(name) ?? {};
        looked.set(name, { there, bytes, again: now() + NOT_AGAIN_MS });
      }
    }
    if (running === control) running = null;
  };
  const fetchPicture = (view: FillView, picture: PictureRef, of: LabelPictures) =>
    giveWay(async (signal) => {
      const is = (there: boolean, bytes: number) =>
        looked.set(nameOf(picture), { there, bytes, again: now() + DAY_MS, refused: !there });
      // a screen can have fetched it since it was looked at
      const seen = await of.find(picture);
      if (signal.aborted) return;
      if (seen) return void is(true, seen.bytes);
      await of.download(picture, signal).catch((error: unknown) => {
        // this one cannot be had now: it is asked for again in a day, and the others are not kept waiting for it
        is(false, 0);
        throw error;
      });
      if (signal.aborted) return;
      const bytes = (await write(view, () => of.store(picture))) ?? 0;
      is(true, bytes);
      unchecked += bytes;
      failures = 0;
    });
  const makeRoom = (view: FillView, of: LabelPictures) =>
    giveWay(async () => {
      unchecked = 0;
      await write(view, () => of.makeRoom(picturesOf(view.list.cellar.data.items)));
    });

  const step = async (): Promise<void> => {
    if (running || !active) return;
    const copy = heldNow();
    if (!copy) return;
    if (visit !== copy.visit) {
      forget();
      visit = copy.visit;
    }
    const due = picturesDue(copy);
    if (due.length > 0 && pictures) {
      await putBack(copy, due, pictures);
      if (!timer) plan(busy.now() ? PAUSE_MS : PICTURE_PAUSE_MS);
      return;
    }
    const view = viewNow();
    if (!view) return;
    const { ids } = unknown ? { ids: [] } : choose(view, { wifi: wifi(), now: now(), asked });
    const [missing] = ids.length > 0 ? [] : picturesMissing(view);
    const full =
      pictures !== undefined && ids.length === 0 && unchecked > (missing ? ROOM_CHECK_BYTES : 0);
    if (ids.length === 0 && !missing && !full) return;
    const rest = Math.max(restUntil, toldUntil) - now();
    if (rest > 0) return plan(rest);
    // no timer: a batch of labels can stay open for an hour
    held = busy.now();
    if (held) return;
    if (full && pictures) await makeRoom(view, pictures);
    else if (missing && pictures) await fetchPicture(view, missing, pictures);
    else await pages(view, ids.slice(0, wifi() ? WINES_AT_ONCE.wifi : WINES_AT_ONCE.mobile));
    if (!timer) plan(missing ? PICTURE_PAUSE_MS : PAUSE_MS);
  };

  busy.subscribe(() => {
    if (!held || busy.now()) return;
    held = false;
    filler.wake();
  });

  const filler: Filler = {
    wake() {
      if (!timer && !running && active) plan(PAUSE_MS);
    },
    stop(options) {
      clearTimeout(timer);
      timer = undefined;
      running?.abort();
      running = null;
      if (options?.forget) forget();
    },
    setActive(next) {
      active = next;
      unchecked = Infinity;
      if (next) this.wake();
      else this.stop();
    },
    onWifi() {
      failures = 0;
      restUntil = 0;
      this.stop();
      this.wake();
    },
    pictureCame() {
      const before = unchecked;
      unchecked += SEEN_BYTES;
      if (before <= ROOM_CHECK_BYTES && unchecked > ROOM_CHECK_BYTES) this.wake();
    },
    progress(view) {
      const { ids, full } = choose(view, { wifi: wifi(), now: now(), asked });
      const missing = ids.some((id) => !isThere(view, id));
      return { filling: missing && !unknown, full };
    },
  };
  return filler;
}
