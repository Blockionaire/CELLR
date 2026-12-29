import type { WineSummary } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type Fetch } from "../api/client";
import type { LocalPhoto } from "../api/scan";
import { fakePhone } from "../test/fake-batch";
import { fakeCellr, type FakeHousehold } from "../test/fake-cellr";
import { nodeCipher } from "../test/fake-copy";
import { contentOf, deferred, fakeFiles, settle } from "../test/fakes";
import { wholeFiles } from "./batch-disk";
import { createBatchKeep, KEEP_MS, keptScanKey, replacedScanKey } from "./batch-keep";
import { createScanFlow, type ScanAdd } from "./flow";
import { createKeptScans, oneScanKeep } from "./kept-scan";
import { createPhotoFileRegistry } from "./photo-files";
import { reviewOf, vintageSource } from "./review";
import { createScanStore } from "./store";

/**
 * ONE SCAN THAT OUTLIVES THE APP: a phone and a server that both remember what was done, and an app that is closed on them
 * and started again. Whatever the moment: no second reading unless the person asks for it, no bottle added twice, and
 * nothing shown to anyone else.
 */

const KEY = keptScanKey("staging");
const REPLACED = replacedScanKey("staging");
const T = 1_800_000_000_000;
const WINE: WineSummary = {
  id: "wine-fictif",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
};
const ADD: ScanAdd = {
  quantity: 3,
  priceCents: 1250,
  purchasedAt: "2026-12-01",
  place: { spot: { locationId: "rack-1", row: 1, col: 1 }, label: "Small rack, A1" },
};
const { place: SPOT, ...BOTTLES } = ADD;

function world() {
  const phone = fakePhone();
  const server = fakeCellr();
  const household = (name: string) => {
    const made = server.household(name, [WINE]);
    made.units.push({ id: "rack-1", label: "Small rack", kind: "rack", rows: 2, cols: 3 });
    made.scan = () => ({
      outcome: "found",
      facts: {
        producer: WINE.producer,
        name: WINE.name,
        year: 2019,
        nonVintage: false,
        type: "red",
        countryCode: "FR",
        region: "Bourgogne",
        appellation: null,
        grapes: [],
        abv: null,
        volumeMl: null,
        confidence: { producer: "high", name: "high", year: "high" },
      },
      matches: [{ wine: WINE, score: 0.97 }],
      reason: null,
      labelCorners: null,
    });
    return made;
  };
  const home = household("Household A");
  const other = household("Household A2");
  const theirs = household("Household B");
  server.member("user-a", home, "access-user-a");
  server.member("user-b", theirs, "access-user-b");

  const at = { user: "user-a" as string | null, household: home as FakeHousehold | undefined };
  const clock = { now: T };
  let keys = 0;
  let shots = 0;

  /** The app, started on this phone. The one before it is dead: nothing of it writes any more. */
  const start = (fetch: Fetch = (input, init) => server.fetch(input, init)) => {
    const life = { dead: false };
    const guard =
      <A extends unknown[], R>(run: (...args: A) => Promise<R>) =>
      (...args: A): Promise<R> =>
        life.dead ? Promise.reject(new Error("the app was killed")) : run(...args);
    const { storage, disk: flash } = phone;
    const keep = oneScanKeep(
      createBatchKeep({
        storage: {
          getItem: guard(storage.getItem),
          setItem: guard(storage.setItem),
          deleteItem: guard(storage.deleteItem),
        },
        key: KEY,
        files: wholeFiles({
          list: guard(flash.list),
          has: guard(flash.has),
          read: guard(flash.read),
          write: guard(flash.write),
          move: guard(flash.move),
          delete: guard(flash.delete),
          clear: guard(flash.clear),
        }),
        cipher: nodeCipher,
        now: () => clock.now,
      }),
      {
        key: REPLACED,
        storage: {
          getItem: guard(storage.getItem),
          setItem: guard(storage.setItem),
          deleteItem: guard(storage.deleteItem),
        },
      },
    );
    // the working files of the app before are swept at its start
    const disk = fakeFiles();
    const shown = new Map<string, Uint8Array>();
    const files = createPhotoFileRegistry({
      ...disk.fs,
      readFile: async (uri) => shown.get(uri) ?? disk.fs.readFile(uri),
    });
    const store = createScanStore();
    const kept = createKeptScans({
      keep,
      store,
      readFile: (uri) => files.read(uri),
      show: async (name, bytes) => {
        const uri = `file:///cache/BulkScan/${name}.jpg`;
        disk.files.add(uri);
        files.add(uri);
        shown.set(uri, bytes);
        return uri;
      },
      who: () =>
        at.user === null
          ? null
          : {
              userId: at.user,
              household: at.household ? { id: at.household.id } : "unknown",
            },
      now: () => clock.now,
      later: (run) => void setImmediate(run),
    });
    const api = createApiClient({
      baseUrl: "http://192.168.1.20:3000",
      session: {
        accessToken: async () => `access-${at.user}`,
        renew: vi.fn(),
        epoch: () => 0,
      },
      fetch: async (input, init) => {
        if (life.dead) throw new Error("the app was killed");
        return fetch(input, init);
      },
    });
    const flow = createScanFlow({
      kept,
      api,
      store,
      camera: {
        take: async () => {
          const n = ++shots;
          const photo: LocalPhoto = {
            uri: `file:///cache/ImageManipulator/photo-${n}.jpg`,
            width: 1600,
            height: 1200,
            thumbUri: `file:///cache/ImageManipulator/thumb-${n}.jpg`,
          };
          for (const uri of [photo.uri, photo.thumbUri!]) {
            disk.files.add(uri);
            files.add(uri);
          }
          return photo;
        },
      },
      files,
      newKey: () => `00000000-0000-4000-8000-00000000000${++keys}`,
      currentUser: () => at.user,
      currentHousehold: () => at.household?.id,
    });
    return {
      flow,
      store,
      keep,
      kept,
      disk,
      files,
      /** Everything that changed is on the phone, and the app is closed. */
      async close() {
        await kept.written();
        life.dead = true;
      },
      /** Closed as it is: what was not written is not there. */
      kill: () => void (life.dead = true),
    };
  };
  const posts = (path: string) =>
    server.requests.filter((r) => r.method === "POST" && r.path === path);
  return { phone, server, home, other, theirs, household, at, clock, start, posts };
}

