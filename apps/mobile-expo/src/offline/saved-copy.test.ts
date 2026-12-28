import type { Me } from "@cellr/domain";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient } from "../api/client";
import { cellarKey, meKey, racksKey, wineKey } from "../api/keys";
import { fetchCellar, fetchMe, fetchVintage } from "../api/cellar";
import { fetchRacks } from "../api/bottles";
import type { SessionSnapshot } from "../auth/session";
import {
  cellarOf,
  fakeCopyFile,
  meOf,
  nodeCipher,
  pageOf,
  placed,
  racksOf,
} from "../test/fake-copy";
import { fakeStorage } from "../test/fakes";
import { createConnection } from "./connection";
import { parseCopy } from "./copy-format";
import {
  ASK_AGAIN_MS,
  ASK_FIRST_MS,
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
    serializeCopy: (...of: Parameters<typeof real.serializeCopy>) => {
      during.serialized += 1;
      return tooLarge.now ? Promise.resolve(null) : real.serializeCopy(...of);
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
  const { disk, file } = fakeCopyFile();
  const cleared = { pictures: 0 };
  const server: { answers: Answers; asked: string[] } = {
    answers: {
      "/me": meOf(A, H),
      "/cellar": cellarOf("v1", "v2"),
      "/racks": racksOf([placed("v1", "v1-1", 1, 1), placed("v2", "v2-1", 1, 2)]),
      "/cellar/v1": pageOf("v1"),
    },
    asked: [],
  };
  const vault = () => createCopyVault({ storage, key: KEY, file, cipher: nodeCipher });
  const saved = async (userId = A) => {
    const found = await vault().read(userId);
    return found && parseCopy(found.text, userId, Date.now());
  };
  return { storage, disk, file, cleared, server, vault, saved };
}
type Phone = ReturnType<typeof phone>;

const NOT_REACHED = new ApiError("NETWORK", "", true);

/** One launch of the app on that phone: a new process, so nothing of the last one's memory. */
function launch(on: Phone, options: { offline?: boolean } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  });
  const connection = createConnection();
  if (options.offline) connection.setPhoneOffline(true);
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
    get: async (path: string) => {
      on.server.asked.push(path);
      const answer = on.server.answers[path];
      const value = answer instanceof Promise ? await answer : answer;
      if (value === undefined) throw NOT_REACHED;
      if (value instanceof Error) throw value;
      return structuredClone(value);
    },
  } as unknown as ApiClient;
  const copies = createSavedCopies({
    client,
    session,
    api,
    vault: on.vault(),
    connection,
    clearPictures: async () => void (on.cleared.pictures += 1),
  });
  const watch = (queryKey: readonly unknown[], queryFn: () => Promise<unknown>) => {
    const observer = new QueryObserver(client, { queryKey, queryFn });
    return observer.subscribe(() => undefined);
  };
  const app = {
    client,
    connection,
    copies,
    /** The root layout and the cellar's screens. */
    signIn(userId = A) {
      become({ status: "signedIn", userId });
      return watch(meKey(userId), () => fetchMe(api));
    },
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
