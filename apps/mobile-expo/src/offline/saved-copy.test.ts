import type { CellarPages, Me } from "@cellr/domain";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient } from "../api/client";
import { cellarKey, meKey, racksKey, wineKey } from "../api/keys";
import { fetchCellar, fetchMe, fetchVintage } from "../api/cellar";
import { fetchRacks } from "../api/bottles";
import type { SessionSnapshot } from "../auth/session";
import {
  cellarOf,
  fakeCopyFiles,
  fullPage,
  meOf,
  nodeCipher,
  pageOf,
  placed,
  racksOf,
} from "../test/fake-copy";
import { fakeStorage } from "../test/fakes";
import { createBusy, type Busy } from "./busy";
import { createConnection, lateOf } from "./connection";
import {
  CATCH_UP_MS,
  COPY_MAX_AGE_MS,
  COPY_PAGE_UNCONFIRMED_MS,
  parseList,
  type SavedWine,
} from "./copy-format";
import {
  BACK_OFF_MS,
  GIVE_WAY_MS,
  NOT_AGAIN_MS,
  PAUSE_MS,
  PICTURE_RENEW_MS,
  RENEW_AT_ONCE,
  RENEW_NEXT_TO,
  RENEW_AFTER_MS,
  WINES_AT_ONCE,
  type LabelPictures,
  type PictureRef,
} from "./filler";
import { INDEX, parseShelf, readWine } from "./pages";
import { createProgress } from "./progress";
import {
  AHEAD_AFTER_MS,
  AHEAD_SAID_MS,
  ASK_AGAIN_MS,
  ASK_FIRST_MS,
  FIRST_SAVE_AFTER_MS,
  createSavedCopies,
  SAME_FOR_MS,
  SAVE_AFTER_MS,
  SETTLE_MS,
  TOP_UP_AFTER_MS,
} from "./saved-copy";
import { createCopyVault, savedCopyKey } from "./vault";

/** What happens between two lists having been compared and the save going on: a real phone pauses there. */
const during = vi.hoisted(() => ({
  compare: undefined as (() => Promise<void>) | undefined,
  /** While a save goes on, after the lists were compared. */
  serialize: undefined as (() => Promise<void>) | undefined,
  serialized: 0,
}));
vi.mock("./copy-format", async (original) => {
  const real = await original<typeof import("./copy-format")>();
  return {
    ...real,
    changedWines: async (...of: Parameters<typeof real.changedWines>) => {
      const changed = await real.changedWines(...of);
      await during.compare?.();
      return changed;
    },
    serializeList: async (...of: Parameters<typeof real.serializeList>) => {
      during.serialized += 1;
      await during.serialize?.();
      return tooLarge.now ? null : real.serializeList(...of);
    },
  };
});
const tooLarge = vi.hoisted(() => ({ now: false }));

const A = "user-a";
const H = "house-a";
const KEY = savedCopyKey("staging");
const DAY = 86_400_000;

type Answers = Record<string, unknown>;

/** The phone: its file and Keychain outlive a launch. */
function phone() {
  const storage = fakeStorage();
  const { disk, files } = fakeCopyFiles();
  const cleared = { pictures: 0 };
  const server: {
    answers: Answers;
    asked: string[];
    /** The questions of the filler, and what answers them: by default a server that does not know them. */
    pages: string[];
    answerPages: (ids: string[]) => CellarPages | Promise<CellarPages>;
  } = {
    answers: {
      "/me": meOf(A, H),
      "/cellar": cellarOf("v1", "v2"),
      "/racks": racksOf([placed("v1", "v1-1", 1, 1), placed("v2", "v2-1", 1, 2)]),
      "/cellar/v1": pageOf("v1"),
    },
    asked: [],
    pages: [],
    answerPages: async () => {
      throw new ApiError("NOT_FOUND", "", false);
    },
  };
  const vault = () => createCopyVault({ storage, key: KEY, files, cipher: nodeCipher });
  const saved = async (userId = A) => {
    const found = await vault().read(userId);
    const list = found && parseList(found.text, userId, Date.now());
    if (!list) return null;
    const owner = { userId, householdId: list.householdId };
    const read = (name: string) => vault().readPart(owner, name);
    const shelf = parseShelf(await read(INDEX));
    const wines: SavedWine[] = [];
    for (const id of shelf.wines.keys()) wines.push((await readWine(shelf, id, read))!);
    wines.sort((a, b) => b.page.at - a.page.at);
    return { ...list, wines };
  };
  return { storage, disk, files, cleared, server, vault, saved };
}
type Phone = ReturnType<typeof phone>;

const NOT_REACHED = new ApiError("NETWORK", "", true);

/** One launch of the app on that phone: a new process, so nothing of the last one's memory. */
function launch(
  on: Phone,
  options: {
    offline?: boolean;
    wifi?: boolean;
    busy?: Busy;
    pictures?: LabelPictures;
    dropPress?: () => void;
  } = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  });
  const connection = createConnection();
  if (options.offline) connection.setPhoneOffline(true);
  connection.setWifi(options.wifi ?? false);
  let snapshot: SessionSnapshot = { status: "restoring", userId: null };
  let epoch = 0;
  const listeners = new Set<() => void>();
  const session = {
    getSnapshot: () => snapshot,
    epoch: () => epoch,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
  const become = (next: SessionSnapshot, started = true) => {
    if (started) epoch += 1;
    snapshot = next;
    for (const l of listeners) l();
  };
  const api = {
    generation: () => epoch,
    get: async (path: string, { signal }: { signal?: AbortSignal } = {}) => {
      if (path.startsWith("/cellar/pages")) {
        on.server.pages.push(path);
        const stopped = new Promise<never>((_, reject) =>
          signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        );
        const answer = Promise.resolve(on.server.answerPages(path.split("=")[1]!.split(",")));
        return structuredClone(await Promise.race([answer, stopped]));
      }
      on.server.asked.push(path);
      const answer = on.server.answers[path];
      const value = answer instanceof Promise ? await answer : answer;
      if (value === undefined) throw NOT_REACHED;
      if (value instanceof Error) throw value;
      return structuredClone(value);
    },
  } as unknown as ApiClient;
  const progress = createProgress();
  let came = () => undefined as void;
  const copies = createSavedCopies({
    client,
    session,
    api,
    vault: on.vault(),
    connection,
    clearPictures: async () => void (on.cleared.pictures += 1),
    progress,
    ...(options.busy && { busy: options.busy }),
    ...(options.dropPress && { dropPress: options.dropPress }),
    ...(options.pictures && { labelPictures: options.pictures }),
    onPicture: (listener) => (came = listener),
  });
  const watch = (queryKey: readonly unknown[], queryFn: () => Promise<unknown>) => {
    const observer = new QueryObserver(client, { queryKey, queryFn });
    return observer.subscribe(() => undefined);
  };
  const app = {
    client,
    connection,
    copies,
    progress,
    /** A screen fetched a picture. */
    pictureCame: () => came(),
    /** The root layout and the cellar's screens. */
    signIn(userId = A) {
      become({ status: "signedIn", userId });
      return watch(meKey(userId), () => fetchMe(api));
    },
    /** The first half of a sign-out: the session is over, the wipe has still to come. */
    sessionEnds: () => become({ status: "signedOut", userId: null }),
    signOut: async () => {
      become({ status: "signedOut", userId: null });
      await copies.forget();
    },
    openCellar: (household = H) => watch(cellarKey(A, household), () => fetchCellar(api)),
    openPlaces: (household = H) => watch(racksKey(A, household), () => fetchRacks(api)),
    openWine: (id: string) => watch(wineKey(A, H, id), () => fetchVintage(api, id)),
    me: () => client.getQueryData<Me>(meKey(A)),
  };
  return app;
}

const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
/** Until an answer that ends the copy counts. */
const settled = () => pass(SETTLE_MS + 1);
const noServer = (on: Phone) => (on.server.answers = {});

/** A day at home: signed in, looked around, and the copy is written. */
async function visited(on: Phone) {
  const app = launch(on);
  app.signIn();
  await pass();
  app.openCellar();
  app.openPlaces();
  app.openWine("v1");
  await pass(SAVE_AFTER_MS + 10);
  expect((await on.saved())?.wines).toHaveLength(1);
  return app;
}

beforeEach(() => void vi.useFakeTimers({ now: 1_800_000_000_000 }));
afterEach(() => {
  vi.useRealTimers();
  during.compare = undefined;
  during.serialize = undefined;
  tooLarge.now = false;
});

describe("a cold start without internet", () => {
  it("shows the list, the places and the wines opened, as of when they were fetched, and nothing may change", async () => {
    const on = phone();
    await visited(on);
    const then = Date.now();
    noServer(on);
    await pass(3 * DAY);
    const app = launch(on, { offline: true });
    app.signIn();
    expect(app.connection.get().copy).toBe("looking"); // the launch scene waits, no error is shown first
    await pass();
    expect(app.connection.get().copy).toBe("shown");
    expect(app.connection.readOnly()).toBe(true);
    expect(app.me()?.activeHouseholdId).toBe(H);
    expect(app.client.getQueryData(cellarKey(A, H))).toEqual(cellarOf("v1", "v2"));
    expect(app.client.getQueryData(racksKey(A, H))).toBeDefined();
    app.openWine("v1"); // read from the phone when it is opened
    await pass();
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toEqual(pageOf("v1"));
    const at = app.client.getQueryState(cellarKey(A, H))!.dataUpdatedAt;
    expect(at).toBeLessThanOrEqual(then);
    expect(then - at).toBeLessThan(60_000);
  });

  it("does so when the sign-in token cannot be renewed: that is not reached either (api/client.ts)", async () => {
    const on = phone();
    await visited(on);
    on.server.answers["/me"] = NOT_REACHED;
    const app = launch(on); // the phone does not know it is offline
    app.signIn();
    await pass();
    expect(app.connection.get().copy).toBe("shown");
  });

  it("waits four seconds for a server that does not answer, and takes its answer when it comes after all", async () => {
    const on = phone();
    await visited(on);
    let answer!: (me: Me) => void;
    on.server.answers["/me"] = new Promise<Me>((resolve) => (answer = resolve));
    const app = launch(on);
    app.signIn();
    await pass(ASK_FIRST_MS - 100);
    expect(app.connection.get().copy).toBe("none");
    await pass(200);
    expect(app.connection.get().copy).toBe("shown");
    answer(meOf(A, H, { displayName: "Ann again" }));
    await settled();
    expect(app.connection.get().copy).toBe("none");
    expect(app.connection.readOnly()).toBe(false);
    expect(app.me()?.displayName).toBe("Ann again");
  });

  it("keeps what is on the copy for as long as it is shown, also what no page has open", async () => {
    const on = phone();
    await visited(on);
    noServer(on);
    const app = launch(on, { offline: true });
    app.signIn();
    await pass();
    app.openWine("v1")();
    await pass(60 * 60_000);
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toBeDefined();
  });

  it("without a copy there is nothing to wait for, and it is not read only by itself", async () => {
    const on = phone();
    noServer(on);
    const app = launch(on);
    app.signIn();
    await pass();
    expect(app.connection.get().copy).toBe("none");
    expect(app.connection.readOnly()).toBe(false);
  });

  it("does not wait for a Keychain that does not answer", async () => {
    const on = phone();
    await visited(on);
    noServer(on);
    on.storage.failing.get = true;
    const app = launch(on, { offline: true });
    app.signIn();
    await pass();
    expect(app.connection.get().copy).toBe("none");
    on.storage.failing.get = false;
    expect(await on.saved()).not.toBeNull(); // and the copy is still there for the next time
  });
});

