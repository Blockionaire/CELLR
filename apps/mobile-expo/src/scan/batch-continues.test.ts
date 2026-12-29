import type {
  AddBottles,
  AddBottlesResult,
  RackUnit,
  ScanResult,
  ScanSessionSummary,
  WineSummary,
} from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient, type RequestOptions } from "../api/client";
import { createBatchWarning, type LeavingBatch } from "../features/account/leaving-batch";
import type { MultipartBody } from "../api/multipart";
import type { LocalPhoto } from "../api/scan";
import { bytesOf, fakePhone } from "../test/fake-batch";
import { nodeCipher } from "../test/fake-copy";
import {
  ADDING_AT_MOST_MS,
  createBatchFlow,
  createBatchStore,
  placeGone,
  SETTLE_MS,
  stateOf,
} from "./batch";
import { wholeFiles } from "./batch-disk";
import { BATCH_LIMIT, refusedHalfway } from "./batch-item";
import {
  CLOCK_BACK_MS,
  createBatchKeep,
  KEEP_AT_MOST_MS,
  KEEP_MS,
  keptBatchKey,
} from "./batch-keep";
import { createKeptBatches, RETRY_MS, type Someone } from "./batch-kept";

/**
 * A BATCH THAT OUTLIVES THE APP, on a phone and a server that both remember what was done: the app is closed at every
 * single step of a batch, each time started again, and the batch finished. Whatever the step: no photo is read twice, no
 * bottle is added twice, and no photo that was on the phone is lost.
 */

