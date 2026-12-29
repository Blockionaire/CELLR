import {
  AddBottlesSchema,
  ScanSessionSummarySchema,
  type AddBottles,
  type AddBottlesResult,
  type RackUnit,
  type ScanResult,
  type WineSummary,
} from "@cellr/domain";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ApiError, PersonChangedError, type ApiClient, type RequestOptions } from "../api/client";
import type { MultipartBody } from "../api/multipart";
import type { LocalPhoto } from "../api/scan";
import { deferred, fakeFiles, fakeWipeParts } from "../test/fakes";
import { wipeCleaners } from "../wipe";
import {
  ADDING_AT_MOST_MS,
  bottlesNowOf,
  canFillIn,
  canReadAgain,
  countOf,
  createBatchFlow,
  createBatchStore,
  placeChangeable,
  placeGone,
  planItemsOf,
  nearOf,
  quickLookOf,
  sameWineAs,
  savable,
  ready,
  sessionSummaryOf,
  READING_AT_MOST_MS,
  SETTLE_MS,
  stateOf,
  workedOutOf,
  summaryOf,
  type Batch,
} from "./batch";
import { BATCH_LIMIT } from "./batch-item";
import { placesLeft, planPlaces } from "./batch-places";
import { dotOf } from "../features/add/tray";
import { createFinder } from "../features/add/viewfinder-model";
import type { AiConsentGate, ConsentAnswer } from "./consent-gate";
import type { PhotoSource, TakenFile, Viewfinder } from "./flow";
import { createPhotoFileRegistry } from "./photo-files";
import { whyOf } from "./review";

const SESSION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SESSION_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const IMAGE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const HOME = "household-a";
const RACK = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const RACK_B = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
/** Lets every step on its way run to its end (a batch reads its photos one after another). */
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const key = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A place of the household (`GET /racks`): 2 shelves of 3, with bottles on `taken`. */
const rack = (
  taken: { row: number; col: number }[] = [],
  id = RACK,
  label = "Small rack",
): RackUnit => ({
  id,
  label,
  kind: "rack",
  rows: 2,
  cols: 3,
  capacity: 6,
  used: taken.length,
  free: 6 - taken.length,
  bottles: taken.map((s, i) => ({
    bottleId: `${id}-bottle-${i}`,
    vintageId: "v",
    producer: "Other",
    wineName: "Wine",
    type: "red",
    year: 2010,
    region: null,
    countryCode: null,
    row: s.row,
    col: s.col,
    image: null,
  })),
});

const WINE: WineSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
};

const facts = (overrides: Record<string, unknown> = {}) => ({
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  year: 2019,
  nonVintage: false,
  type: "red" as const,
  countryCode: "FR",
  region: "Bourgogne",
  appellation: null,
  grapes: [],
  abv: null,
  volumeMl: null,
  confidence: { producer: "high", name: "high", year: "high" } as const,
  ...overrides,
});

const image = { id: IMAGE, url: "https://example.test/i", thumbUrl: null };

/** "Found": the household's own wine, for sure. */
const found = (): ScanResult =>
  ({
    image,
    outcome: "found",
    facts: facts(),
    matches: [{ wine: WINE, score: 0.97 }],
    reason: null,
    labelCorners: null,
  }) as unknown as ScanResult;

/** A wine the household does not have: the label's fields make a new one. */
const unknownWine = (): ScanResult =>
  ({
    image,
    outcome: "new",
    facts: facts({ producer: "Maison Neuve", name: "Rouge" }),
    matches: [],
    reason: null,
    labelCorners: null,
  }) as unknown as ScanResult;

const unread = (reason: string, limit?: unknown): ScanResult =>
  ({
    image,
    outcome: "unread",
    facts: null,
    matches: [],
    reason,
    labelCorners: null,
    ...(limit ? { limit } : {}),
  }) as unknown as ScanResult;

const added = (body: { wineId: string; quantity: number; locationId: string | null }) =>
  ({
    wine: { ...WINE, id: body.wineId },
    vintageId: `vintage-of-${body.wineId}`,
    year: 2019,
    bottleIds: Array.from({ length: body.quantity }, (_, i) => `bottle-${i}`),
    placed: body.locationId ? body.quantity : 0,
    unplaced: body.locationId ? 0 : body.quantity,
    placeLabel: body.locationId ? "Small rack" : null,
  }) satisfies AddBottlesResult;

/** The plain-text parts of a multipart body (the photo parts are left out). */
function fieldsOf(body: MultipartBody): Record<string, string> {
  const text = new TextDecoder().decode(body.bytes);
  const fields: Record<string, string> = {};
  for (const m of text.matchAll(/name="(\w+)"\r\n\r\n([^\r\n]*)/g)) fields[m[1]!] = m[2]!;
  return fields;
}

type Call = { method: string; path: string; body: unknown };

/**
 * An API client over handlers per route, which records what it was asked. `beforeSend` runs as the real client runs
 * it, right before the request would leave.
 */
function fakeApi() {
  const calls: Call[] = [];
  const handlers = {
    start: async (): Promise<unknown> => ({
      session: { id: SESSION, limit: 20, expiresAt: "2026-12-24T00:00:00Z" },
    }),
    scan: async (_fields: Record<string, string>): Promise<unknown> => found(),
    items: async (_id: string): Promise<unknown> => ({ status: "open", pending: 0, items: [] }),
    wine: async (_body: unknown): Promise<unknown> => ({ ...WINE, id: "wine-new" }),
    bottles: async (body: unknown): Promise<unknown> => added(body as never),
    complete: async (_body: unknown): Promise<unknown> => ({ status: "completed" }),
    move: async (_id: string, _body: unknown): Promise<unknown> => ({ ok: true }),
    /** Which keys added something (`POST /bottles/lookup`). */
    lookup: async (_keys: string[]): Promise<unknown> => ({ adds: [] }),
    /** The places read again after an add (`GET /racks`): not answered unless a test says what they are. */
    racks: async (): Promise<unknown> => {
      throw new ApiError("NETWORK", "no answer", true);
    },
  };
  let generation = 1;
  /** The household each request named (api/household-header.ts), in order. */
  const households: (string | null | undefined)[] = [];
  const run = async (method: string, path: string, body: unknown, options?: RequestOptions) => {
    options?.beforeSend?.();
    households.push(options?.household);
    calls.push({ method, path, body });
    if (method === "POST" && path === "/scan-sessions") return handlers.start();
    if (method === "GET" && path.endsWith("/items")) return handlers.items(path.split("/")[2]!);
    if (method === "POST" && path.endsWith("/complete")) return handlers.complete(body);
    if (method === "POST" && path === "/wines") return handlers.wine(body);
    if (method === "POST" && path === "/bottles") return handlers.bottles(body);
    if (method === "POST" && path === "/bottles/lookup")
      return handlers.lookup((body as { keys: string[] }).keys);
    if (method === "GET" && path === "/racks") return handlers.racks();
    if (method === "PATCH" && path.startsWith("/bottles/"))
      return handlers.move(decodeURIComponent(path.split("/")[2]!), body);
    throw new Error(`unexpected ${method} ${path}`);
  };
  const api = {
    generation: () => generation,
    get: vi.fn((path: string, options?: RequestOptions) => run("GET", path, undefined, options)),
    post: vi.fn((path: string, body: unknown, options?: RequestOptions) =>
      run("POST", path, body, options),
    ),
    patch: vi.fn((path: string, body: unknown, options?: RequestOptions) =>
      run("PATCH", path, body, options),
    ),
    postMultipart: vi.fn(async (path: string, body: MultipartBody, options?: RequestOptions) => {
      options?.beforeSend?.();
      const fields = fieldsOf(body);
      households.push(options?.household);
      calls.push({ method: "POST", path, body: fields });
      return handlers.scan(fields);
    }),
  } as unknown as ApiClient;
  return {
    api,
    calls,
    handlers,
    households,
    scans: () =>
      calls.filter((c) => c.path === "/scans").map((c) => c.body as Record<string, string>),
    adds: () =>
      calls.filter((c) => c.path === "/bottles").map((c) => c.body as Record<string, unknown>),
    nextGeneration: () => (generation += 1),
  };
}

function setup(options: { consent?: AiConsentGate } = {}) {
  const server = fakeApi();
  const disk = fakeFiles();
  const files = createPhotoFileRegistry(disk.fs);
  let shot = 0;
  const camera = {
    take: vi.fn(async (): Promise<LocalPhoto | null> => {
      shot += 1;
      const photo = {
        uri: `file:///cache/photo-${shot}.jpg`,
        width: 1600,
        height: 1200,
        thumbUri: `file:///cache/thumb-${shot}.jpg`,
      };
      for (const uri of [photo.uri, photo.thumbUri]) {
        disk.files.add(uri);
        files.add(uri);
      }
      return photo;
    }),
  };
  let keys = 0;
  let user: string | null = "user-a";
  let active: string | null | undefined = HOME;
  let clock = 1_000_000;
  /** What the person changed the phone's clock by. */
  let set = 0;
  /** What the flow asked to run later (the second look at a lost answer), by the test's clock. */
  let timers: { run: () => void; at: number }[] = [];
  const changed = vi.fn();
  const store = createBatchStore();
  const flow = createBatchFlow({
    api: server.api,
    store,
    camera,
    files,
    newKey: () => key(++keys),
    currentUser: () => user,
    currentHousehold: () => active,
    changed,
    now: () => clock + set,
    running: () => clock,
    later: (run, ms) => void timers.push({ run, at: clock + ms }),
    ...(options.consent ? { consent: options.consent } : {}),
  });
  flow.begin("user-a");
  /** Adds photos, and lets each be read. */
  const shoot = async (n = 1) => {
    for (let i = 0; i < n; i += 1) await flow.add("camera");
    await flush();
  };
  return {
    ...server,
    disk,
    files,
    camera,
    flow,
    store,
    changed,
    shoot,
    batch: () => store.get()!,
    item: (n: number) => store.get()!.items.find((i) => i.n === n)!,
    signOut: () => (user = null),
    switchTo: (household: string) => (active = household),
    tick: (ms: number) => (clock += ms),
    setClock: (by: number) => (set += by),
    /** How many looks are planned. */
    planned: () => timers.length,
    /** Lets `ms` pass: what was due runs, and is let run to its end. */
    wait: async (ms: number) => {
      clock += ms;
      const due = timers.filter((x) => x.at <= clock);
      timers = timers.filter((x) => x.at > clock);
      for (const x of due) x.run();
      await flush();
    },
  };
}

/** A consent gate whose answer and withdrawals the test sets. */
function consentGate(answer: ConsentAnswer = "granted") {
  const state = { answer, withdrawals: 0, asked: 0 };
  const gate: AiConsentGate = {
    beforeSendingPhoto: vi.fn(async () => {
      state.asked += 1;
      return state.answer;
    }),
    withdrawals: () => state.withdrawals,
  };
  return { gate, state };
}

describe("reading photos one after another", () => {
  it("reads each photo once, one at a time, in one batch of the server's, each with its own id", async () => {
    const ctx = setup();
    const first = deferred<unknown>();
    ctx.handlers.scan = vi.fn(async () => (ctx.scans().length === 1 ? first.promise : found()));
    await ctx.flow.add("camera");
    await ctx.flow.add("camera");
    await flush();
    // the second waits while the first is read: never two uploads at once
    expect(ctx.scans()).toHaveLength(1);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("reading");
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("waiting");
    first.resolve(found());
    await flush();
    expect(ctx.scans()).toEqual([
      { side: "front", sessionId: SESSION, sessionItem: key(1) },
      { side: "front", sessionId: SESSION, sessionItem: key(2) },
    ]);
    // one batch for both
    expect(ctx.calls.filter((c) => c.path === "/scan-sessions")).toHaveLength(1);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("found");
  });

  it("sends photos without a batch where the server keeps none", async () => {
    const ctx = setup();
    ctx.handlers.start = async () => ({ session: null });
    await ctx.shoot(2);
    expect(ctx.scans()).toEqual([{ side: "front" }, { side: "front" }]);
    expect(ctx.batch().sessionId).toBeNull();
  });

  it("asks the consent gate before EVERY photo, and sends nothing without consent", async () => {
    const { gate, state } = consentGate();
    const ctx = setup({ consent: gate });
    await ctx.shoot(2);
    expect(state.asked).toBe(2);
    state.answer = "needed";
    await ctx.shoot(2);
    expect(ctx.scans()).toHaveLength(2);
    expect(stateOf(ctx.batch(), ctx.item(3))).toBe("consent");
    // the batch stops: the next photo is not even asked for
    expect(ctx.batch().stop).toEqual({ reason: "consent" });
    expect(stateOf(ctx.batch(), ctx.item(4))).toBe("waiting");
    expect(state.asked).toBe(3);
    // given, then the person taps to go on: both are read
    state.answer = "granted";
    ctx.flow.resume();
    await flush();
    expect(ctx.scans().map((s) => s.sessionItem)).toEqual([key(1), key(2), key(3), key(4)]);
    expect(ctx.batch().stop).toBeNull();
  });

  it("does not send a photo whose consent was withdrawn while it was prepared", async () => {
    const { gate, state } = consentGate();
    const ctx = setup({ consent: gate });
    gate.beforeSendingPhoto = vi.fn(async () => {
      state.withdrawals += 1; // tapped right after the gate let it through
      return "granted" as const;
    });
    await ctx.shoot(1);
    expect(ctx.scans()).toHaveLength(0);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("consent");
    expect(ctx.batch().stop).toEqual({ reason: "consent" });
  });

  it("treats the server's own 'no consent' answer as no consent: kept, and the batch stops", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unread("consent");
    await ctx.shoot(2);
    expect(ctx.scans()).toHaveLength(1);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("consent");
    expect(ctx.item(1).photo).not.toBeNull(); // kept, to be read once consent is given
  });
});