type World = ReturnType<typeof world>;

/** A scan that was read and filled in, and the app closed on it. */
async function filledInAndClosed(w: World) {
  const app = w.start();
  await app.flow.start("user-a", "camera");
  app.flow.setYear(2020);
  app.flow.setBottles(BOTTLES);
  app.flow.setPlace(SPOT);
  await app.close();
  return app;
}

/** The answers the server gives stay away: what it was sent did arrive. */
const answerLost =
  (w: World, path: string): Fetch =>
  async (input, init) => {
    const answer = await w.server.fetch(input, init);
    if (!String(input).endsWith(path)) return answer;
    return new Promise<never>(() => undefined);
  };

describe("closed while the label was being read", () => {
  it("after the photo went: it is back, and read again only when the person says so", async () => {
    const w = world();
    const first = w.start(answerLost(w, "/scans"));
    void first.flow.start("user-a", "camera");
    await vi.waitFor(() => expect(w.posts("/scans")).toHaveLength(1));
    first.kill();

    const app = w.start();
    expect(await app.flow.kept()).toMatchObject({ status: "kept", photos: 1 });
    expect(await app.flow.open()).toEqual({ damaged: 0 });
    const draft = app.store.get()!;
    expect(draft).toMatchObject({
      result: null,
      readUncertain: true,
      interrupted: true,
      busy: null,
      attempts: 0,
    });
    // the very photo, for the screen and for the upload
    expect(await app.files.read(draft.photo.uri)).toEqual(
      contentOf("file:///cache/ImageManipulator/photo-1.jpg"),
    );
    await app.flow.read();
    await settle();
    expect(w.posts("/scans")).toHaveLength(1);

    await app.flow.read({ again: true });
    expect(w.posts("/scans")).toHaveLength(2);
    expect(app.store.get()?.result?.outcome).toBe("found");
  });

  it("before the photo went: it is back, and was never sent", async () => {
    const w = world();
    const app = w.start();
    const asked = deferred<"granted">();
    const { store, kept } = app;
    const flow = createScanFlow({
      kept,
      store,
      api: { generation: () => 0 } as never,
      camera: {
        take: async () => {
          app.disk.files.add("file:///cache/Camera/one.jpg");
          return { uri: "file:///cache/Camera/one.jpg", width: 3, height: 4, thumbUri: null };
        },
      },
      files: app.files,
      newKey: () => "key-1",
      currentUser: () => "user-a",
      currentHousehold: () => w.home.id,
      consent: { beforeSendingPhoto: () => asked.promise } as never,
    });
    void flow.start("user-a", "camera");
    await settle();
    await app.close();

    const next = w.start();
    expect(await next.flow.open()).toEqual({ damaged: 0 });
    expect(next.store.get()).toMatchObject({ readUncertain: false, interrupted: true });
    expect(w.posts("/scans")).toHaveLength(0);
    await next.flow.read();
    expect(w.posts("/scans")).toHaveLength(1);
  });

  it("can be filled in by hand instead, which reads nothing", async () => {
    const w = world();
    const first = w.start(answerLost(w, "/scans"));
    void first.flow.start("user-a", "camera");
    await vi.waitFor(() => expect(w.posts("/scans")).toHaveLength(1));
    first.kill();
    const app = w.start();
    await app.flow.open();
    app.flow.byHand();
    app.flow.choose({ kind: "existing", wine: WINE });
    await app.flow.save(ADD);
    expect(app.store.get()?.saved?.bottleIds).toHaveLength(3);
    expect(w.posts("/scans")).toHaveLength(1);
  });
});