const A = { userId: "user-a", householdId: "house-a" };
const KEY = keptBatchKey("staging");
const T = 1_800_000_000_000;

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** CELLR's server, as far as a batch goes: what it was asked before the app was closed it still knows afterwards. */
function fakeServer() {
  /** Photos read in each batch, with what they say. */
  const sessions = new Map<string, Map<string, ScanResult>>();
  /** A person has one open batch at most: starting the next one ends it, as in migration 0060. */
  let open: string | null = null;
  /** How often each photo was read. Every one may cost money. */
  const readings = new Map<string, number>();
  const adds = new Map<string, { body: AddBottles; result: AddBottlesResult | null }>();
  const wines = new Map<string, WineSummary>();
  let bottles = 0;
  const completed: string[] = [];
  const summaries: ScanSessionSummary[] = [];
  /** Every other label is of a wine nobody has yet: two photos of one new wine among them. */
  const labels = ["Alpha", "Beta", "Alpha", "Gamma", "Delta", "Epsilon"];
  const wineOf = (name: string): WineSummary => {
    const known = wines.get(name);
    if (known) return known;
    const wine: WineSummary = {
      id: `wine-${name}`,
      producer: `Domaine ${name}`,
      name,
      type: "red",
      countryCode: "FR",
      region: "Bourgogne",
    };
    wines.set(name, wine);
    return wine;
  };
  const server = {
    sessions,
    readings,
    adds,
    wines,
    completed,
    /** What the app said of them. */
    summaries,
    /** Bottles in the cellar by this batch. */
    get bottles() {
      return bottles;
    },
    /** False: this server keeps no batches. */
    batches: true,
    /** How many photos the app may put in one, and how many the server takes. */
    holds: 20,
    takes: 30,
    /** The household's places. */
    places: [] as RackUnit[],
    /** How many photos may still be read before this person's AI is used up, and for how long it is then. */
    mayRead: Infinity,
    share: "day",
    /** How many batches this household may still start: a policy that lets it try a few (migration 0060). */
    mayStart: Infinity,
    /** The daily clean-up: the answers of batches that are over go. */
    clean() {
      for (const [id, answers] of sessions) if (id !== open) answers.clear();
    },
    /** The person's household has it: only a new wine is made. */
    start() {
      if (!server.batches) return { session: null };
      if (open === null || sessions.get(open)!.size > 0) {
        // refused before the open one is ended
        if (server.mayStart <= 0) throw new ApiError("FORBIDDEN", "", false, null, 403);
        server.mayStart -= 1;
        open = `session-${sessions.size + 1}`;
        sessions.set(open, new Map());
      }
      return { session: { id: open, limit: server.holds, expiresAt: "2030-01-01T00:00:00Z" } };
    },
    read(key: string, session: string | undefined): ScanResult {
      if (session && session !== open)
        throw new ApiError("NOT_FOUND", "that batch is over", false, null, 404);
      const inIt = session ? sessions.get(session)! : null;
      if (inIt && !inIt.has(key) && inIt.size >= server.takes)
        throw new ApiError("CONFLICT", "that batch is full", false, null, 409);
      if (server.mayRead <= 0)
        return { outcome: "unread", reason: "budget", share: server.share } as never;
      server.mayRead -= 1;
      const name = labels[(Number(key.slice(4)) - 1) % labels.length]!;
      readings.set(key, (readings.get(key) ?? 0) + 1);
      const own = name === "Beta" ? [{ wine: wineOf(name), score: 0.97 }] : [];
      const result = {
        image: { id: `image-${key}`, blurColor: null, width: 1200, height: 1600 },
        outcome: own.length > 0 ? "found" : "new",
        facts: {
          producer: `Domaine ${name}`,
          name,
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
        matches: own,
        reason: null,
        labelCorners: null,
      } as unknown as ScanResult;
      if (session) sessions.get(session)!.set(key, result);
      return result;
    },
    items: (id: string) => ({
      status: id === open ? "open" : "expired",
      pending: 0,
      items: [...(sessions.get(id) ?? [])].map(([item, result]) => ({ item, result })),
    }),
    /** `add_bottles_once`: a key adds once, and answers what it added ever after. */
    add(body: AddBottles) {
      const known = adds.get(body.idempotencyKey!);
      // looked at before the same request is answered again, as the real server does
      if (
        body.locationId &&
        (!known || known.body.locationId === body.locationId) &&
        !server.places.some((u) => u.id === body.locationId)
      )
        throw new ApiError("NOT_FOUND", "We couldn't find that place.", false, null, 404);
      if (known?.result) return { ...known.result, replayed: true };
      if (known)
        throw new ApiError("CONFLICT", "These bottles were already added.", false, null, 409);
      const result = {
        wine: [...wines.values()].find((w) => w.id === body.wineId)!,
        vintageId: `vintage-${body.wineId}`,
        year: 2019,
        bottleIds: Array.from({ length: body.quantity }, () => `bottle-${++bottles}`),
        placed: 0,
        unplaced: body.quantity,
        placeLabel: null,
      } satisfies AddBottlesResult;
      adds.set(body.idempotencyKey!, { body, result });
      return result;
    },
    /** How many keys each question was about. */
    asked: [] as number[],
    lookup(keys: string[]) {
      if (keys.length > 30) throw new ApiError("VALIDATION", "too many keys", false, null, 400);
      server.asked.push(keys.length);
      return {
        adds: keys.flatMap((key) =>
          adds.has(key) ? [{ key, result: adds.get(key)!.result }] : [],
        ),
      };
    },
    wine: ({ name }: { name: string }) => wineOf(name),
  };
  return server;
}
type Server = ReturnType<typeof fakeServer>;

/** What outlives the app, and how many steps its life has left. */
function world() {
  const phone = fakePhone();
  const server = fakeServer();
  return {
    phone,
    server,
    clock: T,
    photos: 0,
    offline: false,
    /** The phone is locked while this photo is read: before the server has it, or before its answer is here. */
    lock: null as { key: string; arrived: boolean; back?: boolean } | null,
    /** Requests wait for this. */
    held: undefined as Promise<void> | undefined,
  };
}
type World = ReturnType<typeof world>;

/**
 * The app, started. It lives for `steps` more steps: every change of the phone and every request, which has two (before
 * it arrives, and before its answer does). After that nothing it was doing goes on, as with an app that was closed.
 */
function launch(at: World, steps = Infinity, owner: { userId: string; householdId: string } = A) {
  let left = steps;
  let taken = 0;
  let die = () => {};
  const death = new Promise<void>((resolve) => (die = resolve));
  const app = {
    get dead() {
      return left < 0;
    },
    get taken() {
      return taken;
    },
    unsure: false,
    /** How often a whole photo was opened to be put on the phone. */
    sealed: 0,
    /** What waits for `RETRY_MS`: it comes when the test says so. */
    retries: [] as (() => void)[],
    owner: owner as { userId: string; householdId: string | null },
  };
  const never = new Promise<never>(() => {});
  /** A step: gone on with, or the last thing this app did. */
  const step = async () => {
    left -= 1;
    taken += 1;
    if (left < 0) {
      die();
      await never;
    }
  };
  const alive = async () => void (app.dead && (await never));
  const { storage, disk } = at.phone;
  const keep = createBatchKeep({
    storage: {
      getItem: async (key) => (await alive(), storage.getItem(key)),
      setItem: async (key, value) => (await step(), storage.setItem(key, value)),
      deleteItem: async (key) => (await step(), storage.deleteItem(key)),
    },
    key: KEY,
    files: wholeFiles({
      list: async () => (await alive(), disk.list()),
      has: async (name) => (await alive(), disk.has(name)),
      read: async (name) => (await alive(), disk.read(name)),
      write: async (name, bytes) => (await step(), disk.write(name, bytes)),
      move: async (from, to) => (await step(), disk.move(from, to)),
      delete: async (name) => {
        if (await disk.has(name)) await step();
        await disk.delete(name);
      },
      // one after another, as a folder goes
      clear: async () => {
        for (const name of await disk.list()) {
          await step();
          await disk.delete(name);
        }
        await disk.clear();
      },
    }),
    cipher: nodeCipher,
    now: () => at.clock,
  });
  const request = async (work: () => unknown, options?: RequestOptions): Promise<unknown> => {
    await alive();
    options?.beforeSend?.();
    if (at.offline) throw new ApiError("NETWORK", "no connection", true);
    await at.held;
    await step();
    const answer = JSON.parse(JSON.stringify(work())) as unknown;
    await step();
    return answer;
  };
  const { server } = at;
  const api = {
    generation: () => 1,
    get: (path: string, options?: RequestOptions) =>
      request(() => {
        if (path.endsWith("/items")) return server.items(path.split("/")[2]!);
        if (path === "/racks") return { units: server.places, unplaced: [] };
        throw new Error(`unexpected GET ${path}`);
      }, options),
    post: (path: string, body: never, options?: RequestOptions) =>
      request(() => {
        if (path === "/scan-sessions") return server.start();
        if (path === "/bottles") return server.add(body);
        if (path === "/bottles/lookup") return server.lookup((body as { keys: string[] }).keys);
        if (path === "/wines") return server.wine(body);
        if (path.endsWith("/complete")) {
          server.summaries.push(body);
          return { ended: server.completed.push(path) };
        }
        throw new Error(`unexpected POST ${path}`);
      }, options),
    postMultipart: (_: string, body: MultipartBody, options?: RequestOptions) =>
      request(() => {
        const words = new TextDecoder().decode(body.bytes);
        const field = (name: string) =>
          new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r\\n]*)`).exec(words)?.[1];
        const key = field("sessionItem") ?? `key-${/picture (\d+)/.exec(words)![1]!}`;
        if (at.lock?.key !== key) return server.read(key, field("sessionId"));
        const { arrived, back } = at.lock;
        at.lock = null;
        flow.away();
        if (arrived) server.read(key, field("sessionId"));
        if (back)
          flow.back(); // before the app hears that the request was cut off
        else at.offline = true; // and nothing else goes out either
        throw new ApiError("NETWORK", "the app was suspended", true);
      }, options),
  } as unknown as ApiClient;

  const store = createBatchStore();
  const working = new Map<string, Uint8Array>();
  const files = {
    add: () => undefined,
    read: async (uri: string) => {
      const bytes = working.get(uri);
      if (!bytes) throw new Error(`no such file: ${uri}`);
      return bytes;
    },
    forget: async (photo: LocalPhoto | readonly string[]) => {
      const uris = Array.isArray(photo)
        ? (photo as string[])
        : [(photo as LocalPhoto).uri, (photo as LocalPhoto).thumbUri!];
      for (const uri of uris) working.delete(uri);
    },
  };
  const camera = {
    take: async (): Promise<LocalPhoto> => {
      const n = (at.photos += 1);
      const photo = {
        uri: `file:///${n}.jpg`,
        width: 1200,
        height: 1600,
        thumbUri: `file:///${n}s`,
      };
      working.set(photo.uri, bytesOf(`picture ${n}`));
      working.set(photo.thumbUri, bytesOf(`small ${n}`));
      return photo;
    },
  };
  /** Later comes at once here, and by then that time has passed. */
  const later = (run: () => void, ms: number) => {
    if (ms === RETRY_MS) return void app.retries.push(run);
    setImmediate(() => {
      if (app.dead) return;
      if (ms >= SETTLE_MS) at.clock += ms;
      run();
    });
  };
  const kept = createKeptBatches({
    keep,
    store,
    readFile: (uri) => {
      if (uri.endsWith(".jpg")) app.sealed += 1;
      return files.read(uri);
    },
    forgetFile: (uri) => files.forget([uri]),
    show: async (key, small) => {
      const uri = `file:///list/${key}.jpg`;
      working.set(uri, small);
      return uri;
    },
    who: (): Someone => ({
      userId: app.owner.userId,
      household: { id: app.owner.householdId },
      unsure: app.unsure,
    }),
    now: () => at.clock,
    running: () => at.clock,
    later,
  });
  const changed = vi.fn();
  const waits = vi.fn();
  const flow = createBatchFlow({
    waits,
    api,
    store,
    camera,
    files: files as never,
    newKey: () => `key-${at.photos}`,
    currentUser: () => app.owner.userId,
    currentHousehold: () => app.owner.householdId,
    kept,
    changed,
    now: () => at.clock,
    running: () => at.clock,
    later,
  });
  const idle = async () => {
    // quiet for a while, or closed
    for (let quiet = 0, seen = taken; quiet < 12 && !app.dead; quiet += 1) {
      await turn();
      if (seen !== taken) quiet = 0;
      seen = taken;
    }
  };
  /** Does what the person does, as far as the app gets. */
  const run = async (work: () => Promise<unknown>) => {
    await Promise.race([death, work()]);
    await idle();
  };
  return Object.assign(app, { store, flow, kept, keep, working, changed, waits, run, idle });
}
type App = ReturnType<typeof launch>;

const keysOn = ({ phone }: World) =>
  // (closed while a record was being replaced, the new one still waits for its name)
  [...phone.files.keys()].flatMap((name) => /^(.*)\.photo(\.next)?$/.exec(name)?.[1] ?? []);

/** A batch from its first photo to its end: photos, a correction, one left out, and all added. */
async function wholeBatch(app: App) {
  app.flow.begin(app.owner.userId);
  await app.flow.add("camera");
  await app.idle();
  await app.flow.add("camera");
  await app.flow.add("camera");
  await app.idle();
  await app.flow.add("camera");
  await app.idle();
  app.flow.setDetails("key-2", { quantity: 6, priceCents: 1250, purchasedAt: "2026-12-01" });
  await app.flow.drop("key-4");
  await app.idle();
  await app.flow.save();
  await app.idle();
  await app.flow.end();
}

/** Goes on with what there is, by the taps the screen offers, to the end. */
async function finish(app: App) {
  const there = await app.flow.kept();
  // closed between its key and its own file, while it was being deleted: it reads as one without a key, and says so
  if (there.status === "gone") await app.flow.told();
  if (there.status !== "kept") return there;
  expect(await app.flow.open()).toEqual({ damaged: 0 });
  await app.idle();
  app.flow.resume();
  await app.idle();
  for (const item of app.store.get()?.items ?? []) app.flow.readAgain(item.key);
  await app.idle();
  await app.flow.save();
  await app.idle();
  return there;
}