describe("the hourly allowance and the AI budget", () => {
  it("a 429 that may pass without saying when pauses the batch, and the photos waiting stay waiting", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => {
      throw new ApiError("RATE_LIMITED", "busy", true, null, 429);
    };
    await ctx.shoot(3);
    expect(ctx.batch().stop).toEqual({ reason: "limit", until: null });
    expect(ctx.batch().items.map((i) => i.read)).toEqual(["paused", "waiting", "waiting"]);
    expect(ctx.scans()).toHaveLength(1);
    expect(ctx.item(1).photo).not.toBeNull();
    ctx.handlers.scan = async () => found();
    ctx.flow.resume();
    await flush();
    expect(ctx.batch().items.map((i) => stateOf(ctx.batch(), i))).toEqual([
      "found",
      "found",
      "found",
    ]);
  });

  it("stops at the household's full photo storage half way: what was read stays, the rest waits with its photo", async () => {
    const ctx = setup();
    let left = 2;
    ctx.handlers.scan = async () => {
      if (left-- > 0) return found();
      throw new ApiError("STORAGE_FULL", "full", false, null, 409);
    };
    await ctx.shoot(4);
    expect(ctx.batch().stop).toEqual({ reason: "storage" });
    expect(ctx.batch().items.map((i) => stateOf(ctx.batch(), i))).toEqual([
      "found",
      "found",
      "paused",
      "waiting",
    ]);
    expect(ctx.scans()).toHaveLength(3); // the fourth was never sent
    expect(ctx.item(1).result).not.toBeNull();
    expect(ctx.item(3).photo).not.toBeNull();
    expect(ctx.item(4).photo).not.toBeNull();
    // room again (Support raised it, say): a tap reads the rest
    ctx.handlers.scan = async () => found();
    ctx.flow.resume();
    await flush();
    expect(ctx.batch().stop).toBeNull();
    expect(ctx.batch().items.map((i) => stateOf(ctx.batch(), i))).toEqual([
      "found",
      "found",
      "found",
      "found",
    ]);
  });

  it("pauses the batch at the allowance, says until when, and goes on only by a tap", async () => {
    const ctx = setup();
    let left = 1;
    ctx.handlers.scan = async () =>
      left-- > 0
        ? found()
        : unread("limit", { name: "scans", max: 200, windowSeconds: 3600, retryAfterSeconds: 600 });
    await ctx.shoot(3);
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("paused");
    expect(stateOf(ctx.batch(), ctx.item(3))).toBe("waiting");
    expect(ctx.batch().stop).toEqual({ reason: "limit", until: 1_000_000 + 600_000 });
    expect(ctx.scans()).toHaveLength(2); // the third was never sent
    expect(ctx.item(2).photo).not.toBeNull();
    // nothing goes on by itself
    ctx.tick(700_000);
    await flush();
    expect(ctx.scans()).toHaveLength(2);
    ctx.handlers.scan = async () => found();
    ctx.flow.resume();
    await flush();
    expect(ctx.scans().map((s) => s.sessionItem)).toEqual([key(1), key(2), key(2), key(3)]);
    expect(stateOf(ctx.batch(), ctx.item(3))).toBe("found");
  });

  it("pauses at the AI budget too, without a time", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unread("budget");
    await ctx.shoot(2);
    expect(ctx.batch().stop).toEqual({ reason: "budget", share: null, since: 1_000_000 });
    expect(ctx.scans()).toHaveLength(1);
    // the person's own: for how long
    ctx.handlers.scan = async () => ({ ...unread("budget"), share: "day" });
    ctx.flow.resume();
    await flush();
    expect(ctx.batch().stop).toEqual({ reason: "budget", share: "day", since: 1_000_000 });
  });

  it("pauses at a 429 that says when, and fails a photo read too often (no time)", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => {
      throw new ApiError("RATE_LIMITED", "slow down", true, 30, 429);
    };
    await ctx.shoot(1);
    expect(ctx.batch().stop).toEqual({ reason: "limit", until: 1_000_000 + 30_000 });
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("paused");

    const other = setup();
    other.handlers.scan = async () => {
      throw new ApiError("RATE_LIMITED", "read 3 times", false, null, 429);
    };
    await other.shoot(1);
    expect(stateOf(other.batch(), other.item(1))).toBe("failed");
    expect(canReadAgain(other.item(1))).toBe(false);
    expect(other.item(1).photo).toBeNull(); // cannot be read again: the full photo is gone
  });
});

describe("the server's batch", () => {
  it("stops, and sends no photo, when this household may not scan a batch", async () => {
    const ctx = setup();
    ctx.handlers.start = async () => {
      throw new ApiError("FORBIDDEN", "not for this household", false, null, 403);
    };
    await ctx.shoot(2);
    expect(ctx.scans()).toHaveLength(0);
    expect(ctx.batch().stop).toEqual({ reason: "refused" });
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("waiting");
  });

  it("waits for a tap when the batch cannot be started (no connection): nothing was sent", async () => {
    const ctx = setup();
    let down = true;
    ctx.handlers.start = async () => {
      if (down) throw new ApiError("NETWORK", "offline", true);
      return { session: { id: SESSION, limit: 20, expiresAt: "x" } };
    };
    await ctx.shoot(2);
    expect(ctx.batch().stop).toEqual({ reason: "unreached" });
    expect(ctx.scans()).toHaveLength(0);
    down = false;
    ctx.flow.resume();
    await flush();
    expect(ctx.scans()).toHaveLength(2);
  });

  it("replaces a batch that ended meanwhile, and sends the same photo once more", async () => {
    const ctx = setup();
    let first = true;
    ctx.handlers.start = async () => ({
      session: { id: first ? SESSION : SESSION_2, limit: 20, expiresAt: "x" },
    });
    ctx.handlers.scan = async (fields) => {
      if (fields.sessionId === SESSION) {
        first = false;
        throw new ApiError("NOT_FOUND", "no such batch", false, null, 404);
      }
      return found();
    };
    await ctx.shoot(1);
    expect(ctx.scans()).toEqual([
      { side: "front", sessionId: SESSION, sessionItem: key(1) },
      { side: "front", sessionId: SESSION_2, sessionItem: key(1) },
    ]);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
  });

  it("replaces one that is full by the server's own count, once, and sends the same photo to the next", async () => {
    const ctx = setup();
    const ids = [SESSION, SESSION_2];
    ctx.handlers.start = async () => ({
      session: { id: ids.shift() ?? "session-3", limit: 20, expiresAt: "x" },
    });
    ctx.handlers.scan = async (fields) => {
      if (fields.sessionId === SESSION)
        throw new ApiError("CONFLICT", "that batch is full", false, null, 409);
      return found();
    };
    await ctx.shoot(1);
    expect(ctx.scans().map((s) => s.sessionId)).toEqual([SESSION, SESSION_2]);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");

    // whatever it says after that: no third one
    ctx.handlers.scan = async () => {
      throw new ApiError("CONFLICT", "that batch is full", false, null, 409);
    };
    await ctx.shoot(1);
    expect(ctx.scans()).toHaveLength(4);
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("failed");
  });

  it("starts another when one has all its photos, those left out among them", async () => {
    const ctx = setup();
    let starts = 0;
    ctx.handlers.start = async () => ({
      session: { id: `session-${++starts}`, limit: 2, expiresAt: "x" },
    });
    await ctx.shoot(1);
    await ctx.flow.drop(ctx.item(1).key);
    await ctx.shoot(4);
    expect(ctx.scans().map((s) => s.sessionId)).toEqual([
      "session-1",
      "session-1",
      "session-2",
      "session-2",
      "session-3",
    ]);
  });

  it("does not end one while the answer to a photo in it may still come", async () => {
    const ctx = setup();
    let starts = 0;
    ctx.handlers.start = async () => ({
      session: { id: `session-${++starts}`, limit: 2, expiresAt: "x" },
    });
    let lose = true;
    ctx.handlers.scan = async () => {
      if (lose) throw new ApiError("NETWORK", "no answer", true);
      return found();
    };
    ctx.handlers.items = async () => ({
      status: "open",
      pending: 1,
      items: [{ item: key(1), readings: 1, result: null }],
    });
    await ctx.shoot(1);
    expect(ctx.item(1).read).toBe("lost");
    lose = false;
    await ctx.shoot(2);
    ctx.flow.resume();
    await flush();
    // the second photo filled it; the third waits
    expect(ctx.scans().map((s) => s.sessionItem)).toEqual([key(1), key(2)]);
    expect(ctx.item(3).read).toBe("waiting");
    expect(starts).toBe(1);
    // nobody waits for ever for an answer that does not come, nor for a clock that was put back or on
    ctx.setClock(-3_600_000);
    await ctx.wait(SETTLE_MS);
    ctx.setClock(2 * 3_600_000);
    await ctx.wait(SETTLE_MS);
    expect(starts).toBe(1);
    ctx.setClock(-3 * 3_600_000);
    for (let past = 2 * SETTLE_MS; past <= READING_AT_MOST_MS; past += SETTLE_MS)
      await ctx.wait(SETTLE_MS);
    expect(ctx.scans().map((s) => s.sessionItem)).toEqual([key(1), key(2), key(3)]);
    expect(starts).toBe(2);
  });

  it("nor one that is full by the server's own count: it waits as long, and the photo goes in the next", async () => {
    const ctx = setup();
    let starts = 0;
    ctx.handlers.start = async () => ({
      session: { id: `session-${++starts}`, limit: 20, expiresAt: "x" },
    });
    ctx.handlers.scan = async ({ sessionItem, sessionId }) => {
      if (sessionItem === key(1)) throw new ApiError("NETWORK", "no answer", true);
      if (sessionId === "session-1") throw new ApiError("CONFLICT", "full", false, null, 409);
      return found();
    };
    ctx.handlers.items = async () => ({
      status: "open",
      pending: 1,
      items: [{ item: key(1), readings: 1, result: null }],
    });
    await ctx.shoot(2);
    ctx.flow.resume();
    await flush();
    await ctx.wait(SETTLE_MS);
    expect(starts).toBe(1);
    expect(ctx.item(2)).toMatchObject({ read: "waiting", sentIn: null });
    expect(ctx.batch().stop).toBeNull();
    // asked once, not again and again while it waits
    expect(ctx.scans().filter((s) => s.sessionItem === key(2))).toHaveLength(1);
    for (let past = SETTLE_MS; past <= READING_AT_MOST_MS; past += SETTLE_MS)
      await ctx.wait(SETTLE_MS);
    expect(starts).toBe(2);
    expect(ctx.item(2)).toMatchObject({ read: "read", sentIn: "session-2" });
  });

  it("takes no more photos than the batch holds, whatever one of the server's holds", async () => {
    const ctx = setup();
    ctx.handlers.start = async () => ({ session: { id: SESSION, limit: 200, expiresAt: "x" } });
    await ctx.shoot(2);
    expect(ctx.batch().limit).toBe(BATCH_LIMIT);
    ctx.store.update(ctx.batch().id, (b) => ({ ...b, limit: 2 }));
    expect(await ctx.flow.add("camera")).toEqual({ status: "full" });
    expect(ctx.camera.take).toHaveBeenCalledTimes(2);
    // leaving one out makes room
    await ctx.flow.drop(ctx.item(1).key);
    expect(await ctx.flow.add("camera")).toEqual({ status: "added" });
  });
});

describe("an answer lost on the way is never paid for twice", () => {
  it("does not read the photo again: it asks the batch for the answer, for free", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => {
      throw new ApiError("NETWORK", "no answer", true);
    };
    ctx.handlers.items = async () => ({
      status: "open",
      pending: 0,
      items: [{ item: key(1), readings: 1, result: found() }],
    });
    await ctx.shoot(1);
    expect(ctx.scans()).toHaveLength(1);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
    expect(ctx.calls.filter((c) => c.path === `/scan-sessions/${SESSION}/items`)).toHaveLength(1);
  });

  it("stays lost while the answer may still come, and stops the batch so no other photo goes the same way", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => {
      throw new ApiError("INTERNAL", "server error", true, null, 500);
    };
    ctx.handlers.items = async () => ({ status: "open", pending: 1, items: [] });
    await ctx.shoot(2);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("lost");
    expect(ctx.batch().stop).toEqual({ reason: "unreached" });
    expect(ctx.scans()).toHaveLength(1);
    expect(canReadAgain(ctx.item(1))).toBe(false);
    ctx.flow.readAgain(ctx.item(1).key);
    await flush();
    expect(ctx.scans()).toHaveLength(1);
    // the answer arrives later: asked again by a tap, still free
    ctx.handlers.items = async () => ({
      status: "open",
      pending: 0,
      items: [{ item: key(1), readings: 1, result: found() }],
    });
    ctx.handlers.scan = async () => found();
    ctx.flow.resume();
    await flush();
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
    expect(ctx.scans().map((s) => s.sessionItem)).toEqual([key(1), key(2)]);
  });

  it("stays lost when the photo was read but its answer was not kept", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => {
      throw new ApiError("NETWORK", "no answer", true);
    };
    ctx.handlers.items = async () => ({
      status: "open",
      pending: 0,
      items: [{ item: key(1), readings: 1, result: null }],
    });
    await ctx.shoot(1);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("lost");
    expect(canReadAgain(ctx.item(1))).toBe(false);
  });

  it("may be read again, by a tap only, when the server never took the photo", async () => {
    const ctx = setup();
    let down = true;
    ctx.handlers.scan = async () => {
      if (down) throw new ApiError("NETWORK", "no answer", true);
      return found();
    };
    await ctx.shoot(1);
    // the first look, right after the loss, may come before the server noted the photo: not believed yet
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("lost");
    expect(canReadAgain(ctx.item(1))).toBe(false);
    await ctx.wait(SETTLE_MS);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("failed");
    expect(canReadAgain(ctx.item(1))).toBe(true);
    expect(ctx.calls.filter((c) => c.path.endsWith("/items"))).toHaveLength(2);
    down = false;
    await flush();
    expect(ctx.scans()).toHaveLength(1);
    ctx.flow.resume(); // goes on with the rest, but not this one
    await flush();
    expect(ctx.scans()).toHaveLength(1);
    ctx.flow.readAgain(ctx.item(1).key);
    await flush();
    expect(ctx.scans()).toHaveLength(2);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
  });
});

