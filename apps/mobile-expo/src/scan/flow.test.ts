import type { WineSummary } from "@cellr/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient, type Fetch } from "../api/client";
import { withWriteFaults } from "../api/faults";
import type { LocalPhoto } from "../api/scan";
import { fakeCellr, RecordingFormData, type FakeHousehold } from "../test/fake-cellr";
import { deferred, fakeFiles, settle } from "../test/fakes";
import { createScanFlow, defaultChoice, proposalOf, yearOf, type Camera } from "./flow";
import { createPhotoFileRegistry } from "./photo-files";
import { createScanStore } from "./store";

const BASE = "http://192.168.1.20:3000";

const WINE: WineSummary = {
  id: "wine-fictif",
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

/** "Found": the household's own wine, for sure. */
const found = () => ({
  outcome: "found" as const,
  facts: facts(),
  matches: [{ wine: WINE, score: 0.97 }],
  reason: null,
  labelCorners: null,
});

beforeEach(() => {
  // React Native's FormData takes `{ uri, name, type }` parts; Node's would turn them into text.
  vi.stubGlobal("FormData", RecordingFormData);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** The client as runtime.ts wires it, over the fake server, with the debug switch, for user A. */
function setup(configure: (h: FakeHousehold) => void = (h) => (h.scan = found)) {
  const server = fakeCellr();
  const home = server.household("Household A", [WINE]);
  home.units.push({ id: "rack-1", label: "Small rack", kind: "rack", rows: 2, cols: 3 });
  configure(home);
  server.member("user-a", home, "access-1");

  let user: string | null = "user-a";
  const network = vi.fn<Fetch>((input, init) => server.fetch(input, init));
  const { fetch, faults } = withWriteFaults(network);
  const session = { accessToken: vi.fn(async () => "access-1"), renew: vi.fn(), epoch: () => 0 };
  const api = createApiClient({ baseUrl: BASE, session, fetch });

  const disk = fakeFiles();
  const photoFiles = createPhotoFileRegistry(disk.fs);
  let shot = 0;
  const camera: Camera = {
    take: vi.fn(async () => {
      shot += 1;
      const photo: LocalPhoto = {
        uri: `file:///cache/ImageManipulator/photo-${shot}.jpg`,
        width: 1600,
        height: 1200,
        thumbUri: `file:///cache/ImageManipulator/thumb-${shot}.jpg`,
      };
      for (const uri of [photo.uri, photo.thumbUri!]) {
        disk.files.add(uri);
        photoFiles.add(uri);
      }
      return photo;
    }),
  };
  let keys = 0;
  const store = createScanStore();
  const flow = createScanFlow({
    api,
    store,
    camera,
    files: photoFiles,
    newKey: () => `00000000-0000-4000-8000-00000000000${++keys}`,
    currentUser: () => user,
  });
  return {
    server,
    home,
    network,
    faults,
    flow,
    store,
    disk,
    photoFiles,
    camera,
    signOut: () => (user = null),
  };
}

describe("reading the label", () => {
  it("sends the photo and its small copy to POST /api/v1/scans with the bearer token, and shows the wine", async () => {
    const { flow, store, server } = setup();
    expect(await flow.start("user-a", "camera")).toBe(true);

    const scan = server.requests.find((r) => r.path === "/scans")!;
    expect(scan.method).toBe("POST");
    expect(scan.authorization).toBe("Bearer access-1");
    const form = scan.body as RecordingFormData;
    expect(form.get("photo")).toEqual({
      uri: "file:///cache/ImageManipulator/photo-1.jpg",
      name: "label.jpg",
      type: "image/jpeg",
    });
    expect(form.get("thumb")).toMatchObject({ uri: "file:///cache/ImageManipulator/thumb-1.jpg" });
    expect(form.get("side")).toBe("front");

    const draft = store.get()!;
    expect(draft.result?.outcome).toBe("found");
    expect(draft.choice).toEqual({ kind: "existing", wine: WINE });
    expect(draft.year).toBe(2019);
    expect(draft.busy).toBeNull();
  });

  it("makes no draft when no photo was taken (cancelled, or the permission refused)", async () => {
    const ctx = setup();
    vi.mocked(ctx.camera.take).mockResolvedValueOnce(null);
    expect(await ctx.flow.start("user-a", "camera")).toBe(false);
    expect(ctx.store.get()).toBeNull();
    expect(ctx.server.requests).toEqual([]);
  });

  it("throws away a photo taken while the session changed hands, and sends nothing", async () => {
    const ctx = setup();
    const shutter = deferred<LocalPhoto>();
    vi.mocked(ctx.camera.take).mockImplementationOnce(async () => {
      const photo = await shutter.promise;
      ctx.disk.files.add(photo.uri);
      ctx.photoFiles.add(photo.uri);
      return photo;
    });
    const started = ctx.flow.start("user-a", "camera");
    ctx.signOut();
    shutter.resolve({ uri: "file:///cache/x.jpg", width: 1, height: 1, thumbUri: null });
    expect(await started).toBe(false);
    expect(ctx.store.get()).toBeNull();
    expect(ctx.disk.files.size).toBe(0);
    expect(ctx.server.requests).toEqual([]);
  });

  it("keeps the photo after a network failure and reads it again on request", async () => {
    const ctx = setup();
    ctx.network.mockRejectedValueOnce(new TypeError("Network request failed"));
    await ctx.flow.start("user-a", "camera");
    expect(ctx.store.get()).toMatchObject({ result: null, busy: null });
    expect(ctx.store.get()!.error).toMatchObject({ code: "NETWORK" });

    await ctx.flow.read();
    expect(ctx.store.get()!.result?.outcome).toBe("found");
    expect(ctx.store.get()!.error).toBeNull();
    expect(vi.mocked(ctx.camera.take)).toHaveBeenCalledTimes(1);
  });

  it("offers nothing to save for a label it could not read", async () => {
    const ctx = setup((h) => {
      h.scan = () => ({
        outcome: "unread",
        facts: null,
        matches: [],
        reason: "not-a-label",
        labelCorners: null,
      });
    });
    await ctx.flow.start("user-a", "camera");
    expect(ctx.store.get()!.choice).toBeNull();
    await ctx.flow.save();
    expect(ctx.server.adds()).toEqual([]);
  });
});

describe("choosing the wine", () => {
  it("asks the person when the server is not sure, and saves the one picked", async () => {
    const other: WineSummary = { ...WINE, id: "wine-other", name: "Cuvée Exemple Réserve" };
    const ctx = setup((h) => {
      h.wines.push(other);
      h.scan = () => ({
        outcome: "choose",
        facts: facts(),
        matches: [
          { wine: WINE, score: 0.8 },
          { wine: other, score: 0.78 },
        ],
        reason: null,
        labelCorners: null,
      });
    });
    await ctx.flow.start("user-a", "camera");
    expect(ctx.store.get()!.choice).toBeNull();
    await ctx.flow.save(); // nothing chosen: nothing sent
    expect(ctx.server.adds()).toEqual([]);

    ctx.flow.choose({ kind: "existing", wine: other });
    await ctx.flow.save();
    expect(ctx.home.bottles).toHaveLength(1);
    expect(ctx.home.bottles[0]!.wineId).toBe("wine-other");
  });

  it("creates a wine the household does not have yet, then adds the bottle to it with the scanned photo", async () => {
    const ctx = setup((h) => {
      h.wines = [];
      h.scan = () => ({
        outcome: "new",
        facts: facts({
          producer: "Clos Nouveau",
          name: "Premier Essai",
          year: null,
          nonVintage: true,
        }),
        matches: [],
        reason: null,
        labelCorners: null,
      });
    });
    await ctx.flow.start("user-a", "camera");
    expect(ctx.store.get()!.choice).toMatchObject({
      kind: "new",
      wine: { producer: "Clos Nouveau" },
    });
    expect(ctx.store.get()!.year).toBeNull();

    await ctx.flow.save();
    expect(ctx.home.wines.map((w) => w.name)).toEqual(["Premier Essai"]);
    expect(ctx.home.bottles).toHaveLength(1);
    expect(ctx.home.bottles[0]!.imageId).toBe(ctx.store.get()!.result!.image.id);
    expect(ctx.home.bottles[0]!.year).toBeNull();
  });

  it("proposes a new wine only from a reading the server would accept", () => {
    expect(proposalOf(null)).toBeNull();
    expect(proposalOf(facts({ name: null }))).toBeNull();
    expect(proposalOf(facts({ type: null }))).toBeNull();
    expect(proposalOf(facts({ countryCode: "france" }))).toBeNull();
    expect(proposalOf(facts())).toEqual({
      producer: "Domaine Fictif",
      name: "Cuvée Exemple",
      type: "red",
      countryCode: "FR",
      region: "Bourgogne",
    });
    expect(yearOf(facts({ year: 1700 }))).toBeNull();
    expect(yearOf(facts({ nonVintage: true }))).toBeNull();
    expect(
      defaultChoice({
        ...found(),
        outcome: "choose",
        image: { id: "i", blurColor: null, width: 1, height: 1 },
      }),
    ).toBeNull();
  });
});

describe("saving one bottle exactly once (protocol T6)", () => {
  it("sends one bottle, without a place, with the draft's idempotency key", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.save();

    const add = ctx.server.requests.find((r) => r.path === "/bottles")!;
    expect(add.authorization).toBe("Bearer access-1");
    expect(add.body).toEqual({
      wineId: "wine-fictif",
      year: 2019,
      quantity: 1,
      locationId: null,
      imageId: ctx.store.get()!.result!.image.id,
      idempotencyKey: ctx.store.get()!.key,
    });
    expect(ctx.store.get()!.saved).toMatchObject({ bottleIds: [ctx.home.bottles[0]!.id] });
    expect(ctx.store.get()!.saved?.replayed).toBeUndefined();
  });

  it("the answer is lost on the way back: the retry sends the same key, and there is still one bottle", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");

    ctx.faults.dropNextWriteResponse();
    await ctx.flow.save();
    // The server added it; the phone heard "offline" and does not know.
    expect(ctx.home.bottles).toHaveLength(1);
    const afterFirst = ctx.store.get()!;
    expect(afterFirst.saved).toBeNull();
    expect(afterFirst.error).toBeInstanceOf(ApiError);
    expect(afterFirst.error).toMatchObject({ code: "NETWORK", retryable: true });
    expect(ctx.faults.isArmed()).toBe(false); // fires once

    await ctx.flow.save();
    expect(ctx.home.bottles).toHaveLength(1);
    const [first, second] = ctx.server.adds();
    expect(second).toBe(first);
    expect(first).toBe(afterFirst.key);
    expect(ctx.store.get()!.saved).toMatchObject({
      replayed: true,
      bottleIds: [ctx.home.bottles[0]!.id],
    });
    expect(ctx.store.get()!.attempts).toBe(2);
  });

  it("survives several lost answers and a request that never left the phone", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    ctx.network.mockRejectedValueOnce(new TypeError("Network request failed")); // never reached the server
    await ctx.flow.save();
    ctx.faults.dropNextWriteResponse();
    await ctx.flow.save();
    ctx.faults.dropNextWriteResponse();
    await ctx.flow.save();
    await ctx.flow.save();

    expect(ctx.home.bottles).toHaveLength(1);
    expect(new Set(ctx.server.adds()).size).toBe(1);
    expect(ctx.server.adds()).toHaveLength(3); // the first never arrived
    expect(ctx.store.get()!.saved?.replayed).toBe(true);
  });

  it("a new wine whose creation answer was lost is not created twice", async () => {
    const ctx = setup((h) => {
      h.wines = [];
      h.scan = () => ({
        outcome: "new",
        facts: facts(),
        matches: [],
        reason: null,
        labelCorners: null,
      });
    });
    await ctx.flow.start("user-a", "camera");
    ctx.faults.dropNextWriteResponse(); // the POST /wines answer
    await ctx.flow.save();
    expect(ctx.home.wines).toHaveLength(1);
    expect(ctx.home.bottles).toHaveLength(0);

    await ctx.flow.save();
    expect(ctx.home.wines).toHaveLength(1); // answered with the existing one
    expect(ctx.home.bottles).toHaveLength(1);
  });

  it("keeps the key when the person picks another wine after an attempt that may have gone through", async () => {
    const other: WineSummary = { ...WINE, id: "wine-other", name: "Autre Cuvée" };
    const ctx = setup((h) => {
      h.wines.push(other);
      h.scan = found;
    });
    await ctx.flow.start("user-a", "camera");
    ctx.faults.dropNextWriteResponse();
    await ctx.flow.save();

    ctx.flow.choose({ kind: "existing", wine: other });
    await ctx.flow.save();
    expect(ctx.home.bottles).toHaveLength(1);
    expect(ctx.home.bottles[0]!.wineId).toBe("wine-fictif"); // what was added the first time
    expect(ctx.store.get()!.saved).toMatchObject({ replayed: true, replayedDifferent: true });
  });

  it("sends a double tap once", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await Promise.all([ctx.flow.save(), ctx.flow.save()]);
    expect(ctx.server.adds()).toHaveLength(1);
    expect(ctx.home.bottles).toHaveLength(1);
  });

  it("does not save again once saved", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.save();
    await ctx.flow.save();
    expect(ctx.server.adds()).toHaveLength(1);
  });

  it("a new scan is a new add, with a new key", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.save();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.save();
    const [a, b] = ctx.server.adds();
    expect(a).not.toBe(b);
    expect(ctx.home.bottles).toHaveLength(2);
  });

  it("an answer that arrives after the scan was wiped is thrown away", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    const gate = deferred<Response>();
    ctx.network.mockImplementationOnce(async (input, init) => {
      const response = await ctx.server.fetch(input, init);
      await gate.promise;
      return response;
    });
    const saving = ctx.flow.save();
    await settle();
    ctx.store.clear(); // the wipe's first cleaner
    gate.resolve(new Response());
    await saving;
    expect(ctx.store.get()).toBeNull();
  });
});