const once = (server: Server) => {
  for (const [key, times] of server.readings) expect([key, times]).toEqual([key, 1]);
  const added = [...server.adds.values()].reduce((sum, { body }) => sum + body.quantity, 0);
  expect(server.bottles).toBe(added);
};

describe("a batch, with the app closed at every step", () => {
  it("is read once, added once and never lost, wherever it was closed", async () => {
    const whole = world();
    const alive = launch(whole);
    await alive.run(() => wholeBatch(alive));
    once(whole.server);
    expect([...whole.server.adds.keys()].sort()).toEqual(["key-1", "key-2", "key-3"]);
    expect(whole.server.bottles).toBe(8);
    // one wine for the two photos of Alpha, none for Gamma, which was left out
    expect([...whole.server.wines.keys()].sort()).toEqual(["Alpha", "Beta"]);
    expect(whole.phone.empty).toBe(true);
    const steps = alive.taken;
    expect(steps).toBeGreaterThan(40);

    for (let step = 0; step < steps; step += 1) {
      const at = world();
      const first = launch(at, step);
      await first.run(() => wholeBatch(first));
      expect(first.dead).toBe(true);
      const kept = keysOn(at);
      // a photo that was sent to be read is on the phone, unless it was left out or the batch had ended
      if (step < steps - 12)
        for (const key of at.server.readings.keys())
          if (key !== "key-4") expect([step, kept]).toEqual([step, expect.arrayContaining([key])]);

      const second = launch(at);
      await second.run(() => finish(second));
      once(at.server);
      for (const key of kept)
        if (key !== "key-4")
          expect([step, [...at.server.adds.keys()]]).toEqual([step, expect.arrayContaining([key])]);
      const states = (second.store.get()?.items ?? []).map((i) => stateOf(second.store.get()!, i));
      expect([step, states.filter((s) => s !== "saved")]).toEqual([step, []]);

      await second.run(() => second.flow.end());
      expect([step, at.phone.empty]).toEqual([step, true]);
    }
  });

  it("nor when it is closed again at any step of going on", async () => {
    // closed while the second photo was being read, and while the first one was being added
    for (const closed of [15, 22, 38, 45]) {
      const from = async () => {
        const at = world();
        const first = launch(at, closed);
        await first.run(() => wholeBatch(first));
        return at;
      };
      const whole = await from();
      const kept = keysOn(whole);
      const alive = launch(whole);
      await alive.run(() => finish(alive));
      for (let step = 0; step < alive.taken; step += 1) {
        const at = await from();
        const second = launch(at, step);
        await second.run(() => finish(second));
        const third = launch(at);
        await third.run(() => finish(third));
        once(at.server);
        const added = [...at.server.adds.keys()];
        for (const key of kept)
          if (key !== "key-4")
            expect([closed, step, added]).toEqual([closed, step, expect.arrayContaining([key])]);
      }
    }
  });

  it("nor when it takes more than one of the server's batches, wherever it was closed", async () => {
    const small = () => {
      const at = world();
      at.server.holds = 2;
      return at;
    };
    const whole = small();
    const alive = launch(whole);
    await alive.run(() => wholeBatch(alive));
    once(whole.server);
    expect([...whole.server.sessions.values()].map((s) => s.size)).toEqual([2, 2]);
    // said to the last one, as the one before it ended when that was started; and it says what the whole batch came to
    expect(whole.server.completed).toEqual(["/scan-sessions/session-2/complete"]);
    expect(whole.server.summaries).toEqual([
      { winesAdded: 2, bottlesAdded: 8, skipped: 1, failed: 0, photosContributed: 0 },
    ]);
    for (let step = 0; step < alive.taken; step += 1) {
      const at = small();
      const first = launch(at, step);
      await first.run(() => wholeBatch(first));
      const kept = keysOn(at);
      const second = launch(at);
      await second.run(() => finish(second));
      once(at.server);
      const added = [...at.server.adds.keys()];
      for (const key of kept)
        if (key !== "key-4") expect([step, added]).toEqual([step, expect.arrayContaining([key])]);
    }
  });

  it("never reads a photo twice either where the server keeps no batches", async () => {
    for (let step = 0; step < 30; step += 1) {
      const at = world();
      at.server.batches = false;
      const first = launch(at, step);
      await first.run(() => wholeBatch(first));
      const second = launch(at);
      await second.run(() => finish(second));
      once(at.server);
    }
  });
});