describe("a lost answer is asked where the photo went", () => {
  const net = () => new ApiError("NETWORK", "no answer", true);

  it("a first look that misses the photo is not believed: the second look finds it read, and nothing is paid twice", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => {
      throw net();
    };
    let looks = 0;
    ctx.handlers.items = async () =>
      ++looks === 1
        ? { status: "open", pending: 0, items: [] }
        : { status: "open", pending: 0, items: [{ item: key(1), readings: 1, result: found() }] };
    await ctx.shoot(1);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("lost");
    await ctx.wait(SETTLE_MS);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
    expect(ctx.scans()).toHaveLength(1);
  });

  it("after the server's batch was replaced, asks the batch the photo was sent in, and never offers a second reading", async () => {
    const ctx = setup();
    let scans = 0;
    ctx.handlers.scan = async () => {
      scans += 1;
      if (scans === 1) throw net(); // photo 1: read by the server, answer lost
      if (scans === 2) throw new ApiError("NOT_FOUND", "", false, null, 404); // photo 2: that batch ended meanwhile
      return found();
    };
    let starts = 0;
    ctx.handlers.start = async () => ({
      session: { id: ++starts === 1 ? SESSION : SESSION_2, limit: 20, expiresAt: "x" },
    });
    let down = true;
    ctx.handlers.items = async (id) => {
      if (down) throw net();
      return id === SESSION
        ? { status: "expired", pending: 0, items: [{ item: key(1), readings: 1, result: found() }] }
        : { status: "open", pending: 0, items: [] };
    };
    await ctx.shoot(2);
    expect(ctx.item(1).read).toBe("lost");
    ctx.flow.resume(); // the look fails (still down); photo 2 goes, in a new batch
    await flush();
    expect(ctx.batch().sessionId).toBe(SESSION_2);
    expect(ctx.item(2).sentIn).toBe(SESSION_2);
    down = false;
    await ctx.flow.check(key(1));
    expect(ctx.calls.at(-1)!.path).toBe(`/scan-sessions/${SESSION}/items`);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
    expect(ctx.scans().filter((s) => s.sessionItem === key(1))).toHaveLength(1);
  });

  it("an answer still on its way is looked at again by itself, once per photo however often it is asked, and never read", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => {
      throw net();
    };
    let ready = false;
    ctx.handlers.items = async () =>
      ready
        ? { status: "open", pending: 0, items: [{ item: key(1), readings: 1, result: found() }] }
        : { status: "open", pending: 1, items: [{ item: key(1), readings: 1, result: null }] };
    await ctx.shoot(1);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("lost");
    expect(ctx.planned()).toBe(1);
    // "Ask again" tapped three times: still one look planned
    for (let i = 0; i < 3; i += 1) await ctx.flow.check(key(1));
    expect(ctx.planned()).toBe(1);
    await ctx.wait(SETTLE_MS); // still on its way: one more look planned
    expect(ctx.planned()).toBe(1);
    ready = true;
    await ctx.wait(SETTLE_MS);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
    expect(ctx.planned()).toBe(0);
    expect(ctx.scans()).toHaveLength(1);
  });

  it("a photo whose batch the server no longer answers for stays lost: it is never read twice", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => {
      throw net();
    };
    ctx.handlers.items = async () => {
      throw new ApiError("NOT_FOUND", "", false, null, 404);
    };
    await ctx.shoot(1);
    await ctx.wait(SETTLE_MS);
    await ctx.flow.check(key(1));
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("lost");
    expect(canReadAgain(ctx.item(1))).toBe(false);
    expect(ctx.item(1).photo).not.toBeNull(); // kept: the answer may still be asked
  });
});

describe("memory: one photo at a time, small copies", () => {
  it("deletes the full photo once it is read, and keeps the small copy for the list", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    expect(ctx.item(1).photo).toBeNull();
    expect(ctx.item(1).thumbUri).toBe("file:///cache/thumb-1.jpg");
    expect([...ctx.disk.files]).toEqual(["file:///cache/thumb-1.jpg"]);
  });

  it("keeps the full photo while it can be read again (the reading service was down)", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unread("ai-down");
    await ctx.shoot(1);
    expect(canReadAgain(ctx.item(1))).toBe(true);
    expect(ctx.item(1).photo).not.toBeNull();
    ctx.handlers.scan = async () => found();
    ctx.flow.readAgain(ctx.item(1).key);
    await flush();
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
    expect(ctx.item(1).photo).toBeNull();
  });

  it("deletes a left-out photo's files, and all files when the batch ends", async () => {
    const ctx = setup();
    await ctx.shoot(3);
    await ctx.flow.drop(ctx.item(2).key);
    expect([...ctx.disk.files].sort()).toEqual([
      "file:///cache/thumb-1.jpg",
      "file:///cache/thumb-3.jpg",
    ]);
    await ctx.flow.end();
    expect(ctx.disk.files.size).toBe(0);
    expect(ctx.store.get()).toBeNull();
  });
});

describe("whose batch it is", () => {
  it("drops the batch and its files when another household becomes active, also mid-reading", async () => {
    const ctx = setup();
    const reading = deferred<unknown>();
    ctx.handlers.scan = async () => reading.promise;
    await ctx.flow.add("camera");
    await ctx.flow.add("camera");
    await flush();
    ctx.switchTo("household-b");
    expect(await ctx.flow.scopeChanged("user-a", "household-b")).toBe(true);
    expect(ctx.store.get()).toBeNull();
    expect(ctx.disk.files.size).toBe(0);
    reading.resolve(found());
    await flush();
    // the answer lands nowhere, and the second photo is never sent
    expect(ctx.store.get()).toBeNull();
    expect(ctx.scans()).toHaveLength(1);
  });

  it("a person refused mid-reading: the files of the photos taken meanwhile go too", async () => {
    const ctx = setup();
    const reading = deferred<unknown>();
    ctx.handlers.scan = () => reading.promise;
    await ctx.flow.add("camera");
    await flush();
    await ctx.flow.add("camera"); // taken while photo 1 is read
    await ctx.flow.add("camera");
    await flush();
    expect(ctx.batch().items.map((i) => i.read)).toEqual(["reading", "waiting", "waiting"]);
    reading.reject(new PersonChangedError("someone else"));
    await flush();
    expect(ctx.store.get()).toBeNull();
    expect([...ctx.disk.files]).toEqual([]);
  });

  it("drops the batch when the server refuses the person (the session changed hands)", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => {
      throw new PersonChangedError("someone else");
    };
    await ctx.shoot(1);
    expect(ctx.store.get()).toBeNull();
    expect(ctx.disk.files.size).toBe(0);
  });

  it("throws away a photo taken while the batch ended, or after signing out", async () => {
    const ctx = setup();
    const taken = deferred<LocalPhoto | null>();
    ctx.camera.take.mockImplementationOnce(() => taken.promise);
    const adding = ctx.flow.add("camera");
    await ctx.flow.end();
    ctx.disk.files.add("file:///cache/late.jpg");
    ctx.files.add("file:///cache/late.jpg");
    taken.resolve({ uri: "file:///cache/late.jpg", width: 1, height: 1, thumbUri: null });
    expect(await adding).toEqual({ status: "cancelled" });
    expect(ctx.disk.files.size).toBe(0);
    expect(ctx.scans()).toHaveLength(0);
  });

  it("is never another person's or another household's: begin starts a new one for them", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    const mine = ctx.batch();
    expect(ctx.flow.begin("user-a")).toBe(mine);
    ctx.switchTo("household-b");
    const next = ctx.flow.begin("user-a")!;
    expect(next.id).not.toBe(mine.id);
    expect(next.items).toHaveLength(0);
    await flush();
    expect(ctx.disk.files.size).toBe(0);
  });
});

describe("the same wine twice becomes a count", () => {
  it("offers the earlier photo of the same wine and year, and never counts by itself", async () => {
    const ctx = setup();
    await ctx.shoot(3);
    const b = ctx.batch();
    expect(sameWineAs(b, ctx.item(1))).toBeNull();
    expect(sameWineAs(b, ctx.item(2))?.n).toBe(1);
    expect(ctx.item(2).mergedInto).toBeNull();
    ctx.flow.setYear(ctx.item(3).key, 2020);
    expect(sameWineAs(ctx.batch(), ctx.item(3))).toBeNull(); // another vintage
  });

  it("counts, takes apart, and gives a photo back when the one it followed is left out", async () => {
    const ctx = setup();
    await ctx.shoot(3);
    ctx.flow.setDetails(ctx.item(1).key, { quantity: 2, priceCents: null, purchasedAt: null });
    ctx.flow.merge(ctx.item(2).key);
    ctx.flow.merge(ctx.item(3).key);
    expect(countOf(ctx.batch(), ctx.item(1))).toBe(4);
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("counted");
    ctx.flow.unmerge(ctx.item(3).key);
    expect(countOf(ctx.batch(), ctx.item(1))).toBe(3);
    await ctx.flow.drop(ctx.item(1).key);
    expect(ctx.item(2).mergedInto).toBeNull();
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("found");
  });

  it("a counted photo follows the other's wine and year when it is corrected", async () => {
    const ctx = setup();
    await ctx.shoot(2);
    ctx.flow.merge(ctx.item(2).key);
    ctx.flow.setYear(ctx.item(1).key, 2018);
    await ctx.flow.save();
    expect(ctx.adds().map((a) => a.year)).toEqual([2018, 2018]);
  });
});

describe("saving everything once", () => {
  const net = () => new ApiError("NETWORK", "no answer", true);
  const refusedFor = (status: number) => new ApiError("RATE_LIMITED", "", true, null, status);

  it("a photo whose count, price or date is being typed and does not read is not added until it does", async () => {
    const ctx = setup();
    await ctx.shoot(2);
    ctx.flow.holdDetails(key(2), true);
    expect(savable(ctx.batch(), ctx.item(2))).toBe(false);
    await ctx.flow.save();
    expect(ctx.adds().map((x) => x.idempotencyKey)).toEqual([key(1)]);
    ctx.flow.setDetails(key(2), { quantity: 4, priceCents: null, purchasedAt: null });
    expect(ctx.item(2).detailsHeld).toBe(false);
    await ctx.flow.save();
    expect(ctx.adds().at(-1)).toMatchObject({ idempotencyKey: key(2), quantity: 4 });

    // closing the editor lets go: the last values that read stay
    const other = setup();
    await other.shoot(1);
    other.flow.holdDetails(key(1), true);
    other.flow.holdDetails(key(1), false);
    expect(savable(other.batch(), other.item(1))).toBe(true);
  });

  it("a photo held for details that do not read, and then read again, is held no more", async () => {
    const ctx = setup();
    let first = true;
    ctx.handlers.scan = async () => {
      if (first) {
        first = false;
        return unread("ai-down");
      }
      return found();
    };
    await ctx.shoot(1);
    expect(canReadAgain(ctx.item(1))).toBe(true);
    ctx.flow.holdDetails(key(1), true);
    expect(ctx.item(1).detailsHeld).toBe(true);
    ctx.flow.readAgain(key(1));
    await flush();
    expect(ctx.item(1).detailsHeld).toBe(false);
    expect(savable(ctx.batch(), ctx.item(1))).toBe(true);
  });

  it("two taps on Save all send each key once", async () => {
    const ctx = setup();
    await ctx.shoot(3);
    const gate = deferred<void>();
    ctx.handlers.bottles = async (body) => {
      await gate.promise;
      return added(body as never);
    };
    const first = ctx.flow.save();
    const second = ctx.flow.save();
    gate.resolve();
    await Promise.all([first, second]);
    expect(ctx.adds().map((a) => a.idempotencyKey)).toEqual([key(1), key(2), key(3)]);
  });

  it("a frozen photo that follows another is sent again as it was, when the other is corrected", async () => {
    const ctx = setup();
    await ctx.shoot(2);
    ctx.flow.merge(key(2));
    let n = 0;
    ctx.handlers.bottles = async (body) => {
      n += 1;
      if (n === 1) throw refusedFor(429); // photo 1: refused for sure, nothing added
      if (n === 2) throw net(); // photo 2: answer lost, it may be in the cellar
      return added(body as never);
    };
    await ctx.flow.save();
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("notSaved");
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("unsure");
    ctx.flow.setYear(key(1), 2015); // photo 1 may still be corrected
    await ctx.flow.save();
    const two = ctx.adds().filter((a) => a.idempotencyKey === key(2));
    expect(two).toHaveLength(2);
    expect(two[1]).toEqual(two[0]);
    expect(two[0]).toMatchObject({ year: 2019 });
    expect(
      ctx
        .adds()
        .filter((a) => a.idempotencyKey === key(1))
        .at(-1),
    ).toMatchObject({ year: 2015 });
  });

  it("a frozen photo is sent again as it was after the photo it followed was left out", async () => {
    const ctx = setup();
    await ctx.shoot(2);
    ctx.flow.setYear(key(1), 2016);
    ctx.flow.setYear(key(2), 2016);
    ctx.flow.merge(key(2));
    ctx.flow.setDetails(key(2), { quantity: 2, priceCents: 900, purchasedAt: null });
    let n = 0;
    ctx.handlers.bottles = async (body) => {
      n += 1;
      if (n === 1) throw refusedFor(429);
      if (n === 2) throw net();
      return added(body as never);
    };
    await ctx.flow.save();
    await ctx.flow.drop(key(1));
    expect(ctx.item(1).dropped).toBe(true);
    await ctx.flow.save();
    const two = ctx.adds().filter((a) => a.idempotencyKey === key(2));
    expect(two).toHaveLength(2);
    expect(two[1]).toEqual(two[0]);
    expect(two[0]).toMatchObject({ year: 2016, quantity: 2, priceCents: 900 });
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("saved");
  });

  it("adds every photo once, with its own key, details, photo and its own planned spot, put all in one place", async () => {
    const ctx = setup();
    await ctx.shoot(2);
    ctx.flow.setDetails(ctx.item(2).key, {
      quantity: 3,
      priceCents: 1250,
      purchasedAt: "2026-12-01",
    });
    ctx.flow.setPlaceForAll({ kind: "unit", locationId: RACK, label: "Small rack" });
    await ctx.flow.save([rack()]);
    const adds = ctx.adds();
    expect(adds).toEqual([
      {
        wineId: WINE.id,
        year: 2019,
        quantity: 1,
        locationId: RACK,
        slot: { row: 1, col: 1 },
        priceCents: null,
        purchasedAt: null,
        imageId: IMAGE,
        idempotencyKey: key(1),
      },
      {
        wineId: WINE.id,
        year: 2019,
        quantity: 3,
        locationId: RACK,
        // the same wine next to the first; its other two on the next free spots
        slot: { row: 1, col: 2 },
        priceCents: 1250,
        purchasedAt: "2026-12-01",
        imageId: IMAGE,
        idempotencyKey: key(2),
      },
    ]);
    for (const add of adds) expect(AddBottlesSchema.safeParse(add).success).toBe(true);
    expect(summaryOf(ctx.batch())).toMatchObject({ saved: 4, photos: 2, wines: 1, placed: 4 });
    expect(ctx.changed).toHaveBeenCalledWith("user-a");
    // saving again adds nothing more
    await ctx.flow.save([rack()]);
    expect(ctx.adds()).toHaveLength(2);
  });

  it("creates a new wine once, and the photo that follows it uses that wine", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unknownWine();
    await ctx.shoot(2);
    ctx.flow.merge(ctx.item(2).key);
    await ctx.flow.save();
    expect(ctx.calls.filter((c) => c.path === "/wines")).toHaveLength(1);
    expect(ctx.adds().map((a) => a.wineId)).toEqual(["wine-new", "wine-new"]);
  });

  it("freezes a photo whose save may have gone through, and tries again with the same key", async () => {
    const ctx = setup();
    await ctx.shoot(2);
    let lose = true;
    ctx.handlers.bottles = async (body) => {
      const b = body as { idempotencyKey: string };
      if (lose && b.idempotencyKey === key(1)) {
        lose = false;
        throw new ApiError("NETWORK", "no answer", true);
      }
      return { ...added(body as never), replayed: !lose && b.idempotencyKey === key(1) };
    };
    await ctx.flow.save();
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("unsure");
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("saved");
    expect(summaryOf(ctx.batch())).toMatchObject({ saved: 1, unsure: 1 });
    // frozen: not changed, not left out, its place not changed
    ctx.flow.setYear(ctx.item(1).key, 2015);
    await ctx.flow.drop(ctx.item(1).key);
    ctx.flow.setPlaceFor(ctx.item(1).key, { kind: "unit", locationId: RACK, label: "Small rack" });
    expect(ctx.item(1)).toMatchObject({ year: 2019, dropped: false, place: { kind: "auto" } });
    await ctx.flow.save();
    expect(ctx.adds().map((a) => a.idempotencyKey)).toEqual([key(1), key(2), key(1)]);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("saved");
  });

  it("says plainly when the server refused one: nothing added, and it can be corrected", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    ctx.handlers.bottles = async () => {
      throw new ApiError("VALIDATION", "no", false, null, 422);
    };
    await ctx.flow.save();
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("notSaved");
    expect(ctx.item(1).mayHaveSaved).toBe(false);
    ctx.flow.setYear(ctx.item(1).key, 2017);
    expect(ctx.item(1).year).toBe(2017);
    expect(summaryOf(ctx.batch())).toMatchObject({ saved: 0, notSaved: 0, notAdded: 1 });
  });

  it("does not save what is not ready, and says what was left", async () => {
    const ctx = setup();
    let n = 0;
    ctx.handlers.scan = async () => (++n === 2 ? unread("not-a-label") : found());
    await ctx.shoot(3);
    await ctx.flow.drop(ctx.item(3).key);
    await ctx.flow.save();
    expect(ctx.adds()).toHaveLength(1);
    expect(summaryOf(ctx.batch())).toMatchObject({ saved: 1, notAdded: 1, dropped: 1 });
  });

  it("tells the server what the batch came to when it ends: counts only", async () => {
    const ctx = setup();
    await ctx.shoot(3);
    await ctx.flow.drop(ctx.item(3).key);
    await ctx.flow.save();
    const summary = sessionSummaryOf(ctx.batch() as Batch);
    expect(ScanSessionSummarySchema.safeParse(summary).success).toBe(true);
    await ctx.flow.end();
    const complete = ctx.calls.find((c) => c.path === `/scan-sessions/${SESSION}/complete`);
    expect(complete?.body).toEqual({
      winesAdded: 1,
      bottlesAdded: 2,
      skipped: 1,
      failed: 0,
      photosContributed: 0,
    });
  });

  it("saves nothing into another household: the batch is dropped first", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    ctx.switchTo("household-b");
    await ctx.flow.save();
    expect(ctx.adds()).toHaveLength(0);
    expect(ctx.store.get()).toBeNull();
  });
});

