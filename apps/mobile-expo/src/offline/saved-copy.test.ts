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
  TOP_UP_AFTER_MS,
} from "./saved-copy";
import { createCopyVault, savedCopyKey } from "./vault";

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
afterEach(() => void vi.useRealTimers());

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
    await pass();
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
    expect([on.disk.bytes, on.storage.items.size, on.cleared.pictures]).toEqual([null, 0, 1]);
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
    expect(on.cleared.pictures).toBe(0);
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
    await pass();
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
    on.server.answers = {};
    app.openWine("v1");
    await pass();
    expect(app.connection.get().copy).toBe("shown");
    expect(app.client.getQueryData(wineKey(A, H, "v1"))).toEqual(pageOf("v1"));
    on.server.answers = { "/me": meOf(A, H) };
    await pass(ASK_AGAIN_MS + 10);
    expect(app.connection.get().copy).toBe("none");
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
    await pass();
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

describe("a copy that may not be used", () => {
  it.each([
    ["older than thirty days", async () => pass(31 * DAY)],
    ["damaged", async (on: Phone) => void (on.disk.bytes![30]! ^= 1)],
    [
      "of an older format",
      async (on: Phone) =>
        on
          .vault()
          .write({ userId: A, householdId: H }, '{"format":0,"userId":"user-a"}', () => true),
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