describe("150 bottles in one batch", () => {
  const DAY = 86_400_000;
  const NOON = Date.UTC(2027, 0, 30, 12);
  const shoot = async (app: App, n: number) => {
    app.flow.begin("user-a");
    for (let i = 0; i < n; i += 1)
      expect(await app.flow.add("camera")).toEqual({ status: "added" });
    await app.idle();
  };
  const bigOnes = (app: App) =>
    [...app.working.keys()].filter((uri) => uri.endsWith(".jpg") && !uri.includes("/list/"));
  const reads = (app: App) => {
    const count: Record<string, number> = {};
    for (const { read } of app.store.get()!.items) count[read] = (count[read] ?? 0) + 1;
    return count;
  };

  it("are read once and added once each, in batches of the server's of twenty, also when the app is closed halfway", async () => {
    const at = world();
    const app = launch(at);
    at.offline = true;
    await app.run(() => shoot(app, BATCH_LIMIT));
    expect(await app.flow.add("camera")).toEqual({ status: "full" });
    // all of them wait on the phone, each once: sealed, without its working file
    expect(keysOn(at)).toHaveLength(150);
    expect(bigOnes(app)).toEqual([]);
    expect(app.store.get()!.kept).toBe(true);

    at.offline = false;
    const next = launch(at, 700);
    await next.run(() => next.flow.open());
    await next.run(async () => next.flow.resume());
    expect(next.dead).toBe(true);
    const halfway = at.server.readings.size;
    expect(halfway).toBeGreaterThan(20);
    expect(halfway).toBeLessThan(150);

    const last = launch(at);
    at.server.asked.length = 0;
    await last.run(() => last.flow.open());
    expect(at.server.asked).toEqual([30, 30, 30, 30, 30]);
    await last.run(async () => last.flow.resume());
    // the one that was on its way when the app was closed never arrived: the person is asked, and it is read then
    expect(reads(last)).toEqual({ read: 149, failed: 1 });
    await last.run(async () => {
      for (const item of last.store.get()!.items) last.flow.readAgain(item.key);
    });
    expect(reads(last)).toEqual({ read: 150 });
    expect(bigOnes(last)).toEqual([]);
    expect([...at.server.sessions.values()].every((s) => s.size <= 20)).toBe(true);
    await last.run(() => last.flow.save());
    once(at.server);
    expect(at.server.readings.size).toBe(150);
    expect(at.server.bottles).toBe(150);
    await last.run(() => last.flow.end());
    expect(at.phone.empty).toBe(true);
    expect(at.server.summaries).toMatchObject([{ bottlesAdded: 150, skipped: 0 }]);
  });

  it("when the server refuses the next of its batches halfway: what was read is added, and the rest goes on later", async () => {
    const at = world();
    at.server.mayStart = 2;
    const app = launch(at);
    await app.run(() => shoot(app, 45));
    expect(app.store.get()!.stop).toEqual({ reason: "refused" });
    expect(refusedHalfway(app.store.get()!)).toBe(true);
    expect(reads(app)).toEqual({ read: 40, waiting: 5 });
    await app.run(() => app.flow.save());
    once(at.server);
    expect(at.server.bottles).toBe(40);
    // the others are still there, and a try that is refused again changes nothing
    await app.run(async () => app.flow.resume());
    expect(refusedHalfway(app.store.get()!)).toBe(true);
    expect(reads(app)).toEqual({ read: 40, waiting: 5 });

    // closed and opened again it can be tried just as well
    const next = launch(at);
    await next.run(() => next.flow.open());
    await next.run(async () => next.flow.resume());
    expect(refusedHalfway(next.store.get()!)).toBe(true);
    at.server.mayStart = 1;
    await next.run(async () => next.flow.resume());
    await next.run(() => next.flow.save());
    once(at.server);
    expect([at.server.readings.size, at.server.bottles]).toEqual([45, 45]);
  });

  it("refused from the start is something else: there is nothing to add", async () => {
    const at = world();
    at.server.mayStart = 0;
    const app = launch(at);
    await app.run(() => shoot(app, 2));
    expect(app.store.get()!.stop).toEqual({ reason: "refused" });
    expect(refusedHalfway(app.store.get()!)).toBe(false);
    // one filled in by hand was not read either
    app.flow.byHand("key-1");
    expect(app.store.get()!.items[0]!.read).toBe("read");
    expect(refusedHalfway(app.store.get()!)).toBe(false);
  });

  it("when the day's AI is used up: what was read can be added, and the next day it goes on where it was", async () => {
    const at = world();
    at.clock = NOON;
    at.server.mayRead = 45;
    const app = launch(at);
    await app.run(() => shoot(app, 60));
    expect(app.store.get()!.stop).toEqual({ reason: "budget", share: "day", since: NOON });
    expect(reads(app)).toEqual({ read: 45, paused: 1, waiting: 14 });
    // those are added today; the batch stays, for the others
    await app.run(() => app.flow.save());
    expect(at.server.bottles).toBe(45);
    expect(app.store.get()!.stop).toMatchObject({ reason: "budget" });

    // the same evening it still says so, and the server's clean-up goes by in the night
    at.clock = NOON + 6 * 3_600_000;
    const evening = launch(at);
    await evening.run(() => evening.flow.open());
    expect(evening.store.get()!.stop).toEqual({ reason: "budget", share: "day", since: NOON });
    at.server.clean();

    at.clock = NOON + DAY;
    at.server.mayRead = 100;
    const next = launch(at);
    expect(await next.flow.kept()).toMatchObject({ status: "kept", photos: 15 });
    await next.run(() => next.flow.open());
    expect(next.store.get()!.stop).toEqual({ reason: "resumed" });
    expect(at.server.readings.size).toBe(45); // nothing by itself
    await next.run(async () => next.flow.resume());
    await next.run(() => next.flow.save());
    once(at.server);
    expect(at.server.readings.size).toBe(60);
    expect(at.server.bottles).toBe(60);
  });

  it("when the month's is: still said the next day, and over on the 1st", async () => {
    const at = world();
    at.clock = NOON;
    at.server.mayRead = 1;
    at.server.share = "month";
    const app = launch(at);
    await app.run(() => shoot(app, 3));
    const said = { reason: "budget", share: "month", since: NOON };
    expect(app.store.get()!.stop).toEqual(said);
    at.clock = NOON + DAY;
    const next = launch(at);
    await next.run(() => next.flow.open());
    expect(next.store.get()!.stop).toEqual(said);
    at.clock = NOON + 2 * DAY;
    const first = launch(at);
    await first.run(() => first.flow.open());
    expect(first.store.get()!.stop).toEqual({ reason: "resumed" });
  });

  it("goes on by a tap while the app stays open over midnight, too", async () => {
    const at = world();
    at.clock = NOON;
    at.server.mayRead = 1;
    const app = launch(at);
    await app.run(() => shoot(app, 3));
    at.clock = NOON + DAY;
    at.server.mayRead = 10;
    await app.run(async () => app.flow.resume());
    expect(app.store.get()!.stop).toBeNull();
    once(at.server);
    expect(at.server.readings.size).toBe(3);
  });
});

describe("the phone locked while photos are read", () => {
  const five = async (at: World) => {
    const app = launch(at);
    await app.run(async () => {
      app.flow.begin("user-a");
      for (let i = 0; i < 5; i += 1) await app.flow.add("camera");
    });
    return app;
  };
  const reads = (app: App) => app.store.get()!.items.map((i) => i.read);
  const READ = "read";

  it("goes on by itself once the app is back, and the photo that was on its way is asked for, not read again", async () => {
    const at = world();
    at.lock = { key: "key-2", arrived: true };
    const app = await five(at);
    expect(app.store.get()!.stop).toEqual({ reason: "unreached" });
    expect(reads(app)).toEqual([READ, "lost", "waiting", "waiting", "waiting"]);
    at.offline = false;
    await app.run(async () => app.flow.back());
    expect(app.store.get()!.stop).toBeNull();
    expect(reads(app)).toEqual([READ, READ, READ, READ, READ]);
    once(at.server);
    expect(at.server.readings.size).toBe(5);
  });

  it("does so too when the app is back before it hears that the request was cut off", async () => {
    const at = world();
    at.lock = { key: "key-2", arrived: true, back: true };
    const app = await five(at);
    expect(reads(app)).toEqual([READ, READ, READ, READ, READ]);
    once(at.server);
  });

  it("reads the others when that photo never arrived, and leaves that one to a tap", async () => {
    const at = world();
    at.lock = { key: "key-2", arrived: false };
    const app = await five(at);
    at.offline = false;
    await app.run(async () => app.flow.back());
    expect(reads(app)).toEqual([READ, "failed", READ, READ, READ]);
    expect(at.server.readings.size).toBe(4);
    await app.run(async () => app.flow.readAgain("key-2"));
    once(at.server);
    expect(at.server.readings.size).toBe(5);
  });

  it("without a connection on return it stays stopped, and nothing is tried over and over", async () => {
    const at = world();
    at.lock = { key: "key-2", arrived: true };
    const app = await five(at);
    await app.run(async () => app.flow.back());
    expect(app.store.get()!.stop).toEqual({ reason: "unreached" });
    expect(reads(app)).toEqual([READ, "lost", "waiting", "waiting", "waiting"]);
    at.offline = false;
    await app.idle();
    expect(at.server.readings.size).toBe(2);
    await app.run(async () => app.flow.resume());
    once(at.server);
    expect(at.server.readings.size).toBe(5);
  });

  it("changes nothing for what stopped for another reason", async () => {
    const at = world();
    at.server.mayRead = 2;
    const app = await five(at);
    expect(app.store.get()!.stop).toMatchObject({ reason: "budget" });
    at.server.mayRead = 10;
    app.flow.away();
    await app.run(async () => app.flow.back());
    expect(at.server.readings.size).toBe(2);

    // nor for a connection that was lost with the app in front
    const other = world();
    other.offline = true;
    const there = await five(other);
    other.offline = false;
    there.flow.away();
    await there.run(async () => there.flow.back());
    expect(there.store.get()!.stop).toEqual({ reason: "unreached" });
    expect(other.server.readings.size).toBe(0);
  });
});

/** A batch of two photos, read and checked, one of them of six bottles; the app was closed in rest. */
async function twoRead(at = world()) {
  const app = launch(at);
  await app.run(async () => {
    app.flow.begin("user-a");
    await app.flow.add("camera");
    await app.flow.add("camera");
    await app.idle();
    app.flow.setDetails("key-1", { quantity: 6, priceCents: null, purchasedAt: null });
  });
  return { at, app };
}