describe("confirming a photo, and a place for every bottle (the owner's test, 24 December)", () => {
  /** A reading the server is not sure of: two wines it could be, none chosen. */
  const unsure = (): ScanResult =>
    ({
      ...found(),
      outcome: "choose",
      matches: [
        { wine: WINE, score: 0.6 },
        { wine: { ...WINE, id: "22222222-2222-4222-8222-222222222222" }, score: 0.55 },
      ],
    }) as unknown as ScanResult;

  it("the cause: photos without a chosen wine are not added, and keep getting a place of their own after the first add", async () => {
    const ctx = setup();
    let n = 0;
    ctx.handlers.scan = async () => (++n === 1 ? found() : unsure());
    await ctx.shoot(3);
    expect(ctx.batch().items.map((i) => stateOf(ctx.batch(), i))).toEqual([
      "found",
      "check",
      "check",
    ]);
    expect(ctx.batch().items.map((i) => ready(ctx.batch(), i))).toEqual([true, false, false]);
    await ctx.flow.save([rack()]);
    expect(ctx.adds().map((a) => [a.idempotencyKey, a.locationId, a.slot])).toEqual([
      [key(1), RACK, { row: 1, col: 1 }],
    ]);
    // the other two: a wine chosen, confirmed, and each its own place, also now that adding began
    for (const k of [key(2), key(3)]) {
      ctx.flow.choose(k, { kind: "existing", wine: WINE });
      ctx.flow.confirm(k);
    }
    ctx.flow.setPlaceFor(key(2), { kind: "unit", locationId: RACK_B, label: "Other rack" });
    expect(ctx.item(2).place).toMatchObject({ locationId: RACK_B });
    await ctx.flow.save([rack([{ row: 1, col: 1 }]), rack([], RACK_B, "Other rack")]);
    expect(
      ctx
        .adds()
        .slice(1)
        .map((a) => [a.idempotencyKey, a.locationId, a.slot]),
    ).toEqual([
      [key(2), RACK_B, { row: 1, col: 1 }],
      // proposed: the same wine goes next to the last bottle of it (photo 2), where there is room
      [key(3), RACK_B, { row: 1, col: 2 }],
    ]);
    expect(summaryOf(ctx.batch())).toMatchObject({ saved: 3, placed: 3, unplaced: 0, notAdded: 0 });
  });

  it("a photo that needs a look is ready only once the person confirms it, and not with details half typed", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unsure();
    await ctx.shoot(1);
    ctx.flow.confirm(key(1)); // nothing to confirm yet: no wine chosen
    expect(ctx.item(1).confirmed).toBe(false);
    ctx.flow.choose(key(1), { kind: "existing", wine: WINE });
    expect(ready(ctx.batch(), ctx.item(1))).toBe(false);
    ctx.flow.holdDetails(key(1), true);
    ctx.flow.confirm(key(1));
    expect(ctx.item(1).confirmed).toBe(false);
    ctx.flow.holdDetails(key(1), false);
    ctx.flow.confirm(key(1));
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
    expect(ready(ctx.batch(), ctx.item(1))).toBe(true);
    await ctx.flow.save();
    expect(ctx.adds()).toHaveLength(1);
  });

  it("a new wine whose country is not where its region is needs a look; putting it right settles it", async () => {
    const ctx = setup();
    const swiss = (countryCode: string) =>
      ({
        ...unknownWine(),
        facts: facts({ producer: "Maison Neuve", name: "Rouge", region: "Valais", countryCode }),
      }) as unknown as ScanResult;
    let n = 0;
    ctx.handlers.scan = async () => swiss(++n === 1 ? "DE" : "CH");
    await ctx.shoot(2);
    expect(ctx.batch().items.map((i) => stateOf(ctx.batch(), i))).toEqual(["check", "found"]);
    // what was read stays until the person changes it
    expect(ctx.item(1).fields.countryCode).toBe("DE");
    ctx.flow.editNew(key(1), { ...ctx.item(1).fields, countryCode: "CH", name: "Blanc" });
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
  });

  it("a new wine with an external source's details says so on its card, and sends whose they are", async () => {
    const recordId = "11111111-1111-4111-8111-111111111111";
    const provider = { id: "src", name: "A source", license: "CC0-1.0", licenseUrl: null };
    const hit = { kind: "record", recordId, producer: "Maison Neuve", name: "Rouge", type: "red" };
    const suggestion = {
      hit: {
        ...hit,
        countryCode: "FR",
        region: "Alsace",
        provider: { ...provider, attribution: "" },
      },
      reasons: ["same_name"],
    };
    const used = { id: recordId, before: { region: "" } };
    const ctx = setup();
    ctx.handlers.scan = async () =>
      ({
        ...unknownWine(),
        resolution: { reasons: {}, records: [suggestion] },
      }) as unknown as ScanResult;
    await ctx.shoot(1);
    expect(quickLookOf(ctx.item(1)).wine?.source).toBe("reading");
    ctx.flow.editNew(key(1), ctx.item(1).fields, used);
    expect(quickLookOf(ctx.item(1)).wine).toMatchObject({
      source: "record",
      provider: "A source",
      choice: { kind: "new", wine: { sourceRecordId: recordId } },
    });
    // used, and nothing of it in the fields: it is the label's reading, and nobody is credited
    ctx.flow.editNew(key(1), ctx.item(1).fields, { id: recordId, before: {} });
    expect(quickLookOf(ctx.item(1)).wine).toMatchObject({ source: "reading" });
    expect(quickLookOf(ctx.item(1)).wine?.choice.wine).not.toHaveProperty("sourceRecordId");
    ctx.flow.editNew(key(1), ctx.item(1).fields, null);
    expect(quickLookOf(ctx.item(1)).wine?.source).toBe("reading");
  });

  it("names a country that was worked out, also on a card that needs no look, until the person changes it", async () => {
    const ctx = setup();
    const read = { producer: "Maison Neuve", name: "Rouge", region: "Alsace", countryCode: "FR" };
    let n = 0;
    ctx.handlers.scan = async () =>
      ({
        ...unknownWine(),
        facts: facts({
          ...read,
          ...(++n === 1 ? { derived: ["countryCode"] } : { name: "Blanc" }),
        }),
      }) as unknown as ScanResult;
    await ctx.shoot(2);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("found");
    const nothing = { type: null, countryCode: null, region: null, grapes: null };
    expect(workedOutOf(ctx.item(1))).toEqual({ ...nothing, countryCode: "FR" });
    // printed on the label: nothing to say
    expect(workedOutOf(ctx.item(2))).toEqual(nothing);
    ctx.flow.editNew(key(1), { ...ctx.item(1).fields, countryCode: "LU" });
    expect(workedOutOf(ctx.item(1))).toEqual(nothing);
  });

  it("names a kind and a grape that were worked out from the label's name", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () =>
      ({
        ...unknownWine(),
        facts: facts({ producer: "Trimbach", name: "Riesling", type: null, grapes: [] }),
      }) as unknown as ScanResult;
    await ctx.shoot(1);
    expect(workedOutOf(ctx.item(1))).toMatchObject({ type: "white", grapes: "Riesling" });
  });

  it("never adds a grape as the producer by itself, nor a wine with something to look at", async () => {
    const ctx = setup();
    const alsace = { region: "Alsace", appellation: "Alsace", countryCode: "FR", grapes: [] };
    const labels = [
      // a label with one big word: read as the producer and as the name
      { ...alsace, producer: "Gewurztraminer", name: "Gewurztraminer", type: null },
      // a producer that is a place, and a white under a red's name: it may be right, and is looked at first
      { producer: "Margaux", name: "Réserve", type: "red" },
      { ...alsace, producer: "Trimbach", name: "Réserve", type: "white", countryCode: "IT" },
      { ...alsace, producer: "Trimbach", name: "Réserve", type: "white" },
    ];
    let n = 0;
    ctx.handlers.scan = async () =>
      ({ ...unknownWine(), facts: facts(labels[n++] as never) }) as unknown as ScanResult;
    await ctx.shoot(4);
    expect(quickLookOf(ctx.item(1))).toMatchObject({ wine: null, missing: "producer" });
    expect(ctx.item(1).fields).toMatchObject({ producer: "", grapes: "Gewurztraminer" });
    expect([1, 2, 3, 4].map((i) => stateOf(ctx.batch(), ctx.item(i)))).toEqual([
      "check",
      "check",
      "check",
      "found",
    ]);
    // the person may say that it is right
    ctx.flow.confirm(key(2));
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("found");
  });

  it("a spot taken meanwhile (409) adds nothing; the same key goes to the next proposal", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    let first = true;
    ctx.handlers.bottles = async (body) => {
      if (first) {
        first = false;
        throw new ApiError("CONFLICT", "That spot was just taken. Pick another.", false, null, 409);
      }
      return added(body as never);
    };
    await ctx.flow.save([rack()]);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("notSaved");
    expect(ctx.item(1).mayHaveSaved).toBe(false);
    expect(ready(ctx.batch(), ctx.item(1))).toBe(true);
    // the places read again: (1,1) is somebody else's now
    await ctx.flow.save([rack([{ row: 1, col: 1 }])]);
    expect(ctx.adds().map((a) => [a.idempotencyKey, a.slot])).toEqual([
      [key(1), { row: 1, col: 1 }],
      [key(1), { row: 1, col: 2 }],
    ]);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("saved");
  });

  it("a spot clashing with another photo's holds that photo until another is chosen", async () => {
    const ctx = setup();
    await ctx.shoot(2);
    const spot = { kind: "spot", locationId: RACK, label: "Small rack", row: 2, col: 2 } as const;
    ctx.flow.setPlaceFor(key(1), spot);
    ctx.flow.setPlaceFor(key(2), spot);
    await ctx.flow.save([rack()]);
    expect(ctx.adds().map((a) => a.idempotencyKey)).toEqual([key(1)]);
    ctx.flow.setPlaceFor(key(2), { kind: "none" });
    await ctx.flow.save([rack([{ row: 2, col: 2 }])]);
    expect(ctx.adds().at(-1)).toMatchObject({ idempotencyKey: key(2), locationId: null });
  });

  it("a bottle that got no spot (the place was full) can be placed afterwards, for its household", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    ctx.flow.setDetails(key(1), { quantity: 2, priceCents: null, purchasedAt: null });
    ctx.handlers.bottles = async (body) => ({
      ...added(body as never),
      placed: 1,
      unplaced: 1,
    });
    ctx.flow.setPlaceFor(key(1), { kind: "unit", locationId: RACK, label: "Small rack" });
    await ctx.flow.save([rack()]);
    expect(summaryOf(ctx.batch())).toMatchObject({ saved: 2, placed: 1, unplaced: 1 });
    const bottle = ctx.item(1).saved!.bottleIds[1]!;
    await ctx.flow.placeBottle(key(1), bottle, { locationId: RACK_B, row: 1, col: 1 });
    const move = ctx.calls.at(-1)!;
    expect(move).toMatchObject({
      method: "PATCH",
      path: `/bottles/${bottle}`,
      body: { action: "move", to: { locationId: RACK_B, row: 1, col: 1 } },
    });
    expect(ctx.households.at(-1)).toBe(HOME);
    expect(ctx.item(1).moves[bottle]).toMatchObject({ status: "placed" });
    expect(summaryOf(ctx.batch())).toMatchObject({ placed: 2, unplaced: 0 });
    expect(ctx.changed).toHaveBeenCalled();
  });

  it("a failed placement says so and can be tried again", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    await ctx.flow.save();
    const bottle = ctx.item(1).saved!.bottleIds[0]!;
    ctx.handlers.move = async () => {
      throw new ApiError("CONFLICT", "That spot was just taken. Pick another.", false, null, 409);
    };
    await ctx.flow.placeBottle(key(1), bottle, { locationId: RACK, row: 1, col: 1 });
    expect(ctx.item(1).moves[bottle]).toMatchObject({ status: "failed" });
    ctx.handlers.move = async () => ({ ok: true });
    await ctx.flow.placeBottle(key(1), bottle, { locationId: RACK, row: 1, col: 2 });
    expect(ctx.item(1).moves[bottle]).toMatchObject({ status: "placed", spot: { col: 2 } });
  });

  it("a photo perhaps added on an exact spot, then refused (409), is no longer frozen: its place changes, and it is never added twice", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    ctx.flow.setPlaceFor(key(1), {
      kind: "spot",
      locationId: RACK,
      label: "Small rack",
      row: 1,
      col: 2,
    });
    ctx.handlers.bottles = async () => {
      throw new ApiError("NETWORK", "no answer", true);
    };
    await ctx.flow.save([rack()]);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("unsure");
    expect(placeChangeable(ctx.item(1))).toBe(false);
    // meanwhile another bottle took that spot: the same body again is refused for certain (the key added nothing)
    ctx.handlers.bottles = async () => {
      throw new ApiError("CONFLICT", "That spot was just taken. Pick another.", false, null, 409);
    };
    await ctx.flow.save([rack([{ row: 1, col: 2 }])]);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("notSaved");
    expect(ctx.item(1).mayHaveSaved).toBe(false);
    expect(placeChangeable(ctx.item(1))).toBe(true);
    // the next free spot of the same place is proposed instead of the spot that is taken
    expect(ctx.item(1).place).toMatchObject({ kind: "unit", locationId: RACK });
    // a server that keeps what each key added, and answers a known key with it
    const kept = new Map<string, unknown>();
    ctx.handlers.bottles = async (body) => {
      const k = (body as { idempotencyKey: string }).idempotencyKey;
      if (!kept.has(k)) kept.set(k, added(body as never));
      return kept.get(k);
    };
    await ctx.flow.save([rack([{ row: 1, col: 2 }])]);
    await ctx.flow.save([rack([{ row: 1, col: 2 }])]);
    expect(ctx.adds().map((a) => [a.idempotencyKey, a.slot])).toEqual([
      [key(1), { row: 1, col: 2 }],
      [key(1), { row: 1, col: 2 }],
      [key(1), { row: 1, col: 1 }],
    ]);
    expect(kept.size).toBe(1);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("saved");
    expect(summaryOf(ctx.batch()).saved).toBe(1);
  });

  it("a photo perhaps added stays so after a passing refusal: never left out, never changed, always tried again", async () => {
    // all of these can come before the server looks the key up, so they do not say the key added nothing
    const refusals = [
      new ApiError("UNAUTHENTICATED", "Sign in.", false, null, 401),
      new ApiError("FORBIDDEN", "No.", false, null, 403),
      new ApiError("NETWORK", "Timed out.", true, null, 408),
      new ApiError("VALIDATION", "Too large.", false, null, 413),
      new ApiError("RATE_LIMITED", "Slow down.", true, 30, 429),
    ];
    for (const refusal of refusals) {
      const ctx = setup();
      await ctx.shoot(1);
      ctx.handlers.bottles = async () => {
        throw new ApiError("NETWORK", "no answer", true);
      };
      await ctx.flow.save([rack()]);
      const sent = ctx.item(1).sent;
      ctx.handlers.bottles = async () => {
        throw refusal;
      };
      await ctx.flow.save([rack()]);
      expect(stateOf(ctx.batch(), ctx.item(1)), String(refusal.status)).toBe("unsure");
      expect(ctx.item(1).mayHaveSaved).toBe(true);
      expect(placeChangeable(ctx.item(1))).toBe(false);
      await ctx.flow.drop(key(1));
      expect(ctx.item(1).dropped).toBe(false);
      ctx.flow.choose(key(1), {
        kind: "new",
        wine: { producer: "Else", name: "Else", type: "red" },
      });
      expect(ctx.item(1).choice).toMatchObject({ kind: "existing", wine: { id: WINE.id } });
      // the way on: the same body again, with the same key
      expect(ready(ctx.batch(), ctx.item(1))).toBe(true);
      ctx.handlers.bottles = async (body) => added(body as never);
      await ctx.flow.save([rack()]);
      expect(ctx.adds().at(-1)).toMatchObject(sent!);
      expect(stateOf(ctx.batch(), ctx.item(1))).toBe("saved");
    }
  });

  it("the hosting platform's own error on a save, whatever its status, is no refusal: it may have been added", async () => {
    for (const status of [404, 413, 429, 502, 504]) {
      const ctx = setup();
      await ctx.shoot(1);
      ctx.handlers.bottles = async () => {
        throw new ApiError("INTERNAL", "", status >= 500, null, status); // as the client words it
      };
      await ctx.flow.save([rack()]);
      expect(ctx.item(1).mayHaveSaved, String(status)).toBe(true);
      await ctx.flow.save([rack()]); // the same answer again
      expect(stateOf(ctx.batch(), ctx.item(1)), String(status)).toBe("unsure");
      ctx.handlers.bottles = async (body) => added(body as never);
      await ctx.flow.save([rack()]);
      expect(ctx.adds().map((a) => a.idempotencyKey)).toEqual([key(1), key(1), key(1)]);
      expect(stateOf(ctx.batch(), ctx.item(1))).toBe("saved");
    }
  });

  it("a photo perhaps added and then refused for good (404, 422, a 409 but spot taken) says so, waits, and is put aside alone", async () => {
    const refusals = [
      new ApiError("NOT_FOUND", "Not found.", false, null, 404),
      new ApiError(
        "CONFLICT",
        "These bottles were added, and are no longer in the cellar.",
        false,
        null,
        409,
      ),
      new ApiError("VALIDATION", "No.", false, null, 422),
    ];
    for (const refusal of refusals) {
      const ctx = setup();
      await ctx.shoot(2);
      ctx.handlers.bottles = async () => {
        throw new ApiError("NETWORK", "no answer", true);
      };
      await ctx.flow.save([rack()]);
      ctx.handlers.bottles = async () => {
        throw refusal;
      };
      await ctx.flow.save([rack()]);
      const label = String(refusal.status);
      expect(stateOf(ctx.batch(), ctx.item(1)), label).toBe("unclear");
      expect(ready(ctx.batch(), ctx.item(1)), label).toBe(false);
      expect(ctx.item(1).mayHaveSaved).toBe(true);
      // not sent again by the main button, which a retry would only meet the same refusal with
      const sentBefore = ctx.adds().length;
      ctx.handlers.bottles = async (body) => added(body as never);
      await ctx.flow.save([rack()]);
      expect(ctx.adds()).toHaveLength(sentBefore);
      // left out is never the way; put aside after a look in the cellar is, for this photo alone
      await ctx.flow.drop(key(1));
      expect(ctx.item(1).dropped).toBe(false);
      ctx.flow.setAside(key(1));
      expect(stateOf(ctx.batch(), ctx.item(1))).toBe("setAside");
      // photo 2 met the same refusal: it stays as it is until it is put aside on its own
      expect(stateOf(ctx.batch(), ctx.item(2))).toBe("unclear");
      expect(summaryOf(ctx.batch())).toMatchObject({ unsure: 1, setAside: 1 });
      ctx.flow.setAside(key(2));
      expect(stateOf(ctx.batch(), ctx.item(2))).toBe("setAside");
      expect(summaryOf(ctx.batch())).toMatchObject({ unsure: 0, setAside: 2, saved: 0 });
      expect(ctx.batch().items).toHaveLength(2);
    }
  });

  it("put aside is only for a photo whose refusals will not tell: never one that can still be tried again", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    ctx.handlers.bottles = async () => {
      throw new ApiError("NETWORK", "no answer", true);
    };
    await ctx.flow.save([rack()]);
    ctx.flow.setAside(key(1));
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("unsure");
    expect(ready(ctx.batch(), ctx.item(1))).toBe(true);
  });

  it("the server's answer to a key it knew is what the photo shows: what it added the first time", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    ctx.handlers.bottles = async (body) => ({ ...added(body as never), replayedDifferent: true });
    await ctx.flow.save([rack()]);
    expect(ctx.item(1).saved).toMatchObject({ replayedDifferent: true, wine: { id: WINE.id } });
  });

  it("after a refused add, another wine chosen is the one sent, also for the photos counted with it", async () => {
    const OTHER = { ...WINE, id: "22222222-2222-4222-8222-222222222222", name: "Autre Cuvée" };
    const ctx = setup();
    await ctx.shoot(2);
    ctx.flow.merge(key(2));
    ctx.handlers.bottles = async () => {
      throw new ApiError("VALIDATION", "No.", false, null, 422);
    };
    await ctx.flow.save([rack()]);
    expect(ctx.adds().map((a) => a.wineId)).toEqual([WINE.id, WINE.id]);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("notSaved");
    ctx.flow.choose(key(1), { kind: "existing", wine: OTHER });
    ctx.flow.confirm(key(1));
    ctx.handlers.bottles = async (body) => added(body as never);
    await ctx.flow.save([rack()]);
    expect(
      ctx
        .adds()
        .slice(2)
        .map((a) => [a.idempotencyKey, a.wineId]),
    ).toEqual([
      [key(1), OTHER.id],
      [key(2), OTHER.id],
    ]);
  });

  it("a new wine made on an add that did not go through is the photo's wine from then on: never renamed into a second one", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unknownWine();
    await ctx.shoot(1);
    ctx.handlers.bottles = async () => {
      throw new ApiError("VALIDATION", "No.", false, null, 422);
    };
    await ctx.flow.save([rack()]);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("notSaved");
    expect(ctx.item(1).createdWine).toMatchObject({ id: "wine-new" });
    expect(ctx.item(1).choice).toMatchObject({ kind: "existing", wine: { id: "wine-new" } });
    const fields = ctx.item(1).fields;
    ctx.flow.editNew(key(1), { ...fields, producer: "Renamed House" });
    ctx.flow.choose(key(1), { kind: "existing", wine: WINE });
    expect(ctx.item(1).fields).toEqual(fields);
    expect(ctx.item(1).choice).toMatchObject({ kind: "existing", wine: { id: "wine-new" } });
    ctx.handlers.bottles = async (body) => added(body as never);
    await ctx.flow.save([rack()]);
    expect(ctx.calls.filter((c) => c.path === "/wines")).toHaveLength(1);
    expect(ctx.adds().map((a) => a.wineId)).toEqual(["wine-new", "wine-new"]);
  });

  it("what the button counted is what is added: a photo ready during the run waits, and nothing changes meanwhile", async () => {
    const ctx = setup();
    await ctx.shoot(3);
    ctx.flow.holdDetails(key(2), true); // a price half typed: not ready at the press
    let release: () => void = () => undefined;
    const first = new Promise<void>((resolve) => (release = resolve));
    ctx.handlers.bottles = async (body) => {
      await first;
      return added(body as never);
    };
    const run = ctx.flow.save([rack()]);
    await flush();
    expect(ctx.batch().saving).toBe(true);
    ctx.flow.holdDetails(key(2), false); // ready now, during the run
    ctx.flow.setPlaceFor(key(3), { kind: "none" });
    ctx.flow.setDetails(key(3), { quantity: 4, priceCents: null, purchasedAt: null });
    await ctx.flow.drop(key(3));
    ctx.flow.merge(key(3));
    expect(ctx.item(3)).toMatchObject({ place: { kind: "auto" }, quantity: 1, dropped: false });
    expect(ctx.item(3).mergedInto ?? null).toBeNull();
    release();
    await run;
    expect(ctx.adds().map((a) => a.idempotencyKey)).toEqual([key(1), key(3)]);
    expect(ctx.adds()[1]).toMatchObject({ quantity: 1, locationId: RACK });
    // the next press adds it
    await ctx.flow.save([
      rack([
        { row: 1, col: 1 },
        { row: 1, col: 2 },
      ]),
    ]);
    expect(ctx.adds().map((a) => a.idempotencyKey)).toEqual([key(1), key(3), key(2)]);
  });

  it("after each add the places are read again, and the rest is planned over them", async () => {
    const ctx = setup();
    await ctx.shoot(2);
    // meanwhile somebody put a bottle on (1,2), where photo 2 was planned
    ctx.handlers.racks = async () => {
      const now = rack([
        { row: 1, col: 1 },
        { row: 1, col: 2 },
      ]);
      now.bottles[0]!.bottleId = "bottle-0";
      return { units: [now], unplaced: [] };
    };
    await ctx.flow.save([rack()]);
    expect(ctx.adds().map((a) => [a.idempotencyKey, a.slot])).toEqual([
      [key(1), { row: 1, col: 1 }],
      [key(2), { row: 1, col: 3 }],
    ]);
    expect(ctx.calls.filter((c) => c.path === "/racks").length).toBeGreaterThan(0);
    expect(new Set(ctx.households)).toEqual(new Set([HOME]));
  });

  it("an added bottle moved off its spot since frees that spot for the plan", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    await ctx.flow.save([rack()]);
    expect(planItemsOf(ctx.batch(), [rack()], [])[0]!.place).toMatchObject({ kind: "spot" });
    expect(planItemsOf(ctx.batch(), [rack()], [{ bottleId: "bottle-0" }])[0]!.place).toEqual({
      kind: "none",
    });
  });

  it("a photo perhaps added on its spot is sent again first, before other bottles can take that spot", async () => {
    const ctx = setup();
    let n = 0;
    ctx.handlers.scan = async () => (++n === 1 ? unsure() : found());
    await ctx.shoot(2);
    let first = true;
    ctx.handlers.bottles = async (body) => {
      if (first) {
        first = false;
        throw new ApiError("NETWORK", "no answer", true);
      }
      return added(body as never);
    };
    // photo 1 still needs checking (the plan keeps (1,1) for it); photo 2, proposed (1,2), may have been added
    await ctx.flow.save([rack()]);
    expect(ctx.adds()).toEqual([
      expect.objectContaining({ idempotencyKey: key(2), slot: { row: 1, col: 2 } }),
    ]);
    ctx.flow.confirm(key(1), true);
    await ctx.flow.save([rack()]);
    // photo 2 goes first although photo 1 comes before it; photo 1, the same wine, is planned next to it
    expect(
      ctx
        .adds()
        .slice(1)
        .map((a) => [a.idempotencyKey, a.slot]),
    ).toEqual([
      [key(2), { row: 1, col: 2 }],
      [key(1), { row: 1, col: 3 }],
    ]);
  });

  it("a photo that needs checking is confirmed with one tap on its card: the best match it showed, never anything unseen", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unsure();
    await ctx.shoot(1);
    expect(quickLookOf(ctx.item(1))).toMatchObject({
      wine: { source: "match", choice: { kind: "existing", wine: { id: WINE.id } } },
      others: 1,
      vintageMissing: false,
      missing: null,
    });
    // a confirmation that did not come from the card accepts nothing the person was not shown
    ctx.flow.confirm(key(1));
    expect(ready(ctx.batch(), ctx.item(1))).toBe(false);
    ctx.flow.confirm(key(1), true);
    expect(ctx.item(1).choice).toMatchObject({ kind: "existing", wine: { id: WINE.id } });
    expect(ready(ctx.batch(), ctx.item(1))).toBe(true);
    await ctx.flow.save([rack()]);
    expect(ctx.adds()).toEqual([expect.objectContaining({ wineId: WINE.id, year: 2019 })]);
  });

  it("a wine under a producer written otherwise is never taken with one tap, nor a second made of it", async () => {
    const ctx = setup();
    const theirs = { ...WINE, producer: "Domaine Jean Fictif" };
    ctx.handlers.scan = async () =>
      ({ ...unsure(), matches: [{ wine: theirs, score: 0.8 }] }) as unknown as ScanResult;
    await ctx.shoot(1);
    const item = ctx.item(1);
    expect(ready(ctx.batch(), item)).toBe(false);
    expect(quickLookOf(item).wine).toMatchObject({ source: "reading", choice: { kind: "new" } });
    // so the card has no one tap: it leads to the review, which asks
    expect(nearOf(ctx.batch(), item, []).map((w) => w.id)).toEqual([theirs.id]);
    expect(whyOf(item.result!, theirs)).toEqual(["maker_written"]);
  });

  const terrasses = () =>
    ({
      ...unknownWine(),
      facts: facts({ ...unknownWine().facts, name: "Les Terrasses" }),
    }) as unknown as ScanResult;

  /** Two photos of a wine nobody has yet, the second spelled a little otherwise and read this surely. */
  const twins = (confidence: "low" | "high") => {
    const ctx = setup();
    let n = 0;
    ctx.handlers.scan = async () =>
      ++n === 1
        ? terrasses()
        : ({
            ...unknownWine(),
            facts: facts({
              ...unknownWine().facts,
              name: "Les Terrases",
              confidence: { producer: confidence, name: confidence, year: "high" },
            }),
          } as unknown as ScanResult);
    let made = 0;
    ctx.handlers.wine = async (body) => ({
      ...WINE,
      ...(body as object),
      id: ++made === 1 ? "wine-new" : `wine-new-${made}`,
    });
    return ctx;
  };

  it("a new wine that nearly is one the household got after the photo was read: no one tap, the review shows it", async () => {
    const ctx = twins("low");
    await ctx.shoot(2);
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("check");
    expect(nearOf(ctx.batch(), ctx.item(2), [WINE])).toEqual([]); // nobody has it: one tap is right

    await ctx.flow.save([rack()]); // the first is added, and its wine made
    expect(ctx.item(1).saved).not.toBeNull();
    // known at once, though the cellar was not read again
    expect(nearOf(ctx.batch(), ctx.item(2), [WINE]).map((w) => w.id)).toEqual(["wine-new"]);

    // in the review, theirs is chosen: then one tap is right again, and no second wine is made
    ctx.flow.choose(key(2), { kind: "existing", wine: ctx.item(1).createdWine! });
    expect(nearOf(ctx.batch(), ctx.item(2), [WINE])).toEqual([]);
    ctx.flow.confirm(key(2), true);
    await ctx.flow.save([rack()]);
    expect(ctx.calls.filter((c) => c.path === "/wines")).toHaveLength(1);
    expect(ctx.adds().map((a) => a.wineId)).toEqual(["wine-new", "wine-new"]);
  });

  it("adding them all: a photo read for sure stops for a look when its near twin was made just before it", async () => {
    const ctx = twins("high");
    await ctx.shoot(2);
    expect([1, 2].map((i) => ready(ctx.batch(), ctx.item(i)))).toEqual([true, true]);
    await ctx.flow.save([rack()]);
    expect(ctx.adds()).toHaveLength(1);
    expect(ctx.calls.filter((c) => c.path === "/wines")).toHaveLength(1);
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("check");
    // the person looks and says it is another wine: then it is
    ctx.flow.confirm(key(2));
    await ctx.flow.save([rack()]);
    expect(ctx.calls.filter((c) => c.path === "/wines")).toHaveLength(2);
    expect(ctx.adds()).toHaveLength(2);
  });

  it("several photos of exactly the same new wine are added in one go: the server keeps them one wine", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unknownWine();
    ctx.handlers.wine = async (body) => ({ ...WINE, ...(body as object), id: "wine-new" });
    await ctx.shoot(3);
    await ctx.flow.save([rack()]);
    expect(ctx.adds().map((a) => a.wineId)).toEqual(["wine-new", "wine-new", "wine-new"]);
  });

  it("one that came into the cellar in another way counts too; the very same, or one offered already, does not", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => terrasses();
    await ctx.shoot(1);
    const { producer, name, type } = ctx.item(1).fields;
    const same = { ...WINE, id: "wine-same", producer, name, type: type! };
    const theirs = { ...same, id: "wine-theirs", name: "Les Terrases" };
    const elsewhere = { ...theirs, id: "wine-elsewhere", producer: "Domaine Ancien" };
    expect(nearOf(ctx.batch(), ctx.item(1), [WINE, same, elsewhere])).toEqual([]);
    expect(nearOf(ctx.batch(), ctx.item(1), [WINE, theirs]).map((w) => w.id)).toEqual([theirs.id]);

    const other = setup();
    other.handlers.scan = async () =>
      ({ ...unsure(), facts: facts({ region: "Elsewhere", countryCode: "IT" }) }) as never;
    await other.shoot(1);
    expect(nearOf(other.batch(), other.item(1), [WINE])).toEqual([]);
  });

  it("a label without a year: the card offers no vintage or a year, and Confirm waits for one", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () =>
      ({ ...unsure(), facts: facts({ year: null }) }) as unknown as ScanResult;
    await ctx.shoot(1);
    expect(quickLookOf(ctx.item(1)).vintageMissing).toBe(true);
    ctx.flow.confirm(key(1), true);
    expect(ctx.item(1).confirmed).toBe(false);
    ctx.flow.setYear(key(1), null); // "No vintage", tapped on the card
    ctx.flow.confirm(key(1), true);
    expect(ready(ctx.batch(), ctx.item(1))).toBe(true);
    await ctx.flow.save([rack()]);
    expect(ctx.adds()[0]).toMatchObject({ year: null });
  });

  it("nothing readable: no wine is offered for one tap, the missing field is named", async () => {
    const ctx = setup();
    let n = 0;
    ctx.handlers.scan = async () =>
      ++n === 1
        ? unread("not-a-label")
        : ({
            ...found(),
            facts: facts({ producer: "Quite Another House" }),
          } as unknown as ScanResult);
    await ctx.shoot(2);
    expect(quickLookOf(ctx.item(1))).toMatchObject({ wine: null, missing: "producer" });
    ctx.flow.confirm(key(1), true);
    expect(ready(ctx.batch(), ctx.item(1))).toBe(false);
    // a match the label contradicts is never the one tap: the label as read is, as a new wine
    expect(quickLookOf(ctx.item(2))).toMatchObject({
      wine: {
        source: "reading",
        choice: { kind: "new", wine: { producer: "Quite Another House" } },
      },
    });
  });

  it("a weak match the label contradicts: one tap adds the wine as read, never the household's other wine", async () => {
    const ctx = setup();
    // the label: Domaine Fictif, Puligny-Montrachet; the household's: Domaine Fictif, Cuvée Exemple
    ctx.handlers.scan = async () =>
      ({ ...unsure(), facts: facts({ name: "Puligny-Montrachet" }) }) as unknown as ScanResult;
    await ctx.shoot(1);
    expect(quickLookOf(ctx.item(1))).toMatchObject({
      wine: { source: "reading", choice: { kind: "new", wine: { name: "Puligny-Montrachet" } } },
      others: 2,
    });
    ctx.flow.confirm(key(1), true);
    expect(ctx.item(1).choice).toMatchObject({ kind: "new", wine: { name: "Puligny-Montrachet" } });
    await ctx.flow.save([rack()]);
    expect(ctx.calls.find((c) => c.path === "/wines")?.body).toMatchObject({
      producer: "Domaine Fictif",
      name: "Puligny-Montrachet",
    });
    expect(ctx.adds()).toEqual([expect.objectContaining({ wineId: "wine-new" })]);
  });

  it("a label without a name of its own is named by its appellation: another wine of the producer is no one-tap match", async () => {
    const ctx = setup();
    // read as "Domaine Fictif, Puligny-Montrachet": no name, the appellation; the household's: Cuvée Exemple
    ctx.handlers.scan = async () =>
      ({
        ...unsure(),
        facts: facts({ name: null, appellation: "Puligny-Montrachet" }),
      }) as unknown as ScanResult;
    await ctx.shoot(1);
    expect(quickLookOf(ctx.item(1))).toMatchObject({
      wine: { source: "reading", choice: { kind: "new", wine: { name: "Puligny-Montrachet" } } },
      others: 2,
    });
    ctx.flow.confirm(key(1), true);
    expect(ctx.item(1).choice).toMatchObject({ kind: "new", wine: { name: "Puligny-Montrachet" } });
  });

  it("a label of which only the producer was read is never taken as a new wine without a look: the name is asked for", async () => {
    const ctx = setup();
    const read = async (over: Record<string, unknown>) => {
      ctx.handlers.scan = async () =>
        ({ ...unknownWine(), facts: facts({ name: null, ...over }) }) as unknown as ScanResult;
      await ctx.shoot(1);
    };
    await read({ region: null });
    expect(quickLookOf(ctx.item(1))).toMatchObject({ wine: null, missing: "name" });
    ctx.flow.confirm(key(1), true);
    // only the region: it stands in for the name, and the card shows it to be confirmed
    await read({ region: "Bourgogne" });
    expect(quickLookOf(ctx.item(2))).toMatchObject({
      wine: { choice: { kind: "new", wine: { name: "Bourgogne" } } },
    });
    // the appellation is what such a wine is called
    await read({ region: null, appellation: "Puligny-Montrachet" });
    expect(ctx.batch().items.map((i) => stateOf(ctx.batch(), i))).toEqual([
      "check",
      "check",
      "found",
    ]);
    ctx.flow.confirm(key(2), true);
    expect(ctx.batch().items.map((i) => ready(ctx.batch(), i))).toEqual([false, true, true]);
  });

  it("a label named by its appellation still matches the household's wine of that name in one tap", async () => {
    const PULIGNY = { ...WINE, name: "Puligny-Montrachet" };
    const ctx = setup();
    ctx.handlers.scan = async () =>
      ({
        ...unsure(),
        facts: facts({ name: null, appellation: "Puligny-Montrachet" }),
        matches: [
          { wine: PULIGNY, score: 0.6 },
          { wine: { ...WINE, id: "22222222-2222-4222-8222-222222222222" }, score: 0.5 },
        ],
      }) as unknown as ScanResult;
    await ctx.shoot(1);
    expect(quickLookOf(ctx.item(1))).toMatchObject({
      wine: { source: "match", choice: { kind: "existing", wine: { id: WINE.id } } },
      others: 1,
    });
    ctx.flow.confirm(key(1), true);
    await ctx.flow.save([rack()]);
    expect(ctx.adds()).toEqual([expect.objectContaining({ wineId: WINE.id })]);
  });

  it("a new wine the person started typing is never replaced by the best match", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unsure();
    await ctx.shoot(1);
    ctx.flow.editNew(key(1), { ...ctx.item(1).fields, producer: "Typed House" });
    expect(quickLookOf(ctx.item(1))).toMatchObject({
      wine: { source: "typed", choice: { kind: "new", wine: { producer: "Typed House" } } },
      others: 2,
    });
    ctx.flow.confirm(key(1), true);
    expect(ctx.item(1).choice).toMatchObject({ kind: "new", wine: { producer: "Typed House" } });
    expect(ready(ctx.batch(), ctx.item(1))).toBe(true);
  });

  it("a counted photo is ready when its first photo is, and needs its own look once counted separately", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unsure();
    await ctx.shoot(2);
    for (const k of [key(1), key(2)]) ctx.flow.choose(k, { kind: "existing", wine: WINE });
    ctx.flow.confirm(key(2));
    expect(ctx.item(2).confirmed).toBe(true);
    ctx.flow.merge(key(2));
    expect(ready(ctx.batch(), ctx.item(2))).toBe(false);
    // confirming the counted photo vouches for nothing: its reading is not what is shown
    ctx.flow.confirm(key(2), true);
    expect(ready(ctx.batch(), ctx.item(2))).toBe(false);
    ctx.flow.confirm(key(1));
    expect(ready(ctx.batch(), ctx.item(2))).toBe(true);
    ctx.flow.unmerge(key(2));
    expect(ctx.item(2).confirmed).toBe(false);
    expect(stateOf(ctx.batch(), ctx.item(2))).toBe("check");
  });

  it("an added photo holds the spot its bottle is on now, not the one it was sent with", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    await ctx.flow.save([rack()]);
    expect(ctx.adds()[0]).toMatchObject({ slot: { row: 1, col: 1 } });
    const bottle = ctx.item(1).saved!.bottleIds[0]!;
    const now = rack([{ row: 2, col: 3 }]);
    now.bottles[0]!.bottleId = bottle;
    expect(planItemsOf(ctx.batch(), [now])[0]!.place).toMatchObject({
      kind: "spot",
      row: 2,
      col: 3,
    });
    // the places not read yet: the spot it was sent with stands
    expect(planItemsOf(ctx.batch(), [])[0]!.place).toMatchObject({ kind: "spot", row: 1, col: 1 });
  });

  it("a placement whose answer was lost but which went through counts as placed once the places are read", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    await ctx.flow.save();
    const bottle = ctx.item(1).saved!.bottleIds[0]!;
    ctx.handlers.move = async () => {
      throw new ApiError("NETWORK", "no answer", true);
    };
    await ctx.flow.placeBottle(key(1), bottle, { locationId: RACK, row: 1, col: 3 });
    expect(ctx.item(1).moves[bottle]).toMatchObject({ status: "failed" });
    const units = [rack([{ row: 1, col: 3 }])];
    units[0]!.bottles[0]!.bottleId = bottle;
    expect(bottlesNowOf(ctx.item(1), { units, unplaced: [] })).toEqual({
      placed: 1,
      unplaced: 0,
      first: { label: "Small rack", row: 1, col: 3 },
    });
    // places read before the add do not know the bottle: no answer from them
    expect(bottlesNowOf(ctx.item(1), { units: [rack()], unplaced: [] })).toBeNull();
  });

  it("a photo that follows another and is sent before it (an exact spot) creates the new wine once", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unknownWine();
    await ctx.shoot(2);
    ctx.flow.merge(key(2));
    ctx.flow.setPlaceFor(key(2), {
      kind: "spot",
      locationId: RACK,
      label: "Small rack",
      row: 2,
      col: 3,
    });
    await ctx.flow.save([rack()]);
    expect(ctx.adds().map((a) => a.idempotencyKey)).toEqual([key(2), key(1)]);
    expect(ctx.calls.filter((c) => c.path === "/wines")).toHaveLength(1);
    expect(ctx.adds().map((a) => a.wineId)).toEqual(["wine-new", "wine-new"]);
  });
});