describe("whose it is", () => {
  it("is never shown while nobody is signed in: the phone's PIN and code are behind the server", async () => {
    const on = phone();
    await visited(on);
    noServer(on);
    const app = launch(on, { offline: true });
    await pass(10 * ASK_FIRST_MS);
    expect(app.connection.get().copy).toBe("none");
    expect(app.client.getQueryCache().getAll()).toEqual([]);
  });

  it("goes when the person signs out, also while it is being written", async () => {
    const on = phone();
    const app = await visited(on);
    await app.signOut();
    expect([on.disk.bytes, on.storage.items.size]).toEqual([null, 0]);

    const again = launch(on);
    again.signIn();
    await pass();
    again.openCellar();
    again.openPlaces();
    await pass(SAVE_AFTER_MS - 1);
    const writing = pass(5);
    await again.signOut();
    await writing;
    await pass(SAVE_AFTER_MS);
    expect([on.disk.bytes, on.storage.items.size]).toEqual([null, 0]);
  });

  it("is not another person's: B gets nothing of it, and it is deleted", async () => {
    const on = phone();
    await visited(on);
    noServer(on);
    const app = launch(on, { offline: true });
    app.signIn("user-b");
    await pass();
    expect(app.connection.get().copy).toBe("none");
    expect(app.client.getQueryData(cellarKey(A, H))).toBeUndefined();
    expect([on.disk.bytes, on.storage.items.size]).toEqual([null, 0]);
  });

  it.each([
    ["was removed from the household", meOf(A, null)],
    ["has another household active", meOf(A, H, { activeHouseholdId: "house-other" })],
  ])("goes at once, pictures too, when the server says the person %s", async (_, me) => {
    const on = phone();
    await visited(on);
    on.server.answers["/me"] = me;
    const app = launch(on);
    app.signIn();
    await pass();
    expect([on.disk.bytes, on.storage.items.size, on.cleared.pictures]).toEqual([null, 0, 2]);
    expect(app.client.getQueryData(cellarKey(A, H))).toBeUndefined();
  });

  it("goes from the screen as well when it was shown and the server then says so", async () => {
    const on = phone();
    await visited(on);
    const app = launch(on, { offline: true });
    on.server.answers["/me"] = NOT_REACHED;
    app.signIn();
    await pass();
    app.openCellar();
    expect(app.connection.get().copy).toBe("shown");
    on.server.answers["/me"] = meOf(A, null);
    app.connection.setPhoneOffline(false);
    await pass();
    expect(app.connection.get().copy).toBe("none");
    expect(app.client.getQueryData(cellarKey(A, H))).toBeUndefined();
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toBeUndefined();
    expect(on.disk.bytes).toBeNull();
  });

  it("does not touch the pictures or the copy when nothing changed", async () => {
    const on = phone();
    await visited(on);
    const app = launch(on);
    app.signIn();
    await pass(ASK_FIRST_MS * 2);
    expect(on.cleared.pictures).toBe(1); // at the very first sign-in, when nobody knew whose they were
    expect(await on.saved()).not.toBeNull();
  });
});

describe("back online", () => {
  it("asks the server when the connection returns, and fetches again what is on screen", async () => {
    const on = phone();
    await visited(on);
    const answers = on.server.answers;
    noServer(on);
    const app = launch(on, { offline: true });
    app.signIn();
    await pass();
    app.openCellar();
    await pass();
    on.server.answers = { ...answers, "/cellar": cellarOf("v1", "v2", "v3") };
    app.connection.setPhoneOffline(false);
    await settled();
    expect(app.connection.readOnly()).toBe(false);
    expect(app.client.getQueryData(cellarKey(A, H))).toEqual(cellarOf("v1", "v2", "v3"));
    // what no page shows is not kept from the copy: it is fetched when it is opened
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toBeUndefined();
  });

  it("asks again by itself every half minute, and when the app comes to the front", async () => {
    const on = phone();
    await visited(on);
    on.server.answers["/me"] = NOT_REACHED;
    const app = launch(on);
    app.signIn();
    await pass();
    on.server.asked.length = 0;
    await pass(ASK_AGAIN_MS + 10);
    expect(on.server.asked).toEqual(["/me"]);
    app.copies.askAgain();
    await pass();
    expect(on.server.asked).toEqual(["/me", "/me"]);
    app.connection.setPhoneOffline(true);
    await pass(10 * ASK_AGAIN_MS);
    expect(on.server.asked).toHaveLength(2); // not while the phone itself says there is no connection
  });
});

describe("the app is open and the connection goes", () => {
  it("fills a page that cannot be loaded from the copy, and is read only until the server answers", async () => {
    const on = phone();
    await visited(on);
    const app = launch(on);
    app.signIn();
    await pass();
    expect(app.connection.get().copy).toBe("none");
    noServer(on);
    app.openWine("v1");
    await pass();
    expect(app.connection.get().copy).toBe("shown");
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toEqual(pageOf("v1"));
    on.server.answers = { "/me": meOf(A, H), "/cellar/v1": pageOf("v1") };
    await pass(ASK_AGAIN_MS + SETTLE_MS + 10);
    expect(app.connection.get().copy).toBe("none");
  });

  it("with a good connection and one page that fails, asks who this is at once, and once", async () => {
    const on = phone();
    await visited(on);
    const app = launch(on);
    app.signIn();
    await pass();
    on.server.answers["/cellar/v1"] = NOT_REACHED;
    on.server.asked.length = 0;
    const close = app.openWine("v1");
    await settled();
    // the page, then who this is, then the page once more; no loop
    expect(on.server.asked).toEqual(["/cellar/v1", "/me", "/cellar/v1"]);
    expect(app.connection.get()).toMatchObject({ copy: "shown" }); // that page is a copy
    await pass(ASK_AGAIN_MS / 2);
    expect(on.server.asked).toHaveLength(3);
    close();
    await settled();
    expect(app.connection.readOnly()).toBe(false); // the rest of the app does not wait for the half minute
  });

  it("without any answer that asks once more, not over and over", async () => {
    const on = phone();
    await visited(on);
    const app = launch(on);
    app.signIn();
    await pass();
    noServer(on);
    on.server.asked.length = 0;
    app.openWine("v1");
    await pass(ASK_AGAIN_MS / 2);
    expect(on.server.asked).toEqual(["/cellar/v1", "/me"]);
  });

  it("asks who this is as soon as another page answers again: pulling the cellar down ends reading only", async () => {
    const on = phone();
    await visited(on);
    const { answers } = on.server;
    noServer(on);
    const app = launch(on);
    app.signIn();
    await pass();
    app.openCellar();
    await pass();
    expect(app.connection.get()).toMatchObject({ copy: "shown", from: expect.any(Number) });
    on.server.answers = answers;
    on.server.asked.length = 0;
    await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    await settled();
    expect(on.server.asked.slice(0, 2)).toEqual(["/cellar", "/me"]);
    expect(app.connection.get()).toMatchObject({ copy: "none", from: null });
  });

  it("and the iPhone says so: a wine opened then comes from the copy at once, while its request hangs", async () => {
    const on = phone();
    await visited(on);
    const app = launch(on);
    app.signIn();
    app.openCellar();
    await pass(SAVE_AFTER_MS);
    expect(app.connection.get().copy).toBe("none"); // the server has said who this is
    // aeroplane mode: the request neither fails nor is answered for a while (a dead connection, a token to renew)
    const hangs = new Promise(() => undefined);
    on.server.answers = { "/me": hangs, "/cellar": hangs, "/racks": hangs, "/cellar/v1": hangs };
    app.connection.setPhoneOffline(true);
    await pass();
    app.openWine("v1");
    app.openPlaces();
    await pass();
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toEqual(pageOf("v1"));
    expect(app.client.getQueryData(racksKey(A, H))).toBeDefined();
    expect(app.connection.get().copy).toBe("shown");
    // and back: what is on screen is fetched again
    on.server.answers = {
      ...{ "/me": meOf(A, H), "/cellar": cellarOf("v1", "v2"), "/cellar/v1": pageOf("v1") },
      "/racks": racksOf([placed("v1", "v1-1", 1, 1), placed("v2", "v2-1", 1, 2)]),
    };
  });

  it("a page that was already waiting when the iPhone lost its connection gets it at once too", async () => {
    const on = phone();
    await visited(on);
    const app = launch(on);
    app.signIn();
    await pass();
    on.server.answers["/cellar/v1"] = new Promise(() => undefined);
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS - 50);
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toBeUndefined();
    app.connection.setPhoneOffline(true);
    await pass();
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toEqual(pageOf("v1"));
  });

  it("does not for a wine the copy does not have, nor for a refusal", async () => {
    const on = phone();
    await visited(on);
    const app = launch(on);
    app.signIn();
    await pass();
    app.openWine("v2"); // never opened, so not in the copy
    await pass();
    expect(app.connection.get().copy).toBe("none");
    on.server.answers["/cellar/v1"] = new ApiError("NOT_FOUND", "", false);
    app.openWine("v1");
    await pass();
    expect(app.connection.get().copy).toBe("none");
  });
});