describe("going on with a batch", () => {
  it("says how much there is, and shows it all as it was, pictures included", async () => {
    const { at, app } = await twoRead();
    expect(app.store.get()!.kept).toBe(true);
    const next = launch(at);
    expect(await next.flow.kept()).toEqual({
      status: "kept",
      startedAt: T,
      photos: 2,
      bottles: 7,
    });
    expect(await next.flow.open()).toEqual({ damaged: 0 });
    const { items, counter, sessionId, stop, kept } = next.store.get()!;
    expect({ counter, sessionId, stop, kept }).toEqual({
      counter: 2,
      sessionId: "session-1",
      stop: null,
      kept: true,
    });
    expect(items.map((i) => [i.n, i.quantity, i.choice?.wine.name])).toEqual([
      [1, 6, "Alpha"],
      [2, 1, "Beta"],
    ]);
    expect(next.working.get(items[0]!.thumbUri!)).toEqual(bytesOf("small 1"));
    // it is the batch now: there is no other to ask about, and another photo joins it
    expect(await next.flow.kept()).toEqual({ status: "none" });
    await next.run(() => next.flow.add("camera"));
    expect(next.store.get()!.items.map((i) => i.n)).toEqual([1, 2, 3]);
    expect(at.server.sessions.size).toBe(1);
  });

  it("sends no photo by itself: those not read yet wait for a tap", async () => {
    const at = world();
    const first = launch(at);
    at.offline = true;
    await first.run(async () => {
      first.flow.begin("user-a");
      await first.flow.add("camera");
      await first.flow.add("camera");
    });
    at.offline = false;
    const next = launch(at);
    await next.run(() => next.flow.open());
    expect(at.server.readings.size).toBe(0);
    expect(next.store.get()!.stop).toEqual({ reason: "resumed" });
    expect(next.store.get()!.items.map((i) => i.read)).toEqual(["waiting", "waiting"]);
    await next.run(async () => next.flow.resume());
    expect([...at.server.readings]).toEqual([
      ["key-1", 1],
      ["key-2", 1],
    ]);
  });

  it("shows what went in right before the app was closed as added, and never adds it again", async () => {
    const { at } = await twoRead();
    // it arrived, and the phone never heard
    at.server.wine({ name: "Alpha" });
    at.server.add({ wineId: "wine-Alpha", quantity: 6, idempotencyKey: "key-1" } as AddBottles);
    const next = launch(at);
    await next.run(() => next.flow.open());
    const states = () => next.store.get()!.items.map((i) => stateOf(next.store.get()!, i));
    expect(states()).toEqual(["saved", "found"]);
    expect(next.changed).toHaveBeenCalledWith("user-a");
    await next.run(() => next.flow.save());
    expect(states()).toEqual(["saved", "saved"]);
    expect(at.server.bottles).toBe(7);
  });

  it("opened again with a place that was deleted since: everything is there, and nothing is sent to it", async () => {
    const { at, app } = await twoRead();
    const cellar = {
      id: "rack-a",
      label: "Cellar",
      kind: "rack",
      rows: 2,
      cols: 6,
      capacity: 12,
      used: 0,
      free: 12,
      bottles: [],
    } as RackUnit;
    at.server.places = [cellar];
    const there = { kind: "unit", locationId: "rack-a", label: "Cellar" } as const;
    await app.run(async () => {
      app.flow.confirm("key-1", true);
      app.flow.confirm("key-2", true);
      app.flow.setPlaceForAll(there);
    });
    // refused once, and the app closed: what it was refused for is kept with the photo
    at.server.places = [];
    await app.run(() => app.flow.save([cellar]));
    const next = launch(at);
    await next.run(() => next.flow.open());
    const { items } = next.store.get()!;
    expect(items.map((i) => [i.read, i.place, i.quantity])).toEqual([
      ["read", there, 6],
      ["read", there, 1],
    ]);
    expect(items.map((i) => placeGone(i.saveError))).toEqual(["place", null]);
    // over the places as they are now: nothing leaves the phone
    const sent = vi.spyOn(at.server, "add");
    await next.run(() => next.flow.save([]));
    expect(sent).not.toHaveBeenCalled();
    // over the places as they were (a saved copy): one add finds out again, and the other waits
    await next.run(() => next.flow.save([cellar]));
    expect(sent).toHaveBeenCalledTimes(1);
    await next.run(() => next.flow.save([cellar]));
    expect(sent).toHaveBeenCalledTimes(1);
    expect(at.server.bottles).toBe(0);
    next.flow.setPlaceForAll({ kind: "none" });
    await next.run(() => next.flow.save([cellar]));
    expect(next.store.get()!.items.map((i) => stateOf(next.store.get()!, i))).toEqual([
      "saved",
      "saved",
    ]);
    expect(at.server.bottles).toBe(7);
    expect([...at.server.readings.values()]).toEqual([1, 1]);
  });

  it("closed while an add was on its way, and its place deleted since: the add is given its time before it is let go", async () => {
    const { at, app } = await twoRead();
    await app.run(async () => {
      app.flow.confirm("key-2", true);
      app.flow.setPlaceFor("key-2", { kind: "unit", locationId: "rack-a", label: "Cellar" });
      await app.flow.drop("key-1");
    });
    const cellar = { id: "rack-a", label: "Cellar", rows: 2, cols: 6, bottles: [] } as never;
    at.offline = true;
    await app.run(() => app.flow.save([cellar]));
    at.offline = false;
    const next = launch(at);
    await next.run(() => next.flow.open());
    const state = () => stateOf(next.store.get()!, next.store.get()!.items[1]!);
    expect(state()).toBe("unsure");
    await next.run(() => next.flow.save([]));
    expect(state()).toBe("unsure");
    at.clock += ADDING_AT_MOST_MS;
    await next.run(() => next.flow.save([]));
    expect(state()).toBe("notSaved");
    next.flow.setPlaceFor("key-2", { kind: "none" });
    await next.run(() => next.flow.save([]));
    expect(state()).toBe("saved");
    expect(at.server.bottles).toBe(1);
  });

  it("on a phone put back from its own older back-up: what went in since is not read again", async () => {
    const at = world();
    at.offline = true;
    const first = launch(at);
    await first.run(async () => {
      first.flow.begin("user-a");
      await first.flow.add("camera");
      await first.flow.add("camera");
      await first.flow.add("camera");
    });
    at.offline = false;
    const backup = { items: [...at.phone.items], files: [...at.phone.files] };
    // the first two are read and added after it, and the second one's bottle is taken out again
    const then = launch(at);
    await then.run(() => then.flow.open());
    await then.run(() => then.flow.drop("key-3"));
    await then.run(async () => then.flow.resume());
    await then.run(() => then.flow.save());
    expect([...at.server.adds.keys()]).toEqual(["key-1", "key-2"]);
    at.server.adds.get("key-2")!.result = null;
    await then.run(() => then.flow.end());
    for (const [key, value] of backup.items) at.phone.items.set(key, value);
    for (const [name, bytes] of backup.files) at.phone.files.set(name, bytes);

    // the server cannot be asked: nothing is read before it was
    const next = launch(at);
    at.offline = true;
    await next.run(() => next.flow.open());
    await next.run(async () => next.flow.resume());
    expect(next.store.get()!.stop).toEqual({ reason: "unreached" });
    at.offline = false;
    await next.run(async () => next.flow.resume());
    const states = () => next.store.get()!.items.map((i) => stateOf(next.store.get()!, i));
    expect(states()).toEqual(["saved", "unclear", "found"]);
    expect([...at.server.readings]).toEqual([
      ["key-1", 1],
      ["key-2", 1],
      ["key-3", 1],
    ]);
    // their photos have nothing left to be read for, and it is all the same after another start
    const again = launch(at);
    await again.run(() => again.flow.open());
    expect(again.store.get()!.items.map((i) => stateOf(again.store.get()!, i))).toEqual(states());
    expect([...at.phone.files.keys()].filter((name) => name.endsWith(".full"))).toEqual([]);
    expect(again.store.get()!.stop).toBeNull();
  });

  it("and with nothing left to read, there is no question about reading either", async () => {
    const at = world();
    at.offline = true;
    const first = launch(at);
    await first.run(async () => {
      first.flow.begin("user-a");
      await first.flow.add("camera");
    });
    at.offline = false;
    at.server.wine({ name: "Alpha" });
    at.server.add({ wineId: "wine-Alpha", quantity: 1, idempotencyKey: "key-1" } as AddBottles);
    const next = launch(at);
    await next.run(() => next.flow.open());
    expect(next.store.get()!.stop).toBeNull();
    expect(stateOf(next.store.get()!, next.store.get()!.items[0]!)).toBe("saved");
    expect(at.server.readings.size).toBe(0);
  });

  it("is opened once by two taps", async () => {
    const { at } = await twoRead();
    const next = launch(at);
    const [one, two] = await Promise.all([next.flow.open(), next.flow.open()]);
    expect([one, two]).toEqual([{ damaged: 0 }, { damaged: 0 }]);
    await next.run(() => next.flow.add("camera"));
    // the batch on screen is the one the phone writes for
    expect(next.store.get()!.kept).toBe(true);
    expect(keysOn(at)).toHaveLength(3);
    const third = launch(at);
    const both = await Promise.all([third.kept.open(1), third.kept.open(2)]);
    expect(both.map((opened) => opened !== null)).toEqual([true, false]);
  });

  it("says so when bottles went in and were taken out of the cellar since: they are not added again", async () => {
    const { at } = await twoRead();
    at.server.adds.set("key-1", { body: { quantity: 0 } as AddBottles, result: null });
    const next = launch(at);
    await next.run(() => next.flow.open());
    expect(stateOf(next.store.get()!, next.store.get()!.items[0]!)).toBe("unclear");
    await next.run(() => next.flow.save());
    expect(at.server.adds.get("key-1")!.result).toBeNull();
    expect([...at.server.adds.keys()]).toEqual(["key-1", "key-2"]);
  });

  it("works without a connection, and asks the server once there is one", async () => {
    const { at } = await twoRead();
    at.server.wine({ name: "Alpha" });
    at.server.add({ wineId: "wine-Alpha", quantity: 6, idempotencyKey: "key-1" } as AddBottles);
    at.offline = true;
    const next = launch(at);
    next.unsure = true; // a saved copy says which household it is
    await next.run(() => next.flow.open());
    expect(next.store.get()!.items).toHaveLength(2);
    expect(next.store.get()!.items[0]!.saved).toBeNull();
    at.offline = false;
    await next.run(async () => next.flow.resume());
    expect(next.store.get()!.items[0]!.saved).not.toBeNull();
  });

  it("reads nothing while the server will not say what went in, and says that, not that it was unreachable", async () => {
    for (const [status, reason] of [
      [429, "unchecked"],
      [403, "unchecked"],
      [500, "unreached"],
      [null, "unreached"],
    ] as const) {
      const at = world();
      at.offline = true; // photographed without a connection: none was read
      const first = launch(at);
      await first.run(async () => {
        first.flow.begin("user-a");
        await first.flow.add("camera");
      });
      at.offline = false;
      const lookup = at.server.lookup;
      at.server.lookup = () => {
        throw new ApiError("RATE_LIMITED", "no", true, null, status);
      };
      const next = launch(at);
      await next.run(() => next.flow.open());
      await next.run(async () => next.flow.resume());
      expect(next.store.get()!.stop).toEqual({ reason });
      expect(at.server.readings.size).toBe(0);
      at.server.lookup = lookup;
      await next.run(async () => next.flow.resume());
      expect(next.store.get()!.stop).toBeNull();
      expect(at.server.readings.size).toBe(1);
    }
  });

  it("deletes it when the person chooses that, and when nothing is left to do in it", async () => {
    const { at } = await twoRead();
    const next = launch(at);
    await next.flow.discardKept();
    expect(at.phone.empty).toBe(true);
    expect(await next.flow.kept()).toEqual({ status: "none" });

    const done = await twoRead();
    await done.app.run(() => done.app.flow.save());
    expect(done.at.phone.empty).toBe(false); // on screen still
    const later = launch(done.at);
    expect(await later.flow.kept()).toEqual({ status: "none" });
    expect(done.at.phone.empty).toBe(true);
  });
});