describe("a place somebody deleted, or made smaller, while the batch was on the phone", () => {
  /**
   * The server's places and adds, in the order the real one checks them (server/cellar/service.ts, `addBottles`): a key
   * that asked for something else is answered with what it added; then the place, then the spot in it; then the same
   * request again; then whether the spot is free.
   */
  function cellar(ctx: ReturnType<typeof setup>, ...units: RackUnit[]) {
    const known = new Map<string, { asked: string; answer: AddBottlesResult }>();
    const world = {
      units,
      known,
      /** Every bottle in the cellar. */
      bottles: [] as string[],
      /** Runs right before the add with this number (from 1) arrives. */
      before: new Map<number, () => void>(),
      unread: false,
      delete: (id: string) => (world.units = world.units.filter((u) => u.id !== id)),
      shrink: (id: string, rows: number) =>
        (world.units = world.units.map((u) => (u.id === id ? { ...u, rows } : u))),
    };
    let n = 0;
    ctx.handlers.racks = async () => {
      if (world.unread) throw new ApiError("NETWORK", "no answer", true);
      return { units: world.units, unplaced: [] };
    };
    ctx.handlers.lookup = async (keys) => ({
      adds: keys.flatMap((k) => (known.has(k) ? [{ key: k, result: known.get(k)!.answer }] : [])),
    });
    ctx.handlers.bottles = async (raw) => {
      world.before.get((n += 1))?.();
      const { idempotencyKey, ...body } = raw as AddBottles;
      const asked = JSON.stringify(body);
      const prior = known.get(idempotencyKey!);
      if (prior && prior.asked !== asked) return { ...prior.answer, replayedDifferent: true };
      const unit = world.units.find((u) => u.id === body.locationId);
      if (body.locationId && !unit)
        throw new ApiError("NOT_FOUND", "We couldn't find that place.", false, null, 404);
      if (unit && body.slot && (body.slot.row > unit.rows || body.slot.col > unit.cols))
        throw new ApiError(
          "VALIDATION",
          "That spot doesn't exist in this place.",
          false,
          null,
          422,
        );
      if (prior) return { ...prior.answer, replayed: true };
      const answer = {
        ...added(body as never),
        bottleIds: Array.from({ length: body.quantity }, (_, i) => `${idempotencyKey}-${i}`),
      };
      world.bottles.push(...answer.bottleIds);
      known.set(idempotencyKey!, { asked, answer });
      return answer;
    };
    return world;
  }
  const SMALL = { kind: "unit", locationId: RACK, label: "Small rack" } as const;
  const LOW = { kind: "spot", locationId: RACK, label: "Small rack", row: 2, col: 1 } as const;
  const other = () => rack([], RACK_B, "Other rack");
  const states = (ctx: ReturnType<typeof setup>) =>
    ctx.batch().items.map((i) => stateOf(ctx.batch(), i));
  /** What the screen shows of each photo's place, over the places it read. */
  const planned = (ctx: ReturnType<typeof setup>, units: RackUnit[]) => {
    const left = placesLeft(units, ctx.batch().lost);
    const plan = planPlaces(planItemsOf(ctx.batch(), left), left);
    return ctx.batch().items.map((i) => plan.get(i.key)!);
  };
  const sentKeys = (ctx: ReturnType<typeof setup>) => ctx.adds().map((a) => a.idempotencyKey);

  it.each([
    ["the places can be read again", false],
    ["the places cannot be read again", true],
  ])(
    "deleted halfway: one add finds out, nothing more is sent there, and every photo stays (%s)",
    async (_, unread) => {
      const ctx = setup();
      await ctx.shoot(4);
      for (const n of [1, 2, 3]) ctx.flow.setPlaceFor(key(n), SMALL);
      const world = cellar(ctx, rack(), other());
      world.unread = unread;
      world.before.set(2, () => world.delete(RACK));
      const old = [rack(), other()];
      await ctx.flow.save(old);
      expect(sentKeys(ctx)).toEqual([key(1), key(2)]);
      expect(states(ctx)).toEqual(["saved", "notSaved", "found", "found"]);
      expect(placeGone(ctx.item(2).saveError)).toBe("place");
      expect(ctx.item(2).result).not.toBeNull();
      // said to be gone, also over the places as they were read before; the app's own proposal is another place
      expect(planned(ctx, old).slice(1)).toMatchObject([
        { kind: "gone", label: "Small rack" },
        { kind: "gone", label: "Small rack" },
        { kind: "placed", locationId: RACK_B, proposed: true },
      ]);
      // pressed again: never to that place
      await ctx.flow.save(old);
      expect(sentKeys(ctx)).toEqual([key(1), key(2), key(4)]);
      expect(ctx.adds().at(-1)).toMatchObject({ locationId: RACK_B });
      // the person chooses: no place for one, another place for the other
      ctx.flow.setPlaceFor(key(2), { kind: "none" });
      expect(stateOf(ctx.batch(), ctx.item(2))).toBe("found");
      ctx.flow.setPlaceFor(key(3), { kind: "unit", locationId: RACK_B, label: "Other rack" });
      await ctx.flow.save(old);
      expect(ctx.adds().slice(3)).toMatchObject([
        { idempotencyKey: key(2), locationId: null },
        { idempotencyKey: key(3), locationId: RACK_B },
      ]);
      expect(states(ctx)).toEqual(["saved", "saved", "saved", "saved"]);
      expect(world.bottles).toHaveLength(4);
      expect(ctx.scans()).toHaveLength(4); // no label read twice
    },
  );

  it("deleted, with one choice for all that are left", async () => {
    const ctx = setup();
    await ctx.shoot(3);
    ctx.flow.setPlaceForAll(SMALL);
    const world = cellar(ctx, rack());
    world.before.set(1, () => world.delete(RACK));
    await ctx.flow.save([rack()]);
    expect(sentKeys(ctx)).toEqual([key(1)]);
    ctx.flow.setPlaceForAll({ kind: "none" });
    await ctx.flow.save([]);
    expect(states(ctx)).toEqual(["saved", "saved", "saved"]);
    expect(world.bottles).toHaveLength(3);
  });

  it("the app's own proposal in a deleted place: the new proposal is shown before anything goes there", async () => {
    const ctx = setup();
    await ctx.shoot(2);
    const world = cellar(ctx, rack(), other());
    world.before.set(1, () => world.delete(RACK));
    await ctx.flow.save([rack(), other()]);
    expect(sentKeys(ctx)).toEqual([key(1)]);
    expect(planned(ctx, [rack(), other()])).toMatchObject([
      { kind: "placed", locationId: RACK_B },
      { kind: "placed", locationId: RACK_B },
    ]);
    await ctx.flow.save([rack(), other()]);
    expect(states(ctx)).toEqual(["saved", "saved"]);
    expect(world.bottles).toHaveLength(2);
  });

  it.each([
    ["the places can be read again", false],
    ["the places cannot be read again", true],
  ])(
    "made smaller: the spot is gone, not taken; it is not tried again, and the rest of the place still is (%s)",
    async (_, unread) => {
      const ctx = setup();
      await ctx.shoot(2);
      ctx.flow.setPlaceFor(key(1), LOW);
      ctx.flow.setPlaceFor(key(2), SMALL);
      const world = cellar(ctx, rack());
      world.unread = unread;
      world.shrink(RACK, 1);
      await ctx.flow.save([rack()]);
      expect(stateOf(ctx.batch(), ctx.item(1))).toBe("notSaved");
      expect(placeGone(ctx.item(1).saveError)).toBe("spot");
      expect(ctx.item(1).place).toEqual(LOW); // the person's choice, not swapped for another
      // in a smaller place that was read, the photo for its next free spot went on; unread, it waits for the next press
      expect(sentKeys(ctx)).toEqual(unread ? [key(1)] : [key(1), key(2)]);
      for (const units of [[rack()], world.units])
        expect(planned(ctx, units)[0]).toMatchObject({
          kind: "gone",
          label: "Small rack",
          slot: { row: 2, col: 1 },
        });
      await ctx.flow.save([rack()]);
      expect(sentKeys(ctx)).toEqual([key(1), key(2)]);
      expect(stateOf(ctx.batch(), ctx.item(2))).toBe("saved");
      ctx.flow.setPlaceFor(key(1), { ...LOW, row: 1, col: 3 });
      await ctx.flow.save([rack()]);
      expect(states(ctx)).toEqual(["saved", "saved"]);
      expect(world.bottles).toHaveLength(2);
    },
  );

  it("perhaps added, then its place is gone: the server is asked, and one that added nothing goes elsewhere", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    ctx.flow.setPlaceFor(key(1), SMALL);
    ctx.handlers.bottles = async () => {
      throw new ApiError("NETWORK", "no answer", true); // it never arrived
    };
    await ctx.flow.save([rack()]);
    expect(states(ctx)).toEqual(["unsure"]);
    const world = cellar(ctx);
    // the server may still be busy with that try: it is not let go yet, however often it is tried
    for (const ms of [0, ADDING_AT_MOST_MS - 1]) {
      ctx.tick(ms);
      await ctx.flow.save([rack()]);
      expect(states(ctx)).toEqual(["unsure"]);
      expect(placeChangeable(ctx.item(1))).toBe(false);
      await ctx.flow.drop(key(1));
      expect(ctx.item(1).dropped).toBe(false);
    }
    ctx.tick(1);
    await ctx.flow.save([rack()]);
    expect(states(ctx)).toEqual(["notSaved"]);
    expect(ctx.item(1)).toMatchObject({ mayHaveSaved: false, sent: null });
    expect(placeChangeable(ctx.item(1))).toBe(true);
    ctx.flow.setPlaceFor(key(1), { kind: "none" });
    await ctx.flow.save([rack()]);
    expect(new Set(sentKeys(ctx))).toEqual(new Set([key(1)]));
    expect(states(ctx)).toEqual(["saved"]);
    expect(world.bottles).toHaveLength(1);
  });

  it("perhaps added, and still on its way when its key is asked: the photo stays, and shows what it added", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    ctx.flow.setPlaceFor(key(1), SMALL);
    const world = cellar(ctx, rack());
    const { bottles } = ctx.handlers;
    let arrive: () => Promise<unknown> = async () => undefined;
    ctx.handlers.bottles = async (body) => {
      arrive = () => bottles(body);
      throw new ApiError("NETWORK", "no answer", true);
    };
    await ctx.flow.save([rack()]);
    ctx.handlers.bottles = bottles;
    const { units } = world;
    world.delete(RACK);
    await ctx.flow.save([rack()]);
    expect(states(ctx)).toEqual(["unsure"]);
    // that first try had seen the place, and is done only now
    world.units = units;
    await arrive();
    world.delete(RACK);
    await ctx.flow.save([rack()]);
    expect(states(ctx)).toEqual(["saved"]);
    expect(ctx.item(1).saved!.bottleIds).toEqual(world.bottles);
    expect(world.bottles).toHaveLength(1);
  });

  it("a place deleted while another was filled: what was planned there waits until its new place was seen", async () => {
    const FULL = [
      { row: 1, col: 2 },
      { row: 1, col: 3 },
      { row: 2, col: 1 },
      { row: 2, col: 2 },
      { row: 2, col: 3 },
    ];
    const RACK_C = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    const ctx = setup();
    await ctx.shoot(3);
    const old = [rack(FULL), other(), rack([], RACK_C, "Third rack")];
    const world = cellar(ctx, ...old);
    const places = () =>
      planned(ctx, old).map((p) => (p.kind === "placed" ? p.locationId : p.kind));
    expect(places()).toEqual([RACK, RACK_B, RACK_B]);
    world.before.set(1, () => world.delete(RACK_B));
    await ctx.flow.save(old, 1);
    // no refusal at all: the places read after the first add no longer had it
    expect(ctx.adds().map((a) => a.locationId)).toEqual([RACK]);
    expect(states(ctx)).toEqual(["saved", "found", "found"]);
    // the screen has read them again, and shows the third rack: now they go there
    await ctx.flow.save(world.units, 2);
    expect(ctx.adds().map((a) => a.locationId)).toEqual([RACK, RACK_C, RACK_C]);
    expect(states(ctx)).toEqual(["saved", "saved", "saved"]);
    expect(world.bottles).toHaveLength(3);
  });

  it("made smaller and back to its old size: the spot is there again once the places are read again", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    ctx.flow.setPlaceFor(key(1), LOW);
    const world = cellar(ctx, rack());
    world.shrink(RACK, 1);
    await ctx.flow.save([rack()], 1);
    await ctx.flow.save([rack()], 1);
    expect(sentKeys(ctx)).toEqual([key(1)]);
    world.shrink(RACK, 2);
    await ctx.flow.save([rack()], 2);
    expect(ctx.adds().at(-1)).toMatchObject({ locationId: RACK, slot: { row: 2, col: 1 } });
    expect(states(ctx)).toEqual(["saved"]);
    expect(world.bottles).toHaveLength(1);
  });

  it("an added bottle that is given a place or spot that is gone: neither is offered again", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    await ctx.flow.save();
    const bottle = ctx.item(1).saved!.bottleIds[0]!;
    const refuse = (error: ApiError) => (ctx.handlers.move = async () => Promise.reject(error));
    refuse(new ApiError("VALIDATION", "That spot doesn't exist in this place.", false, null, 422));
    await ctx.flow.placeBottle(key(1), bottle, { locationId: RACK, row: 2, col: 1 }, 7);
    refuse(new ApiError("NOT_FOUND", "We couldn't find that place.", false, null, 404));
    await ctx.flow.placeBottle(key(1), bottle, { locationId: RACK_B, row: 1, col: 1 }, 7);
    expect(ctx.item(1).moves[bottle]).toMatchObject({ status: "failed" });
    const left = placesLeft([rack(), other()], ctx.batch().lost, 7);
    expect(left).toMatchObject([{ id: RACK, lost: [{ row: 2, col: 1 }] }]);
  });

  it("perhaps added, and it was: the same refusal, and the photo shows what its key added, never a second bottle", async () => {
    const ctx = setup();
    await ctx.shoot(1);
    ctx.flow.setPlaceFor(key(1), SMALL);
    const world = cellar(ctx, rack());
    const { bottles } = ctx.handlers;
    ctx.handlers.bottles = async (body) => {
      await bottles(body);
      throw new ApiError("NETWORK", "no answer", true); // it arrived, its answer did not
    };
    await ctx.flow.save([rack()]);
    ctx.handlers.bottles = bottles;
    world.delete(RACK); // its bottle was moved, and the place deleted
    // the server cannot be asked just now: still perhaps added, and still tried again
    const { lookup } = ctx.handlers;
    ctx.handlers.lookup = async () => {
      throw new ApiError("NETWORK", "no answer", true);
    };
    await ctx.flow.save([rack()]);
    expect(states(ctx)).toEqual(["unsure"]);
    expect(placeChangeable(ctx.item(1))).toBe(false);
    ctx.handlers.lookup = lookup;
    await ctx.flow.save([rack()]);
    expect(states(ctx)).toEqual(["saved"]);
    expect(ctx.item(1).saved!.bottleIds).toEqual(world.bottles);
    expect(world.bottles).toHaveLength(1);
  });
});