describe("closed after the reading", () => {
  it("everything filled in is back, under the same key, and nothing was sent for it", async () => {
    const w = world();
    const before = await filledInAndClosed(w);
    const was = before.store.get()!;
    const sent = w.server.requests.length;

    const app = w.start();
    await app.flow.open();
    await settle();
    expect(app.store.get()).toMatchObject({
      key: was.key,
      result: was.result,
      choice: was.choice,
      fields: was.fields,
      year: 2020,
      vintageSet: true,
      bottles: BOTTLES,
      place: SPOT,
      attempts: 0,
      error: null,
      busy: null,
    });
    expect(w.server.requests).toHaveLength(sent);

    await app.flow.save(ADD);
    expect(w.home.bottles).toHaveLength(3);
    expect(w.posts("/bottles/lookup")).toHaveLength(0);
  });

  it("says nothing by itself: until it is opened there is no scan in memory", async () => {
    const w = world();
    await filledInAndClosed(w);
    const app = w.start();
    await app.flow.kept();
    await settle();
    expect(app.store.get()).toBeNull();
    expect(w.home.bottles).toHaveLength(0);
  });

  it("not placed yet is remembered as chosen, and another photo as another scan", async () => {
    const w = world();
    const first = w.start();
    await first.flow.start("user-a", "camera");
    first.flow.setPlace(null);
    await first.flow.start("user-a", "camera");
    expect(first.store.get()?.place).toBeUndefined();
    first.flow.setPlace(null);
    await first.close();
    const app = w.start();
    await app.flow.open();
    expect(app.store.get()?.place).toBeNull();
    expect(app.store.get()?.key).toBe("00000000-0000-4000-8000-000000000002");
  });

  it("a producer that was no maker is still asked for, and a label that was hard to read asks again", async () => {
    const w = world();
    const read = w.home.scan("image");
    w.home.scan = () => ({
      ...read,
      outcome: "new",
      matches: [],
      facts: {
        ...read.facts!,
        producer: "Riesling",
        confidence: { producer: "low", name: "high", year: "low" },
      },
    });
    const first = w.start();
    await first.flow.start("user-a", "camera");
    const was = first.store.get()!;
    expect(was.fields.producer).toBe("");
    expect(was.choice).toBeNull();
    await first.close();

    const app = w.start();
    await app.flow.open();
    const draft = app.store.get()!;
    expect(draft).toMatchObject({ fields: was.fields, choice: null, editingNew: true });
    // what the check list goes by is worked out from the reading, so all of it asks again
    expect(reviewOf(draft.result!)).toMatchObject({
      hardToRead: true,
      producerDoubt: { value: "Riesling", what: "grape" },
    });
    expect(vintageSource(draft.result!)).toBe("labelCheck");
    await app.flow.save(ADD); // nothing to save yet
    expect(w.posts("/bottles")).toHaveLength(0);
  });

  it("two taps on Go on open it once", async () => {
    const w = world();
    await filledInAndClosed(w);
    const app = w.start();
    const [one, two] = await Promise.all([app.flow.open(), app.flow.open()]);
    expect(one).toEqual({ damaged: 0 });
    expect(two).toEqual({ damaged: 0 });
    expect(app.store.get()?.year).toBe(2020);
  });
});