describe("what the phone cannot do", () => {
  it("full: the batch goes on in memory and says so, and what is not on the phone cannot be read twice", async () => {
    const at = world();
    at.phone.failing.write = true;
    const app = launch(at);
    await app.run(async () => {
      app.flow.begin("user-a");
      await app.flow.add("camera");
    });
    expect(app.store.get()!.kept).toBe(false);
    expect(app.store.get()!.items[0]!.read).toBe("read");
    // there is room again: kept from the next change on
    at.phone.failing.write = false;
    await app.run(() => app.flow.add("camera"));
    expect(app.store.get()!.kept).toBe(true);
    expect(keysOn(at).sort()).toEqual(["key-1", "key-2"]);
  });

  it("full: what failed is tried again with a new photo or after a while, not at every change", async () => {
    const at = world();
    const app = launch(at);
    at.phone.failing.write = true;
    await app.run(async () => {
      app.flow.begin("user-a");
      await app.flow.add("camera");
      await app.flow.add("camera");
    });
    const tried = app.sealed;
    for (let quantity = 1; quantity <= 12; quantity += 1) {
      app.flow.setDetails("key-1", { quantity, priceCents: null, purchasedAt: null });
      await app.idle();
    }
    expect(app.sealed).toBe(tried);
    expect(app.store.get()!.kept).toBe(false);
    expect(app.retries).toHaveLength(1);
    // still full after a while: once more, and then a while again
    await app.run(async () => app.retries.shift()!());
    expect(app.sealed - tried).toBeLessThanOrEqual(2);
    expect(app.retries).toHaveLength(1);
    at.phone.failing.write = false;
    await app.run(async () => app.retries.shift()!());
    expect(app.store.get()!.kept).toBe(true);
    expect(keysOn(at).sort()).toEqual(["key-1", "key-2"]);
    expect(app.retries).toEqual([]);
    const next = launch(at);
    await next.flow.open();
    expect(next.store.get()!.items[0]!.quantity).toBe(12);
  });

  it("slow: however much changes meanwhile, one more round of writing follows", async () => {
    const { at, app } = await twoRead();
    let on = () => {};
    const held = new Promise<void>((resolve) => (on = resolve));
    const { write } = at.phone.disk;
    let writes = 0;
    at.phone.disk.write = async (name, bytes) => {
      writes += 1;
      await held;
      return write(name, bytes);
    };
    for (let quantity = 1; quantity <= 12; quantity += 1) {
      app.flow.setDetails("key-1", { quantity, priceCents: null, purchasedAt: null });
      void app.kept.written();
      await turn();
    }
    on();
    await app.run(() => app.kept.written());
    // (the photo's record and the batch's own, twice)
    expect(writes).toBeLessThanOrEqual(4);
    const next = launch(at);
    await next.flow.open();
    expect(next.store.get()!.items[0]!.quantity).toBe(12);
  });

  it("full once a photo is on it, before that it is read: it is taken off the phone before it is sent", async () => {
    const at = world();
    let answer = () => {};
    at.held = new Promise((resolve) => (answer = resolve));
    const app = launch(at);
    await app.run(async () => {
      app.flow.begin("user-a");
      await app.flow.add("camera");
    });
    expect(keysOn(at)).toEqual(["key-1"]);
    expect(at.server.readings.size).toBe(0);
    // no room for the note in which batch it is sent
    at.phone.failing.write = true;
    await app.run(async () => answer());
    expect(at.server.readings.get("key-1")).toBe(1);
    expect(keysOn(at)).toEqual([]);
  });

  it("full while photos wait: their only copy is not deleted, so none is sent, and the batch says why", async () => {
    const at = world();
    const app = launch(at);
    at.offline = true;
    await app.run(async () => {
      app.flow.begin("user-a");
      await app.flow.add("camera");
    });
    // on the phone once: sealed, and its working file is gone
    expect(keysOn(at)).toEqual(["key-1"]);
    expect([...app.working.keys()]).toEqual(["file:///1s"]);
    at.offline = false;
    at.phone.failing.write = at.phone.failing.delete = true;
    await app.run(async () => app.flow.resume());
    expect(at.server.readings.size).toBe(0);
    expect(app.store.get()!.stop).toEqual({ reason: "device" });
    expect(app.store.get()!.items[0]!.read).toBe("waiting");
    at.phone.failing.write = at.phone.failing.delete = false;
    await app.run(async () => app.flow.resume());
    expect(at.server.readings.get("key-1")).toBe(1);
    expect(keysOn(at)).toEqual(["key-1"]);
  });

  it("full after it was opened again: the only copy of a photo is not deleted, so it is not sent", async () => {
    const at = world();
    at.offline = true;
    const app = launch(at);
    await app.run(async () => {
      app.flow.begin("user-a");
      await app.flow.add("camera");
    });
    at.offline = false;
    const next = launch(at);
    await next.run(() => next.flow.open());
    at.phone.failing.write = true;
    await next.run(async () => next.flow.resume());
    expect(at.server.readings.size).toBe(0);
    expect(next.store.get()!.stop).toEqual({ reason: "device" });
    at.phone.failing.write = false;
    await next.run(async () => next.flow.resume());
    expect(at.server.readings.get("key-1")).toBe(1);
  });
});