describe("a missing year is never guessed", () => {
  it("does not save a photo whose vintage is not decided until the person gives one, or says NV", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () =>
      ({ ...found(), facts: facts({ year: null }) }) as unknown as ScanResult;
    await ctx.shoot(2);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("check");
    ctx.flow.merge(ctx.item(2).key);
    await ctx.flow.save();
    expect(ctx.adds()).toHaveLength(0);
    ctx.flow.setYear(ctx.item(1).key, null); // NV, said by the person
    await ctx.flow.save();
    expect(ctx.adds().map((a) => [a.idempotencyKey, a.year])).toEqual([
      [key(1), null],
      [key(2), null],
    ]);
  });
});

describe("every request names the batch's own household", () => {
  it("the batch start, each photo, the wine, the adds and the completion", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unknownWine();
    await ctx.shoot(2);
    await ctx.flow.save();
    await ctx.flow.end();
    expect(ctx.calls.map((c) => c.path)).toEqual([
      "/scan-sessions",
      "/scans",
      "/scans",
      "/wines",
      "/bottles",
      "/wines",
      "/bottles",
      `/scan-sessions/${SESSION}/complete`,
    ]);
    expect(new Set(ctx.households)).toEqual(new Set([HOME]));
  });
});

describe("the wipe list", () => {
  it("clears the batch on every wipe (sign-out, a session that ends), with the photo files", async () => {
    const wipe = fakeWipeParts(new QueryClient());
    const batches = createBatchStore();
    batches.set({
      id: 1,
      userId: "user-a",
      householdId: HOME,
      sessionId: SESSION,
      items: [],
      counter: 0,
      limit: 20,
      stop: null,
      kept: null,
      saving: false,
      preparing: 0,
    });
    for (const clean of wipeCleaners({ ...wipe.parts, batches })) await clean();
    expect(batches.get()).toBeNull();
  });
});