describe("closed during the save", () => {
  async function savingAndClosed(w: World, fetch: Fetch) {
    let sent = false;
    const app = w.start((input, init) => {
      sent ||= String(input).endsWith("/bottles");
      return fetch(input, init);
    });
    await app.flow.start("user-a", "camera");
    app.flow.setPlace(SPOT);
    void app.flow.save(ADD);
    await vi.waitFor(() => expect(sent).toBe(true));
    await settle();
    app.kill();
  }

  it("the add went through: its key says so, and nothing is added again", async () => {
    const w = world();
    await savingAndClosed(w, answerLost(w, "/bottles"));
    expect(w.home.bottles).toHaveLength(3);

    const app = w.start();
    await app.flow.open();
    await vi.waitFor(() => expect(app.store.get()?.saved).not.toBeNull());
    expect(app.store.get()?.saved?.bottleIds).toEqual(w.home.bottles.map((b) => b.id));
    expect(w.posts("/bottles")).toHaveLength(1);
    await app.kept.written();
    await settle();
    expect(w.phone.empty).toBe(true);
  });

  it("the add never arrived: it is not saved by itself, and the next try has the same key", async () => {
    const w = world();
    await savingAndClosed(w, (input, init) =>
      String(input).endsWith("/bottles")
        ? new Promise(() => undefined)
        : w.server.fetch(input, init),
    );
    const app = w.start();
    await app.flow.open();
    await vi.waitFor(() => expect(app.store.get()?.busy).toBeNull());
    expect(app.store.get()).toMatchObject({ saved: null, unasked: false, attempts: 1, sent: ADD });
    expect(w.home.bottles).toHaveLength(0);
    await app.flow.save(ADD);
    expect(w.home.bottles).toHaveLength(3);
    expect(
      w.posts("/bottles").map((r) => (r.body as { idempotencyKey: string }).idempotencyKey),
    ).toEqual([app.store.get()?.key]);
  });

  it("without a connection on opening, it is asked before the next try sends anything", async () => {
    const w = world();
    await savingAndClosed(w, answerLost(w, "/bottles"));
    let online = false;
    const app = w.start(async (input, init) => {
      if (!online) throw new TypeError("Network request failed");
      return w.server.fetch(input, init);
    });
    await app.flow.open();
    await vi.waitFor(() => expect(app.store.get()?.busy).toBeNull());
    expect(app.store.get()).toMatchObject({ saved: null, unasked: true });
    // left on purpose: it stays, as any save that may have gone through
    expect(await app.flow.leave()).toBe(true);
    online = true;
    await app.flow.save(ADD);
    expect(app.store.get()?.saved?.bottleIds).toHaveLength(3);
    expect(w.home.bottles).toHaveLength(3);
    expect(w.posts("/bottles")).toHaveLength(1);
  });

  it("its bottles were removed since: that is said, and nothing is added", async () => {
    const w = world();
    await savingAndClosed(w, answerLost(w, "/bottles"));
    w.home.bottles.length = 0;
    const app = w.start();
    await app.flow.open();
    await vi.waitFor(() => expect(app.store.get()?.error).not.toBeNull());
    expect(app.store.get()?.error).toMatchObject({ code: "CONFLICT" });
    await app.flow.save(ADD);
    expect(w.home.bottles).toHaveLength(0);
    expect(w.posts("/bottles")).toHaveLength(1);
  });
});

it("killed at every change on the phone: read once without asking, added once", async () => {
  let died = 0;
  for (let n = 0; ; n += 1) {
    const w = world();
    const fetch: Fetch = async (input, init) => {
      if (w.phone.dead) throw new Error("the app was killed");
      return w.server.fetch(input, init);
    };
    const go = async (app: ReturnType<World["start"]>) => {
      app.flow.setPlace(SPOT);
      await app.flow.save(ADD);
      await app.kept.written();
      await settle();
    };
    w.phone.dieAfter(n);
    const first = w.start(fetch);
    await first.flow.start("user-a", "camera");
    await first.kept.written();
    await go(first);
    first.kill();
    if (!w.phone.dead) break;
    died += 1;

    w.phone.restart();
    const app = w.start(fetch);
    const added = w.home.bottles.length;
    if (await app.flow.open()) {
      await vi.waitFor(() => expect(app.store.get()?.busy).toBeNull());
      await app.flow.read();
      expect(w.posts("/scans").length, `readings at ${n}`).toBeLessThanOrEqual(1);
      if (!app.store.get()!.result) await app.flow.read({ again: true });
      await go(app);
      expect(app.store.get()?.saved?.bottleIds, `saved at ${n}`).toHaveLength(3);
      expect(w.home.bottles, `bottles at ${n}`).toHaveLength(3);
    } else {
      // it was not on the phone yet, or not any more: then all of it is in, or none
      expect([0, 3]).toContain(added);
    }
  }
  expect(died).toBeGreaterThan(10);
});