describe("the seconds before the iPhone says that the connection went", () => {
  const hangs = () => new Promise(() => undefined);
  const page = (app: ReturnType<typeof launch>, id = "v1") =>
    app.client.getQueryData(wineKey(A, H, id));
  /** The app is open, the server has said who this is, and v1's page is in the copy. */
  async function open(on = phone()) {
    await visited(on);
    const app = launch(on);
    app.signIn();
    app.openCellar();
    await pass(FIRST_SAVE_AFTER_MS + 10);
    expect(app.connection.get()).toMatchObject({ copy: "none", phoneOffline: false });
    return { on, app };
  }

  /** The pages of all these wines, as long as real ones, are fetched and saved. */
  async function filled(on: Phone, ids: string[]) {
    const at = Date.now();
    on.server.answers = {
      "/me": meOf(A, H),
      "/cellar": cellarOf(...ids),
      "/racks": racksOf(ids.map((id, i) => placed(id, `${id}-1`, 1, i + 1))),
    };
    on.server.answerPages = async (asked) => ({
      householdId: H,
      items: asked.map((id) => {
        const { page: own, insight, extras } = fullPage(id, at);
        return { page: own.data, insight: insight.data, extras: extras.data };
      }) as CellarPages["items"],
      missing: [],
      more: [],
    });
    const app = launch(on, { wifi: true });
    app.signIn();
    app.openCellar();
    app.openPlaces();
    await pass(20_000);
    expect((await on.saved())?.wines).toHaveLength(ids.length);
    return app;
  }

  it("a wine is shown as it was saved after a moment, marked, and the rest of the app goes on", async () => {
    const { on, app } = await open();
    on.server.answers["/cellar/v1"] = hangs();
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS - 1);
    expect(page(app)).toBeUndefined();
    // marked before it is there: never on screen as if the server had said it
    const marked: boolean[] = [];
    app.client.getQueryCache().subscribe(() => {
      if (page(app)) marked.push(app.connection.get().ahead.includes("v1"));
    });
    await pass(1);
    expect(page(app)).toEqual(pageOf("v1"));
    expect(marked.length).toBeGreaterThan(0);
    expect(marked).not.toContain(false);
    const state = app.client.getQueryState(wineKey(A, H, "v1"))!;
    expect(state.fetchStatus).toBe("fetching"); // its request goes on
    expect(Date.now() - state.dataUpdatedAt).toBeGreaterThan(FIRST_SAVE_AFTER_MS); // as of when it was fetched
    expect(app.connection.readOnly()).toBe(false);
  });

  it("names the bottles' details as saved ones until they were fetched again themselves", async () => {
    for (const how of ["answered", "failed", "refused", "closed"]) {
      const on = phone();
      await filled(on, ["v1"]);
      const app = launch(on);
      app.signIn();
      app.openCellar();
      await pass(FIRST_SAVE_AFTER_MS + 10);
      let answer: (value: unknown) => void = () => undefined;
      on.server.answers["/cellar/v1"] = new Promise((resolve) => (answer = resolve));
      app.openWine("v1");
      await pass(AHEAD_AFTER_MS);
      const key = [...wineKey(A, H, "v1"), "extras"];
      const saved = app.client.getQueryData(key);
      expect(saved).toBeDefined();
      let come: (value: unknown) => void = () => undefined;
      let fail: (error: unknown) => void = () => undefined;
      const details = new QueryObserver(app.client, {
        queryKey: key,
        queryFn: () => new Promise((resolve, reject) => ((come = resolve), (fail = reject))),
      });
      const close = details.subscribe(() => undefined);
      // never a moment in which the page is an ordinary one and its saved details are not named
      const wrong: unknown[] = [];
      app.connection.subscribe(() => {
        const { ahead, late } = app.connection.get();
        if (ahead.length === 0 && late.length === 0 && app.client.getQueryData(key) === saved)
          wrong.push(app.connection.get());
      });
      answer(pageOf("v1"));
      await settled();
      const late = [lateOf("v1", "extras")];
      expect(app.connection.get(), how).toMatchObject({ ahead: [], late });
      expect(details.getCurrentResult().isFetching).toBe(true);
      expect(wrong, how).toEqual([]);
      if (how === "answered") come("fetched");
      else if (how === "closed") close();
      else fail(new ApiError(how === "failed" ? "INTERNAL" : "NOT_FOUND", "", true));
      await settled();
      if (how === "failed") {
        // still the saved ones, until they come after all
        expect(app.connection.get().late).toEqual(late);
        void details.refetch();
        await pass();
        expect(app.connection.get().late).toEqual(late);
        come("fetched");
        await settled();
      }
      expect(app.connection.get(), how).toMatchObject({ copy: "none", late: [] });
      expect(app.client.getQueryData(key), how).not.toEqual(saved);
    }
  });

  it("a press that waits is dropped before the page ends for another reason than its answer", async () => {
    for (const how of ["session", "household", "crash"]) {
      const on = phone();
      await visited(on);
      const ahead: number[] = [];
      let dropped: () => void = () => undefined;
      const app = launch(on, { dropPress: () => dropped() });
      dropped = () => void ahead.push(app.connection.get().ahead.length);
      app.signIn();
      app.openCellar();
      await pass(FIRST_SAVE_AFTER_MS + 10);
      on.server.answers["/cellar/v1"] = hangs();
      app.openWine("v1");
      await pass(AHEAD_AFTER_MS);
      ahead.length = 0;
      if (how === "session") app.sessionEnds();
      else if (how === "crash") app.copies.crashed();
      else {
        on.server.answers["/me"] = meOf(A, "house-other");
        await app.client.refetchQueries({ queryKey: meKey(A) });
        await pass();
      }
      expect(ahead[0], how).toBe(1); // the page was still ahead
      expect(app.connection.get().ahead, how).toEqual([]);
    }
  });

  it("says nothing of it for two seconds, and then that it is a saved one", async () => {
    const { on, app } = await open();
    on.server.answers["/cellar/v1"] = hangs();
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS);
    expect(app.connection.get()).toMatchObject({ ahead: ["v1"], said: [] });
    await pass(AHEAD_SAID_MS - 1);
    expect(app.connection.get().said).toEqual([]);
    await pass(1);
    expect(app.connection.get()).toMatchObject({ ahead: ["v1"], said: ["v1"], copy: "none" });
    expect(app.connection.readOnly()).toBe(false);
  });

  it("an answer within that time is never announced, and a page opened again starts anew", async () => {
    const { on, app } = await open();
    const said: string[] = [];
    app.connection.subscribe(() => said.push(...app.connection.get().said));
    on.server.answers["/cellar/v1"] = hangs();
    const close = app.openWine("v1");
    await pass(AHEAD_AFTER_MS + AHEAD_SAID_MS - 100);
    close();
    await settled();
    let answer: (value: unknown) => void = () => undefined;
    on.server.answers["/cellar/v1"] = new Promise((resolve) => (answer = resolve));
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS + AHEAD_SAID_MS - 100); // the first one's time is over by now
    expect(app.connection.get().ahead).toEqual(["v1"]);
    answer(pageOf("v1"));
    await pass(AHEAD_SAID_MS * 2);
    expect(app.connection.get().ahead).toEqual([]);
    expect(said).toEqual([]);
  });

  it("the page's own answer ends it at once; its profile is asked for again and does not hold it up", async () => {
    const on = phone();
    await filled(on, ["v1"]);
    const app = launch(on);
    app.signIn();
    app.openCellar();
    await pass(FIRST_SAVE_AFTER_MS + 10);
    let answer: (value: unknown) => void = () => undefined;
    on.server.answers["/cellar/v1"] = new Promise((resolve) => (answer = resolve));
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS);
    const profile = [...wineKey(A, H, "v1"), "insight"];
    const saved = app.client.getQueryData(profile);
    expect(saved).toBeDefined(); // from the copy as well
    let profiled: (value: unknown) => void = () => undefined;
    let asked = 0;
    new QueryObserver(app.client, {
      queryKey: profile,
      queryFn: () => {
        asked += 1;
        return new Promise((resolve) => (profiled = resolve));
      },
      staleTime: Infinity, // as when it was saved a moment ago
    }).subscribe(() => undefined);
    const fresh = pageOf("v1", ["v1-1", "v1-2"]);
    // a press that waited goes on when it ends: by then the page says what the server said (ui/held-press.ts)
    const ended: unknown[] = [];
    app.connection.subscribe(() => {
      if (app.connection.get().ahead.length === 0) ended.push(page(app));
    });
    answer(fresh);
    await pass();
    expect(app.connection.get()).toMatchObject({ ahead: [], copy: "none" });
    expect(ended[0]).toEqual(fresh);
    expect(asked).toBe(1);
    expect(app.client.getQueryData(profile)).toEqual(saved); // an older answer, as any refresh leaves it
    await settled();
    // the part no page shows is not left behind as if it was fetched
    expect(app.client.getQueryData([...wineKey(A, H, "v1"), "extras"])).toBeUndefined();
    profiled("fetched");
    await settled();
    expect(app.client.getQueryData(profile)).toBe("fetched");
    expect(app.connection.get()).toMatchObject({ ahead: [], copy: "none" });
  });

  it("nothing of it is seen when the server answers in time", async () => {
    const { app } = await open();
    const seen: unknown[] = [];
    app.connection.subscribe(() => seen.push(app.connection.get().ahead));
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS * 3);
    expect(page(app)).toEqual(pageOf("v1"));
    expect(seen).toEqual([]);
  });

  it("becomes the saved copy when the iPhone says so after all, or the server is not reached", async () => {
    for (const how of ["iphone", "request"]) {
      const { on, app } = await open();
      let fail: (error: unknown) => void = () => undefined;
      on.server.answers["/cellar/v1"] = new Promise((_, reject) => (fail = reject));
      app.openWine("v1");
      await pass(AHEAD_AFTER_MS);
      expect(app.connection.get().ahead, how).toEqual(["v1"]);
      noServer(on);
      if (how === "iphone") app.connection.setPhoneOffline(true);
      else fail(NOT_REACHED);
      await pass();
      expect(app.connection.get(), how).toMatchObject({ copy: "shown", ahead: [], said: [] });
      expect(page(app), how).toEqual(pageOf("v1"));
      expect(app.connection.readOnly()).toBe(true);
    }
  });

  it("a page the server refuses for now says so alone, and is asked for again; the app is not read only", async () => {
    const { on, app } = await open();
    let fail: (error: unknown) => void = () => undefined;
    on.server.answers["/cellar/v1"] = new Promise((_, reject) => (fail = reject));
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS);
    // the server is there, and answers everything else
    fail(new ApiError("RATE_LIMITED", "", true, 45));
    await pass();
    const alone = { copy: "none", ahead: ["v1"], said: ["v1"] };
    expect(app.connection.get()).toMatchObject(alone);
    expect(app.connection.readOnly()).toBe(false);
    expect(page(app)).toEqual(pageOf("v1"));
    const asked = () => on.server.asked.filter((path) => path === "/cellar/v1").length;
    const before = asked();
    on.server.answers["/cellar/v1"] = new ApiError("RATE_LIMITED", "", true);
    await pass(44_000);
    expect(asked()).toBe(before); // not sooner than the server said
    await pass(1_100);
    expect(asked()).toBe(before + 1);
    expect(app.connection.get()).toMatchObject(alone);
    on.server.answers["/cellar/v1"] = pageOf("v1", ["v1-1", "v1-2"]);
    await pass(ASK_AGAIN_MS + 10);
    expect(page(app)).toEqual(pageOf("v1", ["v1-1", "v1-2"]));
    expect(app.connection.get()).toMatchObject({ copy: "none", ahead: [], said: [] });
  });

  it.each(["RATE_LIMITED", "INTERNAL", "NETWORK"] as const)(
    "a profile alone that fails with %s changes nothing for the page or the app",
    async (code) => {
      const on = phone();
      await filled(on, ["v1"]);
      const app = launch(on);
      app.signIn();
      app.openCellar();
      await pass(FIRST_SAVE_AFTER_MS + 10);
      const profile = [...wineKey(A, H, "v1"), "insight"];
      const failing = () =>
        new QueryObserver(app.client, {
          queryKey: profile,
          queryFn: () => Promise.reject(new ApiError(code, "", true)),
        }).subscribe(() => undefined);
      let answer: (value: unknown) => void = () => undefined;
      on.server.answers["/cellar/v1"] = new Promise((resolve) => (answer = resolve));
      const close = app.openWine("v1");
      await pass(AHEAD_AFTER_MS);
      const closeProfile = failing();
      await pass(10);
      expect(app.connection.get()).toMatchObject({ copy: "none", ahead: ["v1"], said: [] });
      answer(pageOf("v1"));
      await settled();
      expect(app.connection.get()).toMatchObject({ copy: "none", ahead: [] });
      // nor for a page that came from the server at once
      close();
      closeProfile();
      app.client.removeQueries({ queryKey: wineKey(A, H, "v1") });
      on.server.answers["/cellar/v1"] = pageOf("v1");
      app.openWine("v1");
      await pass();
      failing();
      await settled();
      expect(app.connection.get()).toMatchObject({ copy: "none", ahead: [] });
      // until the iPhone says that there is no connection: then the saved profile is there
      expect(app.client.getQueryData(profile)).toBeUndefined();
      noServer(on);
      app.connection.setPhoneOffline(true);
      await pass();
      expect(app.connection.get().copy).toBe("shown");
      expect(app.client.getQueryData(profile)).toBeDefined();
    },
  );

  it("goes with the page: one that is closed leaves nothing that looks fetched", async () => {
    const { on, app } = await open();
    on.server.answers["/cellar/v1"] = hangs();
    const close = app.openWine("v1");
    await pass(AHEAD_AFTER_MS);
    expect(page(app)).toBeDefined();
    close();
    await settled();
    expect(app.connection.get().ahead).toEqual([]);
    expect(page(app)).toBeUndefined();
  });

  it("shows nothing the server refuses, nor what a newer list took back", async () => {
    const { on, app } = await open();
    let fail: (error: unknown) => void = () => undefined;
    on.server.answers["/cellar/v1"] = new Promise((_, reject) => (fail = reject));
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS);
    const gone = new ApiError("NOT_FOUND", "", false);
    on.server.answers["/cellar/v1"] = gone;
    fail(gone);
    await settled();
    expect(page(app)).toBeUndefined();
    expect(app.connection.get().ahead).toEqual([]);

    const other = await open();
    const list = cellarOf("v1", "v2");
    list.items[0]!.notes = ["taken back"];
    other.on.server.answers["/cellar"] = list;
    await other.app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    await pass(10);
    other.on.server.answers["/cellar/v1"] = hangs();
    other.app.openWine("v1");
    await pass(AHEAD_AFTER_MS + 10);
    expect(page(other.app)).toBeUndefined();
  });

  it("goes when another household becomes active, and when the session ends", async () => {
    for (const how of ["household", "session"]) {
      const { on, app } = await open();
      on.server.answers["/cellar/v1"] = hangs();
      app.openWine("v1");
      await pass(AHEAD_AFTER_MS);
      expect(app.connection.get().ahead).toEqual(["v1"]);
      if (how === "household") {
        on.server.answers["/me"] = meOf(A, "house-other");
        await app.client.refetchQueries({ queryKey: meKey(A) });
        await pass();
        expect(page(app)).toBeUndefined();
      } else app.sessionEnds();
      expect(app.connection.get().ahead, how).toEqual([]);
    }
  });

  it("a page that is in the copy does not wait for a save that is going on", async () => {
    const { on, app } = await open();
    const list = cellarOf("v1", "v2");
    list.items[1]!.count = 4;
    let go: () => void = () => undefined;
    during.serialize = () => new Promise((resolve) => (go = resolve));
    on.server.answers["/cellar"] = list;
    await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    const before = during.serialized;
    await pass(SAVE_AFTER_MS + 10); // the queue is busy now, and stays so
    expect(during.serialized).toBe(before + 1);
    on.server.answers = { "/cellar/v1": hangs(), "/me": hangs() };
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS);
    expect(page(app)).toEqual(pageOf("v1"));
    app.connection.setPhoneOffline(true);
    await pass();
    expect(app.connection.get().copy).toBe("shown");
    go();
  });

  /** A newer list came in, and is being held against the one before until `go`. */
  async function comparing(change: (list: ReturnType<typeof cellarOf>) => void) {
    const { on, app } = await open();
    const list = cellarOf("v1", "v2");
    change(list);
    let go: () => void = () => undefined;
    during.compare = () => new Promise((resolve) => (go = resolve));
    on.server.answers["/cellar"] = list;
    await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    await pass(10);
    during.compare = undefined;
    on.server.answers["/cellar/v1"] = hangs();
    return { on, app, go: () => go() };
  }

  it("shows nothing while a newer list waits to be compared: words may have been taken back", async () => {
    const { app, go } = await comparing((list) => (list.items[0]!.notes = ["taken back"]));
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS + AHEAD_SAID_MS);
    expect(page(app)).toBeUndefined();
    expect(app.connection.get().ahead).toEqual([]);
    go();
    await pass(10);
    expect(page(app)).toBeUndefined(); // they were
  });

  it("nor when the iPhone says in that time that there is no connection", async () => {
    const { app, go } = await comparing((list) => (list.items[0]!.notes = ["taken back"]));
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS);
    app.connection.setPhoneOffline(true);
    await pass(10);
    expect(page(app)).toBeUndefined();
    go();
    await pass(10);
    expect(page(app)).toBeUndefined();
  });

  it("shows a page the newer list says nothing new about as soon as that is known", async () => {
    const { app, go } = await comparing((list) => (list.items[1]!.count = 4));
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS + 200);
    expect(page(app)).toBeUndefined();
    go();
    await pass();
    expect(page(app)).toEqual(pageOf("v1"));
    expect(app.connection.get()).toMatchObject({ ahead: ["v1"], said: [] });
  });

  it("a list that comes in while the page is read from the phone counts too", async () => {
    const { on, app } = await open();
    const list = cellarOf("v1", "v2");
    list.items[0]!.notes = ["taken back"];
    on.server.answers["/cellar"] = list;
    on.server.answers["/cellar/v1"] = hangs();
    const read = on.files.read;
    let go: () => void = () => undefined;
    on.files.read = async (name) => {
      await new Promise<void>((resolve) => (go = resolve));
      return read(name);
    };
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS + 10); // the file is being read
    await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    on.files.read = read;
    go();
    await pass(10);
    expect(page(app)).toBeUndefined();
  });

  it("does not go ahead after a change made on this phone, until a newer list was compared", async () => {
    const { on, app } = await open();
    let listed: (value: unknown) => void = () => undefined;
    on.server.answers["/cellar"] = new Promise((resolve) => (listed = resolve));
    on.server.answers["/cellar/v1"] = hangs();
    await pass(10);
    // a bottle was opened: what was fetched is out of date (api/keys.ts)
    void app.client.invalidateQueries({ queryKey: cellarKey(A, H) });
    app.openWine("v1");
    await pass(AHEAD_AFTER_MS + AHEAD_SAID_MS);
    expect(page(app)).toBeUndefined();
    const list = cellarOf("v1", "v2");
    list.items[1]!.count = 4; // it was the other wine
    listed(list);
    await pass(10);
    expect(page(app)).toEqual(pageOf("v1"));
    expect(app.connection.get().ahead).toEqual(["v1"]);
  });

  it("150 wines with full pages: one file is read, on screen after 0.3 seconds, and at once when offline", async () => {
    const on = phone();
    const ids = Array.from({ length: 150 }, (_, i) => `w${i}`);
    const app = await filled(on, ids);
    on.server.answers = Object.fromEntries(ids.map((id) => [`/cellar/${id}`, hangs()]));
    const read = vi.spyOn(on.files, "read");
    app.openWine("w77"); // the iPhone has not noticed yet
    await pass(AHEAD_AFTER_MS);
    expect(page(app, "w77")).toBeDefined();
    expect(read).toHaveBeenCalledTimes(1);
    expect(app.connection.get()).toMatchObject({ ahead: ["w77"], phoneOffline: false });
    app.connection.setPhoneOffline(true);
    app.openWine("w149");
    await pass();
    expect(page(app, "w149")).toBeDefined();
    expect(app.connection.get().copy).toBe("shown");
  });
});