/** Photos from the scanner's own viewfinder, through the finder its screen uses (features/add/viewfinder-model.ts). */
describe("photos from the viewfinder", () => {
  const SHOT: TakenFile = { uri: "file:///cache/Camera/a.jpg", width: 3024, height: 4032 };

  async function viewfinder() {
    const ctx = setup();
    // as device/camera.ts takes it: the photo out of the viewfinder first, then its copies
    const copies = ctx.camera.take.getMockImplementation()!;
    /** The copies of the next photos wait for this, when set. */
    let making: Promise<unknown> | null = null;
    ctx.camera.take = vi.fn(async (source: PhotoSource | Viewfinder, taken?: () => void) => {
      if (typeof source === "object" && !(await source.shoot())) return null;
      taken?.();
      await making;
      return copies();
    }) as never;
    const finder = createFinder({
      camera: { allowed: async () => true, discard: async () => undefined },
      later: () => () => undefined,
    });
    finder.here(true);
    await finder.open();
    finder.ready(finder.get().attempt);
    const press = (take: () => Promise<TakenFile>) =>
      ctx.flow.add({ shoot: () => finder.shoot(take) });
    /** The tray as the screen shows it: the photos of the batch not left out, with a mark. */
    const tray = () =>
      ctx
        .batch()
        .items.map((i) => ({ n: i.n, thumb: i.thumbUri!, dot: dotOf(stateOf(ctx.batch(), i)) }))
        .filter((p) => p.dot !== null);
    const copiesWaitFor = (work: Promise<unknown>) => (making = work);
    return { ...ctx, finder, press, tray, copiesWaitFor };
  }

  it("a double tap adds one photo, and sends one", async () => {
    const ctx = await viewfinder();
    const shot = deferred<TakenFile>();
    const take = vi.fn(() => shot.promise);
    const taps = [ctx.press(take), ctx.press(take)];
    shot.resolve(SHOT);
    expect(await Promise.all(taps)).toEqual([{ status: "added" }, { status: "cancelled" }]);
    await flush();
    expect(take).toHaveBeenCalledTimes(1);
    expect(ctx.tray()).toHaveLength(1);
    expect(ctx.scans()).toHaveLength(1);
  });

  it("the tray loses nothing: every photo taken is in it, in order, whatever became of its reading", async () => {
    const ctx = await viewfinder();
    let read = 0;
    ctx.handlers.scan = async () => {
      read += 1;
      if (read === 2) throw new ApiError("INTERNAL", "no", false, null, 500);
      return found();
    };
    for (let i = 0; i < 4; i += 1) {
      await ctx.press(async () => SHOT);
      await flush();
    }
    const tray = ctx.tray();
    expect(tray.map((p) => p.n)).toEqual([1, 2, 3, 4]);
    expect(new Set(tray.map((p) => p.thumb)).size).toBe(4);
    for (const photo of tray) expect(ctx.disk.files.has(photo.thumb)).toBe(true);
    // only what the person takes out is gone from it
    ctx.flow.drop(ctx.item(3).key);
    await flush();
    expect(ctx.tray().map((p) => p.n)).toEqual([1, 2, 4]);
  });

  it("going to the list during a photo waits for it, and the photo is in the batch", async () => {
    const ctx = await viewfinder();
    const shot = deferred<TakenFile>();
    const pressed = ctx.press(() => shot.promise);
    const gone = vi.fn();
    void ctx.finder.settled().then(gone);
    await flush();
    expect(gone).not.toHaveBeenCalled();
    shot.resolve(SHOT);
    await pressed;
    expect(gone).toHaveBeenCalledTimes(1);
    expect(ctx.tray()).toHaveLength(1);
  });

  it("a camera that goes in the middle of a photo adds nothing, and what was there stays", async () => {
    const ctx = await viewfinder();
    await ctx.press(async () => SHOT);
    const result = await ctx.press(() => Promise.reject(new Error("unmounted")));
    expect(result.status).toBe("failed");
    expect(ctx.tray()).toHaveLength(1);
  });

  it("Review right after the shutter, then adding or ending at once: the last photo is not lost", async () => {
    const ctx = await viewfinder();
    await ctx.press(async () => SHOT);
    await flush();
    const copy = deferred<void>();
    ctx.copiesWaitFor(copy.promise);
    const pressed = ctx.press(async () => SHOT);
    expect(ctx.batch().preparing).toBe(1);
    await ctx.finder.settled(); // the list opens: the photo is out of the camera, and not in the batch yet
    await flush();
    expect(ctx.tray()).toHaveLength(1);
    expect(await ctx.flow.end()).toBe(false);
    await ctx.flow.save();
    expect(ctx.adds()).toEqual([]);

    copy.resolve();
    expect(await pressed).toEqual({ status: "added" });
    await flush();
    expect(ctx.batch().preparing).toBe(0);
    expect(ctx.tray()).toHaveLength(2);
    await ctx.flow.save();
    expect(ctx.adds()).not.toEqual([]);
    expect(await ctx.flow.end()).toBe(true);
    expect(ctx.store.get()).toBeNull();
  });

  it("no moment lies between on its way and in the batch", async () => {
    const ctx = await viewfinder();
    const seen: number[] = [];
    ctx.store.subscribe(() => seen.push(ctx.batch().preparing + ctx.batch().items.length));
    await ctx.press(async () => SHOT);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(1);
  });

  it("a photo that fails, or is not taken, holds nothing up", async () => {
    const ctx = await viewfinder();
    await ctx.press(() => Promise.reject(new Error("no")));
    expect(ctx.batch().preparing).toBe(0);
    expect((await ctx.press(async () => SHOT)).status).toBe("cancelled"); // the camera starts again
    expect(ctx.batch().preparing).toBe(0);
    ctx.finder.ready(ctx.finder.get().attempt);
    ctx.copiesWaitFor(Promise.reject(new Error("no space")));
    expect((await ctx.press(async () => SHOT)).status).toBe("failed");
    expect(ctx.batch().preparing).toBe(0);
    expect(await ctx.flow.end()).toBe(true);
  });

  it("a photo given up leaves nothing behind: the others are added, and no reading is started for it", async () => {
    const ctx = await viewfinder();
    await ctx.press(async () => SHOT);
    await flush();
    const copy = deferred<void>();
    ctx.copiesWaitFor(copy.promise);
    const stuck = ctx.press(async () => SHOT);
    await flush(); // out of the camera: the next one can be taken
    const behind = ctx.press(async () => SHOT);
    await flush();
    expect(ctx.batch().preparing).toBe(2);
    copy.reject(new Error("took too long")); // device/camera.ts
    expect((await Promise.all([stuck, behind])).map((r) => r.status)).toEqual(["failed", "failed"]);
    expect(ctx.batch().preparing).toBe(0);
    await ctx.flow.save();
    await flush();
    expect(ctx.adds()).toHaveLength(1);
    expect(ctx.scans()).toHaveLength(1);
    expect(ctx.tray()).toHaveLength(1);
  });

  it("each batch counts its own photos: one of a batch dropped meanwhile changes nothing in the next", async () => {
    const ctx = await viewfinder();
    const [old, own] = [deferred<void>(), deferred<void>()];
    ctx.copiesWaitFor(old.promise);
    const before = ctx.press(async () => SHOT);
    await flush();
    ctx.switchTo("another-household");
    await ctx.flow.scopeChanged("user-a", "another-household");
    ctx.flow.begin("user-a");
    ctx.copiesWaitFor(own.promise);
    const after = ctx.press(async () => SHOT);
    await flush();
    expect(ctx.batch().preparing).toBe(1);
    old.resolve();
    expect((await before).status).toBe("cancelled");
    expect(ctx.batch().preparing).toBe(1);
    own.resolve();
    expect((await after).status).toBe("added");
    expect(ctx.batch().preparing).toBe(0);
  });

  it("is dropped with its batch when the person turns out to be someone else, on its way or not", async () => {
    const ctx = await viewfinder();
    const copy = deferred<void>();
    ctx.copiesWaitFor(copy.promise);
    const pressed = ctx.press(async () => SHOT);
    await flush();
    expect(await ctx.flow.end()).toBe(false);
    expect(await ctx.flow.scopeChanged(null, undefined)).toBe(true); // as runtime.ts drops it
    expect(ctx.store.get()).toBeNull();
    copy.resolve();
    expect((await pressed).status).toBe("cancelled");
    expect([...ctx.disk.files]).toEqual([]);
  });

  it("one from the library holds it up once chosen, not while someone looks around", async () => {
    const ctx = setup();
    const chosen = deferred<void>();
    const copy = deferred<void>();
    const copies = ctx.camera.take.getMockImplementation()!;
    ctx.camera.take = vi.fn(async (_source: PhotoSource | Viewfinder, taken?: () => void) => {
      await chosen.promise;
      taken?.();
      await copy.promise;
      return copies();
    }) as never;
    const adding = ctx.flow.add("library");
    await flush();
    expect(ctx.batch().preparing).toBe(0);
    chosen.resolve();
    await flush();
    expect(ctx.batch().preparing).toBe(1);
    expect(await ctx.flow.end()).toBe(false);
    copy.resolve();
    expect(await adding).toEqual({ status: "added" });
    expect(ctx.batch().preparing).toBe(0);
  });

  it("another household during a photo: none of its files is kept, and nothing is sent", async () => {
    const ctx = await viewfinder();
    const shot = deferred<TakenFile>();
    const pressed = ctx.press(() => shot.promise);
    ctx.switchTo("another-household");
    expect(await ctx.flow.scopeChanged("user-a", "another-household")).toBe(true);
    shot.resolve(SHOT);
    expect(await pressed).toEqual({ status: "cancelled" });
    await flush();
    expect(ctx.scans()).toEqual([]);
    expect(ctx.files.pending()).toEqual([]);
    expect([...ctx.disk.files]).toEqual([]);
  });
});