describe("whose it is", () => {
  it("another person signs in: they get nothing, and it is deleted", async () => {
    const w = world();
    await filledInAndClosed(w);
    w.at.user = "user-b";
    w.at.household = w.theirs;
    const app = w.start();
    expect(await app.flow.kept()).toEqual({ status: "none" });
    expect(await app.flow.open()).toBeNull();
    expect(w.phone.empty).toBe(true);
    w.at.user = "user-a";
    w.at.household = w.home;
    expect(await w.start().flow.kept()).toEqual({ status: "none" });
  });

  it("another household is active: it is not shown, and waits for its own", async () => {
    const w = world();
    await filledInAndClosed(w);
    w.at.household = w.other;
    const app = w.start();
    expect((await app.flow.kept()).status).toBe("household");
    expect(await app.flow.open()).toBeNull();
    expect(app.store.get()).toBeNull();
    w.at.household = w.home;
    expect((await app.flow.kept()).status).toBe("kept");
    await app.flow.open();
    expect(app.store.get()?.year).toBe(2020);
  });

  it("a switch of household takes it out of memory, not off the phone", async () => {
    const w = world();
    const app = w.start();
    await app.flow.start("user-a", "camera");
    await app.kept.written();
    w.at.household = w.other;
    expect(await app.flow.scopeChanged("user-a", w.other.id)).toBe(true);
    expect(app.store.get()).toBeNull();
    expect(app.disk.files.size).toBe(0);
    w.at.household = w.home;
    expect((await app.flow.kept()).status).toBe("kept");
  });

  it("a new scan in the other household takes its place", async () => {
    const w = world();
    await filledInAndClosed(w);
    w.at.household = w.other;
    w.server.member("user-a", w.other, "access-user-a");
    const app = w.start();
    await app.flow.start("user-a", "camera");
    await app.close();
    const next = w.start();
    expect((await next.flow.kept()).status).toBe("kept");
    w.at.household = w.home;
    expect((await next.flow.kept()).status).toBe("household");
  });

  /** A save in A whose answer was lost, and then a scan in the other household. */
  async function replacedWhileUnsure(w: World) {
    const first = w.start(answerLost(w, "/bottles"));
    await first.flow.start("user-a", "camera");
    void first.flow.save(ADD);
    await vi.waitFor(() => expect(w.posts("/bottles")).toHaveLength(1));
    first.kill();
    w.at.household = w.other;
    w.server.member("user-a", w.other, "access-user-a");
    const app = w.start();
    await app.flow.start("user-a", "camera");
    await app.kept.written();
    return app;
  }

  it("one that may have been saved makes room only with a note, said once in its own household", async () => {
    const w = world();
    const app = await replacedWhileUnsure(w);
    await app.flow.discard();
    // not said where it does not belong
    expect(await app.flow.kept()).toEqual({ status: "none" });
    w.at.household = w.home;
    const next = w.start();
    expect(await next.flow.kept()).toEqual({ status: "gone", why: "replaced" });
    // until it was read: also at the next start
    expect(await w.start().flow.kept()).toEqual({ status: "gone", why: "replaced" });
    await next.flow.told();
    expect(await next.flow.kept()).toEqual({ status: "none" });
    expect(w.phone.empty).toBe(true);
  });

  it("the new one is kept all the same, and both are said, one after the other", async () => {
    const w = world();
    const app = await replacedWhileUnsure(w);
    await app.close();
    const next = w.start();
    expect((await next.flow.kept()).status).toBe("kept");
    w.at.household = w.home;
    expect(await next.flow.kept()).toEqual({ status: "gone", why: "replaced" });
    await next.flow.told();
    expect((await next.flow.kept()).status).toBe("household");
  });

  it("the note goes with everything else: a wipe, another person, a household that was left", async () => {
    for (const how of ["wipe", "person", "left"] as const) {
      const w = world();
      const app = await replacedWhileUnsure(w);
      await app.flow.discard();
      expect(w.phone.items.has(REPLACED)).toBe(true);
      if (how === "wipe") await app.keep.wipe();
      if (how === "left") await app.flow.householdGone(w.home.id);
      if (how === "person") {
        w.at.user = "user-b";
        w.at.household = w.theirs;
        expect(await app.flow.kept()).toEqual({ status: "none" });
      }
      expect(w.phone.items.has(REPLACED), how).toBe(false);
    }
  });

  it("goes when that household was left or deleted, and only then", async () => {
    const w = world();
    await filledInAndClosed(w);
    w.at.household = w.other;
    const app = w.start();
    await app.flow.householdGone(w.other.id);
    expect(w.phone.empty).toBe(false);
    await app.flow.householdGone(w.home.id);
    expect(w.phone.empty).toBe(true);
  });
});