describe("a weak signal: the small answer comes through, the large one does not", () => {
  /** The copy of three weeks ago on screen: the list, and a wine's page. */
  async function weak() {
    const on = phone();
    await visited(on);
    await pass(21 * DAY);
    const { answers } = on.server;
    noServer(on);
    const app = launch(on);
    app.signIn();
    await pass();
    app.openCellar();
    const closeWine = app.openWine("v1");
    await pass();
    expect(app.connection.readOnly()).toBe(true);
    return { on, app, answers, closeWine, from: app.connection.get().from };
  }
  const shown = { copy: "shown", phoneOffline: false };

  it("stays a copy, and read only, while what is on screen is on its way", async () => {
    const { on, app, answers, from } = await weak();
    let page!: (value: unknown) => void;
    on.server.answers = { ...answers, "/cellar/v1": new Promise((resolve) => (page = resolve)) };
    await pass(ASK_AGAIN_MS + 10);
    await pass(60_000);
    // `GET /me` and the list came, the wine's page has not
    expect(app.client.getQueryState(cellarKey(A, H))!.dataUpdatedAt).toBeGreaterThan(from!);
    expect(app.connection.get()).toMatchObject({ ...shown, from });
    expect(app.connection.readOnly()).toBe(true);
    page(pageOf("v1", ["v1-1"], [2500]));
    await settled();
    expect(app.connection.readOnly()).toBe(false);
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toEqual(pageOf("v1", ["v1-1"], [2500]));
  });

  it("stays a copy when that fails, and asks for only that again every half minute", async () => {
    const { on, app, answers, from } = await weak();
    on.server.answers = { ...answers, "/cellar/v1": NOT_REACHED };
    await pass(ASK_AGAIN_MS + 10);
    await settled();
    expect(app.connection.get()).toMatchObject({ ...shown, from });
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toBeDefined();
    on.server.asked.length = 0;
    await pass(ASK_AGAIN_MS);
    expect(on.server.asked).toEqual(["/me", "/cellar/v1"]);
    expect(app.connection.readOnly()).toBe(true);
    on.server.answers = answers;
    await pass(ASK_AGAIN_MS + SETTLE_MS + 10);
    expect(app.connection.readOnly()).toBe(false);
  });

  it("counts a page opened from the copy meanwhile, and no more the one that was closed", async () => {
    const { on, app, answers, closeWine } = await weak();
    on.server.answers = { ...answers, "/cellar/v1": NOT_REACHED };
    await pass(ASK_AGAIN_MS + 10);
    expect(app.connection.readOnly()).toBe(true);
    app.openPlaces();
    closeWine();
    on.server.answers["/racks"] = NOT_REACHED;
    await settled();
    // the places came before they were made to fail; the page that could not be fetched is gone from the screen
    expect(app.connection.readOnly()).toBe(false);
    // and it is not kept as if it were an answer of the server's
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toBeUndefined();
  });

  it.each(["NOT_FOUND", "FORBIDDEN"] as const)(
    "does not show a page from the copy again after %s, also when the next answer fails, and forgets it",
    async (code) => {
      const { on, app, answers, closeWine } = await weak();
      on.server.answers = { ...answers, "/cellar/v1": new ApiError(code, "", false) };
      await pass(ASK_AGAIN_MS + 10);
      await settled();
      const page = () => app.client.getQueryData(wineKey(A, H, "v1"));
      expect(page()).toBeUndefined();
      on.server.answers["/cellar/v1"] = new ApiError("INTERNAL", "", true);
      await app.client.refetchQueries({ queryKey: wineKey(A, H, "v1") });
      await pass();
      expect(page()).toBeUndefined();
      expect(app.connection.get().copy).toBe("none");
      // opened again: the same
      closeWine();
      app.openWine("v1");
      await pass();
      expect(page()).toBeUndefined();
      // nor when the whole copy is shown again for another page
      on.server.answers["/racks"] = NOT_REACHED;
      app.openPlaces();
      await pass();
      expect(app.connection.get().copy).toBe("shown");
      expect(page()).toBeUndefined();
      // and it is not there for the next start either
      on.server.answers["/racks"] = answers["/racks"];
      await pass(ASK_AGAIN_MS + SAVE_AFTER_MS + SETTLE_MS + 10);
      expect((await on.saved())?.wines).toEqual([]);
      // given again by the server, it is a page like any other
      on.server.answers["/cellar/v1"] = pageOf("v1");
      await app.client.refetchQueries({ queryKey: wineKey(A, H, "v1") });
      await pass(SAVE_AFTER_MS + 10);
      expect((await on.saved())?.wines).toHaveLength(1);
    },
  );

  it("a page the app had from the server and that is then refused does not come from the copy either", async () => {
    const on = phone();
    const app = await visited(on);
    on.server.answers["/cellar/v1"] = new ApiError("NOT_FOUND", "", false);
    await app.client.refetchQueries({ queryKey: wineKey(A, H, "v1") });
    on.server.answers["/cellar/v1"] = NOT_REACHED;
    await app.client.resetQueries({ queryKey: wineKey(A, H, "v1") });
    await pass();
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toBeUndefined();
    await pass(SAVE_AFTER_MS + 10);
    expect((await on.saved())?.wines).toEqual([]);
  });

  it("does not wait for ever for what the server says is gone", async () => {
    const { on, app, answers } = await weak();
    on.server.answers = { ...answers, "/cellar/v1": new ApiError("NOT_FOUND", "", false) };
    await pass(ASK_AGAIN_MS + 10);
    await settled();
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toBeUndefined();
    expect(app.connection.readOnly()).toBe(false);
  });
});

describe("words that were taken back", () => {
  const listed = (...notes: string[]) => {
    const view = cellarOf("v1", "v2");
    view.items[0]!.notes = notes;
    return view;
  };

  it("go with the wine's page as soon as a newer list shows that the wine changed", async () => {
    const on = phone();
    on.server.answers["/cellar"] = listed("Ben: plums");
    await visited(on);
    on.server.answers["/cellar"] = listed();
    await pass(DAY);
    const app = launch(on);
    app.signIn();
    await pass();
    app.openCellar();
    await pass(SAVE_AFTER_MS + 10);
    expect((await on.saved())?.wines).toEqual([]);
    // read again it is kept again, though the list of before is still known
    app.openWine("v1");
    await pass(SAVE_AFTER_MS + 10);
    expect((await on.saved())?.wines).toHaveLength(1);
  });

  it("go too when another change hides it from the list that is saved", async () => {
    const on = phone();
    on.server.answers["/cellar"] = listed("one");
    const app = await visited(on);
    for (const note of ["two", "one"]) {
      await pass(100);
      on.server.answers["/cellar"] = listed(note);
      await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    }
    await pass(SAME_FOR_MS);
    await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    await pass(SAVE_AFTER_MS + 10);
    expect((await on.saved())?.wines).toEqual([]);
  });

  it("go also when the list without them comes in while the copy is being saved", async () => {
    const on = phone();
    on.server.answers["/cellar"] = listed("Ben: plums");
    const app = await visited(on);
    const fetched = async (...notes: string[]) => {
      await pass(10);
      const list = listed(...notes);
      list.items[1]!.notes = [String(Date.now())]; // the other wine changes every time
      on.server.answers["/cellar"] = list;
      await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    };
    /** Every comparison waits here, so that the next list comes in during it. */
    const held: (() => void)[] = [];
    during.compare = () => new Promise((resolve) => void held.push(resolve));
    const goOn = async () => {
      expect(held).toHaveLength(1);
      held.shift()!();
      await pass();
    };
    await fetched("Ben: plums");
    await pass(SAVE_AFTER_MS); // the save waits for the comparison of that list, and then for that of the next
    await fetched("Ben: plums");
    await goOn();
    await fetched("Ben: plums");
    await goOn();
    const written = on.disk.writes;
    await fetched(); // the save itself is comparing the last list now, and here the note is gone
    during.compare = undefined;
    await goOn();
    expect(on.disk.writes).toBe(written + 1);
    // the app is closed here: nothing is saved after this
    const saved = await on.saved();
    expect(saved?.cellar.data.items[0]!.notes).toEqual([]);
    expect(saved?.wines).toEqual([]);
  });

  it("a new month keeps every page", async () => {
    const on = phone();
    const app = await visited(on);
    const january = cellarOf("v1", "v2");
    for (const item of january.items) item.drink = { ...item.drink, position: 0.3, yearsLeft: 4 };
    on.server.answers["/cellar"] = january;
    await pass(SAME_FOR_MS);
    await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    await pass(SAVE_AFTER_MS + 10);
    const saved = await on.saved();
    expect(saved?.cellar.data.items[0]!.drink.position).toBe(0.3);
    expect(saved?.wines).toHaveLength(1);
  });

  it("a change made on this phone keeps the page that was read after it", async () => {
    const on = phone();
    const app = await visited(on);
    await pass(100);
    on.server.answers["/cellar"] = listed("mine");
    await app.client.invalidateQueries({ queryKey: ["cellar", A], refetchType: "none" });
    await app.client.refetchQueries({ queryKey: wineKey(A, H, "v1") });
    await pass(100); // the list comes a little later than the page
    await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    await pass(SAVE_AFTER_MS + 10);
    const saved = await on.saved();
    expect(saved?.cellar.data.items[0]!.notes).toEqual(["mine"]);
    expect(saved?.wines).toHaveLength(1);
  });
});