describe("whose it is", () => {
  it("is gone for anyone else, also when they never open the scanner", async () => {
    const { at } = await twoRead();
    const next = launch(at, Infinity, { userId: "user-b", householdId: "house-a" });
    // the first answer of `GET /me`
    expect(await next.flow.scopeChanged("user-b", "house-a")).toBe(false);
    expect(at.phone.empty).toBe(true);
    expect(await next.flow.kept()).toEqual({ status: "none" });
    expect(await next.flow.open()).toBeNull();
  });

  it("goes with the batch in memory when someone else signs in", async () => {
    const { at, app } = await twoRead();
    app.owner = { userId: "user-b", householdId: "house-a" };
    expect(await app.flow.scopeChanged("user-b", "house-a")).toBe(true);
    expect(app.store.get()).toBeNull();
    expect(at.phone.empty).toBe(true);
  });

  it("in another household: never shown there, and only gone once the person was told how much it was", async () => {
    const { at, app } = await twoRead();
    // switched while the batch is on screen
    app.owner = { userId: "user-a", householdId: "house-b" };
    expect(await app.flow.scopeChanged("user-a", "house-b")).toBe(true);
    expect(app.store.get()).toBeNull();
    const told = { status: "household", photos: 2, bottles: 7 };
    expect(await app.flow.kept()).toEqual(told);
    expect(await app.flow.open()).toBeNull();
    // and at the next start as well, until it is read
    const next = launch(at, Infinity, { userId: "user-a", householdId: "house-b" });
    await next.flow.scopeChanged("user-a", "house-b");
    expect(await next.flow.kept()).toEqual(told);
    expect(await next.flow.open()).toBeNull();
    // a batch of this household is not kept as long as that one is, and does not take it along
    await next.run(async () => {
      next.flow.begin("user-a");
      await next.flow.add("camera");
      await next.idle();
      expect(next.store.get()!.kept).toBe(false);
      await next.flow.end();
    });
    expect(await next.flow.kept()).toEqual(told);
    await next.flow.discardKept();
    expect(at.phone.empty).toBe(true);
    expect(await next.flow.kept()).toEqual({ status: "none" });
  });

  it("back in its own household it goes on, with nothing read twice", async () => {
    const { at, app } = await twoRead();
    app.owner = { userId: "user-a", householdId: "house-b" };
    await app.flow.scopeChanged("user-a", "house-b");
    app.owner = { userId: "user-a", householdId: "house-a" };
    await app.flow.scopeChanged("user-a", "house-a");
    await app.run(() => finish(app));
    once(at.server);
    expect(at.server.bottles).toBe(7);
  });

  it("is left alone, and not mentioned, while only a saved copy names another household", async () => {
    const { at } = await twoRead();
    const next = launch(at, Infinity, { userId: "user-a", householdId: "house-b" });
    next.unsure = true;
    expect(await next.flow.kept()).toEqual({ status: "none" });
    expect(await next.flow.open()).toBeNull();
    expect(keysOn(at)).toHaveLength(2);
  });

  it("too old, or the clock put back, while it is open: no waiting photo is lost, and the screen says it will not outlive the app", async () => {
    for (const clock of [T + KEEP_AT_MOST_MS + 1, T - CLOCK_BACK_MS - 1]) {
      const at = world();
      const app = launch(at);
      at.offline = true;
      await app.run(async () => {
        app.flow.begin("user-a");
        for (let i = 0; i < 3; i += 1) await app.flow.add("camera");
      });
      expect(app.store.get()!.kept).toBe(true);
      // their only copies are the sealed ones
      expect([...app.working.keys()].filter((uri) => /^file:...\d+.jpg$/.test(uri))).toEqual([]);
      at.clock = clock;
      await app.run(() => app.flow.add("camera"));
      expect(app.store.get()!.kept).toBe(false);
      expect(keysOn(at)).toHaveLength(4);
      at.offline = false;
      await app.run(async () => app.flow.resume());
      await app.run(() => app.flow.save());
      once(at.server);
      expect([at.server.readings.size, at.server.bottles]).toEqual([4, 4]);
      await app.run(() => app.flow.end());
      expect(at.phone.empty).toBe(true);
    }
  });

  it("too old while it was open: gone at the next start, and said", async () => {
    const { at, app } = await twoRead();
    at.clock += KEEP_AT_MOST_MS + 1;
    await app.run(() => app.flow.add("camera"));
    expect(keysOn(at)).toHaveLength(3);
    expect(await launch(at).flow.kept()).toEqual({ status: "gone", why: "old" });
    expect(at.phone.files.size).toBe(0);
  });

  it("open when another household becomes active: it is dropped here, and the app is told there is something to say", async () => {
    const { app } = await twoRead();
    app.owner = { userId: "user-a", householdId: "house-b" };
    await app.flow.scopeChanged("user-a", "house-b");
    expect(app.store.get()).toBeNull();
    expect(app.waits.mock.calls).toEqual([["user-a"]]);
  });

  it("is not opened when the household changes while it is", async () => {
    const { at } = await twoRead();
    const next = launch(at);
    const opening = next.flow.open();
    next.owner = { userId: "user-a", householdId: "house-b" };
    expect(await opening).toBeNull();
    expect(next.store.get()).toBeNull();
    expect(next.working.size).toBe(0);
  });
});