describe("what goes", () => {
  it("nothing of it stays once it is saved, wished for or thrown away", async () => {
    for (const end of ["save", "wish", "discard", "leave"] as const) {
      const w = world();
      const app = w.start();
      await app.flow.start("user-a", "camera");
      await app.kept.written();
      expect(w.phone.empty).toBe(false);
      if (end === "save") await app.flow.save(ADD);
      if (end === "wish") app.flow.wished(true);
      if (end === "discard") await app.flow.discard();
      if (end === "leave") await app.flow.leave();
      await app.kept.written();
      await settle();
      expect(w.phone.empty, end).toBe(true);
    }
  });

  it("thrown away unopened", async () => {
    const w = world();
    await filledInAndClosed(w);
    const app = w.start();
    await app.flow.discardKept();
    expect(w.phone.empty).toBe(true);
    expect(await app.flow.kept()).toEqual({ status: "none" });
  });

  it("a sign-out while it is being written leaves nothing", async () => {
    const w = world();
    const app = w.start();
    await app.flow.start("user-a", "camera");
    const writing = app.kept.written();
    app.store.clear();
    await app.keep.clear();
    await writing;
    await app.kept.written();
    await settle();
    expect(w.phone.empty).toBe(true);
  });

  it("too old: deleted, said once, and the next scan is kept again", async () => {
    const w = world();
    await filledInAndClosed(w);
    w.clock.now += KEEP_MS + 1;
    const app = w.start();
    expect(await app.flow.kept()).toEqual({ status: "gone", why: "old" });
    expect(w.phone.files.size).toBe(0);
    await app.flow.told();
    expect(await app.flow.kept()).toEqual({ status: "none" });
    await app.flow.start("user-a", "camera");
    await app.close();
    expect((await w.start().flow.kept()).status).toBe("kept");
  });
});

describe("what cannot be read", () => {
  it("of a newer app: not opened, deleted or written over, and a new scan works beside it", async () => {
    const w = world();
    await filledInAndClosed(w);
    const label = JSON.parse(w.phone.items.get(KEY)!) as { v: number };
    w.phone.items.set(KEY, JSON.stringify({ ...label, v: label.v + 1, shape: ["unknown"] }));
    const was = { items: new Map(w.phone.items), files: new Map(w.phone.files) };

    const app = w.start();
    expect(await app.flow.kept()).toEqual({ status: "newer" });
    expect(await app.flow.open()).toBeNull();
    await app.flow.start("user-a", "camera");
    await app.flow.save(ADD);
    expect(app.store.get()?.saved?.bottleIds).toHaveLength(3);
    await app.kept.written();
    await settle();
    expect(w.phone.items).toEqual(was.items);
    expect(w.phone.files).toEqual(was.files);
  });

  it("in no known form: cleared away, and never opened", async () => {
    const w = world();
    await filledInAndClosed(w);
    w.phone.items.set(KEY, "a form of long ago");
    const app = w.start();
    expect(await app.flow.kept()).toEqual({ status: "none" });
    expect(await app.flow.open()).toBeNull();
    expect(w.phone.empty).toBe(true);
    await app.flow.start("user-a", "camera");
    expect(app.store.get()?.result?.outcome).toBe("found");
  });

  it("damaged: it cannot be gone on with, that is said, and it goes", async () => {
    const w = world();
    await filledInAndClosed(w);
    for (const [name, bytes] of w.phone.files)
      if (name.includes(".photo")) w.phone.files.set(name, bytes.slice(0, 20));
    const app = w.start();
    expect(await app.flow.open()).toEqual({ damaged: 1 });
    expect(app.store.get()).toBeNull();
    await settle();
    expect(w.phone.empty).toBe(true);
    expect(await app.flow.kept()).toEqual({ status: "none" });
  });
});

it("a full phone does not stand in the way of a scan, and leaves no half of one", async () => {
  const w = world();
  w.phone.failing.write = true;
  const app = w.start();
  await app.flow.start("user-a", "camera");
  expect(app.store.get()?.result?.outcome).toBe("found");
  await app.flow.save(ADD);
  expect(w.home.bottles).toHaveLength(3);
});