describe("a cellar too large for a copy", () => {
  it("is said when it cannot be reached, instead of nothing", async () => {
    const on = phone();
    await visited(on);
    await on.vault().write({ userId: A, householdId: H }, null, () => true);
    noServer(on);
    const app = launch(on, { offline: true });
    app.signIn();
    await pass();
    expect(app.connection.get()).toMatchObject({ copy: "none", tooLarge: true });
    // its pictures are known to be this household's
    on.server.answers = { "/me": meOf(A, H) };
    app.connection.answered();
    await pass();
    expect(app.connection.get()).toMatchObject({ tooLarge: false, phoneOffline: false });
    expect(on.cleared.pictures).toBe(1); // only at the very first sign-in
  });

  it("is said too when the connection goes while the app is open, and no longer once it is back", async () => {
    const on = phone();
    tooLarge.now = true;
    const app = launch(on);
    app.signIn();
    app.openCellar();
    app.openPlaces();
    await pass(SAVE_AFTER_MS + 10);
    expect(app.connection.get()).toMatchObject({ copy: "none", tooLarge: false });
    app.connection.setPhoneOffline(true);
    await pass();
    expect(app.connection.get()).toMatchObject({ copy: "none", tooLarge: true });
    app.connection.setPhoneOffline(false);
    await pass();
    expect(app.connection.get()).toMatchObject({ copy: "none", tooLarge: false });
    // one that does fit is never called too large
    tooLarge.now = false;
    const other = await visited(phone());
    other.connection.setPhoneOffline(true);
    await pass();
    expect(other.connection.get().tooLarge).toBe(false);
  });
});

describe("a cellar that is too large", () => {
  it("is not written out again at every answer, only when it holds more or less, or after a restart", async () => {
    const on = phone();
    tooLarge.now = true;
    const start = (app: ReturnType<typeof launch>) => {
      app.signIn();
      app.openCellar();
      app.openPlaces();
      return pass(SAVE_AFTER_MS + 10);
    };
    const app = launch(on);
    during.serialized = 0;
    await start(app);
    expect(during.serialized).toBe(1);
    const again = async (list: unknown) => {
      on.server.answers["/cellar"] = list;
      await pass(SAME_FOR_MS);
      await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
      await pass(SAVE_AFTER_MS + 10);
    };
    await again(cellarOf("v1", "v2"));
    const moved = cellarOf("v1", "v2");
    moved.items[0]!.places = ["Fridge"];
    await again(moved);
    expect(during.serialized).toBe(1);
    expect(await on.vault().owner()).toMatchObject({ tooLarge: true });
    // still too large with a wine more, and it fits with one less
    await again(cellarOf("v1", "v2", "v3"));
    expect(during.serialized).toBe(2);
    tooLarge.now = false;
    await again(cellarOf("v1"));
    expect(during.serialized).toBe(3);
    expect((await on.saved())?.cellar.data.items).toHaveLength(1);
    tooLarge.now = true;
    await start(launch(on));
    expect(during.serialized).toBe(4);
  });
});

describe("whose pictures the phone has", () => {
  it("nobody knows: they go when the server says which household is active, and whenever that changes", async () => {
    const on = phone();
    const app = launch(on);
    app.signIn();
    await pass();
    expect(on.cleared.pictures).toBe(1);
    // before anything was saved
    app.client.setQueryData(meKey(A), meOf(A, H, { activeHouseholdId: "house-other" }));
    await pass();
    expect(on.cleared.pictures).toBe(2);
  });

  it("the server saying there is no household is an answer: no copy is looked for after it", async () => {
    const on = phone();
    await visited(on);
    on.server.answers["/me"] = meOf(A, null);
    const app = launch(on);
    app.signIn();
    await pass();
    on.server.answers["/me"] = NOT_REACHED;
    await app.client.refetchQueries({ queryKey: meKey(A) });
    app.connection.setPhoneOffline(true);
    await pass(ASK_FIRST_MS * 2);
    expect(app.connection.get().copy).toBe("none");
  });
});

describe("a copy that may not be used", () => {
  it.each([
    ["older than thirty days", async () => pass(31 * DAY)],
    ["damaged", async (on: Phone) => void (on.disk.bytes![30]! ^= 1)],
    [
      "of an older format",
      async (on: Phone) =>
        on
          .vault()
          .write(
            { userId: A, householdId: H },
            new TextEncoder().encode('{"format":0,"userId":"user-a"}'),
            () => true,
          ),
    ],
  ])("is thrown away without a word when it is %s", async (_, spoil) => {
    const on = phone();
    await visited(on);
    noServer(on);
    await spoil(on);
    const app = launch(on, { offline: true });
    app.signIn();
    await pass();
    expect(app.connection.get().copy).toBe("none");
    expect([on.disk.bytes, on.storage.items.size]).toEqual([null, 0]);
  });

  it("goes when a screen crashes while it is shown, and is not shown again", async () => {
    const on = phone();
    await visited(on);
    noServer(on);
    const app = launch(on, { offline: true });
    app.signIn();
    await pass();
    app.copies.crashed();
    await pass(ASK_AGAIN_MS * 3);
    expect(app.connection.get().copy).toBe("none");
    expect(app.client.getQueryData(cellarKey(A, H))).toBeUndefined();
    expect([on.disk.bytes, on.storage.items.size]).toEqual([null, 0]);
  });

  it("a crash with the server's own answers on screen leaves it alone", async () => {
    const on = phone();
    const app = await visited(on);
    app.copies.crashed();
    await pass();
    expect(await on.saved()).not.toBeNull();
  });
});

describe("keeping it fresh costs next to nothing", () => {
  it("asks the list and the places once when there is no copy yet, and then not again for a day", async () => {
    const on = phone();
    const first = launch(on);
    first.signIn();
    await pass(SAVE_AFTER_MS + 10);
    expect(on.server.asked).toEqual(["/me", "/cellar", "/racks"]);
    await pass(SAVE_AFTER_MS + 10);
    expect(await on.saved()).not.toBeNull();
    on.server.asked.length = 0;
    for (let i = 0; i < 5; i += 1) {
      const app = launch(on);
      app.signIn();
      await pass(2 * SAVE_AFTER_MS);
    }
    expect(on.server.asked).toEqual(["/me", "/me", "/me", "/me", "/me"]);
    await pass(TOP_UP_AFTER_MS);
    on.server.asked.length = 0;
    launch(on).signIn();
    await pass(2 * SAVE_AFTER_MS);
    expect(on.server.asked).toEqual(["/me", "/cellar", "/racks"]);
  });

  it("asks what no page shows once after a change", async () => {
    const on = phone();
    await visited(on);
    const app = launch(on);
    app.signIn();
    await pass();
    app.openCellar();
    await pass(2 * SAVE_AFTER_MS);
    on.server.asked.length = 0;
    await pass(10);
    void app.client.invalidateQueries({ queryKey: ["cellar", A] });
    await pass(3 * SAVE_AFTER_MS);
    expect(on.server.asked).toEqual(["/cellar", "/racks"]);
  });

  it("does not write the same answers again and again", async () => {
    const on = phone();
    const app = await visited(on);
    const writes = on.disk.writes;
    for (let i = 0; i < 3; i += 1) {
      await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
      await pass(SAVE_AFTER_MS + 10);
    }
    expect(on.disk.writes).toBe(writes);
    await pass(SAME_FOR_MS);
    await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    await pass(SAVE_AFTER_MS + 10);
    expect(on.disk.writes).toBe(writes + 1);
  });

  it("writes at once when the app leaves the foreground, and keeps pages of earlier days", async () => {
    const on = phone();
    await visited(on);
    const app = launch(on);
    app.signIn();
    on.server.answers["/cellar/v2"] = pageOf("v2");
    await pass(100);
    app.openWine("v2");
    await pass(100);
    await app.copies.leaving();
    expect((await on.saved())?.wines.map((w) => w.page.data.vintageId)).toEqual(["v2", "v1"]);
  });

  it("never writes what the server has not confirmed", async () => {
    const on = phone();
    await visited(on);
    const writes = on.disk.writes;
    noServer(on);
    const app = launch(on, { offline: true });
    app.signIn();
    await pass(10 * SAVE_AFTER_MS);
    await app.copies.leaving();
    expect(on.disk.writes).toBe(writes);
  });
});

