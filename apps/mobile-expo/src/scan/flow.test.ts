import type { WineSummary } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient, type Fetch } from "../api/client";
import { withWriteFaults } from "../api/faults";
import type { LocalPhoto } from "../api/scan";
import { fakeCellr, type FakeHousehold, type ReceivedUpload } from "../test/fake-cellr";
import { contentOf, deferred, fakeFiles, jsonResponse, settle } from "../test/fakes";
import {
  createScanFlow,
  defaultChoice,
  leaveWhenGone,
  proposalOf,
  placeOpen,
  readMayHaveReached,
  spotRefused,
  uncertain,
  yearOf,
  type Camera,
  type TakenFile,
} from "./flow";
import type { AiConsentGate, ConsentAnswer } from "./consent-gate";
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

/** The client as runtime.ts wires it, over the fake server, with the debug switch, for user A. */
function setup(
  configure: (h: FakeHousehold) => void = (h) => (h.scan = found),
  bind: { household?: boolean; consent?: AiConsentGate } = {},
) {
  const server = fakeCellr();
  const home = server.household("Household A", [WINE]);
  home.units.push({ id: "rack-1", label: "Small rack", kind: "rack", rows: 2, cols: 3 });
  configure(home);
  server.member("user-a", home, "access-1");

  let user: string | null = "user-a";
  /** The household the app knows as active (`GET /me`); undefined: not known yet. */
  let active: string | null | undefined = home.id;
  const network = vi.fn<Fetch>((input, init) => server.fetch(input, init));
  const { fetch, faults } = withWriteFaults(network);
  let generation = 0;
  const session = {
    accessToken: vi.fn(async () => "access-1"),
    renew: vi.fn(),
    epoch: () => generation,
  };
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
  const changed = vi.fn<(userId: string) => void>();
  const store = createScanStore();
  const flow = createScanFlow({
    api,
    store,
    camera,
    files: photoFiles,
    newKey: () => `00000000-0000-4000-8000-00000000000${++keys}`,
    currentUser: () => user,
    changed,
    ...(bind.household ? { currentHousehold: () => active } : {}),
    ...(bind.consent ? { consent: bind.consent } : {}),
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
    changed,
    session,
    signOut: () => (user = null),
    /** Another household becomes active, on the server and in what the app knows. */
    switchTo: (other: FakeHousehold) => {
      server.member("user-a", other, "access-1");
      active = other.id;
    },
    /** What the app knows as the active household changes, without the server (or before it is known). */
    knownActive: (id: string | null | undefined) => (active = id),
    /** The session changes hands (a wipe, another sign-in): its generation goes up. */
    nextGeneration: () => (generation += 1),
  };
}

describe("reading the label", () => {
  it("sends the photo and its small copy to POST /api/v1/scans with the bearer token, and shows the wine", async () => {
    const { flow, store, server } = setup();
    expect(await flow.start("user-a", "camera")).toEqual({ status: "started" });

    const scan = server.requests.find((r) => r.path === "/scans")!;
    expect(scan.method).toBe("POST");
    expect(scan.authorization).toBe("Bearer access-1");
    // The files' own bytes, as a multipart body that declares its length (the fake server refuses it otherwise).
    const upload = scan.body as ReceivedUpload;
    expect(upload.contentLength).toBe(String(upload.byteLength));
    expect(upload.files.get("photo")).toEqual({
      filename: "label.jpg",
      type: "image/jpeg",
      bytes: contentOf("file:///cache/ImageManipulator/photo-1.jpg"),
    });
    expect(upload.files.get("thumb")).toEqual({
      filename: "thumb.jpg",
      type: "image/jpeg",
      bytes: contentOf("file:///cache/ImageManipulator/thumb-1.jpg"),
    });
    expect(upload.fields.get("side")).toBe("front");

    const draft = store.get()!;
    expect(draft.result?.outcome).toBe("found");
    expect(draft.choice).toEqual({ kind: "existing", wine: WINE });
    expect(draft.year).toBe(2019);
    expect(draft.busy).toBeNull();
  });

  it("makes no draft when no photo was taken (cancelled, or the permission refused)", async () => {
    const ctx = setup();
    vi.mocked(ctx.camera.take).mockResolvedValueOnce(null);
    expect(await ctx.flow.start("user-a", "camera")).toEqual({ status: "cancelled" });
    expect(ctx.store.get()).toBeNull();
    expect(ctx.server.requests).toEqual([]);
  });

  it("a camera or copy failure is reported, and leaves no draft, no file and no request", async () => {
    const ctx = setup();
    const broken = new Error("manipulator failed");
    vi.mocked(ctx.camera.take).mockRejectedValueOnce(broken);
    expect(await ctx.flow.start("user-a", "camera")).toEqual({ status: "failed", error: broken });
    expect(ctx.store.get()).toBeNull();
    expect(ctx.disk.files.size).toBe(0);
    expect(ctx.server.requests).toEqual([]);
  });

  it("a photo file that cannot be read is a failure to read the label, which can be tried again", async () => {
    const ctx = setup();
    ctx.disk.failing.read = true;
    expect(await ctx.flow.start("user-a", "camera")).toEqual({ status: "started" });
    expect(ctx.store.get()).toMatchObject({ result: null, busy: null });
    expect(ctx.store.get()!.error).toBeInstanceOf(Error);
    expect(ctx.server.requests).toEqual([]);

    ctx.disk.failing.read = false;
    await ctx.flow.read();
    expect(ctx.store.get()!.result?.outcome).toBe("found");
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
    expect(await started).toEqual({ status: "cancelled" });
    expect(ctx.store.get()).toBeNull();
    expect(ctx.disk.files.size).toBe(0);
    expect(ctx.server.requests).toEqual([]);
  });

  it("keeps the photo after a network failure and reads it again on a confirmed request", async () => {
    const ctx = setup();
    ctx.network.mockRejectedValueOnce(new TypeError("Network request failed"));
    await ctx.flow.start("user-a", "camera");
    expect(ctx.store.get()).toMatchObject({ result: null, busy: null, readUncertain: true });
    expect(ctx.store.get()!.error).toMatchObject({ code: "NETWORK" });

    // The phone cannot tell "never left" from "answer lost": it is read again only when the person confirms.
    await ctx.flow.read({ again: true });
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

describe("reading again only when it cannot count twice", () => {
  it("after an answer that may have reached the server, the photo is read again only on confirmation", async () => {
    const ctx = setup();
    ctx.faults.dropNextWriteResponse(); // the server keeps the photo and reads it; the phone hears "offline"
    await ctx.flow.start("user-a", "camera");
    const scans = () => ctx.server.requests.filter((r) => r.path === "/scans").length;
    expect(scans()).toBe(1);
    expect(ctx.store.get()).toMatchObject({ result: null, readUncertain: true });

    await ctx.flow.read(); // a plain "try again": not offered, and not done
    expect(scans()).toBe(1);

    await ctx.flow.read({ again: true }); // the person confirmed it may count as another scan
    expect(scans()).toBe(2);
    expect(ctx.store.get()).toMatchObject({ readUncertain: false });
    expect(ctx.store.get()!.result?.outcome).toBe("found");
  });

  it("tells which failures may have reached the server", () => {
    expect(readMayHaveReached(new ApiError("NETWORK", "", true))).toBe(true);
    expect(readMayHaveReached(new ApiError("INTERNAL", "", true))).toBe(true);
    expect(readMayHaveReached(new ApiError("AI_UNAVAILABLE", "", true))).toBe(true);
    expect(readMayHaveReached(new ApiError("RATE_LIMITED", "", false))).toBe(false);
    expect(readMayHaveReached(new ApiError("UPLOAD_REJECTED", "", false))).toBe(false);
    expect(readMayHaveReached(new Error("cannot read file"))).toBe(false); // nothing was sent
  });

  it("a scan left while the upload waits for a renewed token sends nothing", async () => {
    const ctx = setup();
    const token = deferred<string>();
    ctx.session.accessToken.mockImplementationOnce(() => token.promise);
    const started = ctx.flow.start("user-a", "camera");
    await settle();
    expect(ctx.store.get()?.busy).toBe("reading");
    expect(await ctx.flow.leave()).toBe(false);
    token.resolve("access-1");
    await started;
    expect(ctx.server.requests.filter((r) => r.path === "/scans")).toEqual([]);
  });

  it("a save discarded while POST /bottles waits for a renewed token sends no bottle", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    const token = deferred<string>();
    ctx.session.accessToken.mockImplementationOnce(() => token.promise);
    const saving = ctx.flow.save();
    await settle();
    await ctx.flow.discard();
    token.resolve("access-1");
    await saving;
    expect(ctx.server.adds()).toEqual([]);
    expect(ctx.home.bottles).toHaveLength(0);
  });

  it.each(["leave", "discard"] as const)(
    "a scan ended (%s) while the photo is still being taken or prepared sends nothing and makes no draft",
    async (end) => {
      const ctx = setup();
      const shutter = deferred<LocalPhoto>();
      vi.mocked(ctx.camera.take).mockImplementationOnce(async () => {
        const photo = await shutter.promise;
        ctx.disk.files.add(photo.uri);
        ctx.photoFiles.add(photo.uri);
        return photo;
      });
      const started = ctx.flow.start("user-a", "camera");
      await settle();
      await ctx.flow[end](); // no draft yet: Cancel while the camera or the copy is still busy
      shutter.resolve({ uri: "file:///cache/x.jpg", width: 1, height: 1, thumbUri: null });
      expect(await started).toEqual({ status: "cancelled" });
      expect(ctx.store.get()).toBeNull();
      expect(ctx.disk.files.size).toBe(0);
      expect(ctx.server.requests).toEqual([]);
    },
  );

  it("a scanner dismissed by the swipe (the screen goes away, no button) while the photo is prepared sends nothing", async () => {
    const ctx = setup();
    const shutter = deferred<LocalPhoto>();
    vi.mocked(ctx.camera.take).mockImplementationOnce(async () => {
      const photo = await shutter.promise;
      ctx.disk.files.add(photo.uri);
      ctx.photoFiles.add(photo.uri);
      return photo;
    });
    const gone = leaveWhenGone(ctx.flow); // what the screen's effect hands back for its unmount
    const started = ctx.flow.start("user-a", "camera");
    await settle();
    gone();
    shutter.resolve({ uri: "file:///cache/x.jpg", width: 1, height: 1, thumbUri: null });
    expect(await started).toEqual({ status: "cancelled" });
    expect(ctx.store.get()).toBeNull();
    expect(ctx.server.requests).toEqual([]);
  });

  it("a scanner dismissed by the swipe during a save keeps the scan and its key", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    const saving = ctx.flow.save();
    leaveWhenGone(ctx.flow)();
    await saving;
    expect(ctx.store.get()?.saved).not.toBeNull();
  });

  it("of two scans started one after the other, only the later one's photo is used", async () => {
    const ctx = setup();
    const shutter = deferred<LocalPhoto>();
    vi.mocked(ctx.camera.take).mockImplementationOnce(async () => {
      const photo = await shutter.promise;
      ctx.disk.files.add(photo.uri);
      ctx.photoFiles.add(photo.uri);
      return photo;
    });
    const first = ctx.flow.start("user-a", "camera");
    await settle();
    await ctx.flow.leave();
    const second = ctx.flow.start("user-a", "library"); // its photo comes at once
    expect(await second).toEqual({ status: "started" });
    shutter.resolve({ uri: "file:///cache/x.jpg", width: 1, height: 1, thumbUri: null });
    expect(await first).toEqual({ status: "cancelled" });
    expect(ctx.server.requests.filter((r) => r.path === "/scans")).toHaveLength(1);
  });

  it("a scan left while its files are still being read sends nothing", async () => {
    const ctx = setup();
    const reading = deferred<void>();
    const readFile = ctx.disk.fs.readFile;
    ctx.disk.fs.readFile = async (uri) => {
      const bytes = await readFile(uri);
      if (uri.includes("thumb")) await reading.promise; // the small copy is slow
      return bytes;
    };
    const started = ctx.flow.start("user-a", "camera");
    await settle();
    expect(ctx.store.get()?.busy).toBe("reading");
    expect(await ctx.flow.leave()).toBe(false);
    reading.resolve();
    await started;
    expect(ctx.server.requests.filter((r) => r.path === "/scans")).toEqual([]);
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

  it("read as a new wine, but one of their own: the bottle goes to that one, and no wine is made", async () => {
    const ctx = setup((h) => {
      h.scan = () => ({
        outcome: "new",
        facts: facts({ producer: "Dom. Fictief", name: "Cuvee Exempel" }),
        matches: [],
        reason: null,
        labelCorners: null,
      });
    });
    await ctx.flow.start("user-a", "camera");
    expect(ctx.store.get()!).toMatchObject({ editingNew: true, choice: { kind: "new" } });
    const { key, fields } = ctx.store.get()!;
    ctx.flow.choose({ kind: "existing", wine: WINE }); // found with "Search your wines"
    expect(ctx.store.get()!).toMatchObject({ editingNew: false, key, fields });
    await ctx.flow.save();
    expect(ctx.server.requests.filter((r) => r.path === "/wines")).toEqual([]);
    expect(ctx.home.wines).toHaveLength(1);
    expect(ctx.home.bottles.map((b) => b.wineId)).toEqual([WINE.id]);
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

describe("saying how many bottles of a scanned wine, where, and what they cost", () => {
  const add = {
    quantity: 3,
    priceCents: 1250,
    purchasedAt: "2026-12-01",
    place: { spot: { locationId: "rack-1", row: 1, col: 2 }, label: "Small rack" },
  };

  it("adds them in one add, with the draft's key and photo, the first on the chosen spot", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.save(add);
    const sent = ctx.server.requests.find((r) => r.path === "/bottles")!;
    expect(sent.body).toEqual({
      wineId: "wine-fictif",
      year: 2019,
      quantity: 3,
      locationId: "rack-1",
      slot: { row: 1, col: 2 },
      priceCents: 1250,
      purchasedAt: "2026-12-01",
      imageId: ctx.store.get()!.result!.image.id,
      idempotencyKey: ctx.store.get()!.key,
    });
    expect(ctx.home.bottles).toHaveLength(3);
    // the first on the spot chosen, the others on free spots of the same place (the server's own rule)
    expect(ctx.home.bottles[0]).toMatchObject({ locationId: "rack-1", row: 1, col: 2 });
    expect(ctx.home.bottles.every((b) => b.locationId === "rack-1")).toBe(true);
    expect(ctx.store.get()).toMatchObject({ placed: add.place });
    expect(ctx.store.get()!.saved!.bottleIds).toHaveLength(3);
  });

  it("a lost answer: the retry sends the same key, and there are still three bottles", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    ctx.faults.dropNextWriteResponse();
    await ctx.flow.save(add);
    expect(uncertain(ctx.store.get())).toBe(true);
    await ctx.flow.save(add);
    expect(ctx.home.bottles).toHaveLength(3);
    expect(ctx.store.get()!.saved?.replayed).toBe(true);
    expect(new Set(ctx.server.adds())).toEqual(new Set([ctx.store.get()!.key]));
  });

  it("not placed yet: no place and no spot are sent", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.save({ ...add, quantity: 2, place: null });
    const sent = ctx.server.requests.find((r) => r.path === "/bottles")!;
    expect(sent.body).toMatchObject({ quantity: 2, locationId: null });
    expect(sent.body).not.toHaveProperty("slot");
    expect(ctx.store.get()!.placed).toBeNull();
  });

  it("a spot taken meanwhile (409) adds nothing: another place may be chosen, and the same key saves there", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    ctx.home.bottles.push({
      id: "bottle-other",
      wineId: "wine-fictif",
      year: 2019,
      imageId: null,
      locationId: "rack-1",
      row: 1,
      col: 2,
    });
    expect(placeOpen(ctx.store.get())).toBe(true);
    await ctx.flow.save(add);
    expect(ctx.store.get()!.error).toMatchObject({ code: "CONFLICT" });
    expect(ctx.home.bottles).toHaveLength(1);
    // not a dead end: the save may not have gone through, yet the place and the details may be chosen again
    expect(uncertain(ctx.store.get())).toBe(true);
    expect(spotRefused(ctx.store.get())).toBe(true);
    expect(placeOpen(ctx.store.get())).toBe(true);
    const other = { spot: { locationId: "rack-1", row: 2, col: 1 }, label: "Small rack" };
    await ctx.flow.save({ ...add, place: other });
    expect(ctx.store.get()!.saved!.bottleIds).toHaveLength(3);
    expect(ctx.home.bottles.filter((b) => b.id !== "bottle-other")[0]).toMatchObject({
      row: 2,
      col: 1,
    });
    expect(new Set(ctx.server.adds())).toEqual(new Set([ctx.store.get()!.key]));
    expect(ctx.store.get()!.placed).toEqual(other);
  });

  it("a place someone deleted meanwhile is no dead end either: another may be chosen, and the same key saves there", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.save({
      ...add,
      place: { spot: { locationId: "rack-gone", row: 1, col: 1 }, label: "Old rack" },
    });
    expect(ctx.store.get()!.error).toMatchObject({ code: "NOT_FOUND" });
    expect(ctx.home.bottles).toHaveLength(0);
    expect(placeOpen(ctx.store.get())).toBe(true);
    await ctx.flow.save(add);
    expect(ctx.store.get()!.saved!.bottleIds).toHaveLength(3);
    expect(new Set(ctx.server.adds())).toEqual(new Set([ctx.store.get()!.key]));
  });

  const other = { spot: { locationId: "rack-1", row: 2, col: 1 }, label: "Small rack" };
  const bottlesSent = (ctx: ReturnType<typeof setup>) =>
    ctx.server.requests
      .filter((r) => r.path === "/bottles")
      .map((r) => r.body as Record<string, unknown>);

  it("after a 409, correcting the vintage first leaves the place open, and the new spot is the one sent", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    ctx.home.bottles.push({
      id: "bottle-other",
      wineId: "wine-fictif",
      year: 2019,
      imageId: null,
      locationId: "rack-1",
      row: 1,
      col: 2,
    });
    await ctx.flow.save(add);
    ctx.flow.setYear(2018); // clears the error: the refusal is still known
    expect(ctx.store.get()!.error).toBeNull();
    expect(spotRefused(ctx.store.get())).toBe(true);
    expect(placeOpen(ctx.store.get())).toBe(true);
    await ctx.flow.save({ ...add, place: other });
    const sent = bottlesSent(ctx);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({
      year: 2018,
      slot: { row: 2, col: 1 },
      idempotencyKey: sent[0]!.idempotencyKey,
    });
    expect(ctx.store.get()!.saved!.bottleIds).toHaveLength(3);
  });

  it("after a 409, a new spot chosen first and the wine corrected afterwards: the new spot is sent, never the old one", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    ctx.home.bottles.push({
      id: "bottle-other",
      wineId: "wine-fictif",
      year: 2019,
      imageId: null,
      locationId: "rack-1",
      row: 1,
      col: 2,
    });
    await ctx.flow.save(add);
    const picked = { ...add, place: other }; // the screen holds the new spot
    ctx.flow.choose(ctx.store.get()!.choice!); // then a correction, which clears the error
    ctx.flow.setYear(2017);
    expect(placeOpen(ctx.store.get())).toBe(true);
    await ctx.flow.save(picked);
    const sent = bottlesSent(ctx);
    expect(sent[1]).toMatchObject({ year: 2017, slot: { row: 2, col: 1 } });
    expect(ctx.home.bottles.filter((b) => b.id !== "bottle-other")).toHaveLength(3);
  });

  it("a 409, then a new spot whose answer is lost: locked again, and the retry is the second add, not what the screen holds", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    ctx.home.bottles.push({
      id: "bottle-other",
      wineId: "wine-fictif",
      year: 2019,
      imageId: null,
      locationId: "rack-1",
      row: 1,
      col: 2,
    });
    await ctx.flow.save(add);
    ctx.faults.dropNextWriteResponse();
    await ctx.flow.save({ ...add, place: other });
    expect(placeOpen(ctx.store.get())).toBe(false);
    await ctx.flow.save({ ...add, quantity: 9, place: null });
    const sent = bottlesSent(ctx);
    expect(sent).toHaveLength(3);
    expect(sent[2]).toEqual(sent[1]);
    expect(ctx.home.bottles.filter((b) => b.id !== "bottle-other")).toHaveLength(3);
  });

  it("a lost answer (no 409) stays frozen also after the vintage is corrected: nothing is added twice", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    ctx.faults.dropNextWriteResponse();
    await ctx.flow.save(add);
    ctx.flow.setYear(2011);
    expect(placeOpen(ctx.store.get())).toBe(false);
    expect(spotRefused(ctx.store.get())).toBe(false);
    await ctx.flow.save({ ...add, quantity: 1, place: null });
    const sent = bottlesSent(ctx);
    expect(sent[1]).toMatchObject({
      quantity: 3,
      slot: { row: 1, col: 2 },
      idempotencyKey: sent[0]!.idempotencyKey,
    });
    expect(ctx.home.bottles).toHaveLength(3);
    expect(ctx.store.get()!.saved?.replayed).toBe(true);
  });

  it("after an answer that may have gone through, the place is locked and the add is sent again exactly as it was", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    ctx.faults.dropNextWriteResponse();
    await ctx.flow.save(add);
    expect(placeOpen(ctx.store.get())).toBe(false);
    expect(spotRefused(ctx.store.get())).toBe(false);
    // whatever the screen holds now, the retry is the first add
    await ctx.flow.save({ ...add, quantity: 6, priceCents: null, place: null });
    const sent = ctx.server.requests.filter((r) => r.path === "/bottles").map((r) => r.body);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(ctx.home.bottles).toHaveLength(3);
    expect(ctx.store.get()!.saved?.replayedDifferent).toBeUndefined();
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
    // The answer describes the first add: that is what the screen names (copy.ts, savedLines and replayText).
    expect(ctx.store.get()!.saved).toMatchObject({
      replayed: true,
      replayedDifferent: true,
      wine: { id: "wine-fictif" },
      year: 2019,
    });
  });

  it("an answer cut off on the way (unreadable JSON) is a failure, and the retry with the same key finds the bottle", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    ctx.network.mockImplementationOnce(async (input, init) => {
      await ctx.server.fetch(input, init); // the server adds it…
      return jsonResponse(201); // …and the phone gets a 201 whose body cannot be read
    });
    await ctx.flow.save();
    expect(ctx.home.bottles).toHaveLength(1);
    expect(ctx.store.get()!.saved).toBeNull();
    expect(ctx.store.get()!.error).toMatchObject({ code: "NETWORK", retryable: true });

    await ctx.flow.save();
    expect(ctx.home.bottles).toHaveLength(1);
    expect(ctx.store.get()!.saved?.replayed).toBe(true);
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

describe("leaving while a save may have gone through (the key is never lost)", () => {
  /** A setup whose POST /wines is held until `release`: the save is in flight, between the wine and the bottle. */
  function holdingWines() {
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
    const gate = deferred<void>();
    ctx.network.mockImplementation(async (input, init) => {
      if (init.method === "POST" && input.endsWith("/wines")) await gate.promise;
      return ctx.server.fetch(input, init);
    });
    return { ...ctx, release: () => gate.resolve() };
  }

  it("leaving during POST /wines keeps the scan and its key; the save finishes, with one bottle", async () => {
    const ctx = holdingWines();
    await ctx.flow.start("user-a", "camera");
    const key = ctx.store.get()!.key;
    const saving = ctx.flow.save();
    await settle();
    expect(uncertain(ctx.store.get())).toBe(true);

    expect(await ctx.flow.leave()).toBe(true);
    expect(ctx.store.get()?.key).toBe(key);
    expect(ctx.disk.files.size).toBe(2); // its photo too: it is still this scan's

    ctx.release();
    await saving;
    expect(ctx.home.bottles).toHaveLength(1);
    expect(ctx.server.adds()).toEqual([key]);
    expect(ctx.store.get()!.saved).not.toBeNull();
  });

  it("discarding during POST /wines (confirmed, or the wipe) sends no POST /bottles afterwards", async () => {
    const ctx = holdingWines();
    await ctx.flow.start("user-a", "camera");
    const saving = ctx.flow.save();
    await settle();

    await ctx.flow.discard();
    ctx.release();
    await saving;
    expect(ctx.home.wines).toHaveLength(1); // that request was already out
    expect(ctx.server.adds()).toEqual([]);
    expect(ctx.home.bottles).toHaveLength(0);
    expect(ctx.store.get()).toBeNull();
    expect(ctx.disk.files.size).toBe(0);
  });

  it("after a failed save, leaving keeps the scan, a new scan is refused, and coming back the retry adds nothing new", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    ctx.faults.dropNextWriteResponse();
    await ctx.flow.save();
    const key = ctx.store.get()!.key;

    expect(await ctx.flow.leave()).toBe(true);
    expect(await ctx.flow.start("user-a", "camera")).toEqual({ status: "pending" });
    expect(vi.mocked(ctx.camera.take)).toHaveBeenCalledTimes(1);
    expect(ctx.store.get()!.key).toBe(key);

    await ctx.flow.save();
    expect(ctx.home.bottles).toHaveLength(1);
    expect(ctx.server.adds()).toEqual([key, key]);
    expect(ctx.store.get()!.saved?.replayed).toBe(true);
  });

  it("leaving a scan with nothing at stake ends it: before any save, or once saved", async () => {
    const before = setup();
    await before.flow.start("user-a", "camera");
    expect(await before.flow.leave()).toBe(false);
    expect(before.store.get()).toBeNull();
    expect(before.disk.files.size).toBe(0);

    const after = setup();
    await after.flow.start("user-a", "camera");
    await after.flow.save();
    expect(uncertain(after.store.get())).toBe(false);
    expect(await after.flow.leave()).toBe(false);
    expect(after.store.get()).toBeNull();
  });
});

describe("the cellar is told about a change (it refreshes its answers)", () => {
  const spot = { locationId: "rack-1", row: 1, col: 1 };
  /** The next request reaches the server at once, and its answer comes back when the gate opens. */
  const holdNextAnswer = (ctx: ReturnType<typeof setup>) => {
    const gate = deferred<void>();
    ctx.network.mockImplementationOnce(async (input, init) => {
      const response = await ctx.server.fetch(input, init);
      await gate.promise;
      return response;
    });
    return () => gate.resolve();
  };

  it("after a save and after a placement", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.save();
    expect(ctx.changed).toHaveBeenCalledTimes(1);
    await ctx.flow.place(spot, "Small rack");
    expect(ctx.changed).toHaveBeenCalledTimes(2);
    expect(ctx.changed).toHaveBeenLastCalledWith("user-a");
  });

  it("also for a slow placement that succeeds after Done left the scan", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.save();
    const release = holdNextAnswer(ctx);
    const placing = ctx.flow.place(spot, "Small rack");
    await settle();
    expect(await ctx.flow.leave()).toBe(false); // saved: nothing at stake, the draft is gone
    release();
    await placing;

    expect(ctx.home.bottles[0]).toMatchObject(spot);
    expect(ctx.store.get()).toBeNull();
    expect(ctx.changed).toHaveBeenCalledTimes(2); // the save, and this placement
  });

  it("not when the session changed hands before the answer came", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    await ctx.flow.save();
    const release = holdNextAnswer(ctx);
    const placing = ctx.flow.place(spot, "Small rack");
    await settle();
    ctx.nextGeneration();
    release();
    await placing;
    expect(ctx.changed).toHaveBeenCalledTimes(1); // the save only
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

describe("a scan belongs to the person and the household it began in", () => {
  /** The next request reaches the server at once, and its answer comes back when the gate opens. */
  const holdNextAnswer = (ctx: ReturnType<typeof setup>) => {
    const gate = deferred<void>();
    ctx.network.mockImplementationOnce(async (input, init) => {
      const response = await ctx.server.fetch(input, init);
      await gate.promise;
      return response;
    });
    return () => gate.resolve();
  };
  const bound = (configure?: (h: FakeHousehold) => void) => setup(configure, { household: true });

  it("the draft carries the household that was active when it began", async () => {
    const ctx = bound();
    await ctx.flow.start("user-a", "camera");
    expect(ctx.store.get()!.householdId).toBe(ctx.home.id);
  });

  it("no scan begins while the active household is not known yet", async () => {
    const ctx = bound();
    ctx.knownActive(undefined);
    expect(await ctx.flow.start("user-a", "camera")).toEqual({ status: "cancelled" });
    expect(vi.mocked(ctx.camera.take)).not.toHaveBeenCalled();
    expect(ctx.server.requests).toEqual([]);
  });

  it("a switch to another household drops the draft, its key and its photo files", async () => {
    const ctx = bound();
    await ctx.flow.start("user-a", "camera");
    const other = ctx.server.household("Household B");
    ctx.switchTo(other);
    expect(await ctx.flow.scopeChanged("user-a", other.id)).toBe(true);
    expect(ctx.store.get()).toBeNull();
    expect(ctx.disk.files.size).toBe(0);
  });

  it("the same household again, or one not known yet, drops nothing", async () => {
    const ctx = bound();
    await ctx.flow.start("user-a", "camera");
    expect(await ctx.flow.scopeChanged("user-a", ctx.home.id)).toBe(false);
    expect(await ctx.flow.scopeChanged("user-a", undefined)).toBe(false);
    expect(ctx.store.get()).not.toBeNull();
  });

  it("another person drops it, also without a household binding", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    expect(await ctx.flow.scopeChanged("user-b", "house-x")).toBe(true);
    expect(ctx.store.get()).toBeNull();
  });

  it("a photo taken while the household changed is thrown away, and nothing is sent", async () => {
    const ctx = bound();
    const shutter = deferred<LocalPhoto>();
    vi.mocked(ctx.camera.take).mockImplementationOnce(async () => {
      const photo = await shutter.promise;
      ctx.disk.files.add(photo.uri);
      ctx.photoFiles.add(photo.uri);
      return photo;
    });
    const started = ctx.flow.start("user-a", "camera");
    await settle();
    ctx.switchTo(ctx.server.household("Household B"));
    shutter.resolve({ uri: "file:///cache/x.jpg", width: 1, height: 1, thumbUri: null });
    expect(await started).toEqual({ status: "cancelled" });
    expect(ctx.store.get()).toBeNull();
    expect(ctx.disk.files.size).toBe(0);
    expect(ctx.server.requests).toEqual([]);
  });

  it("an upload waiting for its token when the household changes is never sent", async () => {
    const ctx = bound();
    const token = deferred<string>();
    ctx.session.accessToken.mockImplementationOnce(() => token.promise);
    const started = ctx.flow.start("user-a", "camera");
    await settle();
    ctx.switchTo(ctx.server.household("Household B"));
    token.resolve("access-1");
    await started;
    expect(ctx.server.requests.filter((r) => r.path === "/scans")).toEqual([]);
    expect(ctx.store.get()).toBeNull();
    expect(ctx.disk.files.size).toBe(0);
  });

  it("the answer to an upload on its way lands nowhere after a switch", async () => {
    const ctx = bound();
    const release = holdNextAnswer(ctx);
    const started = ctx.flow.start("user-a", "camera");
    await settle();
    const other = ctx.server.household("Household B");
    ctx.switchTo(other);
    await ctx.flow.scopeChanged("user-a", other.id);
    release();
    await started;
    expect(ctx.store.get()).toBeNull();
    // Coming back to the scanner: nothing of the old scan.
    await ctx.flow.read();
    await ctx.flow.save();
    expect(ctx.server.adds()).toEqual([]);
  });

  it("a save on its way stops after a switch: the bottle is added to neither household", async () => {
    const ctx = bound((h) => {
      // A wine the household does not have: the save creates it first, then adds the bottle.
      h.wines = [];
      h.scan = () => ({ ...found(), outcome: "new" as const, matches: [] });
    });
    await ctx.flow.start("user-a", "camera");
    expect(ctx.store.get()!.choice?.kind).toBe("new");
    const release = holdNextAnswer(ctx); // the POST /wines answer
    const saving = ctx.flow.save();
    await settle();
    const other = ctx.server.household("Household B");
    ctx.switchTo(other);
    release();
    await saving;
    expect(ctx.server.adds()).toEqual([]);
    expect(ctx.home.bottles).toEqual([]);
    expect(other.bottles).toEqual([]);
    expect(ctx.store.get()).toBeNull();
  });

  it("a draft of another household is not saved, even before anyone said the household changed", async () => {
    const ctx = bound();
    await ctx.flow.start("user-a", "camera");
    ctx.knownActive("house-other");
    await ctx.flow.save();
    expect(ctx.server.adds()).toEqual([]);
    expect(ctx.store.get()).toBeNull();
  });
});

describe("the one gate before a photo is sent to be read (AI consent, WP3)", () => {
  const gate = (answer: () => ConsentAnswer) => ({ beforeSendingPhoto: vi.fn(answer) });

  it("granted: the photo is sent, and the gate is asked for this person", async () => {
    const consent = gate(() => "granted");
    const ctx = setup(undefined, { consent });
    await ctx.flow.start("user-a", "camera");
    expect(consent.beforeSendingPhoto).toHaveBeenCalledWith("user-a");
    expect(ctx.store.get()!.result?.outcome).toBe("found");
  });

  it("needed: nothing is read or sent, the draft says so, and reading after consent sends it", async () => {
    let answer: ConsentAnswer = "needed";
    const consent = gate(() => answer);
    const ctx = setup(undefined, { consent });
    await ctx.flow.start("user-a", "camera");
    expect(ctx.server.requests).toEqual([]);
    expect(ctx.store.get()).toMatchObject({ result: null, consentNeeded: true, error: null });

    answer = "granted";
    await ctx.flow.read();
    expect(ctx.server.requests.filter((r) => r.path === "/scans")).toHaveLength(1);
    expect(ctx.store.get()).toMatchObject({ consentNeeded: false });
    expect(ctx.store.get()!.result?.outcome).toBe("found");
  });

  it("the server's own refusal (reason consent) keeps the photo and asks, like the gate", async () => {
    let refuse = true;
    const ctx = setup((h) => {
      h.scan = () =>
        refuse
          ? { outcome: "unread", facts: null, matches: [], reason: "consent", labelCorners: null }
          : found();
    });
    await ctx.flow.start("user-a", "camera");
    const draft = ctx.store.get()!;
    expect(draft).toMatchObject({ result: null, consentNeeded: true, error: null });
    expect(draft.readUncertain).toBe(false);
    expect(ctx.disk.files.has(draft.photo.uri)).toBe(true);

    refuse = false;
    await ctx.flow.read();
    expect(ctx.store.get()).toMatchObject({ consentNeeded: false });
    expect(ctx.store.get()!.result?.outcome).toBe("found");
  });

  /** A gate that says yes, with a withdrawal counter as UnsureWithdrawals keeps it. */
  const withdrawable = () => {
    let tapped = 0;
    return {
      consent: { beforeSendingPhoto: () => "granted" as const, withdrawals: () => tapped },
      tap: () => void (tapped += 1),
    };
  };
  const uploads = (ctx: ReturnType<typeof setup>) =>
    ctx.server.requests.filter((r) => r.method === "POST" && r.path === "/scans");

  it("a withdrawal tapped after the gate said yes, while the token is fetched, stops the photo before it leaves", async () => {
    const { consent, tap } = withdrawable();
    const ctx = setup(undefined, { consent });
    ctx.session.accessToken.mockImplementationOnce(async () => {
      tap();
      return "access-1";
    });
    await ctx.flow.start("user-a", "camera");
    expect(uploads(ctx)).toEqual([]);
    expect(ctx.store.get()).toMatchObject({ result: null, consentNeeded: true, error: null });
    expect(ctx.disk.files.size).toBe(2); // the photo is kept: the scanner asks again
  });

  it("a withdrawal tapped while a refused token is renewed: no retry after the 401", async () => {
    const { consent, tap } = withdrawable();
    const ctx = setup(undefined, { consent });
    ctx.network.mockImplementationOnce(async () =>
      jsonResponse(401, { error: { code: "UNAUTHENTICATED" } }),
    );
    ctx.session.renew.mockImplementationOnce(async () => {
      tap();
      return "access-1";
    });
    await ctx.flow.start("user-a", "camera");
    expect(ctx.network).toHaveBeenCalledTimes(1); // the refused first send only
    expect(ctx.store.get()).toMatchObject({ result: null, consentNeeded: true });
  });

  it("without a withdrawal the photo goes as before", async () => {
    const { consent } = withdrawable();
    const ctx = setup(undefined, { consent });
    await ctx.flow.start("user-a", "camera");
    expect(uploads(ctx)).toHaveLength(1);
  });

  it("a scan discarded while the gate was asking sends nothing", async () => {
    const asked = deferred<ConsentAnswer>();
    const ctx = setup(undefined, { consent: { beforeSendingPhoto: () => asked.promise } });
    const started = ctx.flow.start("user-a", "camera");
    await settle();
    await ctx.flow.discard();
    asked.resolve("granted");
    await started;
    expect(ctx.server.requests).toEqual([]);
  });
});

describe("the review after a scan: the web's rules", () => {
  const read =
    (overrides: Record<string, unknown>, matches: { wine: WineSummary; score: number }[] = []) =>
    () => ({
      outcome: matches.length ? ("found" as const) : ("new" as const),
      facts: facts(overrides),
      matches,
      reason: null,
      labelCorners: null,
    });

  it("a white wine read without its kind is still white: its grapes settle it (the owner's test bottle)", async () => {
    const ctx = setup((h) => {
      h.wines = [];
      h.scan = read({
        type: null,
        grapes: ["Chardonnay"],
        producer: "Domaine Blanc",
        name: "Chablis",
      });
    });
    await ctx.flow.start("user-a", "camera");
    const draft = ctx.store.get()!;
    expect(draft.fields.type).toBe("white");
    expect(draft.choice).toMatchObject({ kind: "new", wine: { type: "white" } });
    await ctx.flow.save();
    expect(ctx.home.wines[0]).toMatchObject({ producer: "Domaine Blanc", type: "white" });
  });

  it("no kind and nothing to settle it: nothing is chosen until the person picks one", async () => {
    const ctx = setup((h) => {
      h.wines = [];
      h.scan = read({ type: null, grapes: [] });
    });
    await ctx.flow.start("user-a", "camera");
    expect(ctx.store.get()!.choice).toBeNull();
    expect(ctx.store.get()!.editingNew).toBe(true);
    ctx.flow.editNew({ ...ctx.store.get()!.fields, type: "red" });
    expect(ctx.store.get()!.choice).toMatchObject({ kind: "new", wine: { type: "red" } });
  });

  it("an external source's record used goes along with the new wine, until the person goes on without it", async () => {
    const recordId = "11111111-1111-4111-8111-111111111111";
    const used = { id: recordId, before: { region: "" } };
    const ctx = setup((h) => {
      h.wines = [];
      h.scan = read({});
    });
    await ctx.flow.start("user-a", "camera");
    const { fields } = ctx.store.get()!;
    expect(ctx.store.get()!.record).toBeNull();
    ctx.flow.editNew(fields, used);
    // another field changed afterwards keeps it
    ctx.flow.editNew({ ...fields, name: "Cuvée Corrigée" });
    expect(ctx.store.get()!).toMatchObject({
      record: used,
      choice: { wine: { name: "Cuvée Corrigée", sourceRecordId: recordId } },
    });
    // the one it filled in, typed over: nothing of it is left to credit
    ctx.flow.editNew({ ...fields, region: "Typed" });
    expect(ctx.store.get()!.choice!.wine).not.toHaveProperty("sourceRecordId");
    ctx.flow.editNew(fields, used);
    ctx.flow.editNew(fields, null);
    expect(ctx.store.get()!.record).toBeNull();
    expect(ctx.store.get()!.choice!.wine).not.toHaveProperty("sourceRecordId");
  });

  it("a found wine the label contradicts is not chosen without asking", async () => {
    const ctx = setup((h) => {
      h.scan = read({ producer: "Another House" }, [{ wine: WINE, score: 0.9 }]);
    });
    await ctx.flow.start("user-a", "camera");
    expect(ctx.store.get()!.choice).toBeNull();
  });

  it("an edited field changes the new wine; a field emptied leaves nothing to save", async () => {
    const ctx = setup((h) => {
      h.wines = [];
      h.scan = read({});
    });
    await ctx.flow.start("user-a", "camera");
    const fields = ctx.store.get()!.fields;
    ctx.flow.editNew({ ...fields, name: "Cuvée Corrigée" });
    expect(ctx.store.get()!.choice).toMatchObject({ wine: { name: "Cuvée Corrigée" } });
    ctx.flow.editNew({ ...fields, producer: "  " });
    expect(ctx.store.get()!.choice).toBeNull();
    await ctx.flow.save();
    expect(ctx.server.adds()).toEqual([]);
  });

  it("the vintage can be changed, or made non-vintage; a year the server refuses is not taken", async () => {
    const ctx = setup();
    await ctx.flow.start("user-a", "camera");
    ctx.flow.setYear(2015);
    expect(ctx.store.get()!.year).toBe(2015);
    ctx.flow.setYear(1200);
    expect(ctx.store.get()!.year).toBe(2015);
    ctx.flow.setYear(null);
    expect(ctx.store.get()!.year).toBeNull();
  });
});

describe("a photo from the scanner's own viewfinder", () => {
  it("left while it is being taken is nobody's: its copies are deleted and nothing is sent", async () => {
    const { flow, camera, disk, photoFiles, server, store } = setup();
    const copies = vi.mocked(camera.take).getMockImplementation()!;
    const shot = deferred<TakenFile>();
    vi.mocked(camera.take).mockImplementation(async (source) => {
      if (typeof source === "object") await source.shoot();
      return copies(source);
    });
    const scanning = flow.start("user-a", { shoot: () => shot.promise });
    await settle();
    leaveWhenGone(flow)(); // the scanner is swiped away
    shot.resolve({ uri: "file:///cache/Camera/a.jpg", width: 3024, height: 4032 });
    expect(await scanning).toEqual({ status: "cancelled" });
    expect(store.get()).toBeNull();
    expect(photoFiles.pending()).toEqual([]);
    expect([...disk.files]).toEqual([]);
    expect(server.requests.some((r) => r.path === "/scans")).toBe(false);
  });
});

describe("a photo that was not read is filled in by hand", () => {
  const typed = {
    producer: "Domaine Fictif",
    name: "Vin Tapé",
    type: "red" as const,
    countryCode: "FR",
    region: "",
    appellation: "",
    grapes: "",
  };

  it("after no connection: the review opens empty under the same photo, nothing is sent, and the add has no photo", async () => {
    const ctx = setup();
    ctx.network.mockRejectedValueOnce(new TypeError("Network request failed"));
    await ctx.flow.start("user-a", "camera");
    const { id, photo, key } = ctx.store.get()!;
    const before = ctx.network.mock.calls.length;
    // of an earlier reading: what is typed now is nobody else's
    ctx.store.update(id, { record: { id: "a-record", before: { region: "" } } });
    ctx.flow.byHand();
    expect(ctx.store.get()).toMatchObject({
      record: null,
      id,
      photo,
      key,
      result: { outcome: "unread", facts: null },
      editingNew: true,
      error: null,
      readUncertain: false,
    });
    expect(ctx.network).toHaveBeenCalledTimes(before);

    ctx.flow.editNew(typed);
    ctx.flow.setYear(2020);
    await ctx.flow.save();
    expect(ctx.store.get()!.saved).not.toBeNull();
    const sent = ctx.server.requests.find((r) => r.path === "/bottles")!.body;
    expect(sent).toMatchObject({ year: 2020 });
    expect((sent as { imageId?: string | null }).imageId ?? null).toBeNull();
    expect(ctx.server.requests.filter((r) => r.path === "/scans")).toHaveLength(0);
  });

  it("after a limit, and after an answer that may have arrived: no question first, as nothing is read again", async () => {
    for (const answer of [
      () => jsonResponse(429, { error: { code: "RATE_LIMITED", message: "busy" } }),
      () => jsonResponse(500, { error: { code: "INTERNAL", message: "down" } }),
    ]) {
      const ctx = setup();
      ctx.network.mockResolvedValueOnce(answer());
      await ctx.flow.start("user-a", "camera");
      expect(ctx.store.get()!.result).toBeNull();
      ctx.flow.byHand();
      expect(ctx.store.get()).toMatchObject({ readUncertain: false, editingNew: true });
      expect(ctx.network).toHaveBeenCalledTimes(1);
    }
  });

  describe("leaving the scanner", () => {
    const unread = async () => {
      const ctx = setup();
      ctx.network.mockRejectedValueOnce(new TypeError("Network request failed"));
      await ctx.flow.start("user-a", "camera");
      ctx.flow.byHand();
      return ctx;
    };

    it("keeps what was filled in, by the button and by the swipe, until it is thrown away", async () => {
      const ctx = await unread();
      ctx.flow.editNew({ ...typed, type: null });
      const before = ctx.store.get();
      expect(await ctx.flow.leave()).toBe(true);
      leaveWhenGone(ctx.flow)();
      await settle();
      expect(ctx.store.get()).toEqual(before);
      expect(ctx.disk.files.size).toBeGreaterThan(0); // its photo too
      await ctx.flow.discard();
      expect(ctx.store.get()).toBeNull();
      expect(ctx.disk.files.size).toBe(0);
    });

    it("keeps nothing where nothing was filled in, nor of a label that was read", async () => {
      const ctx = await unread();
      expect(await ctx.flow.leave()).toBe(false);
      expect(ctx.store.get()).toBeNull();
      const read = setup();
      await read.flow.start("user-a", "camera");
      read.flow.setYear(2019);
      expect(await read.flow.leave()).toBe(false);
    });

    it("keeps nothing once it is on the wishlist, and again when it was taken off", async () => {
      const ctx = await unread();
      ctx.flow.editNew(typed);
      ctx.flow.wished(true);
      ctx.flow.wished(false);
      expect(await ctx.flow.leave()).toBe(true);
      ctx.flow.wished(true);
      expect(await ctx.flow.leave()).toBe(false);
      expect(ctx.store.get()).toBeNull();
    });
  });

  it("does nothing to a label that was read, while it is being read, or without a scan", async () => {
    const ctx = setup();
    ctx.flow.byHand();
    expect(ctx.store.get()).toBeNull();
    const token = deferred<string>();
    ctx.session.accessToken.mockReturnValueOnce(token.promise);
    const started = ctx.flow.start("user-a", "camera");
    await settle();
    expect(ctx.store.get()!.busy).toBe("reading");
    ctx.flow.byHand();
    expect(ctx.store.get()!.result).toBeNull();
    token.resolve("access-1");
    await started;
    ctx.flow.byHand();
    expect(ctx.store.get()!.result!.outcome).toBe("found");
  });
});