describe("a photo without an answer is filled in by hand", () => {
  const typed = {
    producer: "Maison Tapée",
    name: "Blanc",
    type: "white" as const,
    countryCode: "FR",
    region: "",
    appellation: "",
    grapes: "",
  };
  const down = async () => {
    throw new ApiError("NETWORK", "no answer", true);
  };

  it("a lost one: its review opens empty, a late answer is no longer taken, and it is added once, without a photo", async () => {
    const ctx = setup();
    ctx.handlers.scan = down;
    await ctx.shoot(1);
    expect(stateOf(ctx.batch(), ctx.item(1))).toBe("lost");
    expect(canFillIn(ctx.batch(), ctx.item(1))).toBe(true);
    // of an earlier reading: what is typed now is nobody else's
    ctx.store.update(ctx.batch().id, (b) => ({
      ...b,
      items: b.items.map((i) => ({ ...i, record: { id: "a-record", before: { region: "" } } })),
    }));
    ctx.flow.byHand(key(1));
    expect(ctx.item(1)).toMatchObject({ read: "read", editingNew: true, year: null, choice: null });
    expect(ctx.item(1).record).toBeNull();
    expect(ctx.item(1).thumbUri).not.toBeNull();
    ctx.handlers.items = async () => ({
      status: "open",
      pending: 0,
      items: [{ item: key(1), readings: 1, result: found() }],
    });
    await ctx.wait(SETTLE_MS);
    expect(ctx.item(1).result!.outcome).toBe("unread");

    ctx.flow.editNew(key(1), typed);
    ctx.flow.setYear(key(1), 2021);
    ctx.flow.confirm(key(1));
    await ctx.flow.save();
    expect(ctx.adds()).toHaveLength(1);
    expect(ctx.adds()[0]).toMatchObject({ idempotencyKey: key(1), year: 2021 });
    expect(ctx.adds()[0]!.imageId ?? null).toBeNull();
    expect(ctx.scans()).toHaveLength(1);
  });

  it("at a limit: also the photos still waiting, each by itself; what goes on later is read without them", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unread("budget");
    await ctx.shoot(3);
    expect(ctx.batch().items.map((i) => canFillIn(ctx.batch(), i))).toEqual([true, true, true]);
    ctx.flow.byHand(key(2));
    ctx.handlers.scan = async () => found();
    ctx.flow.resume();
    await flush();
    expect(ctx.scans().map((s) => s.sessionItem)).toEqual([key(1), key(1), key(3)]);
    expect(ctx.item(2).result!.outcome).toBe("unread");
  });

  it("without the AI's permission", async () => {
    const ctx = setup();
    ctx.handlers.scan = async () => unread("consent");
    await ctx.shoot(1);
    ctx.flow.byHand(key(1));
    expect(ctx.item(1)).toMatchObject({ read: "read", editingNew: true });
  });

  it("not one that was read, waits its turn, is on its way or was left out", async () => {
    const ctx = setup();
    const answer = deferred<ScanResult>();
    ctx.handlers.scan = () => answer.promise;
    await ctx.shoot(2);
    expect(ctx.batch().items.map((i) => canFillIn(ctx.batch(), i))).toEqual([false, false]);
    ctx.flow.byHand(key(1));
    ctx.flow.byHand(key(2));
    answer.resolve(found());
    await flush();
    expect(ctx.batch().items.map((i) => i.result?.outcome)).toEqual(["found", "found"]);
    expect(canFillIn(ctx.batch(), ctx.item(1))).toBe(false);
    ctx.handlers.scan = down;
    await ctx.shoot(1);
    ctx.flow.drop(key(3));
    expect(canFillIn(ctx.batch(), ctx.item(3))).toBe(false);
  });
});