describe("placing the saved bottle (protocol T7, plain placement)", () => {
  async function saved() {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.save();
    return ctx;
  }
  const spot = { locationId: "rack-1", row: 2, col: 3 };

  it("moves it with PATCH /api/v1/bottles/:id, never through the Smart Cellar routes", async () => {
    const ctx = await saved();
    await ctx.flow.place(spot, "Small rack");

    const [bottle] = ctx.home.bottles;
    expect(bottle).toMatchObject(spot);
    const move = ctx.server.requests.find((r) => r.method === "PATCH")!;
    expect(move.path).toBe(`/bottles/${bottle!.id}`);
    expect(move.body).toEqual({ action: "move", to: spot });
    expect(move.authorization).toBe("Bearer access-1");
    expect(ctx.server.requests.some((r) => r.path.startsWith("/smart-cellar"))).toBe(false);
    expect(ctx.store.get()!.placed).toEqual({ spot, label: "Small rack" });
  });

  it("the move's answer is lost: moving again is harmless and the bottle is on its spot once", async () => {
    const ctx = await saved();
    ctx.faults.dropNextWriteResponse();
    await ctx.flow.place(spot, "Small rack");
    expect(ctx.store.get()!.placed).toBeNull();
    expect(ctx.store.get()!.error).toMatchObject({ code: "NETWORK" });
    expect(ctx.home.bottles[0]).toMatchObject(spot); // it did happen

    await ctx.flow.place(spot, "Small rack");
    expect(ctx.store.get()!.placed).toEqual({ spot, label: "Small rack" });
    expect(ctx.home.bottles).toHaveLength(1);
  });

  it("says so when the spot was taken meanwhile, and the bottle stays unplaced", async () => {
    const ctx = await saved();
    ctx.home.bottles.push({
      id: "bottle-other",
      wineId: "wine-fictif",
      year: 2019,
      imageId: null,
      ...spot,
    });
    await ctx.flow.place(spot, "Small rack");
    expect(ctx.store.get()!.placed).toBeNull();
    expect(ctx.store.get()!.error).toMatchObject({ code: "CONFLICT" });
    expect(ctx.home.bottles[0]).toMatchObject({ locationId: null });
  });

  it("cannot place before the bottle is saved", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.place(spot, "Small rack");
    expect(ctx.server.requests.some((r) => r.method === "PATCH")).toBe(false);
  });
});

describe("ending a scan", () => {
  it("deletes the photo files and forgets the draft", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    expect(ctx.disk.files.size).toBe(2);
    await ctx.flow.discard();
    expect(ctx.store.get()).toBeNull();
    expect(ctx.disk.files.size).toBe(0);
    expect(ctx.photoFiles.pending()).toEqual([]);
  });

  it("deletes the previous photo when another scan starts", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.start("user-a", "camera");
    expect([...ctx.disk.files]).toEqual([
      "file:///cache/ImageManipulator/photo-2.jpg",
      "file:///cache/ImageManipulator/thumb-2.jpg",
    ]);
  });
});