describe("a household left in this app, after the warning", () => {
  const elsewhere = { userId: "user-a", householdId: "house-b" };

  it("says how much would be lost, of a batch in memory and of a kept one, and only of that household's", async () => {
    const { at, app } = await twoRead();
    const of = { ...A, photos: 2, bottles: 7, onDevice: T };
    expect(await app.flow.unfinished("house-a")).toEqual({ ...of, inMemory: 1 });
    expect(await app.flow.unfinished("house-b")).toBeNull();
    const next = launch(at);
    expect(await next.flow.unfinished("house-a")).toEqual({ ...of, inMemory: null });
    expect(await next.flow.unfinished("house-b")).toBeNull();
    // of a household that is not the active one: to leave it takes its batch as well
    expect(await launch(at, Infinity, elsewhere).flow.unfinished("house-a")).toMatchObject({
      bottles: 7,
    });
    // asking changed nothing
    expect(keysOn(at)).toHaveLength(2);
    await app.run(() => app.flow.save());
    expect(await app.flow.unfinished("house-a")).toBeNull();
  });

  it("deletes the batch of that household, in memory or kept, and no other", async () => {
    for (const inMemory of [true, false]) {
      const { at, app: first } = await twoRead();
      const app = inMemory ? first : launch(at);
      const which = (await app.flow.unfinished("house-a"))!;
      for (const other of [
        { ...which, userId: "user-b" },
        { ...which, inMemory: 99, onDevice: T - 1 },
      ])
        await app.flow.abandon(other);
      if (!inMemory) await app.flow.abandon({ ...which, householdId: "house-b" });
      expect(keysOn(at)).toHaveLength(2);
      expect(app.store.get() !== null).toBe(inMemory);
      await app.flow.abandon(which);
      expect(app.store.get()).toBeNull();
      expect(at.phone.empty).toBe(true);
      if (inMemory) expect(app.working.size).toBe(0);
      app.owner = elsewhere;
      await app.flow.scopeChanged("user-a", "house-b");
      expect(await app.flow.kept()).toEqual({ status: "none" });
    }
  });

  it("closed at any step of that: it is gone, or said to be of another household, and never opened there", async () => {
    let done = false;
    for (let steps = 0; !done; steps += 1) {
      const { at } = await twoRead();
      const app = launch(at, steps, elsewhere);
      await app.run(async () => {
        await app.flow.abandon((await app.flow.unfinished("house-a"))!);
      });
      done = !app.dead;
      const next = launch(at, Infinity, elsewhere);
      await next.flow.scopeChanged("user-a", "house-b");
      const there = await next.flow.kept();
      if (there.status === "gone")
        expect(there.why).toBe("restored"); // between its key and its own file
      else expect(["none", "household"]).toContain(there.status);
      expect(await next.flow.open()).toBeNull();
      if (there.status !== "household") expect(keysOn(at)).toEqual([]);
    }
  });

  it("of a newer app: not counted, and not deleted", async () => {
    const { at } = await twoRead();
    const item = JSON.parse(at.phone.items.get(KEY)!) as Record<string, unknown>;
    at.phone.items.set(KEY, JSON.stringify({ ...item, v: 99 }));
    const next = launch(at);
    expect(await next.flow.unfinished("house-a")).toBeNull();
    await next.flow.abandon({ ...A, photos: 2, bottles: 7, inMemory: null, onDevice: T });
    expect(keysOn(at)).toHaveLength(2);
  });

  /** Warned about what is there now, as the screens of the households do, and gone on with. */
  const warned = async (app: App, household = "house-a") => {
    let leaving: LeavingBatch | null = null;
    await createBatchWarning()({
      batch: app.flow,
      householdId: household,
      current: () => true,
      always: false,
      ask: (_, yes) => yes(),
      then: (batch) => (leaving = batch),
    });
    return leaving as unknown as LeavingBatch;
  };
  const another = async (at: World, app: App) => {
    at.clock += 60_000;
    await app.run(async () => {
      expect(app.flow.begin("user-a")).not.toBeNull();
      await app.flow.add("camera");
    });
  };

  it("replaced while the request was on its way: the new batch of the same household stays", async () => {
    for (const inMemory of [true, false]) {
      const { at, app: first } = await twoRead();
      const app = inMemory ? first : launch(at);
      const leaving = await warned(app);
      expect(leaving.left?.bottles).toBe(7);
      await app.run(async () => {
        if (inMemory) await app.flow.end();
        else await app.flow.discardKept();
      });
      await another(at, app);
      expect(keysOn(at)).toEqual(["key-3"]);
      await app.run(() => leaving.gone());
      expect(app.store.get()?.items.map((i) => i.key)).toEqual(["key-3"]);
      expect(keysOn(at)).toEqual(["key-3"]);
    }
  });

  it("opened while the request was on its way: it is still the batch they were told of, and goes", async () => {
    const { at } = await twoRead();
    const app = launch(at);
    const leaving = await warned(app);
    await app.run(() => app.flow.open());
    await app.run(() => leaving.gone());
    expect(app.store.get()).toBeNull();
    expect(at.phone.empty).toBe(true);
  });

  it("the same household active after all (an invite code of one's own): the batch stays", async () => {
    const { at, app } = await twoRead();
    const leaving = await warned(app);
    await app.run(() => leaving.switching(async () => ({ me: { activeHouseholdId: "house-a" } })));
    expect(app.store.get()?.items).toHaveLength(2);
    expect(keysOn(at)).toHaveLength(2);
    await app.run(() => leaving.switching(async () => ({ me: { activeHouseholdId: "house-b" } })));
    expect(app.store.get()).toBeNull();
    expect(at.phone.empty).toBe(true);
  });

  it("kept for one household, with another's in memory: each is counted and deleted for its own", async () => {
    const { at } = await twoRead();
    const app = launch(at, Infinity, elsewhere);
    await another(at, app); // not kept: the one of house-a has the place
    expect(app.store.get()).toMatchObject({ householdId: "house-b", kept: false });
    expect(await app.flow.unfinished("house-a")).toMatchObject({
      bottles: 7,
      inMemory: null,
      onDevice: T,
    });
    expect(await app.flow.unfinished("house-b")).toMatchObject({ bottles: 1, onDevice: null });

    await app.run(async () => (await warned(app, "house-a")).gone());
    expect(app.store.get()?.items).toHaveLength(1);
    await app.run(async () => (await warned(app, "house-b")).gone());
    expect(app.store.get()).toBeNull();
    expect(at.phone.empty).toBe(true);
  });
});

describe("a batch that is not there any more", () => {
  it("is said until it was read, and why: too old, or the clock put back", async () => {
    for (const [passed, why] of [
      [KEEP_MS + 1, "old"],
      [-CLOCK_BACK_MS - 60_000, "clock"],
    ] as const) {
      const { at } = await twoRead();
      at.clock += passed;
      const next = launch(at);
      await next.flow.scopeChanged("user-a", "house-a"); // the app's start finds it, and nobody was told yet
      expect(at.phone.files.size).toBe(0);
      // that app is closed again before Bulk Scan was opened: what stays is for whom, and why
      expect([...at.phone.items.values()]).toEqual([
        JSON.stringify({ v: 1, userId: "user-a", gone: why }),
      ]);
      await launch(at).flow.scopeChanged("user-a", "house-a");
      const third = launch(at);
      // said, and the app closed before they tapped OK: it is said again
      for (const app of [third, third, launch(at)])
        expect(await app.flow.kept()).toEqual({ status: "gone", why });
      await third.flow.told();
      expect(await third.flow.kept()).toEqual({ status: "none" });
      expect(at.phone.empty).toBe(true);
      expect(await launch(at).flow.kept()).toEqual({ status: "none" });
    }
  });

  it("is not said to anyone else, and they leave nothing of it", async () => {
    const { at } = await twoRead();
    at.clock += KEEP_MS + 1;
    await launch(at).flow.scopeChanged("user-a", "house-a");
    const b = launch(at, Infinity, { userId: "user-b", householdId: "house-b" });
    expect(await b.flow.kept()).toEqual({ status: "none" });
    expect(at.phone.empty).toBe(true);
  });

  it("came with a back-up to another phone, without its key: gone, and said", async () => {
    const { at } = await twoRead();
    at.phone.items.clear();
    const next = launch(at);
    await next.flow.scopeChanged("user-a", "house-a");
    const later = launch(at);
    expect(await later.flow.kept()).toEqual({ status: "gone", why: "restored" });
    await later.flow.told();
    expect(at.phone.empty).toBe(true);
    expect(await later.flow.kept()).toEqual({ status: "none" });
  });

  it("is still said after a batch that was begun before it was read: that one is not kept, and says so", async () => {
    const { at } = await twoRead();
    at.clock += KEEP_MS + 1;
    const next = launch(at);
    await next.run(async () => {
      next.flow.begin("user-a");
      await next.flow.add("camera");
      await next.idle();
      expect(next.store.get()!.kept).toBe(false);
      await next.flow.end();
    });
    expect(await launch(at).flow.kept()).toEqual({ status: "gone", why: "old" });
  });

  it("of a newer app stays there: a new batch is not kept, and does not take it along when it ends", async () => {
    const { at } = await twoRead();
    const item = JSON.parse(at.phone.items.get(KEY)!) as Record<string, unknown>;
    at.phone.items.set(KEY, JSON.stringify({ ...item, v: 99 }));
    const before = [...at.phone.files];
    const next = launch(at);
    expect(await next.flow.kept()).toEqual({ status: "newer" });
    await next.run(async () => {
      next.flow.begin("user-a");
      await next.flow.add("camera");
      await next.idle();
      expect(next.store.get()!.kept).toBe(false);
      await next.flow.end();
    });
    expect([...at.phone.files]).toEqual(before);
    expect(at.phone.items.size).toBe(1);
  });
});