describe("the pages of every wine", () => {
  const ids = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => `w${String(from + i).padStart(4, "0")}`);
  const answerOf = (id: string): CellarPages["items"][number] => ({
    page: pageOf(id),
    insight: { ready: true, insight: null, valuation: null, myValueCents: null } as never,
    extras: { ready: true, items: [] },
  });
  const pagesOf = (of: string[], householdId = H): CellarPages => ({
    ...{ householdId, items: of.map(answerOf) },
    ...{ missing: [], more: [] },
  });
  const racks = (of: string[]) => racksOf(of.map((id, i) => placed(id, `${id}-1`, 1, i + 1)));
  /** A cellar of so many wines, on a server that knows the question. */
  function cellar(count: number) {
    const on = phone();
    const all = ids(0, count);
    on.server.answers = { "/me": meOf(A, H), "/cellar": cellarOf(...all), "/racks": racks(all) };
    on.server.answerPages = async (asked) => ({
      householdId: H,
      items: asked.map(answerOf),
      missing: [],
      more: [],
    });
    return { on, all };
  }
  const askedFor = (on: Phone) => on.server.pages.map((path) => path.split("=")[1]!.split(","));
  /** From the start until the first question may go. */
  const FIRST = FIRST_SAVE_AFTER_MS + PAUSE_MS + 10;

  it("a hundred wines are there well within a minute after the app was opened", async () => {
    const { on } = cellar(100);
    const { answerPages } = on.server;
    on.server.answerPages = async (asked) => {
      await new Promise((resolve) => setTimeout(resolve, 4_000)); // a slow server
      return answerPages(asked);
    };
    const wifi = launch(on, { wifi: true });
    wifi.signIn();
    await pass(17_000);
    expect(wifi.progress.get()).toMatchObject({ saved: 100, filling: false });
    const other = cellar(100).on;
    other.server.answerPages = on.server.answerPages;
    const mobile = launch(other);
    mobile.signIn();
    await pass(35_000);
    expect(mobile.progress.get()).toMatchObject({ saved: 100, filling: false });
  });

  it("come a few at a time, and then every wine opens without internet and the line says so", async () => {
    const { on, all } = cellar(120);
    const app = launch(on, { wifi: true });
    app.signIn();
    await pass(FIRST);
    expect(askedFor(on)).toEqual([all.slice(0, WINES_AT_ONCE.wifi)]);
    expect(app.progress.get()).toEqual({ wines: 120, saved: 50, filling: true, full: false });
    await pass(2 * PAUSE_MS + 20);
    expect(askedFor(on)).toHaveLength(3);
    expect(app.progress.get()).toEqual({ wines: 120, saved: 120, filling: false, full: false });
    await pass(DAY / 2);
    expect(on.server.pages).toHaveLength(3); // nothing more to do, and nothing is asked
    expect(vi.getTimerCount()).toBe(0);
    // none of it went through the cache of the screens
    expect(app.client.getQueryCache().findAll({ queryKey: ["wine"] })).toEqual([]);

    noServer(on);
    const offline = launch(on, { offline: true });
    offline.signIn();
    await pass();
    expect(offline.progress.get()).toMatchObject({ wines: 120, saved: 120, filling: false });
    offline.openWine(all[77]!);
    await pass();
    expect(offline.client.getQueryData(wineKey(A, H, all[77]!))).toEqual(pageOf(all[77]!));
    expect(offline.client.getQueryData([...wineKey(A, H, all[77]!), "extras"])).toBeDefined();
  });

  it("the ones never saved first, then what changed, then the oldest; on mobile data only what must", async () => {
    const { on, all } = cellar(60);
    const app = launch(on, { wifi: true });
    app.signIn();
    await pass(FIRST + PAUSE_MS + 10);
    expect(app.progress.get()?.saved).toBe(60);
    on.server.pages.length = 0;
    await pass(RENEW_AFTER_MS.wifi + 1000);
    // a new wine, and a bottle more of one there was
    const now = [...all, "new"];
    on.server.answers["/cellar"] = cellarOf(...now);
    const places = racks(now);
    places.unplaced = [placed(all[40]!, "another", null)];
    on.server.answers["/racks"] = places;

    const mobile = launch(on);
    mobile.signIn();
    await pass(FIRST);
    expect(askedFor(on)).toEqual([["new", all[40]!]]);
    await pass(DAY / 24);
    expect(on.server.pages).toHaveLength(1);
    on.server.pages.length = 0;
    mobile.connection.setWifi(true);
    await pass(PAUSE_MS + 10);
    expect(askedFor(on)[0]).toEqual(all.filter((id) => id !== all[40]).slice(0, 50));
    await mobile.copies.leaving();
    // about to be thrown away: then on mobile data too
    on.server.pages.length = 0;
    await pass(RENEW_AFTER_MS.mobile - RENEW_AFTER_MS.wifi);
    launch(on).signIn();
    await pass(FIRST);
    // nine, and the one of which the places still know a bottle that its page does not have
    expect(askedFor(on)[0]).toHaveLength(10);
  });

  it("nothing while someone waits for an answer or scans, and a question under way gives way", async () => {
    const { on } = cellar(60);
    const busy = createBusy([]);
    busy.waiting(1);
    const app = launch(on, { wifi: true, busy });
    app.signIn();
    await pass(FIRST + 60_000);
    expect(on.server.pages).toEqual([]);
    const { answerPages } = on.server;
    on.server.answerPages = () => new Promise(() => undefined);
    busy.waiting(0);
    await pass(PAUSE_MS + 10);
    expect(on.server.pages).toHaveLength(1);
    busy.waiting(2);
    await pass(GIVE_WAY_MS + 600);
    on.server.answerPages = answerPages;
    busy.waiting(0);
    await pass(PAUSE_MS + 10);
    expect(app.progress.get()?.saved).toBe(50); // asked again, without a rest first: nothing had failed
  });

  it("no timer runs while a batch of labels is open, and it goes on when that is closed", async () => {
    const { on } = cellar(60);
    let batch: object | null = {};
    const listeners = new Set<() => void>();
    const change = (to: object | null) => {
      batch = to;
      for (const listener of listeners) listener();
    };
    const busy = createBusy([
      { get: () => batch, subscribe: (l) => (listeners.add(l), () => void listeners.delete(l)) },
    ]);
    const app = launch(on, { wifi: true, busy });
    app.signIn();
    await pass(FIRST);
    expect(vi.getTimerCount()).toBe(0);
    change({}); // a photo was added: still open
    await pass(DAY / 24);
    expect([vi.getTimerCount(), on.server.pages.length]).toEqual([0, 0]);
    change(null);
    await pass(PAUSE_MS + 10);
    expect(on.server.pages).toHaveLength(1);
  });

  it("nothing in the background, and at the front again it goes on", async () => {
    const { on } = cellar(120);
    const app = launch(on, { wifi: true });
    app.signIn();
    await pass(FIRST);
    await app.copies.leaving();
    await pass(DAY / 24);
    expect(on.server.pages).toHaveLength(1);
    app.copies.askAgain();
    await pass(PAUSE_MS + 10);
    expect(on.server.pages).toHaveLength(2);
  });

  it("steps back longer and longer when the server is busy or not reached, and starts afresh on Wi-Fi", async () => {
    const { on } = cellar(30);
    const { answerPages } = on.server;
    let error = new ApiError("RATE_LIMITED", "", true, null, 429);
    on.server.answerPages = async () => {
      throw error;
    };
    const app = launch(on); // on mobile data
    app.signIn();
    await pass(FIRST);
    const tries = async (ms: number) => {
      const before = on.server.pages.length;
      await pass(ms);
      return on.server.pages.length - before;
    };
    expect(await tries(BACK_OFF_MS[0]! - 1000)).toBe(0);
    expect(await tries(1010)).toBe(1);
    expect(await tries(BACK_OFF_MS[1]! - 1000)).toBe(0);
    // its own rest ends with Wi-Fi; what the server says does not
    error = new ApiError("RATE_LIMITED", "", true, 7200, 429);
    app.connection.setWifi(true);
    expect(await tries(PAUSE_MS + 10)).toBe(1);
    expect(app.progress.get()).toMatchObject({ saved: 0, filling: true });
    on.server.answerPages = answerPages;
    app.connection.setWifi(false);
    expect(await tries(3600_000)).toBe(0);
    app.connection.setWifi(true);
    expect(await tries(3590_000)).toBe(0);
    expect(await tries(10_010)).toBe(1);
    expect(app.progress.get()?.saved).toBe(30);
  });

  it("stops at an older server that does not know the question, and the pages that are opened are still kept", async () => {
    const { on, all } = cellar(3);
    on.server.answerPages = async () => {
      throw new ApiError("NOT_FOUND", "", false, null, 404);
    };
    on.server.answers[`/cellar/${all[1]}`] = pageOf(all[1]!);
    const app = launch(on, { wifi: true });
    app.signIn();
    app.openWine(all[1]!);
    await pass(DAY / 2);
    expect(on.server.pages).toHaveLength(1);
    expect((await on.saved())?.wines).toHaveLength(1);
    expect(app.progress.get()).toMatchObject({ filling: false });
  });

  it("asks again for what did not fit in the answer, and not for what is gone: its saved page goes", async () => {
    const { on, all } = cellar(4);
    const app = launch(on, { wifi: true });
    app.signIn();
    await pass(FIRST);
    expect((await on.saved())?.wines).toHaveLength(4);
    on.server.pages.length = 0;
    await pass(RENEW_AFTER_MS.wifi);
    on.server.answerPages = async (asked) => ({
      householdId: H,
      items: asked.slice(0, 1).map(answerOf),
      missing: asked.includes(all[1]!) && asked[0] !== all[1] ? [all[1]!] : [],
      more: asked.slice(1).filter((id) => id !== all[1]),
    });
    const again = launch(on, { wifi: true });
    again.signIn();
    await pass(FIRST + 5 * PAUSE_MS);
    expect(askedFor(on)).toEqual([all, [all[2], all[3]], [all[3]]]);
    expect((await on.saved())?.wines.map((w) => w.page.data.vintageId).sort()).toEqual([
      all[0],
      all[2],
      all[3],
    ]);
    expect(again.progress.get()).toMatchObject({ wines: 4, saved: 3, filling: false });
    await pass(NOT_AGAIN_MS / 2);
    expect(on.server.pages).toHaveLength(3);
  });

  it("words taken back while an answer was on its way are not kept with it", async () => {
    const { on, all } = cellar(2);
    const list = (note: string[]) => {
      const view = cellarOf(...all);
      view.items[0]!.notes = note;
      return view;
    };
    on.server.answers["/cellar"] = list(["Ben: plums"]);
    let answer!: (pages: CellarPages) => void;
    const { answerPages } = on.server;
    on.server.answerPages = () => new Promise((resolve) => (answer = resolve));
    const app = launch(on, { wifi: true });
    app.signIn();
    app.openCellar();
    await pass(FIRST);
    expect(on.server.pages).toHaveLength(1);
    on.server.answers["/cellar"] = list([]);
    await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    on.server.answerPages = answerPages;
    answer(pagesOf(all));
    await pass(10);
    expect((await on.saved())?.wines.map((w) => w.page.data.vintageId)).toEqual([all[1]]);
    await pass(PAUSE_MS); // and it is asked for again
    expect(askedFor(on).at(-1)).toEqual([all[0]]);
    expect((await on.saved())?.wines).toHaveLength(2);
  });

  it.each([
    ["sign-out", async (app: ReturnType<typeof launch>) => app.signOut()],
    [
      "another household",
      async (app: ReturnType<typeof launch>) => {
        app.client.setQueryData(meKey(A), meOf(A, H, { activeHouseholdId: "house-other" }));
        await pass();
      },
    ],
  ])("%s stops it at once, and no file is left, whenever it comes", async (_, end) => {
    // while the answer is on its way, and at every moment of the writing
    for (let wait = 0; wait < 12; wait += 1) {
      const { on, all } = cellar(120);
      let answer!: (pages: CellarPages) => void;
      on.server.answerPages = () => new Promise((resolve) => (answer = resolve));
      const app = launch(on, { wifi: true });
      app.signIn();
      await pass(FIRST);
      if (wait > 0) answer(pagesOf(all.slice(0, 50)));
      for (let i = 0; i < wait * 3; i += 1) await Promise.resolve();
      const asked = on.server.pages.length;
      await end(app);
      answer(pagesOf(all.slice(0, 50)));
      await pass(5);
      expect([on.disk.files.size, on.storage.items.size]).toEqual([0, 0]);
      expect(on.server.pages).toHaveLength(asked);
      expect(app.progress.get()).toBeNull();
    }
  });

  const OTHER = "house-other";
  /** The person has another household active now, with one wine, and everything the app holds of it. */
  function moved(on: Phone, app: ReturnType<typeof launch>) {
    const me = meOf(A, H, { activeHouseholdId: OTHER });
    on.server.answers = { "/me": me, "/cellar": cellarOf("theirs"), "/racks": racks(["theirs"]) };
    on.server.answerPages = async (asked) => pagesOf(asked, OTHER);
    app.client.setQueryData(meKey(A), me);
  }

  it("an answer that waits for its turn when the household changes is written for neither, and all of the first goes", async () => {
    const { on, all } = cellar(120);
    let answer!: (pages: CellarPages) => void;
    const app = launch(on, { wifi: true });
    app.signIn();
    app.openCellar();
    await pass(FIRST);
    expect((await on.saved())?.wines).toHaveLength(50);
    on.server.answerPages = () => new Promise((resolve) => (answer = resolve));
    await pass(PAUSE_MS + 10);
    expect(on.server.pages).toHaveLength(2);

    // the queue is held up: a newer list is being compared
    let go!: () => void;
    during.compare = () => new Promise((resolve) => (go = resolve));
    on.server.answers["/cellar"] = { ...cellarOf(...all), items: cellarOf(...all).items.reverse() };
    await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    await pass();
    // the answer comes while this household is still the active one: its pages wait in the queue. Then it changes.
    answer(pagesOf(all.slice(50, 100)));
    await pass();
    const { pictures } = on.cleared;
    moved(on, app);
    during.compare = undefined;
    go();
    await pass();
    expect([on.disk.files.size, on.storage.items.size]).toEqual([0, 0]);
    expect(on.cleared.pictures).toBe(pictures + 1);
    expect(app.progress.get()).toBeNull();

    // and what is saved after it is the other household's, and nothing else
    await pass(FIRST + PAUSE_MS);
    const saved = await on.saved();
    expect(saved?.householdId).toBe(OTHER);
    expect(saved?.cellar.data.items.map((item) => item.vintageId)).toEqual(["theirs"]);
    expect(saved?.wines.map((wine) => wine.page.data.vintageId)).toEqual(["theirs"]);
  });

  it("back in the first household within the hour, its pages are fetched again, and none from before is kept", async () => {
    const { on, all } = cellar(3);
    const { answers, answerPages } = on.server;
    const app = launch(on, { wifi: true });
    on.server.answers[`/cellar/${all[0]}`] = pageOf(all[0]!);
    app.signIn();
    app.openWine(all[0]!); // stays in the memory of the app
    await pass(FIRST + PAUSE_MS);
    expect(app.progress.get()?.saved).toBe(3);
    moved(on, app);
    await pass(FIRST + PAUSE_MS);
    on.server.answers = answers;
    on.server.pages.length = 0;
    on.server.answerPages = answerPages;
    const back = Date.now();
    app.client.setQueryData(meKey(A), meOf(A, H));
    await pass(FIRST + PAUSE_MS);
    expect(askedFor(on)).toEqual([all]);
    const saved = await on.saved();
    expect(saved?.householdId).toBe(H);
    expect(saved?.wines).toHaveLength(3);
    expect(Math.min(...saved!.wines.map((wine) => wine.page.at))).toBeGreaterThan(back);
  });

  it("an answer that names another household than was asked for is not kept, and not asked for again at once", async () => {
    const { on } = cellar(3);
    const { answerPages } = on.server;
    on.server.answerPages = async (asked) => pagesOf(asked, OTHER);
    const app = launch(on, { wifi: true });
    app.signIn();
    await pass(FIRST + BACK_OFF_MS[0]! - 1000);
    expect(on.server.pages).toHaveLength(1);
    expect((await on.saved())?.wines).toEqual([]);
    on.server.answerPages = answerPages;
    await pass(PAUSE_MS + 1000);
    expect(app.progress.get()?.saved).toBe(3);
  });

  it("a page older than thirty days is not shown, also when the list is younger", async () => {
    const { on, all } = cellar(2);
    const first = launch(on, { wifi: true });
    first.signIn();
    await pass(FIRST);
    const fetched = (await on.saved())!.wines[0]!.page.at;
    await first.copies.leaving();
    // twelve days later the list comes through and the pages do not
    await pass(12 * DAY);
    on.server.answerPages = async () => {
      throw NOT_REACHED;
    };
    const later = launch(on);
    later.signIn();
    await pass(FIRST);
    expect((await on.saved())?.cellar.at).toBeGreaterThan(fetched + 12 * DAY);
    await later.copies.leaving();

    noServer(on);
    const open = async () => {
      const app = launch(on, { offline: true });
      app.signIn();
      app.openCellar();
      app.openWine(all[0]!);
      await pass();
      expect(app.client.getQueryData(cellarKey(A, H))).toBeDefined();
      return [app.progress.get()?.saved, app.client.getQueryData(wineKey(A, H, all[0]!))];
    };
    await pass(fetched + COPY_MAX_AGE_MS - Date.now());
    expect(await open()).toEqual([2, pageOf(all[0]!)]);
    await pass(1);
    expect(await open()).toEqual([0, undefined]);
  });

  it("what stays on screen past its thirty days goes from it: a page by itself, and everything with the list", async () => {
    const { on, all } = cellar(2);
    const first = launch(on, { wifi: true });
    first.signIn();
    await pass(FIRST);
    const fetched = (await on.saved())!.wines[0]!.page.at;
    await first.copies.leaving();
    await pass(12 * DAY);
    on.server.answerPages = async () => {
      throw NOT_REACHED;
    };
    const later = launch(on);
    later.signIn();
    await pass(FIRST);
    const listed = (await on.saved())!.cellar.at;
    await later.copies.leaving();
    noServer(on);

    const app = launch(on, { offline: true });
    app.signIn();
    app.openCellar();
    app.openPlaces();
    app.openWine(all[0]!);
    await pass();
    const shown = () => [
      app.connection.get().copy,
      app.client.getQueryData(cellarKey(A, H)) !== undefined,
      app.client.getQueryData(wineKey(A, H, all[0]!)) !== undefined,
    ];
    await pass(fetched + COPY_MAX_AGE_MS - Date.now() - ASK_AGAIN_MS);
    expect(shown()).toEqual(["shown", true, true]);
    await pass(2 * ASK_AGAIN_MS + 10);
    expect(shown()).toEqual(["shown", true, false]);
    await pass(listed + COPY_MAX_AGE_MS - Date.now() + ASK_AGAIN_MS + 10);
    expect(shown()).toEqual(["none", false, false]);
    expect(on.disk.files.size).toBe(0);
    expect(app.progress.get()).toBeNull();
  });

  it("ends as a whole at thirty days, also when who this is was fetched two days before the list", async () => {
    const { on, all } = cellar(2);
    const first = launch(on, { wifi: true });
    first.signIn();
    await pass(FIRST);
    const named = first.client.getQueryState(meKey(A))!.dataUpdatedAt;
    // for two days that one question does not come through, and the others do
    delete on.server.answers["/me"];
    await pass(2 * DAY);
    first.openCellar();
    first.openPlaces();
    await pass(FIRST);
    await first.copies.leaving();
    const saved = (await on.saved())!;
    expect(saved.me.at).toBe(named);
    expect(Math.min(saved.cellar.at, saved.racks.at)).toBeGreaterThanOrEqual(named + 2 * DAY);
    noServer(on);

    const start = async () => {
      const app = launch(on, { offline: true });
      app.signIn();
      app.openCellar();
      app.openPlaces();
      app.openWine(all[0]!);
      await pass();
      return app;
    };
    const shown = (app: ReturnType<typeof launch>) => [
      app.connection.get().copy,
      ...[meKey(A), cellarKey(A, H), racksKey(A, H)].map(
        (key) => app.client.getQueryData(key) !== undefined,
      ),
    ];
    await pass(named + 29 * DAY - Date.now());
    const open = await start();
    for (let day = 29; day <= 33; day += 0.5) {
      await pass(Math.max(0, named + day * DAY - Date.now()));
      await pass(ASK_AGAIN_MS + 10);
      const whole = day < 30 ? ["shown", true, true, true] : ["none", false, false, false];
      expect(shown(open), `left open, day ${day}`).toEqual(whole);
      expect(shown(await start()), `started again, day ${day}`).toEqual(whole);
      expect(on.disk.files.size > 0).toBe(day < 30);
    }
  });

  it("an app that stays open for forty days, with only its tabs looked at, has a copy that can be shown", async () => {
    const { on } = cellar(2);
    const app = launch(on, { wifi: true });
    app.signIn();
    app.openCellar();
    app.openPlaces();
    await pass(FIRST);
    on.server.asked.length = 0;
    for (let day = 0; day < 40; day += 1) {
      await pass(DAY);
      for (const queryKey of [cellarKey(A, H), racksKey(A, H)])
        await app.client.refetchQueries({ queryKey });
      await pass(SAVE_AFTER_MS + PAUSE_MS + 10);
    }
    expect(on.server.asked.filter((path) => path === "/me")).toHaveLength(40);
    noServer(on);
    const offline = launch(on, { offline: true });
    offline.signIn();
    await pass();
    expect(offline.connection.get().copy).toBe("shown");
    expect(offline.me()?.userId).toBe(A);
    expect(offline.progress.get()).toMatchObject({ wines: 2, saved: 2 });
  });

  it("a price that was looked up since: its page stays, and is fetched again soon, once", async () => {
    const { on, all } = cellar(3);
    const list = (cents: number | null) => {
      const view = cellarOf(...all);
      for (const item of view.items)
        item.worth = { cents: 4000, counted: 1, unknown: 0, otherCurrency: 0 };
      view.items[1]!.worth =
        cents === null
          ? { cents: null, counted: 0, unknown: 1, otherCurrency: 0 }
          : { cents, counted: 1, unknown: 0, otherCurrency: 0 };
      return view;
    };
    on.server.answers["/cellar"] = list(null);
    const app = launch(on); // on mobile data
    app.signIn();
    app.openCellar();
    await pass(FIRST);
    expect(app.progress.get()?.saved).toBe(3);
    on.server.pages.length = 0;
    on.server.answers["/cellar"] = list(2500);
    await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
    await pass(10);
    expect(app.progress.get()).toMatchObject({ saved: 3, filling: false });
    await pass(FIRST);
    expect(askedFor(on)).toEqual([[all[1]]]);
    await pass(DAY / 2);
    expect(on.server.pages).toHaveLength(1);
  });

  it("a server that does not say whose pages they are is asked once, and nothing of it is kept", async () => {
    const { on } = cellar(3);
    on.server.answerPages = async (asked) => {
      const { householdId: _, ...older } = pagesOf(asked);
      return older as CellarPages;
    };
    const app = launch(on, { wifi: true });
    app.signIn();
    await pass(DAY / 2);
    expect(on.server.pages).toHaveLength(1);
    expect((await on.saved())?.wines).toEqual([]);
    expect(app.progress.get()).toMatchObject({ saved: 0, filling: false });
  });

  it("a page a week old gets ten minutes with a connection, however long ago the first of them was", async () => {
    const { on, all } = cellar(2);
    const first = launch(on, { wifi: true });
    first.signIn();
    await pass(FIRST);
    await first.copies.leaving();
    await pass(COPY_PAGE_UNCONFIRMED_MS + DAY);
    on.server.answerPages = async () => {
      throw NOT_REACHED;
    };
    const app = launch(on);
    app.signIn();
    app.openCellar();
    /** The list says something new, so the copy is written again. */
    const kept = async (count: number) => {
      on.server.answers["/cellar"] = { ...cellarOf(...all), totalBottles: count };
      await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
      await pass(SAVE_AFTER_MS + 10);
      return (await on.saved())!.wines.length;
    };
    await pass(FIRST);
    expect(await kept(11)).toBe(2);
    // an hour without a connection, and one in the background
    app.connection.setPhoneOffline(true);
    await pass(DAY / 24);
    app.connection.setPhoneOffline(false);
    await app.client.refetchQueries({ queryKey: meKey(A) });
    await pass(SETTLE_MS + 10);
    await app.copies.leaving();
    await pass(DAY / 24);
    app.copies.askAgain();
    await pass(10);
    expect(await kept(12)).toBe(2);
    await pass(CATCH_UP_MS);
    expect(await kept(13)).toBe(0);
  });

  it("killed at any moment of a change, the next start has a whole copy and no stray file", async () => {
    for (const at of ["pages", INDEX, "keepOnly", "list"]) {
      const { on, all } = cellar(30);
      const app = launch(on, { wifi: true });
      app.signIn();
      app.openCellar();
      await pass(FIRST);
      const before = (await on.saved())!;
      // the first wine's note is taken back, and the phone dies while that is saved
      const view = cellarOf(...all);
      view.items[0]!.notes = ["changed"];
      on.server.answers["/cellar"] = view;
      let dead = false;
      on.disk.killAt = (what) => (dead ||= what.startsWith(at));
      await pass(SAME_FOR_MS);
      await app.client.refetchQueries({ queryKey: cellarKey(A, H) });
      await pass(SAVE_AFTER_MS + 10);
      expect(dead).toBe(true);
      await app.copies.leaving();
      on.disk.killAt = null;

      noServer(on);
      const next = launch(on, { offline: true });
      next.signIn();
      await pass();
      expect(next.connection.get().copy).toBe("shown");
      const shelf = parseShelf(await on.vault().readPart({ userId: A, householdId: H }, INDEX));
      expect([...on.disk.files.keys()].sort()).toEqual(
        ["list", INDEX, ...new Set([...shelf.wines.values()].map((k) => `pages-${k.file}`))].sort(),
      );
      const after = (await on.saved())!;
      // never the newer list with the page of before it
      const changed = after.cellar.data.items[0]!.notes !== undefined;
      const page = after.wines.find((w) => w.page.data.vintageId === all[0]);
      if (changed) expect(page).toBeUndefined();
      expect(after.wines.length).toBeGreaterThanOrEqual(before.wines.length - 1);
    }
  });

  it("a wine whose page is not there yet stays on what the list knows", async () => {
    const { on, all } = cellar(60);
    const app = launch(on, { wifi: true });
    app.signIn();
    await pass(FIRST);
    noServer(on);
    const offline = launch(on, { offline: true });
    offline.signIn();
    await pass();
    offline.openWine(all[55]!);
    await pass();
    expect(offline.client.getQueryData(wineKey(A, H, all[55]!))).toBeUndefined();
    expect(offline.connection.get().copy).toBe("shown");
    expect(offline.progress.get()).toMatchObject({ wines: 60, saved: 50, filling: false });
  });

  describe("the label pictures", () => {
    const labelled = (count: number) => {
      const { on, all } = cellar(count);
      const view = cellarOf(...all);
      for (const [i, item] of view.items.entries())
        item.image = { id: `photo-${i}`, blurColor: null, width: 1, height: 1 };
      on.server.answers["/cellar"] = view;
      const cache = new Map<string, number>();
      const calls: string[] = [];
      /** What was to be kept, each time the cache was brought within its bound. */
      const rooms: string[][] = [];
      const pictures: LabelPictures = {
        find: async ({ id }) => (cache.has(id) ? { bytes: 30_000, at: cache.get(id)! } : null),
        download: async ({ id }) => void calls.push(`get ${id}`),
        store: async ({ id }) => (cache.set(id, Date.now()), 30_000),
        renew: async ({ id }) => {
          calls.push(`renew ${id}`);
          cache.set(id, Date.now());
        },
        makeRoom: async (keep) => void rooms.push(keep.map(({ id }) => id)),
      };
      return { on, cache, calls, rooms, pictures, items: view.items };
    };

    it("come after the pages, on Wi-Fi only, once, and are put there again before iOS drops them", async () => {
      const { on, cache, calls, pictures } = labelled(4);
      cache.set("photo-2", Date.now()); // seen already
      const app = launch(on, { pictures });
      app.signIn();
      await pass(DAY / 24);
      expect(on.server.pages).toHaveLength(1);
      expect(calls).toEqual([]);
      app.connection.setWifi(true);
      await pass(60_000);
      expect(calls).toEqual(["get photo-0", "get photo-1", "get photo-3"]);
      calls.length = 0;
      await pass(PICTURE_RENEW_MS);
      const next = launch(on, { wifi: true, pictures });
      next.signIn();
      await pass(FIRST + 60_000);
      expect(calls).toEqual([0, 1, 2, 3].map((i) => `renew photo-${i}`));
    });

    it("are put there again without Wi-Fi too, many in one go; what is missing waits for Wi-Fi", async () => {
      const { on, cache, calls, pictures } = labelled(30);
      for (let i = 0; i < 30; i += 1) if (i !== 3) cache.set(`photo-${i}`, Date.now());
      await pass(PICTURE_RENEW_MS + 1000);
      const moments = new Set<number>();
      const renew: LabelPictures["renew"] = (one) => {
        moments.add(Date.now());
        return pictures.renew(one);
      };
      const app = launch(on, { pictures: { ...pictures, renew } });
      app.signIn();
      await pass(FIRST + 60_000);
      expect(calls).toHaveLength(29);
      expect(moments.size).toBe(Math.ceil(29 / RENEW_AT_ONCE));
      expect(calls.every((call) => call.startsWith("renew"))).toBe(true);
      calls.length = 0;
      await pass(DAY / 24);
      expect(calls).toEqual([]);
      app.connection.setWifi(true);
      await pass(60_000);
      expect(calls).toEqual(["get photo-3"]);
    });

    it("are put back for a whole month without internet, however old the pages, also when the app stays in memory", async () => {
      const { on, cache, calls, pictures } = labelled(3);
      launch(on, { wifi: true, pictures }).signIn();
      await pass(FIRST + 60_000);
      expect(cache.size).toBe(3);
      const { at } = (await on.saved())!.me;
      noServer(on);
      const app = launch(on, { offline: true, pictures });
      app.signIn();
      await pass();
      expect(app.connection.get().copy).toBe("shown");
      calls.length = 0;
      // someone looks once in two days; iOS drops what is a week old each time the app goes to the background
      while (Date.now() < at + 28 * DAY) {
        await app.copies.leaving();
        for (const [id, put] of cache) if (Date.now() - put > 7 * DAY) cache.delete(id);
        expect(cache.size).toBe(3);
        await pass(2 * DAY - 5000);
        app.copies.askAgain();
        await pass(5000);
      }
      expect(calls.every((call) => call.startsWith("renew"))).toBe(true);
      expect(calls.length).toBeGreaterThanOrEqual(3 * 6);
    });

    it("are put back when the connection went while the app was open, and next to a scan that stays open, fewer at once", async () => {
      const { on, cache, calls, pictures } = labelled(10);
      const app = launch(on, {
        wifi: true,
        busy: { now: () => true, subscribe: () => () => undefined },
        pictures,
      });
      app.signIn();
      await pass(FIRST + 60_000);
      expect(calls).toEqual([]); // nothing is fetched next to a scan
      for (let i = 0; i < 10; i += 1) cache.set(`photo-${i}`, Date.now() - PICTURE_RENEW_MS);
      await app.copies.leaving();
      await pass(DAY);
      const moments = new Map<number, number>();
      app.connection.setPhoneOffline(true);
      const { renew } = pictures;
      pictures.renew = (one) => {
        moments.set(Date.now(), (moments.get(Date.now()) ?? 0) + 1);
        return renew(one);
      };
      app.copies.askAgain();
      await pass(60_000);
      expect(calls).toHaveLength(10);
      expect([...moments.values()]).toEqual([RENEW_NEXT_TO, RENEW_NEXT_TO, 2]);
    });

    it("do not wait for a page that keeps failing, and one the phone cannot put back does not stop the others", async () => {
      const { on, cache, calls, pictures } = labelled(3);
      on.server.answerPages = async () => {
        throw NOT_REACHED;
      };
      for (let i = 0; i < 3; i += 1) cache.set(`photo-${i}`, Date.now() - PICTURE_RENEW_MS);
      let failed = 0;
      const { renew } = pictures;
      pictures.renew = (one) => {
        if (one.id !== "photo-0") return renew(one);
        failed += 1;
        return Promise.reject(new Error("the disk"));
      };
      launch(on, { pictures }).signIn();
      await pass(FIRST + 60_000);
      expect([calls, failed]).toEqual([["renew photo-1", "renew photo-2"], 1]);
      await pass(DAY / 24);
      expect(calls).toHaveLength(2);
    });

    it("make room after ten that a screen fetched too", async () => {
      const { on, rooms, pictures } = labelled(1);
      const app = launch(on, { pictures });
      app.signIn();
      await pass(FIRST + 60_000);
      expect(rooms).toHaveLength(1);
      for (let i = 0; i < 10; i += 1) app.pictureCame();
      await pass(60_000);
      expect(rooms).toHaveLength(1);
      app.pictureCame();
      await pass(60_000);
      expect(rooms).toHaveLength(2);
    });

    it("make room at a start, after much that is new and after a while away, labels named first", async () => {
      const { on, rooms, pictures, items } = labelled(2);
      items[0]!.art = { id: "bottle-0", width: 300, height: 900, shared: true };
      const app = launch(on, {
        wifi: true,
        pictures: {
          ...pictures,
          store: async (one) => (await pictures.store(one), 11 * 1024 * 1024),
        },
      });
      app.signIn();
      await pass(FIRST + 60_000);
      // at the start, and after each of the three
      expect(rooms).toHaveLength(4);
      expect(rooms[0]).toEqual(["photo-0", "photo-1", "bottle-0"]);
      await pass(DAY / 24);
      expect(rooms).toHaveLength(4); // at rest it does nothing
      await app.copies.leaving();
      app.copies.askAgain();
      await pass(60_000);
      expect(rooms).toHaveLength(5);
    });

    it("then the shared library's bottle pictures, each once; never one that is only the household's own", async () => {
      const { on, calls, pictures, items } = labelled(5);
      const art = (id: string, shared?: boolean) => ({
        id,
        width: 300,
        height: 900,
        ...(shared !== undefined && { shared }),
      });
      items[0]!.art = art("bottle-a", true);
      items[1]!.art = art("bottle-a", true); // another vintage with the same picture
      items[2]!.art = art("own", false);
      items[3]!.art = art("unsaid");
      items[4]!.art = art("bottle-b", true);
      items[4]!.image = null;
      const kinds = new Set<string>();
      const seen: LabelPictures = {
        ...pictures,
        download: (one, signal) => {
          kinds.add(`${one.kind} ${one.id}`);
          return pictures.download(one, signal);
        },
      };
      launch(on, { wifi: true, pictures: seen }).signIn();
      await pass(DAY / 24);
      expect(calls).toEqual([
        ...[0, 1, 2, 3].map((i) => `get photo-${i}`),
        "get bottle-a",
        "get bottle-b",
      ]);
      expect([...kinds].slice(-2)).toEqual(["bottle bottle-a", "bottle bottle-b"]);
    });

    it("go with a copy that is too old, at a start and while it is on screen, and come again with the next one", async () => {
      const { on, cache, calls, pictures } = labelled(2);
      const { answers } = on.server;
      const first = launch(on, { wifi: true, pictures });
      first.signIn();
      await pass(FIRST + 60_000);
      expect(cache.size).toBe(2);
      const { at } = (await on.saved())!.me;
      await first.copies.leaving();
      noServer(on);
      on.cleared.pictures = 0;

      await pass(at + 29 * DAY - Date.now());
      const open = launch(on, { offline: true, wifi: true, pictures });
      open.signIn();
      await pass();
      expect([open.connection.get().copy, on.cleared.pictures]).toEqual(["shown", 0]);
      const { files } = on.disk;
      const kept = new Map(files);
      const key = new Map(on.storage.items);
      await pass(DAY + ASK_AGAIN_MS);
      expect([on.cleared.pictures, files.size]).toEqual([1, 0]);

      // the same copy, found by a start
      for (const [name, bytes] of kept) files.set(name, bytes);
      for (const [name, value] of key) on.storage.items.set(name, value);
      const again = launch(on, { offline: true, pictures });
      again.signIn();
      await pass();
      expect([again.connection.get().copy, on.cleared.pictures, files.size]).toEqual([
        "none",
        2,
        0,
      ]);

      // the app that stayed open is online again: it fetches them anew
      cache.clear();
      calls.length = 0;
      on.server.answers = answers;
      open.connection.setPhoneOffline(false);
      await pass(FIRST + 60_000);
      expect(open.progress.get()).toMatchObject({ saved: 2 });
      expect(calls).toEqual(["get photo-0", "get photo-1"]);
    });

    it("stay below their limit, labels and bottles together", async () => {
      const { on, cache, pictures, items } = labelled(2);
      for (const [i, item] of items.entries())
        item.art = { id: `bottle-${i}`, width: 300, height: 900, shared: true };
      const large = {
        ...pictures,
        store: async ({ id }: PictureRef) => (cache.set(id, 0), 25 * 1024 * 1024),
      };
      launch(on, { wifi: true, pictures: large }).signIn();
      await pass(DAY / 24);
      expect([...cache.keys()]).toEqual(["photo-0", "photo-1", "bottle-0"]);
    });

    it("a label that is missing is fetched above that limit too, a bottle picture is not", async () => {
      const { on, cache, calls, pictures, items } = labelled(3);
      for (const [i, item] of items.entries())
        item.art = { id: `bottle-${i}`, width: 300, height: 900, shared: true };
      for (const id of ["photo-0", "bottle-0"]) cache.set(id, Date.now());
      const large: LabelPictures = {
        ...pictures,
        find: async (one) => {
          const there = await pictures.find(one);
          return there && { ...there, bytes: 40 * 1024 * 1024 };
        },
      };
      launch(on, { wifi: true, pictures: large }).signIn();
      await pass(DAY / 24);
      expect(calls).toEqual(["get photo-1", "get photo-2"]);
    });

    it("one being stored at sign-out goes too, and none is stored after it", async () => {
      const { on, cache, pictures } = labelled(4);
      let store!: () => void;
      const slow: LabelPictures = {
        ...pictures,
        store: ({ id }) =>
          new Promise((resolve) => {
            store = () => resolve((cache.set(id, 0), 1));
          }),
      };
      const app = launch(on, { wifi: true, pictures: slow });
      app.signIn();
      await pass(FIRST + PAUSE_MS + 60_000);
      const { pictures: cleared } = on.cleared;
      const out = app.signOut();
      await pass();
      expect(on.cleared.pictures).toBe(cleared); // waits for it
      store();
      await out;
      expect(on.cleared.pictures).toBe(cleared + 1);
      await pass(DAY / 24);
      expect(cache.size).toBe(1);
    });

    it("one that lands between the end of the session and the last step of the wipe goes too", async () => {
      const { on, cache, pictures } = labelled(4);
      let store!: () => void;
      const slow: LabelPictures = {
        ...pictures,
        store: ({ id }) => new Promise((resolve) => (store = () => resolve((cache.set(id, 0), 1)))),
      };
      const app = launch(on, { wifi: true, pictures: slow });
      app.signIn();
      await pass(FIRST + PAUSE_MS + 1000);
      const { pictures: cleared } = on.cleared;
      app.sessionEnds(); // here wipe.ts empties the picture cache
      store();
      await pass(10);
      expect(cache.size).toBe(1); // it came after that
      await app.copies.forget();
      expect(on.cleared.pictures).toBe(cleared + 1);
      await app.copies.forget(); // once is enough
      expect(on.cleared.pictures).toBe(cleared + 1);
    });
  });
});
