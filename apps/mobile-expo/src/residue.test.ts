import {
  AI_CONSENT_VERSIONS,
  CLIENT_PERSON_HEADER,
  NO_RATINGS,
  OTHER_PERSON_MESSAGE,
  type CellarView,
  type HomeView,
  type Me,
  type RackView,
  type WineSummary,
  type WishlistItem,
} from "@cellr/domain";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { fetchRacks } from "./api/bottles";
import { fetchCellar, fetchHistory, fetchInsight, fetchMe, fetchVintage } from "./api/cellar";
import {
  fetchFriend,
  fetchFriends,
  fetchRecommendations,
  fetchSharing,
  saveRecommendation,
  sendRequest,
} from "./api/friends";
import { fetchWines } from "./api/catalog";
import { fetchExtras } from "./api/extras";
import { fetchHome, fetchReminders } from "./api/home";
import { fetchJournal } from "./api/journal";
import {
  cellarKey,
  blocksKey,
  contributionKey,
  friendKey,
  friendsKey,
  historyKey,
  homeKey,
  journalKey,
  meKey,
  pinKey,
  racksKey,
  recommendationsKey,
  remindersKey,
  sharingKey,
  wineExtrasKey,
  statsKey,
  tasteKey,
  wineInsightKey,
  wineKey,
  wineRatingsKey,
  winesKey,
  wineSourcesKey,
  wishlistKey,
} from "./api/keys";
import { createApiClient, type Fetch } from "./api/client";
import { createUnsureWithdrawals, unsureKey, wineConsentOf } from "./api/consent";
import { deleteHousehold, fetchHousehold, setActiveHousehold } from "./api/households";
import { deleteAccount } from "./api/me";
import { withWriteFaults } from "./api/faults";
import { createPlace, deletePlace, moveBottleTo, updatePlace } from "./api/places";
import { dropOtherHouseholds, refreshAfterChange, refreshKinds } from "./api/query-cache";
import { fetchBlocks } from "./api/safety";
import { fetchContribution } from "./api/contribution";
import { createPersonRecovery, type PersonRecovery } from "./auth/person-recovery";
import type { LocalPhoto } from "./api/scan";
import { fetchRatings, fetchSources } from "./api/wines";
import { fetchStats } from "./api/stats";
import { fetchTasteProfile, saveTastePreferences } from "./api/taste";
import { fetchWishlist } from "./api/wishlist";
import { createWrite } from "./api/write-runner";
import { createPinSignIn } from "./auth/pin-sign-in";
import { createSessionManager } from "./auth/session";
import { createServerSignOut, signOut } from "./auth/sign-out";
import { createTokenStore } from "./auth/token-store";
import { RenewalError, type TokenSet } from "./auth/tokens";
import { ENVIRONMENTS } from "./config/env";
import { afterSwitch, settleActive } from "./features/account/cache";
import { saveContribution } from "./features/account/contribution";
import { deletionMessage } from "./features/account/copy";
import { createAccountDeletion } from "./features/account/delete-account";
import { deletionPlan } from "./features/account/model";
import { createCellarWrites } from "./features/cellar/actions";
import {
  AFTER_REMOVAL,
  blockAndEvict,
  refreshAfterSave,
  refreshFriends,
  removeAndEvict,
} from "./features/friends/cache";
import { createRecommendings, recommendKey } from "./features/friends/recommend-store";
import { oldBackup } from "./features/import/fixtures";
import { createImportFlow, SETTLE_MS } from "./features/import/flow";
import { Entrances } from "./features/home/tonight-motion";
import { ListWish } from "./features/onboarding/list-wish";
import { createHint } from "./features/cellar/once-hint";
import { createImportMarks, importMarksKey } from "./features/import/marks";
import { createPriceRounds } from "./features/insights/price-rounds";
import { createLanguage } from "./i18n/language";
import { fingerprint } from "./features/import/overlap";
import { importStatus, importWijnkelder, lookInCellar } from "./api/import";
import { createFriendWriter } from "./features/friends/writes";
import { reportAndRemember, reportedIn } from "./features/report/report";
import { createHouseholdChooser } from "./features/onboarding/household";
import { createWriteRunner } from "./features/places/writes";
import { createManualAdd } from "./features/add/manual";
import { errorText } from "./features/cellar/errors";
import { createConsentChanger } from "./features/consent/changes";
import { createAiConsentGate, meReader, settleFromAnswers } from "./scan/consent-gate";
import { fetchPinStatus, savePin } from "./features/security/api";
import { createScanFlow, type Camera } from "./scan/flow";
import { bindScanToScope, scopeOf } from "./scan/scope";
import { createPhotoFileRegistry } from "./scan/photo-files";
import { createInsightAsks } from "./features/cellar/insight-asks";
import { createConnection } from "./offline/connection";
import { createSavedCopies, type SavedCopies } from "./offline/saved-copy";
import { createCopyVault, savedCopyKey } from "./offline/vault";
import { createBatchKeep, keptBatchKey, keptScanKey, replacedScanKey } from "./scan/batch-keep";
import { createKeptScans, oneScanKeep } from "./scan/kept-scan";
import { bytesOf, photoItem } from "./test/fake-batch";
import { nodeCipher } from "./test/fake-copy";
import { createBatchStore } from "./scan/batch";
import { createScanStore } from "./scan/store";
import { MovedNotes } from "./features/places/moved";
import { fakeCellr, type FakeCellr } from "./test/fake-cellr";
import {
  deferred,
  fakeFiles,
  fakeHintMarker,
  fakeStorage,
  fakeTextFile,
  jsonResponse,
  settle,
  tokens,
  type FakeStorage,
} from "./test/fakes";
import { wipeCleaners } from "./wipe";

/**
 * RESTART (protocol T8) AND NO CROSS-HOUSEHOLD RESIDUE (T10), over the whole client as runtime.ts wires it: the
 * real session manager, token store, API client, query cache, scan flow, photo registry and wipe list. Only the
 * device (Keychain, files, image caches) and CELLR's server are stand-ins.
 */

const BASE = "http://192.168.1.20:3000";

const WINE_A: WineSummary = {
  id: "wine-a",
  producer: "Domaine Fictif A",
  name: "Cuvée Alpha",
  type: "red",
  countryCode: "FR",
  region: null,
};
const WINE_B: WineSummary = {
  ...WINE_A,
  id: "wine-b",
  producer: "Bodega Ficticia B",
  name: "Tinto Beta",
};

/** One server with two households: A's and B's, each with one person and a small rack. */
function world(ids: { a: string; b: string } = { a: "user-a", b: "user-b" }) {
  const server = fakeCellr();
  const a = server.household("Household A", [WINE_A]);
  a.units.push({ id: "rack-a", label: "Rack A", kind: "rack", rows: 2, cols: 2 });
  a.scan = () => ({
    outcome: "found",
    facts: null,
    matches: [{ wine: WINE_A, score: 0.95 }],
    reason: null,
    labelCorners: null,
  });
  const b = server.household("Household B", [WINE_B]);
  b.units.push({ id: "rack-b", label: "Rack B", kind: "rack", rows: 1, cols: 1 });
  server.member(ids.a, a, "access-1", "access-2");
  server.member(ids.b, b, "access-b");
  return { server, a, b };
}

/** One launch of the app: everything is built new, except what the device keeps (the Keychain and its files). */
function launch(
  server: FakeCellr,
  keychain: FakeStorage,
  disk = fakeFiles(),
  options: { consent?: boolean; production?: boolean } = {},
  languageFile = fakeTextFile(),
) {
  const language = createLanguage(languageFile, () => "en", fakeTextFile());
  const store = createTokenStore({
    storage: keychain,
    environment: "local",
    environments: ENVIRONMENTS,
    binding: "local|a|b",
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const scans = createScanStore();
  const insightAsks = createInsightAsks();
  const recommendings = createRecommendings(() => "recommendation-key");
  const photoFiles = createPhotoFileRegistry(disk.fs);
  const imageCache = { cleared: 0, clear: async () => void (imageCache.cleared += 1) };
  // As runtime.ts keeps them: in the Keychain, across a restart, wiped with everything else.
  const unsureWithdrawals = createUnsureWithdrawals({ storage: keychain, key: unsureKey("local") });
  const importMarks = createImportMarks({ storage: keychain, key: importMarksKey("local") });
  const priceRounds = createPriceRounds(fakeTextFile());
  const production = options.production ?? false;
  const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => tokens(2));
  // As runtime.ts wires it: the copy for a phone without internet, in a file of the device and its Keychain.
  const connection = createConnection();
  const vault = createCopyVault({
    storage: keychain,
    key: savedCopyKey("local"),
    files: disk.copy.files,
    cipher: nodeCipher,
  });
  let savedCopies: SavedCopies | null = null;
  const keptBatch = createBatchKeep({
    storage: keychain,
    key: keptBatchKey("local"),
    files: disk.batch.batchFiles,
    cipher: nodeCipher,
  });
  const keptScan = oneScanKeep(
    createBatchKeep({
      storage: keychain,
      key: keptScanKey("local"),
      files: disk.scan.batchFiles,
      cipher: nodeCipher,
    }),
    { storage: keychain, key: replacedScanKey("local") },
  );
  const session = createSessionManager({
    store,
    refresh,
    now: () => 5_000,
    cleaners: wipeCleaners({
      queryClient,
      scans,
      batches: createBatchStore(),
      photoFiles,
      imageCache,
      unsureWithdrawals,
      insightAsks,
      recommendings,
      importMarks,
      entrances: new Entrances(),
      lastTaken: new Map(),
      movedNotes: new MovedNotes(),
      savedCopy: { forget: () => savedCopies?.forget() ?? vault.delete() },
      swipeHint: createHint(fakeHintMarker()),
      turnHint: createHint(fakeHintMarker()),
      priceRounds,
      keptBatch,
      keptScan,
      listWish: new ListWish(),
      review: { forget: () => undefined },
      language,
    }),
  });
  const network = vi.fn<Fetch>((input, init) => server.fetch(input, init));
  const { fetch, faults } = withWriteFaults(network);
  // As runtime.ts wires it: a refusal of the person header starts over for the verified person, and every
  // household write names the household the screens show, a refusal of it reading GET /me again (R-NAT-7).
  let recoverPerson: PersonRecovery = Object.assign(async () => undefined, {
    household: async () => undefined,
  });
  const api = createApiClient({
    baseUrl: BASE,
    session,
    fetch,
    onPersonChanged: (userId) => void recoverPerson(userId),
    expectedHousehold: () => scopeOf(session.getSnapshot().userId, queryClient).householdId,
    onHouseholdChanged: () => void recoverPerson.household(),
    mayWrite: () => !connection.readOnly(),
  });
  language.connect({ api, client: queryClient, session });
  savedCopies = createSavedCopies({
    client: queryClient,
    session,
    api,
    vault,
    connection,
    clearPictures: () => imageCache.clear(),
  });

  let shot = 0;
  const camera: Camera = {
    async take() {
      shot += 1;
      const photo: LocalPhoto = {
        uri: `file:///cache/ImageManipulator/${shot}.jpg`,
        width: 1600,
        height: 1200,
        thumbUri: `file:///cache/ImagePicker/${shot}-thumb.jpg`,
      };
      for (const uri of [photo.uri, photo.thumbUri!]) {
        disk.files.add(uri);
        photoFiles.add(uri);
      }
      return photo;
    },
  };
  let keys = 0;
  // As runtime.ts wires it (WP3), when a test asks for it: GET /me afresh before every photo.
  const currentUser = () => session.getSnapshot().userId;
  const consent = options.consent
    ? createAiConsentGate({
        readMe: meReader({ api, client: queryClient, currentUser }),
        unsure: unsureWithdrawals,
        production,
      })
    : undefined;
  if (options.consent)
    settleFromAnswers({ client: queryClient, unsure: unsureWithdrawals, production });
  const scan = createScanFlow({
    ...(consent ? { consent } : {}),
    api,
    store: scans,
    camera,
    files: photoFiles,
    newKey: () => `10000000-0000-4000-8000-00000000000${++keys}`,
    currentUser: () => session.getSnapshot().userId,
    currentHousehold: () => scopeOf(session.getSnapshot().userId, queryClient).householdId,
  });
  recoverPerson = createPersonRecovery({
    api,
    session,
    client: queryClient,
    dropScan: (userId) => (scans.get()?.userId === userId ? scan.discard() : undefined),
  });
  // As runtime.ts binds it: another person or household drops the scan of the one before.
  bindScanToScope({
    flow: scan,
    scope: () => scopeOf(session.getSnapshot().userId, queryClient),
    subscribe: (listener) => {
      const offSession = session.subscribe(listener);
      const offAnswers = queryClient.getQueryCache().subscribe(listener);
      return () => {
        offSession();
        offAnswers();
      };
    },
  });
  const pinSignIn = createPinSignIn({ baseUrl: BASE, fetch });
  const endServerSession = createServerSignOut({
    baseUrl: BASE,
    fetch: async () => jsonResponse(204),
  });

  /** What the cellar screen loads, into the query cache. */
  async function openCellar(userId: string) {
    const me = await queryClient.fetchQuery({
      queryKey: meKey(userId),
      queryFn: () => fetchMe(api),
    });
    const householdId = me.activeHouseholdId!;
    const cellar = await queryClient.fetchQuery({
      queryKey: cellarKey(userId, householdId),
      queryFn: () => fetchCellar(api),
    });
    await queryClient.fetchQuery({
      queryKey: racksKey(userId, householdId),
      queryFn: () => fetchRacks(api),
    });
    return { me, cellar };
  }

  /** What the wine's page and History load (WP4), and the cellar's writes as the screens make them. */
  async function openWine(userId: string, householdId: string, vintageId: string) {
    await queryClient.fetchQuery({
      queryKey: wineKey(userId, householdId, vintageId),
      queryFn: () => fetchVintage(api, vintageId),
    });
    await queryClient.fetchQuery({
      queryKey: wineInsightKey(userId, householdId, vintageId),
      queryFn: () => fetchInsight(api, vintageId),
    });
    const { wine } = await fetchVintage(api, vintageId);
    await queryClient.fetchQuery({
      queryKey: wineExtrasKey(userId, householdId, vintageId),
      queryFn: () => fetchExtras(api, vintageId),
    });
    await queryClient.fetchQuery({
      queryKey: wineSourcesKey(userId, householdId, vintageId),
      queryFn: () => fetchSources(api, wine.id),
    });
    await queryClient.fetchQuery({
      queryKey: wineRatingsKey(userId, householdId, vintageId),
      queryFn: () => fetchRatings(api, wine.id),
    });
    await queryClient.fetchQuery({
      queryKey: winesKey(userId, householdId),
      queryFn: () => fetchWines(api),
    });
    await queryClient.fetchQuery({
      queryKey: historyKey(userId, householdId),
      queryFn: () => fetchHistory(api),
    });
  }
  const writes = (userId: string) => createCellarWrites({ api, queryClient, userId });
  /** The consent screen's changes, for the person it was shown to, in the session it opened in. */
  const consentScreen = (userId: string) =>
    createConsentChanger({
      api,
      client: queryClient,
      unsure: unsureWithdrawals,
      audience: { userId, generation: api.generation(), currentUser },
      current: () => true,
      production,
    });

  /** What Profile › Sign-in and security loads, into the query cache. */
  const openSecurity = (userId: string) =>
    queryClient.fetchQuery({ queryKey: pinKey(userId), queryFn: () => fetchPinStatus(api) });

  return {
    api,
    session,
    queryClient,
    openWine,
    writes,
    consentScreen,
    unsureWithdrawals,
    recommendings,
    importMarks,
    scans,
    scan,
    photoFiles,
    imageCache,
    disk,
    faults,
    network,
    refresh,
    openCellar,
    openSecurity,
    pinSignIn,
    connection,
    savedCopies,
    keptBatch,
    keptScan,
    language,
    languageFile,
    signOut: () => signOut({ session, endServerSession }),
  };
}

/** Everything the app holds in memory or on disk outside the Keychain, as text. */
function everything(app: ReturnType<typeof launch>): string {
  return JSON.stringify({
    queries: app.queryClient
      .getQueryCache()
      .getAll()
      .map((q) => ({ key: q.queryKey, data: q.state.data })),
    scan: app.scans.get(),
    files: [...app.disk.files],
    photos: app.photoFiles.pending(),
  });
}

describe("after a restart (protocol T8)", () => {
  it("the session comes back from the Keychain alone, and the cellar from the API", async () => {
    const { server, a } = world();
    const keychain = fakeStorage();
    const disk = fakeFiles();

    // First launch: sign in, scan, save one bottle after a lost answer, place it.
    const first = launch(server, keychain, disk);
    await first.session.restore();
    await first.session.adopt(tokens(1));
    await first.openCellar("user-a");
    await first.scan.start("user-a", "camera");
    first.faults.dropNextWriteResponse();
    await first.scan.save();
    await first.scan.save();
    await first.scan.place({ locationId: "rack-a", row: 1, col: 2 }, "Rack A");
    expect(a.bottles).toHaveLength(1);
    await first.scan.discard();

    // The app is killed. Only the Keychain (and the device's files) outlive it.
    const second = launch(server, keychain, disk);
    expect(second.session.getSnapshot()).toEqual({ status: "restoring", userId: null });
    await second.session.restore();
    expect(second.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-a" });

    const before = server.requests.length;
    const { cellar } = await second.openCellar("user-a");
    expect(cellar).toMatchObject({ bottleCount: 1 } satisfies Partial<CellarView>);
    expect(cellar.items[0]).toMatchObject({
      wineName: "Cuvée Alpha",
      count: 1,
      places: ["Rack A"],
    });
    const sent = server.requests.slice(before);
    expect(sent.map((r) => r.authorization)).toEqual(Array(sent.length).fill("Bearer access-1"));
    expect(second.refresh).not.toHaveBeenCalled(); // the stored token was still good
  });

  it("keeps no token anywhere but the Keychain: not in the caches, the scan, the files or a request body", async () => {
    const { server, a } = world();
    const keychain = fakeStorage();
    const app = launch(server, keychain);
    await app.session.restore();
    await app.session.adopt(tokens(1));
    await app.openCellar("user-a");
    await app.scan.start("user-a", "camera");
    await app.scan.save();

    expect(everything(app)).not.toMatch(/access-1|refresh-1/);
    const bodies = JSON.stringify(server.requests.map((r) => r.body));
    expect(bodies).not.toMatch(/access-1|refresh-1/);
    expect([...keychain.items.values()].join()).toMatch(/access-1/);
    // the session's item; the AI consent withdrawals' own (user ids only, api/consent.ts); and the saved copy's: its key
    // and whose it is (offline/vault.ts)
    await app.savedCopies.leaving();
    const others = [unsureKey("local"), savedCopyKey("local")];
    expect(
      [...keychain.calls].every((c) =>
        ["cellr.session.local", ...others].some((name) => c.endsWith(name)),
      ),
    ).toBe(true);
    expect(keychain.items.has(savedCopyKey("local"))).toBe(true);
    for (const name of others)
      expect(keychain.items.get(name) ?? "").not.toMatch(/access-1|refresh-1/);
    const { key } = JSON.parse(keychain.items.get(savedCopyKey("local"))!) as { key: string };
    const context = new TextEncoder().encode(`${savedCopyKey("local")}:user-a:${a.id}:list`);
    const copy = await nodeCipher.open(app.disk.copy.disk.bytes!, key, context);
    expect(new TextDecoder().decode(copy)).not.toMatch(/access-1|refresh-1/);
  });

  it("a renewal on the way is written to the Keychain, so the next launch starts from the new pair", async () => {
    const { server } = world();
    const keychain = fakeStorage();
    const first = launch(server, keychain);
    await first.session.restore();
    await first.session.adopt(tokens(1));
    server.revoke("access-1"); // the server no longer takes it: 401, renew once, retry
    await first.openCellar("user-a");
    expect(first.refresh).toHaveBeenCalledTimes(1);

    const second = launch(server, keychain);
    await second.session.restore();
    const before = server.requests.length;
    await second.openCellar("user-a");
    expect(server.requests.slice(before).every((r) => r.authorization === "Bearer access-2")).toBe(
      true,
    );
  });
});

describe("the language of the account (i18n/language.ts)", () => {
  it("comes back after a restart, and goes with the session: B on the same phone gets B's own", async () => {
    const { server } = world();
    for (const [userId, locale] of [
      ["user-a", "nl"],
      ["user-b", "en"],
    ] as const) {
      server.named(userId, userId);
      server.locales.set(userId, locale);
    }
    const keychain = fakeStorage();
    const first = launch(server, keychain);
    await first.session.restore();
    await first.session.adopt(tokens(1));
    await first.openCellar("user-a");
    expect(first.language.shown("user-a", "en")).toBe("nl");

    const second = launch(server, keychain, fakeFiles(), {}, first.languageFile);
    await second.session.restore();
    expect(second.language.shown("user-a", "en")).toBe("nl");

    await second.signOut();
    expect(second.languageFile.text).toBeNull();
    await second.session.adopt({ ...tokens(1), accessToken: "access-b", userId: "user-b" });
    await second.openCellar("user-b");
    expect(second.language.shown("user-b", "en")).toBe("en");
    expect(second.languageFile.text).not.toContain("user-a");
    expect([...server.locales]).toEqual([
      ["user-a", "nl"],
      ["user-b", "en"],
    ]);
  });
});

describe("the copy for a phone without internet: one person's, in one household, and gone with either", () => {
  const COPY = savedCopyKey("local");

  /** A signed in, with a bottle, its page opened, and the copy written as the app went to the background. */
  async function aWithACopy() {
    const w = world();
    const spot = { locationId: "rack-a", row: 1, col: 1 };
    w.a.bottles.push({ id: "bottle-a1", wineId: WINE_A.id, year: 2019, imageId: null, ...spot });
    w.a.sources = { catalog: false, catalogSources: [], external: [] };
    w.a.ratings = NO_RATINGS;
    const keychain = fakeStorage();
    const disk = fakeFiles();
    const app = launch(w.server, keychain, disk);
    await app.session.restore();
    await app.session.adopt(tokens(1));
    const { cellar } = await app.openCellar("user-a");
    const wineId = cellar.items[0]!.vintageId;
    await app.openWine("user-a", w.a.id, wineId);
    await app.savedCopies.leaving();
    expect(disk.copy.disk.bytes).not.toBeNull();
    expect(keychain.items.has(COPY)).toBe(true);
    return { ...w, keychain, disk, app, wineId };
  }
  /** The next launch, without any internet: neither CELLR nor the renewal of the token is reached. */
  async function withoutInternet(at: Awaited<ReturnType<typeof aWithACopy>>) {
    const app = launch(at.server, at.keychain, at.disk);
    app.network.mockRejectedValue(new TypeError("Network request failed"));
    app.refresh.mockRejectedValue(new RenewalError("unavailable"));
    app.connection.setPhoneOffline(true);
    await app.session.restore();
    await vi.waitFor(() => expect(app.connection.get().copy).not.toBe("looking"));
    return app;
  }
  const nothingLeft = (at: { keychain: FakeStorage; disk: ReturnType<typeof fakeFiles> }) => {
    expect(at.keychain.items.has(COPY)).toBe(false);
    expect(at.disk.copy.disk.bytes).toBeNull();
  };

  it("a cold start without internet shows it to A, also with a token that has expired and cannot be renewed", async () => {
    const at = await aWithACopy();
    // the token on this phone has expired since
    const item = [...at.keychain.items].find(([, value]) => value.includes("access-1"))!;
    at.keychain.items.set(item[0], item[1].replace("10000", "4000"));
    const app = await withoutInternet(at);
    expect(app.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-a" });
    expect(app.connection.get().copy).toBe("shown");
    expect(app.queryClient.getQueryData(cellarKey("user-a", at.a.id))).toMatchObject({
      items: [{ wineName: "Cuvée Alpha" }],
    });
    // the wine's page is read from the phone when it is opened
    const page = wineKey("user-a", at.a.id, at.wineId);
    const queryFn = () => fetchVintage(app.api, at.wineId);
    const close = new QueryObserver(app.queryClient, { queryKey: page, queryFn }).subscribe(
      () => undefined,
    );
    await vi.waitFor(() => expect(app.queryClient.getQueryData(page)).toBeDefined());
    close();
    expect(everything(app)).not.toMatch(/access-|refresh-|aiConsent/);
    // and still there when nothing could be renewed or read
    await expect(fetchMe(app.api)).rejects.toMatchObject({ code: "NETWORK" });
    expect(at.disk.copy.disk.bytes).not.toBeNull();
  });

  it("nothing is changed or kept for later while it is shown: a write is refused before it is sent", async () => {
    const at = await aWithACopy();
    const app = await withoutInternet(at);
    app.connection.setPhoneOffline(false); // the phone thinks it is online; CELLR has not answered yet
    await settle();
    app.network.mockClear();
    const change = createPlace(app.api, { label: "New", kind: "rack", rows: 1, cols: 1 });
    await expect(change).rejects.toMatchObject({ name: "NotSentError", code: "NETWORK" });
    const sent = () => app.network.mock.calls.filter(([, init]) => init.method !== "GET");
    expect(sent()).toEqual([]);
    app.network.mockImplementation((input, init) => at.server.fetch(input, init));
    await app.openCellar("user-a");
    await vi.waitFor(() => expect(app.connection.readOnly()).toBe(false)); // once nothing of the copy is on screen
    expect(sent()).toEqual([]); // back online, and nothing was waiting
    await createPlace(app.api, { label: "New", kind: "rack", rows: 1, cols: 1 });
    expect(sent()).toHaveLength(1);
  });

  it("A signs out: it is gone, also without internet, and B sees nothing of it", async () => {
    const at = await aWithACopy();
    const app = await withoutInternet(at);
    await app.signOut();
    nothingLeft(at);
    app.network.mockImplementation((input, init) => at.server.fetch(input, init));
    app.connection.setPhoneOffline(false);
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    await app.openCellar("user-b");
    expect(everything(app)).not.toMatch(/Cuvée Alpha|Household A|user-a/);
    expect(app.connection.get().copy).toBe("none");
  });

  it("A deletes the account: it is gone", async () => {
    const at = await aWithACopy();
    at.server.email("user-a", "ann@example.org");
    const deletion = createAccountDeletion({
      send: (email) => deleteAccount(at.app.api, email),
      session: at.app.session,
    });
    expect(await deletion.delete("ann@example.org")).toMatchObject({ step: "deleted" });
    nothingLeft(at);
  });

  it("A chooses another household: it is gone at once, and the next one is of that household", async () => {
    const at = await aWithACopy();
    const second = at.server.household("Household A2", [WINE_B]);
    at.server.belongTo("user-a", second);
    afterSwitch(at.app.queryClient, "user-a", await setActiveHousehold(at.app.api, second.id));
    await vi.waitFor(() => nothingLeft(at));
    await at.app.openCellar("user-a");
    await at.app.savedCopies.leaving();
    const app = await withoutInternet(at);
    expect(app.connection.get().copy).toBe("shown");
    expect(everything(app)).toContain("Household A2");
    expect(everything(app)).not.toMatch(/Cuvée Alpha|Rack A"/);
  });

  it("a file that could not be deleted keeps the next person out until it is", async () => {
    const at = await aWithACopy();
    at.disk.copy.disk.failing.delete = true;
    await expect(at.app.signOut()).rejects.toThrow();
    expect(at.keychain.items.has(COPY)).toBe(false); // the key is gone: what is left cannot be read
    expect(at.app.session.wipeIncomplete()).toBe(true);
    at.disk.copy.disk.failing.delete = false;
    await at.app.session.finishWipe();
    nothingLeft(at);
  });
});

describe("sign out from A, sign in as B: nothing of A's household is left (protocol T10)", () => {
  async function aWithEverything() {
    const w = world();
    const keychain = fakeStorage();
    const app = launch(w.server, keychain);
    await app.session.restore();
    await app.session.adopt(tokens(1));
    await app.openCellar("user-a");
    await app.scan.start("user-a", "camera");
    await app.scan.save();
    await app.scan.place({ locationId: "rack-a", row: 1, col: 1 }, "Rack A");
    // A's answers, scan, photo files: all there.
    expect(everything(app)).toMatch(/Cuvée Alpha/);
    expect(app.disk.files.size).toBe(2);
    return { ...w, keychain, app };
  }

  it("wipes the Keychain, the answers, the scan, the photo files and the image caches", async () => {
    const { app, keychain } = await aWithEverything();
    const { cleared } = app.imageCache;
    await app.signOut();

    expect(keychain.items.size).toBe(0);
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);
    expect(app.scans.get()).toBeNull();
    expect(app.disk.files.size).toBe(0);
    expect(app.photoFiles.pending()).toEqual([]);
    expect(app.imageCache.cleared).toBe(cleared + 1);
  });

  /** A batch scan kept on the device, as it is while someone works on it. */
  async function keepABatch(app: ReturnType<typeof launch>) {
    const now = Date.now();
    const head = { touchedAt: now, sessionId: "session-1", counter: 1, limit: 20 };
    const batch = await app.keptBatch.begin({ userId: "user-a", householdId: "household-a" }, now, {
      ...head,
      stop: null,
      photos: 1,
      bottles: 1,
    });
    const full = bytesOf("a photo of a label");
    await batch!.add(photoItem("a", 1), { full, width: 3, height: 4, small: full });
    return batch!;
  }

  it("a batch kept on the device: its key, its photos and all else are gone, and stay gone", async () => {
    const { app, keychain } = await aWithEverything();
    const batch = await keepABatch(app);
    expect(app.disk.batch.files.size).toBe(4);
    await app.signOut();
    expect(keychain.items.size).toBe(0);
    expect(app.disk.batch.files.size).toBe(0);
    // what was still at work for it writes nothing any more
    expect(await batch.writeItem(photoItem("a", 1))).toBe("gone");
    expect(app.disk.batch.files.size).toBe(0);
  });

  it("a scan kept on the device goes at sign-out, and B is offered nothing", async () => {
    const { app, keychain } = await aWithEverything();
    const kept = (userId: string, householdId: string) =>
      createKeptScans({
        keep: app.keptScan,
        store: app.scans,
        readFile: (uri) => app.photoFiles.read(uri),
        show: async () => "file:///shown.jpg",
        who: () => ({ userId, household: { id: householdId } }),
      });
    const ofA = kept("user-a", "household-a");
    app.scans.start({ ...app.scans.get()!, householdId: "household-a", saved: null });
    await ofA.written();
    expect(keychain.items.has(keptScanKey("local"))).toBe(true);
    keychain.items.set(replacedScanKey("local"), '{"userId":"user-a","households":["other"]}');
    expect(app.disk.scan.files.size).toBeGreaterThan(1);
    await app.signOut();
    await ofA.written();
    expect(keychain.items.size).toBe(0);
    expect(app.disk.scan.files.size).toBe(0);
    expect(await kept("user-b", "household-b").look()).toEqual({ status: "none" });
  });

  it("a kept batch whose photos could not be deleted keeps B out until they are", async () => {
    const { app, keychain } = await aWithEverything();
    await keepABatch(app);
    app.disk.batch.failing.delete = true;
    await expect(app.signOut()).rejects.toThrow();
    expect(keychain.items.has(keptBatchKey("local"))).toBe(false);
    expect(app.disk.batch.files.size).toBe(4);
    const b = tokens(9, { accessToken: "access-b", userId: "user-b" });
    await expect(app.session.adopt(b)).rejects.toThrow(); // tried again, and still there
    app.disk.batch.failing.delete = false;
    await app.session.adopt(b);
    expect(app.disk.batch.files.size).toBe(0);
  });

  it("B then sees only B's household", async () => {
    const { app, server } = await aWithEverything();
    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));

    const { me, cellar } = await app.openCellar("user-b");
    expect(me).toMatchObject({ userId: "user-b", households: [{ name: "Household B" }] });
    expect(cellar.bottleCount).toBe(0);

    const held = everything(app);
    for (const trace of [
      "user-a",
      "Household A",
      "Cuvée Alpha",
      "Domaine Fictif A",
      "Rack A",
      "rack-a",
    ])
      expect(held).not.toContain(trace);
    expect(held).toContain("Rack B");
    expect(server.requests.at(-1)!.authorization).toBe("Bearer access-b");
  });

  it("also when the phone is offline at sign-out", async () => {
    const { app, keychain } = await aWithEverything();
    const offline = signOut({
      session: app.session,
      endServerSession: async () => Promise.reject(new TypeError("Network request failed")),
    });
    expect(await offline).toEqual({ serverSessionEnded: false });
    expect(keychain.items.size).toBe(0);
    expect(app.scans.get()).toBeNull();
    expect(app.disk.files.size).toBe(0);
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);
  });

  it("an answer for A that arrives after the sign-out does not land in B's caches", async () => {
    const { app, server } = await aWithEverything();
    const late = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await server.fetch(input, init);
      await late.promise;
      return response;
    });
    // A pulls to refresh; the answer is slow.
    const refreshing = app.queryClient
      .fetchQuery({
        queryKey: cellarKey("user-a", "house-a2"),
        queryFn: () => fetchCellar(app.api),
      })
      .catch((error: unknown) => error);
    await settle();

    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    late.resolve();
    await refreshing;
    await settle();
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);
    expect(everything(app)).not.toContain("Cuvée Alpha");
  });

  it("A's photo, still being read from its files when A signs out and B signs in, is never sent with B's token", async () => {
    const w = world();
    const app = launch(w.server, fakeStorage());
    await app.session.restore();
    await app.session.adopt(tokens(1));
    await app.openCellar("user-a");
    const reading = deferred<void>();
    const readFile = app.disk.fs.readFile;
    app.disk.fs.readFile = async (uri) => {
      const bytes = await readFile(uri); // read before the wipe deleted the file…
      if (uri.includes("thumb")) await reading.promise; // …and handed over only later
      return bytes;
    };
    const scanning = app.scan.start("user-a", "camera");
    await settle();
    expect(app.scans.get()?.busy).toBe("reading");

    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    reading.resolve();
    await scanning;

    expect(w.server.requests.filter((r) => r.path === "/scans")).toEqual([]);
    expect(app.scans.get()).toBeNull();
  });

  it("a scan in progress when A signs out never comes back, even if its answer arrives later", async () => {
    const w = world();
    const app = launch(w.server, fakeStorage());
    await app.session.restore();
    await app.session.adopt(tokens(1));
    await app.openCellar("user-a");
    const gate = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await w.server.fetch(input, init);
      await gate.promise;
      return response;
    });
    const scanning = app.scan.start("user-a", "camera");
    await settle();
    expect(app.scans.get()?.busy).toBe("reading");

    await app.signOut();
    gate.resolve();
    await scanning;
    expect(app.scans.get()).toBeNull();
    expect(app.disk.files.size).toBe(0);
  });

  it("reports an incomplete wipe when a photo file could not be deleted, and still clears everything else", async () => {
    const { app, keychain } = await aWithEverything();
    const { cleared } = app.imageCache;
    app.disk.failing.delete = true;
    await expect(app.session.wipe()).rejects.toMatchObject({ name: "WipeIncompleteError" });
    expect(keychain.items.size).toBe(0);
    expect(app.scans.get()).toBeNull();
    expect(app.imageCache.cleared).toBe(cleared + 1);
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);
    expect(app.photoFiles.pending()).toHaveLength(2); // still known, so the next wipe tries again

    app.disk.failing.delete = false;
    await app.session.wipe();
    expect(app.disk.files.size).toBe(0);
  });
});

describe("places (WP6): nothing of A's places after a sign-out, a household switch or a write that lands late", () => {
  /** A signed in, with a place made and renamed in the app and a bottle moved into it, all cached. */
  async function aWithPlaces() {
    const w = world();
    const keychain = fakeStorage();
    const app = launch(w.server, keychain);
    await app.session.restore();
    await app.session.adopt(tokens(1));
    const writes = createWriteRunner({
      refresh: () => refreshAfterChange(app.queryClient, "user-a"),
      current: () => app.session.getSnapshot().userId === "user-a",
    });
    await app.openCellar("user-a");
    const made = await writes.run(() =>
      createPlace(app.api, { label: "Kelder A", kind: "cabinet", rows: 4, cols: 6 }),
    );
    expect(made.status).toBe("done");
    const placeId = made.status === "done" ? made.value.id : "";
    const changed = await writes.run(() =>
      updatePlace(app.api, placeId, { label: "Kelder A2", kind: "rack", cols: 5 }),
    );
    expect(changed.status).toBe("done");
    await app.scan.start("user-a", "camera");
    await app.scan.save();
    const bottleId = w.a.bottles[0]!.id;
    expect(
      (
        await writes.run(() =>
          moveBottleTo(app.api, bottleId, { locationId: placeId, row: 2, col: 3 }),
        )
      ).status,
    ).toBe("done");
    // refreshAfterChange marked A's places out of date (a screen showing them would fetch them at once); read
    // again, they hold the new place with its bottle.
    expect(app.queryClient.getQueryState(racksKey("user-a", w.a.id))?.isInvalidated).toBe(true);
    const racks = await app.queryClient.fetchQuery<RackView>({
      queryKey: racksKey("user-a", w.a.id),
      queryFn: () => fetchRacks(app.api),
    });
    expect(racks?.units.find((u) => u.id === placeId)).toMatchObject({
      label: "Kelder A2",
      kind: "rack",
      rows: 4,
      cols: 5,
      used: 1,
    });
    return { ...w, app, keychain, placeId, writes };
  }

  it("a sign-out leaves no place, spot or bottle of A's, and B sees only B's places", async () => {
    const { app, server, a } = await aWithPlaces();
    await app.signOut();
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);

    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    await app.openCellar("user-b");
    const held = everything(app);
    for (const trace of ["Kelder A", "Rack A", "rack-a", "place-", "Cuvée Alpha", a.id])
      expect(held).not.toContain(trace);
    expect(held).toContain("Rack B");
    expect(server.requests.at(-1)!.authorization).toBe("Bearer access-b");
  });

  it("another household: what was cached for the first one goes before the new one is shown", async () => {
    const { app, server, a } = await aWithPlaces();
    const second = server.household("Household A, the second", []);
    second.units.push({ id: "rack-a2", label: "Second rack", kind: "rack", rows: 1, cols: 2 });
    server.member("user-a", second, "access-1"); // the active household is now the second

    const me = await app.queryClient.fetchQuery({
      queryKey: meKey("user-a"),
      queryFn: () => fetchMe(app.api),
      staleTime: 0,
    });
    expect(me.activeHouseholdId).toBe(second.id);
    dropOtherHouseholds(app.queryClient, "user-a", second.id); // what the root layout does (src/app/_layout.tsx)
    await app.queryClient.fetchQuery({
      queryKey: racksKey("user-a", second.id),
      queryFn: () => fetchRacks(app.api),
    });

    expect(app.queryClient.getQueryData(racksKey("user-a", a.id))).toBeUndefined();
    // The answers only: the scanner's draft is the next describe's.
    const held = JSON.stringify(
      app.queryClient
        .getQueryCache()
        .getAll()
        .map((q) => ({ key: q.queryKey, data: q.state.data })),
    );
    for (const trace of ["Kelder A", "Rack A", "Cuvée Alpha"]) expect(held).not.toContain(trace);
    expect(held).toContain("Second rack");
  });

  it("a place made by A whose answer comes after A signed out and B signed in shows nothing, and refreshes nothing of B's", async () => {
    const w = world();
    const app = launch(w.server, fakeStorage());
    await app.session.restore();
    await app.session.adopt(tokens(1));
    const late = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await w.server.fetch(input, init);
      await late.promise;
      return response;
    });
    const refresh = vi.fn(() => refreshAfterChange(app.queryClient, "user-a"));
    const writes = createWriteRunner({
      refresh,
      current: () => app.session.getSnapshot().userId === "user-a",
    });
    const making = writes.run(() =>
      createPlace(app.api, { label: "Kelder A", kind: "rack", rows: 2, cols: 2 }),
    );
    await settle();

    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    await app.openCellar("user-b");
    late.resolve();
    expect(await making).toEqual({ status: "dropped" });
    expect(refresh).not.toHaveBeenCalled();
    expect(everything(app)).not.toContain("Kelder A");
  });

  it("deleting as a member is refused by the server, and the refusal is the web's sentence", async () => {
    const { app, server, writes } = await aWithPlaces();
    const empty = await writes.run(() =>
      createPlace(app.api, { label: "Empty", kind: "rack", rows: 1, cols: 1 }),
    );
    const emptyId = empty.status === "done" ? empty.value.id : "";
    server.role("user-a", "member");
    const refused = await writes.run(() => deletePlace(app.api, emptyId));
    expect(refused).toMatchObject({
      status: "failed",
      uncertain: false,
      error: { code: "FORBIDDEN", serverMessage: "Only the household's owner can delete a place." },
    });
    server.role("user-a", "owner");
    expect((await writes.run(() => deletePlace(app.api, emptyId))).status).toBe("done");
  });
});

describe("the cellar and the wine's page (WP4): nothing of A is left", () => {
  const VINTAGE_A = "vintage-wine-a:2019";
  const NOTE = "Notes of A, tasted with friends";
  const GIVER = "Giver of A's bottle";

  const OWN_VALUE = 98_765;

  /** A has opened a bottle, written a note, starred and valued the wine, and has the list, the wine and History open. */
  async function aWithAWine() {
    const w = world();
    for (const n of [1, 2])
      w.a.bottles.push({
        id: `bottle-a${n}`,
        wineId: WINE_A.id,
        year: 2019,
        imageId: null,
        locationId: "rack-a",
        row: 1,
        col: n,
      });
    w.a.sources = { catalog: false, catalogSources: [], external: [] };
    w.a.ratings = {
      available: true,
      reviewable: false,
      source: null,
      vintages: [],
      reviews: [],
      weights: { cellr: 5, externalCap: 50 },
    };
    const keychain = fakeStorage();
    const app = launch(w.server, keychain);
    await app.session.restore();
    await app.session.adopt(tokens(1));
    await app.openCellar("user-a");
    const writes = app.writes("user-a");
    await writes.saveExtras("bottle-a2", {
      acquiredHow: "gift",
      giftFrom: GIVER,
      occasionTitle: null,
      occasionOn: null,
    });
    await writes.open("bottle-a1");
    await writes.saveTasting("bottle-a1", { score: 8, descriptors: ["fruity"], note: NOTE });
    await writes.setFavorite(WINE_A.id, true);
    await writes.saveMyValue(VINTAGE_A, OWN_VALUE);
    await app.openWine("user-a", w.a.id, VINTAGE_A);
    const held = everything(app);
    expect(held).toContain(NOTE);
    expect(held).toContain(GIVER);
    expect(held).toContain("bottle-a1");
    expect(held).toContain(String(OWN_VALUE));
    return { ...w, keychain, app };
  }

  const traces = (a: { id: string }) => [
    "user-a",
    a.id,
    "Household A",
    "Cuvée Alpha",
    "Domaine Fictif A",
    "Rack A",
    "bottle-a",
    "Notes of A",
    "Giver of A",
    String(OWN_VALUE),
  ];

  it("after A signs out and B signs in, B's cellar and History hold nothing of A's", async () => {
    const { app, a } = await aWithAWine();
    await app.signOut();
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);
    expect(app.queryClient.getMutationCache().getAll()).toEqual([]);

    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    const { me } = await app.openCellar("user-b");
    await app.queryClient.fetchQuery({
      queryKey: historyKey("user-b", me.activeHouseholdId!),
      queryFn: () => fetchHistory(app.api),
    });
    const held = everything(app);
    for (const trace of traces(a)) expect(held).not.toContain(trace);
  });

  it("a household switch drops the wine, its stored value and History of the household left", async () => {
    const { app, a } = await aWithAWine();
    dropOtherHouseholds(app.queryClient, "user-a", "house-other");
    const kinds = app.queryClient
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey[0]);
    expect(kinds).toEqual(["me"]);
    const held = everything(app);
    for (const trace of [NOTE, GIVER, "bottle-a1", "Cuvée Alpha", "Rack A", String(OWN_VALUE)])
      expect(held).not.toContain(trace);
    expect(a.id).toBeTruthy(); // only /me, the person's own list of households, still names it
  });

  it("a 401 whose renewal is refused ends the session and leaves no wine, note or History", async () => {
    const { app, server, keychain } = await aWithAWine();
    server.revoke("access-1");
    app.refresh.mockRejectedValueOnce(new RenewalError("refused"));
    await app.queryClient
      .fetchQuery({
        queryKey: wineKey("user-a", "any", VINTAGE_A),
        queryFn: () => fetchVintage(app.api, VINTAGE_A),
      })
      .catch(() => undefined);
    await settle();
    expect(app.session.getSnapshot().status).toBe("signedOut");
    expect(keychain.items.size).toBe(0);
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);
    expect(app.imageCache.cleared).toBeGreaterThan(0);
  });

  it("A's open whose answer arrives after the sign-out changes nothing on B's screens", async () => {
    const { app, server } = await aWithAWine();
    const late = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await server.fetch(input, init);
      await late.promise;
      return response;
    });
    const opening = app
      .writes("user-a")
      .open("bottle-a2")
      .catch((error: unknown) => error);
    await settle();
    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    await app.openCellar("user-b");
    late.resolve();
    expect(await opening).toMatchObject({ name: "SignedOutError" });
    await settle();
    expect(everything(app)).not.toContain("bottle-a");
    expect(everything(app)).not.toContain("Cuvée Alpha");
  });
});

describe("home and onboarding (WP7): nothing of A's Home or household after a sign-out, a switch or a late write", () => {
  /** What Home loads, into the query cache, for the person's active household. */
  async function openHome(app: ReturnType<typeof launch>, userId: string) {
    const me = await app.queryClient.fetchQuery({
      queryKey: meKey(userId),
      queryFn: () => fetchMe(app.api),
      staleTime: 0,
    });
    const householdId = me.activeHouseholdId!;
    const home = await app.queryClient.fetchQuery<HomeView>({
      queryKey: homeKey(userId, householdId),
      queryFn: () => fetchHome(app.api),
    });
    await app.queryClient.fetchQuery({
      queryKey: remindersKey(userId, householdId),
      queryFn: () => fetchReminders(app.api),
    });
    return { me, home };
  }

  async function aWithHome() {
    const w = world();
    w.a.reminders.push({
      bottleId: "bottle-kept",
      vintageId: "vintage-kept",
      producer: "Domaine Fictif A",
      wineName: "Cuvée Alpha",
      year: 2015,
      title: "Anniversaire A",
      on: "2026-12-25",
      daysUntil: 3,
    });
    const app = launch(w.server, fakeStorage());
    await app.session.restore();
    await app.session.adopt(tokens(1));
    await app.openCellar("user-a"); // the scanner asks GET /me first: a scan needs the active household
    await app.scan.start("user-a", "camera");
    await app.scan.save();
    const { home } = await openHome(app, "user-a");
    expect(home).toMatchObject({ bottleCount: 1, unplaced: 1 });
    expect(everything(app)).toMatch(/Anniversaire A/);
    return { ...w, app };
  }

  it("a sign-out leaves nothing of A's Home or reminders, and B's Home is B's", async () => {
    const { app, a } = await aWithHome();
    await app.signOut();
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);

    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    const { home } = await openHome(app, "user-b");
    expect(home.bottleCount).toBe(0);
    const held = everything(app);
    for (const trace of ["Anniversaire A", "Cuvée Alpha", "Household A", a.id, "user-a"])
      expect(held).not.toContain(trace);
  });

  it("another household: A's Home and reminders of the first one go before the new one is shown", async () => {
    const { app, server, a } = await aWithHome();
    const second = server.household("Household A, the second", []);
    server.member("user-a", second, "access-1");
    const { me } = await openHome(app, "user-a");
    expect(me.activeHouseholdId).toBe(second.id);
    dropOtherHouseholds(app.queryClient, "user-a", second.id); // what the root layout does

    expect(app.queryClient.getQueryData(homeKey("user-a", a.id))).toBeUndefined();
    expect(app.queryClient.getQueryData(remindersKey("user-a", a.id))).toBeUndefined();
    const answers = JSON.stringify(
      app.queryClient
        .getQueryCache()
        .getAll()
        .filter((q) => q.queryKey[0] !== "me")
        .map((q) => q.state.data),
    );
    expect(answers).not.toContain("Anniversaire A");
    expect(answers).not.toContain("Cuvée Alpha");
  });

  it("a bottle saved refreshes Home and the reminders (AFTER_BOTTLE_CHANGE)", async () => {
    const { app, a } = await aWithHome();
    await refreshAfterChange(app.queryClient, "user-a");
    expect(app.queryClient.getQueryState(homeKey("user-a", a.id))?.isInvalidated).toBe(true);
    expect(app.queryClient.getQueryState(remindersKey("user-a", a.id))?.isInvalidated).toBe(true);
  });

  it("a household made by N whose answer comes after N signed out and B signed in shows and stores nothing", async () => {
    const w = world();
    w.server.person("user-n", "access-n");
    const app = launch(w.server, fakeStorage());
    await app.session.restore();
    await app.session.adopt(tokens(3, { accessToken: "access-n", userId: "user-n" }));
    const before = await fetchMe(app.api);
    expect(before.activeHouseholdId).toBeNull();
    const chooser = createHouseholdChooser(
      {
        api: app.api,
        reloadMe: () =>
          app.queryClient.fetchQuery({
            queryKey: meKey("user-n"),
            queryFn: () => fetchMe(app.api),
            staleTime: 0,
          }),
        showMe: (me: Me) => app.queryClient.setQueryData(meKey("user-n"), me),
        current: () => app.session.getSnapshot().userId === "user-n",
      },
      before.households,
    );
    const late = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await w.server.fetch(input, init);
      await late.promise;
      return response;
    });
    const making = chooser.create({ name: "Huis N", currency: "EUR" });
    await settle();

    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    await openHome(app, "user-b");
    late.resolve();
    expect(await making).toEqual({ status: "dropped" });
    expect(app.queryClient.getQueryData(meKey("user-n"))).toBeUndefined();
    const held = everything(app);
    for (const trace of ["Huis N", "user-n"]) expect(held).not.toContain(trace);
    // The household was made on the server (the answer was lost to N, not the write): N finds it next time.
    expect(w.server.householdsNamed("Huis N")).toHaveLength(1);
  });
});

describe("adding bottles (WP5): a scan or an add of household A never lands in household B", () => {
  /** A signed in, the cellar open, a second household of A's on the server (not active yet). */
  async function aWithTwoHouseholds() {
    const w = world();
    const app = launch(w.server, fakeStorage());
    await app.session.restore();
    await app.session.adopt(tokens(1));
    await app.openCellar("user-a");
    const second = w.server.household("Household A, the second", []);
    second.units.push({ id: "rack-a2", label: "Second rack", kind: "rack", rows: 1, cols: 2 });
    /** The switch, as the app sees it: the server says so, and the next GET /me lands in the cache. */
    const switchHousehold = async () => {
      w.server.member("user-a", second, "access-1", "access-2");
      await app.queryClient.fetchQuery({
        queryKey: meKey("user-a"),
        queryFn: () => fetchMe(app.api),
        staleTime: 0,
      });
      dropOtherHouseholds(app.queryClient, "user-a", second.id);
    };
    return { ...w, app, second, switchHousehold };
  }

  it("a household switch drops A's scan draft, its key and its photo files", async () => {
    const { app, a, switchHousehold } = await aWithTwoHouseholds();
    await app.scan.start("user-a", "camera");
    expect(app.scans.get()?.householdId).toBe(a.id);
    await switchHousehold();
    await settle();
    expect(app.scans.get()).toBeNull();
    expect(app.disk.files.size).toBe(0);
    expect(everything(app)).not.toContain("Cuvée Alpha");
  });

  it("an upload on its way during the switch: its answer lands nowhere, nothing is saved", async () => {
    const { app, server, second, a, switchHousehold } = await aWithTwoHouseholds();
    const gate = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await server.fetch(input, init);
      await gate.promise;
      return response;
    });
    const scanning = app.scan.start("user-a", "camera");
    await settle();
    expect(app.scans.get()?.busy).toBe("reading");
    await switchHousehold();
    gate.resolve();
    await scanning;
    expect(app.scans.get()).toBeNull();
    await app.scan.save();
    expect(server.adds()).toEqual([]);
    expect([...a.bottles, ...second.bottles]).toEqual([]);
  });

  it("a save on its way during the switch sends nothing more: no bottle in either household", async () => {
    const { app, server, second, a, switchHousehold } = await aWithTwoHouseholds();
    a.wines = []; // a wine A does not have yet: the save creates it first, then adds the bottle
    a.scan = () => ({
      outcome: "new",
      facts: {
        producer: "Domaine Fictif A",
        name: "Cuvée Nouvelle",
        year: 2020,
        nonVintage: false,
        type: "red",
        countryCode: "FR",
        region: null,
        appellation: null,
        grapes: [],
        abv: null,
        volumeMl: null,
        confidence: { producer: "high", name: "high", year: "high" },
      },
      matches: [],
      reason: null,
      labelCorners: null,
    });
    await app.scan.start("user-a", "camera");
    expect(app.scans.get()?.choice?.kind).toBe("new");
    const gate = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await server.fetch(input, init); // POST /wines, in A
      await gate.promise;
      return response;
    });
    const saving = app.scan.save();
    await settle();
    await switchHousehold();
    gate.resolve();
    await saving;
    expect(server.adds()).toEqual([]);
    expect([...a.bottles, ...second.bottles]).toEqual([]);
    expect(app.scans.get()).toBeNull();
  });

  // R-NAT-7: a switch made on the web or on another device, which the app has not heard of yet.
  const activeIn = (app: ReturnType<typeof launch>) =>
    app.queryClient.getQueryData<{ activeHouseholdId: string | null }>(meKey("user-a"))
      ?.activeHouseholdId;

  it("switched elsewhere: the scan's save is refused before anything, sent once, and the scan goes after GET /me", async () => {
    const { app, server, a, second } = await aWithTwoHouseholds();
    await app.scan.start("user-a", "camera");
    expect(app.scans.get()?.result).not.toBeNull();
    server.switchElsewhere("user-a", second);
    const before = server.requests.length;
    await app.scan.save();
    await vi.waitFor(() => expect(app.scans.get()).toBeNull());
    expect([...a.bottles, ...second.bottles]).toEqual([]);
    expect(a.adds.size + second.adds.size).toBe(0); // no key recorded: refused before the add
    const asked = server.requests.slice(before);
    // the save named the household the scan began in; one GET /me follows; nothing is sent again by itself
    expect(asked.map((r) => `${r.method} ${r.path}`)).toEqual(["POST /bottles", "GET /me"]);
    expect(asked[0]!.household).toBe(a.id);
    expect(asked[1]!.household).toBeNull();
    expect(activeIn(app)).toBe(second.id);
    expect(app.disk.files.size).toBe(0);
  });

  it("switched elsewhere: the photo upload is refused, nothing is read, and the scan goes after GET /me", async () => {
    const { app, server, a, second } = await aWithTwoHouseholds();
    server.switchElsewhere("user-a", second);
    const before = server.requests.length;
    await app.scan.start("user-a", "camera");
    await vi.waitFor(() => expect(app.scans.get()).toBeNull());
    const asked = server.requests.slice(before);
    expect(asked.map((r) => `${r.method} ${r.path}`)).toEqual(["POST /scans", "GET /me"]);
    expect(asked[0]!.household).toBe(a.id);
    expect(app.disk.files.size).toBe(0);
    expect(activeIn(app)).toBe(second.id);
  });

  it("switched elsewhere: an add by hand is refused with its own sentence, kept to try again, never resent; the next names the new household", async () => {
    const { app, server, a, second } = await aWithTwoHouseholds();
    const add = createManualAdd({
      api: app.api,
      newKey: () => "20000000-0000-4000-8000-000000000002",
      current: () => app.session.getSnapshot().userId === "user-a",
    });
    add.chooseWine({ kind: "existing", wine: WINE_A });
    server.switchElsewhere("user-a", second);
    const before = server.requests.length;
    const details = { year: 2019, quantity: 2, priceCents: 1500, purchasedAt: null };
    expect(await add.save(details, null)).toBe("failed");
    expect(errorText(add.get().error)).toEqual({ key: "HOUSEHOLD_CHANGED" });
    expect(add.get().uncertain).toBe(false); // certain: nothing was done
    expect(add.get().wine).not.toBeNull(); // what was chosen stays
    await vi.waitFor(() => expect(activeIn(app)).toBe(second.id));
    expect(server.requests.slice(before).map((r) => `${r.method} ${r.path}`)).toEqual([
      "POST /bottles",
      "GET /me",
    ]);
    expect([...a.bottles, ...second.bottles]).toEqual([]);
    // the next write is meant for the household now shown
    await createPlace(app.api, { label: "Rack two", kind: "rack", rows: 1, cols: 1 });
    expect(server.requests.at(-1)).toMatchObject({ path: "/storage", household: second.id });
  });

  it("a switch on purpose names no household, and the next write names the new one", async () => {
    const { app, server, second } = await aWithTwoHouseholds();
    server.belongTo("user-a", second);
    const me = await setActiveHousehold(app.api, second.id);
    expect(server.requests.at(-1)).toMatchObject({ path: "/households/active", household: null });
    afterSwitch(app.queryClient, "user-a", me);
    await createPlace(app.api, { label: "New rack", kind: "rack", rows: 1, cols: 1 });
    expect(server.requests.at(-1)).toMatchObject({ path: "/storage", household: second.id });
  });

  it("no household yet (onboarding): nothing is named, and nothing is refused for it", async () => {
    const w = world();
    w.server.person("user-n", "access-n");
    const app = launch(w.server, fakeStorage());
    await app.session.restore();
    await app.session.adopt(tokens(5, { accessToken: "access-n", userId: "user-n" }));
    await app.queryClient.fetchQuery({
      queryKey: meKey("user-n"),
      queryFn: () => fetchMe(app.api),
    });
    await app.api.post("/households", { name: "Mine" }).catch(() => undefined);
    for (const r of w.server.requests) expect(r.household).toBeNull();
  });

  it("an add by hand whose answer comes after A signed out and B signed in lands nowhere", async () => {
    const w = world();
    const app = launch(w.server, fakeStorage());
    await app.session.restore();
    await app.session.adopt(tokens(1));
    await app.openCellar("user-a");
    const changed = vi.fn(() => refreshAfterChange(app.queryClient, "user-a"));
    const add = createManualAdd({
      api: app.api,
      newKey: () => "20000000-0000-4000-8000-000000000001",
      current: () => app.session.getSnapshot().userId === "user-a",
      changed,
    });
    add.chooseWine({ kind: "existing", wine: WINE_A });
    const late = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await w.server.fetch(input, init);
      await late.promise;
      return response;
    });
    const saving = add.save({ year: 2019, quantity: 3, priceCents: null, purchasedAt: null }, null);
    await settle();
    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    await app.openCellar("user-b");
    late.resolve();
    expect(await saving).toBe("dropped");
    expect(changed).not.toHaveBeenCalled(); // another session: nothing of B's is refreshed for A
    expect(add.get().saved).toBeNull();
    const held = everything(app);
    for (const trace of ["Cuvée Alpha", "Rack A", w.a.id]) expect(held).not.toContain(trace);
    expect(w.b.bottles).toEqual([]);
  });
});

describe("profile (WP8): another household, and deleting the account, leave nothing behind", () => {
  /** A signed in, in Household A (cached, with a scan in progress), and in a second household of theirs. */
  async function aWithTwoHouseholds() {
    const w = world();
    const second = w.server.household("Household A2", [WINE_B]);
    second.units.push({ id: "rack-a2", label: "Second rack", kind: "rack", rows: 1, cols: 2 });
    w.server.belongTo("user-a", second);
    w.server.email("user-a", "ann@example.org");
    const keychain = fakeStorage();
    const app = launch(w.server, keychain);
    await app.session.restore();
    await app.session.adopt(tokens(1));
    await app.openCellar("user-a");
    return { ...w, second, keychain, app };
  }

  /** The answers in the cache, as text. */
  const answers = (app: ReturnType<typeof launch>) =>
    JSON.stringify(
      app.queryClient
        .getQueryCache()
        .getAll()
        .map((q) => ({ key: q.queryKey, data: q.state.data })),
    );

  it("switching drops every answer of the household before, and the next reads are the new one's", async () => {
    const { app, a, second } = await aWithTwoHouseholds();
    expect(answers(app)).toContain("Rack A");

    afterSwitch(app.queryClient, "user-a", await setActiveHousehold(app.api, second.id));
    expect(app.queryClient.getQueryData(cellarKey("user-a", a.id))).toBeUndefined();
    expect(app.queryClient.getQueryData(racksKey("user-a", a.id))).toBeUndefined();
    for (const trace of ["Rack A", 'rack-a"', "Cuvée Alpha"])
      expect(answers(app)).not.toContain(trace);

    const { me, cellar } = await app.openCellar("user-a");
    expect(me.activeHouseholdId).toBe(second.id);
    expect(cellar.bottleCount).toBe(0);
    expect(answers(app)).toContain("Second rack");
  });

  it("deleting the active household makes another of mine active, and nothing of the deleted one stays", async () => {
    const { app, server, a, second } = await aWithTwoHouseholds();
    await deleteHousehold(app.api, a.id);
    expect(await settleActive({ api: app.api, client: app.queryClient, userId: "user-a" })).toBe(
      "switched",
    );
    expect(server.exists(a)).toBe(false);
    expect(
      app.queryClient.getQueryData<{ activeHouseholdId: string }>(meKey("user-a"))
        ?.activeHouseholdId,
    ).toBe(second.id);
    for (const trace of ["Rack A", "Cuvée Alpha", a.id]) expect(answers(app)).not.toContain(trace);
  });

  it("deleted: the Keychain, the answers, the scan and the image caches are empty, and B sees nothing of A", async () => {
    const { app, server, a, keychain } = await aWithTwoHouseholds();
    await app.scan.start("user-a", "camera");
    const deletion = createAccountDeletion({
      send: (email) => deleteAccount(app.api, email),
      session: app.session,
    });
    const { cleared } = app.imageCache;
    expect(await deletion.delete("Ann@Example.org")).toEqual({
      step: "deleted",
      wipeIncomplete: false,
    });
    expect(server.deleted("user-a")).toBe(true);
    expect(server.exists(a)).toBe(false); // only A was in it
    expect(keychain.items.size).toBe(0);
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);
    expect(app.scans.get()).toBeNull();
    expect(app.imageCache.cleared).toBe(cleared + 1);
    expect(app.session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    // Nothing was sent after the deletion: not a sign-out, not a read with the deleted account's token.
    expect(server.requests.at(-1)).toMatchObject({ method: "DELETE", path: "/me" });

    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    await app.openCellar("user-b");
    const held = everything(app);
    for (const trace of ["Household A", "Rack A", "Cuvée Alpha", "ann@example.org"])
      expect(held).not.toContain(trace);
  });

  it("a lost answer after the server deleted it: never resent; the check finds the sign-in gone and wipes", async () => {
    const { app, server, keychain } = await aWithTwoHouseholds();
    app.refresh.mockImplementation(async () => {
      if (server.deleted("user-a")) throw new RenewalError("refused");
      return tokens(2);
    });
    app.faults.dropNextWriteResponse();
    const deletion = createAccountDeletion({
      send: (email) => deleteAccount(app.api, email),
      session: app.session,
    });
    expect((await deletion.delete("ann@example.org")).step).toBe("ended");
    expect(server.requests.filter((r) => r.method === "DELETE" && r.path === "/me")).toHaveLength(
      1,
    );
    expect(server.deleted("user-a")).toBe(true);
    expect(keychain.items.size).toBe(0);
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);
    expect(app.session.getSnapshot().status).toBe("signedOut");
  });

  it("a lost answer when the request never reached the server: the account is still there, still signed in", async () => {
    const { app, server, keychain } = await aWithTwoHouseholds();
    app.network.mockRejectedValueOnce(new TypeError("Network request failed"));
    const deletion = createAccountDeletion({
      send: (email) => deleteAccount(app.api, email),
      session: app.session,
    });
    expect(await deletion.delete("ann@example.org")).toEqual({ step: "stillThere" });
    expect(server.deleted("user-a")).toBe(false);
    expect(app.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-a" });
    expect(keychain.items.size).toBe(1);
  });

  it("refused while A is the only owner of a household C is still in: nothing is deleted, and the household is named", async () => {
    const { app, server, a } = await aWithTwoHouseholds();
    server.member("user-c", a, "access-c");
    server.role("user-c", "member", a);
    const deletion = createAccountDeletion({
      send: (email) => deleteAccount(app.api, email),
      session: app.session,
    });
    const outcome = await deletion.delete("ann@example.org");
    expect(outcome.step).toBe("refused");
    expect(server.deleted("user-a")).toBe(false);
    expect(app.session.getSnapshot().status).toBe("signedIn");

    const me = await fetchMe(app.api);
    const details = new Map(
      await Promise.all(
        me.households.map(async (h) => [h.id, await fetchHousehold(app.api, h.id)] as const),
      ),
    );
    const plan = deletionPlan("user-a", me.households, (id) => details.get(id));
    expect(plan.blocking.map((h) => h.name)).toEqual(["Household A"]);
    expect(plan.deleted.map((h) => h.name)).toEqual(["Household A2"]);
    const t = ((key: string, values?: Record<string, string>) =>
      key === "mobile.profile.deleteAccount.blockedBy"
        ? `blocked by ${values?.households}`
        : key) as never;
    expect(deletionMessage(t, outcome, plan.blocking)).toBe("blocked by Household A");
  });
});

describe("the wishlist, my ratings, the taste profile and Insights: nothing of A's after a sign-out, a switch or a late write", () => {
  const WISH: Omit<WishlistItem, "inCellar"> = {
    id: "wish-of-a",
    wineId: WINE_A.id,
    producer: WINE_A.producer,
    wineName: WINE_A.name,
    type: "red",
    region: null,
    countryCode: "FR",
    year: 2016,
    note: "Voor opa A",
    maxPriceCents: 4000,
    addedAt: "2026-12-20T10:00:00.000Z",
  };
  const TASTE = {
    wineFocus: "red",
    body: 4,
    tannin: 5,
    sweetness: 1,
    acidity: null,
    onboarded: true,
  } as const;

  /** What the four screens load, each under its own key. */
  async function openAll(app: ReturnType<typeof launch>, userId: string) {
    const me = await app.queryClient.fetchQuery({
      queryKey: meKey(userId),
      queryFn: () => fetchMe(app.api),
      staleTime: 0,
    });
    const h = me.activeHouseholdId!;
    const read = <T>(queryKey: readonly unknown[], queryFn: () => Promise<T>) =>
      app.queryClient.fetchQuery({ queryKey, queryFn });
    return {
      householdId: h,
      wishlist: await read(wishlistKey(userId, h), () => fetchWishlist(app.api)),
      journal: await read(journalKey(userId, h), () => fetchJournal(app.api)),
      taste: await read(tasteKey(userId, h), () => fetchTasteProfile(app.api)),
      stats: await read(statsKey(userId, h), () => fetchStats(app.api)),
    };
  }

  async function aWithEverything() {
    const w = world();
    w.a.bottles.push({
      id: "bottle-opened",
      wineId: WINE_A.id,
      year: 2015,
      imageId: null,
      locationId: null,
      row: null,
      col: null,
      status: "opened",
      openedAt: "2026-12-02T20:00:00Z",
    });
    w.a.tastings.push({
      userId: "user-a",
      bottleId: "bottle-opened",
      score: 9,
      descriptors: [],
      note: "Geheim van A",
    });
    w.server.tastes.set("user-a", TASTE);
    w.a.wishes.push(WISH);
    const app = launch(w.server, fakeStorage());
    await app.session.restore();
    await app.session.adopt(tokens(1));
    const all = await openAll(app, "user-a");
    expect(all.wishlist.items).toHaveLength(1);
    expect(all.journal.entries).toHaveLength(1);
    expect(all.taste.preferences.tannin).toBe(5);
    expect(all.stats.openedCount).toBe(1);
    expect(everything(app)).toMatch(/Geheim van A/);
    return { ...w, app };
  }

  it("a sign-out leaves nothing, and B's four screens are B's", async () => {
    const { app, a } = await aWithEverything();
    await app.signOut();
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);

    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    const b = await openAll(app, "user-b");
    expect(b.wishlist.items).toEqual([]);
    expect(b.journal.entries).toEqual([]);
    expect(b.taste.preferences.tannin).toBeNull();
    expect(b.stats.openedCount).toBe(0);
    const held = everything(app);
    for (const trace of ["Voor opa A", "Geheim van A", "Cuvée Alpha", a.id, "user-a"])
      expect(held).not.toContain(trace);
  });

  it("another person of the same household sees the shared wishlist, never A's ratings or taste", async () => {
    const { app, server, a } = await aWithEverything();
    server.member("user-c", a, "access-c");
    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-c", userId: "user-c" }));
    const c = await openAll(app, "user-c");
    expect(c.wishlist.items).toHaveLength(1);
    expect(c.journal.entries).toEqual([]);
    expect(c.taste.overview.tastings).toBe(0);
    expect(c.taste.preferences.tannin).toBeNull();
    expect(everything(app)).not.toContain("Geheim van A");
  });

  it("another household: the answers of the first one go before the new one is shown", async () => {
    const { app, server, a } = await aWithEverything();
    const second = server.household("Household A, the second", []);
    server.member("user-a", second, "access-1");
    const there = await openAll(app, "user-a");
    expect(there.householdId).toBe(second.id);
    // The taste answers are the person's, in every household; what was tasted, wished and counted is not.
    expect(there.taste.preferences).toMatchObject({ body: 4, tannin: 5 });
    expect(there.taste.overview.tastings).toBe(0);
    expect(there.journal.entries).toEqual([]);
    expect(there.wishlist.items).toEqual([]);
    dropOtherHouseholds(app.queryClient, "user-a", second.id); // what the root layout does
    for (const key of [wishlistKey, journalKey, tasteKey, statsKey]) {
      expect(app.queryClient.getQueryData(key("user-a", a.id))).toBeUndefined();
      expect(app.queryClient.getQueryData(key("user-a", second.id))).toBeDefined();
    }
  });

  it("taste answers changed in the second household are the first one's too, and are fetched again there", async () => {
    const { app, server, a } = await aWithEverything();
    const second = server.household("Household A, the second", []);
    server.member("user-a", second, "access-1");
    await openAll(app, "user-a");
    await saveTastePreferences(app.api, { ...TASTE, body: 2 });
    await refreshKinds(app.queryClient, "user-a", ["taste"]);
    expect(app.queryClient.getQueryState(tasteKey("user-a", a.id))?.isInvalidated).toBe(true);
    server.member("user-a", a, "access-1");
    expect((await fetchTasteProfile(app.api)).preferences.body).toBe(2);
  });

  it("a bottle saved, opened or tasted refreshes all four (AFTER_BOTTLE_CHANGE)", async () => {
    const { app, a } = await aWithEverything();
    await refreshAfterChange(app.queryClient, "user-a");
    for (const key of [wishlistKey, journalKey, tasteKey, statsKey])
      expect(app.queryClient.getQueryState(key("user-a", a.id))?.isInvalidated).toBe(true);
  });

  it("taste answers saved by A whose answer comes after B signed in show and store nothing", async () => {
    const { app, server } = await aWithEverything();
    const answered = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await server.fetch(input, init);
      await answered.promise;
      return response;
    });
    const write = createWrite({
      refresh: () => refreshKinds(app.queryClient, "user-a", ["taste"]),
    });
    const late = write.run(() => saveTastePreferences(app.api, { ...TASTE, body: 2 }));
    await settle();
    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    answered.resolve();
    expect(await late).toEqual({ status: "dropped" });
    expect(write.state()).toEqual({ status: "idle" });
    await openAll(app, "user-b");
    expect(everything(app)).not.toContain("user-a");
  });
});

describe("AI consent (WP3): one person's answer is never another's", () => {
  const WINE_TEXT = AI_CONSENT_VERSIONS.wine;
  /** The server's schema wants user ids as UUIDs. */
  const UA = "a0000000-0000-4000-8000-00000000000a";
  const UB = "b0000000-0000-4000-8000-00000000000b";
  /** What a screen saw before anything was chosen: revision 0, the fake server's generation. */
  const SEEN = { revision: 0, generation: "c0000000-0000-4000-8000-000000000001" };
  const scansBy = (server: FakeCellr, token: string) =>
    server.requests.filter((r) => r.path === "/scans" && r.authorization === `Bearer ${token}`);

  async function aAllowed() {
    const w = world({ a: UA, b: UB });
    w.server.askConsent();
    const app = launch(w.server, fakeStorage(), fakeFiles(), { consent: true });
    await app.session.restore();
    await app.session.adopt(tokens(1, { userId: UA }));
    await app.openCellar(UA);
    expect((await app.consentScreen(UA).allow(WINE_TEXT, SEEN)).status).toBe("done");
    return { ...w, app };
  }

  it("A allowed it and signs out; B signs in: B's photo is kept and not sent", async () => {
    const { app, server } = await aAllowed();
    await app.scan.start(UA, "camera");
    expect(scansBy(server, "access-1")).toHaveLength(1);
    await app.scan.discard();

    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: UB }));
    await app.openCellar(UB);
    await app.scan.start(UB, "camera");
    expect(app.scans.get()).toMatchObject({ userId: UB, consentNeeded: true, result: null });
    expect(scansBy(server, "access-b")).toEqual([]);
    expect(server.consentOf(UB)).toBeNull();
    const me = app.queryClient.getQueryData<Me>(meKey(UB))!;
    const consent = wineConsentOf(me, { production: false });
    expect(consent.kind === "known" && consent.view.status).toBe("none");
  });

  it("A's grant whose answer comes after A signed out and B signed in lands nowhere, and grants nothing for B", async () => {
    const w = world({ a: UA, b: UB });
    w.server.askConsent();
    const app = launch(w.server, fakeStorage(), fakeFiles(), { consent: true });
    await app.session.restore();
    await app.session.adopt(tokens(1, { userId: UA }));
    await app.openCellar(UA);
    const late = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await w.server.fetch(input, init);
      await late.promise;
      return response;
    });
    const granting = app.consentScreen(UA).allow(WINE_TEXT, SEEN);
    await settle();

    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: UB }));
    late.resolve();
    expect((await granting).status).toBe("dropped");
    await settle();
    expect(app.queryClient.getQueryData(meKey(UA))).toBeUndefined();
    expect(everything(app)).not.toContain(UA);
    expect(w.server.consentOf(UB)).toBeNull();
    // B's first photo still asks B
    await app.openCellar(UB);
    await app.scan.start(UB, "camera");
    expect(app.scans.get()).toMatchObject({ consentNeeded: true });
    expect(scansBy(w.server, "access-b")).toEqual([]);
  });

  it("A's screen, still open when B signs in, sends nothing for B", async () => {
    const w = world({ a: UA, b: UB });
    w.server.askConsent();
    const app = launch(w.server, fakeStorage(), fakeFiles(), { consent: true });
    await app.session.restore();
    await app.session.adopt(tokens(1, { userId: UA }));
    await app.openCellar(UA);
    const aScreen = app.consentScreen(UA);
    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: UB }));
    expect((await aScreen.allow(WINE_TEXT, SEEN)).status).toBe("dropped");
    expect(w.server.requests.filter((r) => r.method === "PATCH")).toEqual([]);
  });

  it("A's withdrawal without an answer keeps A's photos back, and is not B's", async () => {
    const { app, server } = await aAllowed();
    app.network.mockImplementationOnce(() =>
      Promise.reject(new TypeError("Network request failed")),
    );
    const result = await app.consentScreen(UA).withdraw();
    expect(result).toMatchObject({ status: "failed", uncertain: true });
    // the withdrawal never arrived: the server still says allowed, and yet nothing is sent
    expect(server.consentOf(UA)?.withdrawnAt).toBeNull();
    await app.scan.start(UA, "camera");
    expect(app.scans.get()).toMatchObject({ consentNeeded: true });
    expect(scansBy(server, "access-1")).toEqual([]);
    await app.scan.discard();

    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: UB }));
    await app.openCellar(UB);
    expect((await app.consentScreen(UB).allow(WINE_TEXT, SEEN)).status).toBe("done");
    await app.scan.start(UB, "camera");
    expect(scansBy(server, "access-b")).toHaveLength(1);
    expect(app.unsureWithdrawals.has(UB)).toBe(false);
  });

  it("another household: the gate reads GET /me afresh, and consent goes with the person", async () => {
    const { app, server } = await aAllowed();
    const second = server.household("Household A, the second", []);
    server.member(UA, second, "access-1", "access-2");
    await app.queryClient.fetchQuery({
      queryKey: meKey(UA),
      queryFn: () => fetchMe(app.api),
      staleTime: 0,
    });
    dropOtherHouseholds(app.queryClient, UA, second.id);
    const before = server.requests.length;
    await app.scan.start(UA, "camera");
    const asked = server.requests.slice(before).map((r) => `${r.method} ${r.path}`);
    expect(asked).toEqual(["GET /me", "POST /scans"]);
    expect(app.scans.get()?.householdId).toBe(second.id);
  });

  it("withdrawn here after the gate said yes, before the upload: the photo never leaves the phone", async () => {
    const { app, server } = await aAllowed();
    app.refresh.mockResolvedValueOnce(tokens(2, { userId: UA }));
    let withdrawing: Promise<unknown> | undefined;
    // tapped in Profile while the photo is on its way: the token is renewed first (the first upload got a 401)
    app.network
      .mockImplementationOnce((input, init) => server.fetch(input, init))
      .mockImplementationOnce(async () => {
        withdrawing = app.consentScreen(UA).withdraw();
        return jsonResponse(401, { error: { code: "UNAUTHENTICATED" } });
      });
    await app.scan.start(UA, "camera");
    await withdrawing;
    expect(scansBy(server, "access-1")).toHaveLength(0);
    expect(scansBy(server, "access-2")).toHaveLength(0); // no retry with the renewed token
    expect(app.scans.get()).toMatchObject({ consentNeeded: true, result: null });
    expect(app.disk.files.size).toBe(2);
    expect(server.consentOf(UA)?.withdrawnAt).not.toBeNull();
  });

  // A withdrawal on another device cannot be seen by this phone before it sends: only the server can refuse.
  it("withdrawn on another device after the gate said yes: the server refuses, nothing goes to the AI, the photo is kept", async () => {
    const { app, server } = await aAllowed();
    // the gate reads GET /me; the withdrawal lands between that read and the upload
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await server.fetch(input, init);
      server.setConsent(UA, {
        purpose: "wine",
        version: WINE_TEXT,
        givenAt: "x",
        withdrawnAt: "y",
        revision: 9,
      });
      return response;
    });
    await app.scan.start(UA, "camera");
    expect(app.scans.get()).toMatchObject({ consentNeeded: true, result: null });
    expect(server.consentRefusals).toEqual([UA]);
    expect(app.disk.files.size).toBe(2);
  });

  it("every request says this build knows about consent (x-cellr-ai-consent: 1)", async () => {
    const { app } = await aAllowed();
    await app.scan.start(UA, "camera");
    const sent = app.network.mock.calls.map(
      ([, init]) => (init.headers as Record<string, string>)["x-cellr-ai-consent"],
    );
    expect(sent.length).toBeGreaterThan(3);
    expect(new Set(sent)).toEqual(new Set(["1"]));
  });

  it("every request names the person it is made for (H5), from the same session as its token", async () => {
    const { app, server } = await aAllowed();
    await app.scan.start(UA, "camera");
    const sent = app.network.mock.calls.map(
      ([, init]) => (init.headers as Record<string, string>)[CLIENT_PERSON_HEADER],
    );
    expect(sent.length).toBeGreaterThan(3);
    expect(new Set(sent)).toEqual(new Set([UA]));
    // after B signs in, B's requests name B, with B's token
    await app.signOut();
    await app.session.adopt(tokens(1, { userId: UB, accessToken: "access-b" }));
    const before = server.requests.length;
    await app.openCellar(UB);
    const after = server.requests.slice(before);
    expect(after.length).toBeGreaterThan(0);
    for (const r of after) expect([r.authorization, r.person]).toEqual(["Bearer access-b", UB]);
  });

  it("the server keeps saying the session is someone else's: the scan and its photo go, and the session is ended", async () => {
    const { app, server } = await aAllowed();
    // the server's session for this token is now B's: the app still believes it acts for A
    server.person(UB, "access-1");
    const before = server.requests.length;
    await app.scan.start(UA, "camera");
    await vi.waitFor(() => expect(app.session.getSnapshot().status).toBe("signedOut"));
    expect(app.scans.get()).toBeNull();
    expect(app.disk.files.size).toBe(0);
    const asked = server.requests.slice(before).map((r) => `${r.method} ${r.path}`);
    // the gate's GET /me, refused; the recovery's GET /me, refused again: no photo sent, nothing retried
    expect(asked).toEqual(["GET /me", "GET /me"]);
    expect(app.queryClient.getQueryData(meKey(UA))).toBeUndefined();
  });

  it("a person refusal of the upload itself: the photo goes, the verified person's /me is loaded again, the app goes on", async () => {
    const { app, server } = await aAllowed();
    // GET /me (the gate) is A's; the upload is refused once, as when the server's session moved for a moment
    app.network
      .mockImplementationOnce((input, init) => server.fetch(input, init))
      .mockImplementationOnce(async () =>
        jsonResponse(409, {
          error: { code: "PERSON_CHANGED", message: OTHER_PERSON_MESSAGE, retryable: false },
        }),
      );
    const before = server.requests.length;
    await app.scan.start(UA, "camera");
    await vi.waitFor(() => expect(app.scans.get()).toBeNull());
    expect(app.disk.files.size).toBe(0);
    expect(server.consentRefusals).toEqual([]);
    // recovered: the verified person's GET /me is fetched and put back; nobody was signed out, nothing retried
    await vi.waitFor(() =>
      expect(app.queryClient.getQueryData(meKey(UA))).toMatchObject({ userId: UA }),
    );
    expect(app.session.getSnapshot()).toMatchObject({ status: "signedIn", userId: UA });
    expect(server.requests.slice(before).map((r) => `${r.method} ${r.path}`)).toEqual([
      "GET /me",
      "GET /me",
    ]);

    // the next photo goes without anything else, named like every request before it (the web's gap was a header
    // that stopped after the first refusal, so waiting photos went out unnamed)
    await app.scan.start(UA, "camera");
    expect(app.scans.get()?.result ?? null).not.toBeNull();
    expect(server.requests.filter((r) => r.method === "POST" && r.path === "/scans")).toHaveLength(
      1,
    );
    for (const r of server.requests) expect(r.person).toBe(UA);
  });

  it("a person refusal of a consent change: the mounted screens get the verified GET /me, or its failure and a retry", async () => {
    for (const offline of [false, true]) {
      const { app, server } = await aAllowed();
      const observer = new QueryObserver<Me>(app.queryClient, {
        queryKey: meKey(UA),
        queryFn: () => fetchMe(app.api),
        staleTime: Infinity,
      });
      const stop = observer.subscribe(() => undefined);
      await vi.waitFor(() => expect(observer.getCurrentResult().fetchStatus).toBe("idle"));
      app.network.mockImplementationOnce(async () =>
        jsonResponse(409, {
          error: { code: "PERSON_CHANGED", message: OTHER_PERSON_MESSAGE, retryable: false },
        }),
      );
      if (offline)
        app.network.mockImplementationOnce(() =>
          Promise.reject(new TypeError("Network request failed")),
        );
      const before = server.requests.length;
      expect((await app.consentScreen(UA).withdraw()).status).toBe("failed");
      if (offline) {
        await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true));
        await observer.refetch();
      } else await vi.waitFor(() => expect(server.requests.length).toBe(before + 1));
      await vi.waitFor(() => expect(observer.getCurrentResult().data?.userId).toBe(UA));
      expect(server.requests.slice(before).map((r) => `${r.method} ${r.path}`)).toEqual([
        "GET /me",
      ]);
      expect(app.session.getSnapshot()).toMatchObject({ status: "signedIn", userId: UA });
      expect(app.unsureWithdrawals.has(UA)).toBe(true); // the no still counts: it was never confirmed
      stop();
    }
  });

  it("a server without aiConsent: a production build sends no photo; another build goes on as before", async () => {
    for (const production of [true, false]) {
      const w = world({ a: UA, b: UB }); // consent not switched on: GET /me has no aiConsent
      const app = launch(w.server, fakeStorage(), fakeFiles(), { consent: true, production });
      await app.session.restore();
      await app.session.adopt(tokens(1, { userId: UA }));
      await app.openCellar(UA);
      await app.scan.start(UA, "camera");
      if (production) {
        expect(app.scans.get()).toMatchObject({ consentNeeded: true, result: null });
        expect(scansBy(w.server, "access-1")).toEqual([]);
      } else {
        expect(app.scans.get()?.result?.outcome).toBe("found");
        expect(scansBy(w.server, "access-1")).toHaveLength(1);
      }
    }
  });

  it("an unanswered withdrawal is kept in the Keychain: after a restart A's photo still waits, and a wipe forgets it", async () => {
    const w = world({ a: UA, b: UB });
    w.server.askConsent();
    const keychain = fakeStorage();
    const first = launch(w.server, keychain, fakeFiles(), { consent: true });
    await first.session.restore();
    await first.session.adopt(tokens(1, { userId: UA }));
    await first.openCellar(UA);
    expect((await first.consentScreen(UA).allow(WINE_TEXT, SEEN)).status).toBe("done");
    first.network.mockImplementationOnce(() =>
      Promise.reject(new TypeError("Network request failed")),
    );
    expect(await first.consentScreen(UA).withdraw()).toMatchObject({ uncertain: true });
    await settle();
    expect(keychain.items.get(unsureKey("local"))).toBe(JSON.stringify([UA]));

    // The app is killed. The next launch reads the Keychain before the gate decides.
    const second = launch(w.server, keychain, fakeFiles(), { consent: true });
    await second.session.restore();
    await second.openCellar(UA); // GET /me still says allowed: that settles nothing
    await second.scan.start(UA, "camera");
    expect(second.scans.get()).toMatchObject({ consentNeeded: true });
    expect(scansBy(w.server, "access-1")).toEqual([]);
    await second.scan.discard();
    // withdrawn again, with an answer: settled, and the item is gone
    expect((await second.consentScreen(UA).withdraw()).status).toBe("done");
    await settle();
    expect(keychain.items.has(unsureKey("local"))).toBe(false);

    // and a sign-out wipes one that is still unsure
    second.unsureWithdrawals.set(UA, true);
    await settle();
    await second.signOut();
    expect(keychain.items.size).toBe(0);
    expect(second.unsureWithdrawals.has(UA)).toBe(false);
  });

  it("an unanswered withdrawal kept from before is settled by the first GET /me that says it is not current", async () => {
    const w = world({ a: UA, b: UB });
    w.server.askConsent();
    w.server.setConsent(UA, {
      purpose: "wine",
      version: WINE_TEXT,
      givenAt: "x",
      withdrawnAt: "y",
      revision: 2,
    });
    const keychain = fakeStorage({ [unsureKey("local")]: JSON.stringify([UA]) });
    const app = launch(w.server, keychain, fakeFiles(), { consent: true });
    await app.session.restore();
    await app.session.adopt(tokens(1, { userId: UA }));
    await app.unsureWithdrawals.ready();
    expect(app.unsureWithdrawals.has(UA)).toBe(true);
    await app.openCellar(UA); // the root layout's GET /me at launch
    expect(app.unsureWithdrawals.has(UA)).toBe(false);
  });
});

/** A token shaped like a JWT whose payload names this person (the PIN answer has no user id of its own). */
const jwtFor = (sub: string) =>
  ["eyJhbGciOiJub25lIn0", Buffer.from(JSON.stringify({ sub })).toString("base64url"), "sig"].join(
    ".",
  );

/**
 * CELLR's PIN routes over the fake server: `POST /auth/pin` (the native branch: the header, and no bearer) answers
 * the person's next session; `/me/pin` keeps whether a PIN is set, per person. The PIN itself is kept here, server
 * side, as the server keeps its hash.
 */
function withPins(
  server: FakeCellr,
  accounts: { email: string; userId: string; access: string }[],
) {
  const pins = new Map<string, string>(); // user id → PIN
  const byToken = new Map(accounts.map((a) => [a.access, a.userId]));
  const fetch: Fetch = async (input, init) => {
    const path = new URL(input).pathname.replace(/^\/api\/v1/, "");
    const headers = (init.headers ?? {}) as Record<string, string>;
    if (path === "/auth/pin") {
      if (headers["x-cellr-client"] !== "native" || headers.authorization)
        return jsonResponse(403, {});
      const { email, pin } = JSON.parse(init.body as string) as { email: string; pin: string };
      const account = accounts.find((a) => a.email === email);
      if (!account || pins.get(account.userId) !== pin)
        return jsonResponse(422, { error: { code: "PIN_INVALID", message: "", retryable: false } });
      return jsonResponse(200, {
        access_token: account.access,
        refresh_token: `refresh-${account.userId}`,
        expires_at: 10_000,
      });
    }
    if (path === "/me/pin") {
      const userId = byToken.get(/^Bearer (.+)$/.exec(headers.authorization ?? "")?.[1] ?? "");
      if (!userId) return jsonResponse(401, { error: { code: "UNAUTHENTICATED" } });
      if (init.method === "PUT")
        pins.set(userId, (JSON.parse(init.body as string) as { pin: string }).pin);
      if (init.method === "DELETE") pins.delete(userId);
      return jsonResponse(200, { ready: true, enabled: pins.has(userId) });
    }
    return server.fetch(input, init);
  };
  return { ...server, fetch } as FakeCellr;
}

describe("PIN sign-in (WP1): a session like any other, and nothing of A or of a PIN left behind", () => {
  const PIN_A = "482916";
  const PIN_B = "591738";

  function pinWorld() {
    const { server, a, b } = world();
    const accessA = jwtFor("user-a");
    const accessB = jwtFor("user-b");
    server.member("user-a", a, accessA);
    server.member("user-b", b, accessB);
    const pinServer = withPins(server, [
      { email: "a@example.test", userId: "user-a", access: accessA },
      { email: "b@example.test", userId: "user-b", access: accessB },
    ]);
    return { server: pinServer, accessA, accessB };
  }

  it("A sets a PIN with the bearer, signs in with it, and a restart opens that session from the Keychain alone", async () => {
    const { server, accessA } = pinWorld();
    const keychain = fakeStorage();
    const first = launch(server, keychain);
    await first.session.restore();
    await first.session.adopt(tokens(1, { accessToken: accessA }));
    expect(await savePin(first.api, PIN_A)).toEqual({ ready: true, enabled: true });
    await first.signOut();

    const signedIn = await first.pinSignIn("a@example.test", PIN_A);
    await first.session.adopt(signedIn);
    expect(first.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-a" });

    const second = launch(server, keychain);
    await second.session.restore();
    expect(second.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-a" });
    const { me } = await second.openCellar("user-a");
    expect(me).toMatchObject({ userId: "user-a", households: [{ name: "Household A" }] });
    expect(second.refresh).not.toHaveBeenCalled();
  });

  it("after A signs out, B signs in with B's PIN and holds nothing of A: no answer, no PIN status, no PIN", async () => {
    const { server, accessA, accessB } = pinWorld();
    const keychain = fakeStorage();
    const app = launch(server, keychain);
    await app.session.restore();
    await app.session.adopt(tokens(1, { accessToken: accessA }));
    await savePin(app.api, PIN_A);
    await app.openCellar("user-a");
    expect(await app.openSecurity("user-a")).toEqual({ ready: true, enabled: true });
    expect(app.queryClient.getQueryData(pinKey("user-a"))).toBeDefined();

    // B has a PIN of their own (set earlier, on another phone).
    const other = launch(server, fakeStorage());
    await other.session.restore();
    await other.session.adopt(tokens(5, { accessToken: accessB, userId: "user-b" }));
    await savePin(other.api, PIN_B);

    await app.signOut();
    expect(keychain.items.size).toBe(0);
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);

    await expect(app.pinSignIn("b@example.test", PIN_A)).rejects.toMatchObject({
      failure: "PIN_INVALID",
    });
    await app.session.adopt(await app.pinSignIn("b@example.test", PIN_B));
    expect(app.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
    await app.openCellar("user-b");
    expect(await app.openSecurity("user-b")).toEqual({ ready: true, enabled: true });

    const held = everything(app);
    for (const trace of ["user-a", "Household A", "Cuvée Alpha", "Rack A", accessA, PIN_A, PIN_B])
      expect(held).not.toContain(trace);
    // The PIN is in no Keychain item, and in no request but setting it (with the bearer) and signing in with it
    // (with the native header and no bearer).
    expect([...keychain.items.values()].join()).not.toMatch(new RegExp(`${PIN_A}|${PIN_B}`));
    const withPin = app.network.mock.calls
      .filter(([, init]) => new RegExp(`${PIN_A}|${PIN_B}`).test(String(init.body ?? "")))
      .map(([url, init]) => {
        const headers = init.headers as Record<string, string>;
        return [url, init.method, headers.authorization ?? null, headers["x-cellr-client"] ?? null];
      });
    expect(withPin).toEqual([
      [`${BASE}/api/v1/me/pin`, "PUT", `Bearer ${accessA}`, null],
      [`${BASE}/api/v1/auth/pin`, "POST", null, "native"],
      [`${BASE}/api/v1/auth/pin`, "POST", null, "native"],
    ]);
  });
});

describe("friends: what friends share is the person's own, and goes with them", () => {
  const FRIEND = "friend-of-a";

  /** A has one friend, who rated a wine and recommended one; B has nobody. All of A's answers are cached. */
  async function aWithAFriend() {
    const w = world();
    const { friends } = w.server;
    friends.person("user-a", "ann", "AAAA2345");
    friends.person("user-b", "bea", "BBBB2345");
    friends.person(FRIEND, "fay", "FFFF2345", "Fay Fictief");
    friends.befriend(FRIEND, "user-a");
    friends.rated(FRIEND, [
      {
        id: "rating-1",
        producer: "Weingut Freund",
        wine: "Shared Riesling",
        year: 2021,
        type: "white",
        region: null,
        countryCode: "DE",
        stars: 4.5,
        words: [],
        note: "Fay's own note",
        tastedAt: "2026-12-01T20:00:00Z",
      },
    ]);
    const recommendationId = friends.recommend(FRIEND, "user-a", "Try this");
    const app = launch(w.server, fakeStorage());
    await app.session.restore();
    await app.session.adopt(tokens(1));
    const open = async (userId: string) => {
      const { queryClient: client, api } = app;
      const all = { staleTime: 0 };
      await client.fetchQuery({
        ...all,
        queryKey: friendsKey(userId),
        queryFn: () => fetchFriends(api),
      });
      await client.fetchQuery({
        ...all,
        queryKey: sharingKey(userId),
        queryFn: () => fetchSharing(api),
      });
      await client.fetchQuery({
        ...all,
        queryKey: recommendationsKey(userId),
        queryFn: () => fetchRecommendations(api),
      });
    };
    await open("user-a");
    await app.queryClient.fetchQuery({
      queryKey: friendKey("user-a", FRIEND),
      queryFn: () => fetchFriend(app.api, FRIEND),
    });
    return { ...w, friends, app, open, recommendationId };
  }
  const TRACES = ["Fay", "fay", "Shared Riesling", "Cuvée Tip", "Try this", "AAAA2345"];

  it("a sign-out leaves nothing of them, and B sees only their own", async () => {
    const { app, open } = await aWithAFriend();
    for (const trace of TRACES) expect(everything(app)).toContain(trace);
    await app.signOut();
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);

    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    await open("user-b");
    const held = everything(app);
    for (const trace of TRACES) expect(held).not.toContain(trace);
    expect(held).toContain("BBBB2345");
  });

  it("a sign-out forgets whom A blocked and what A reported, and a late answer brings neither back", async () => {
    const { app, server } = await aWithAFriend();
    const { api, queryClient: client } = app;
    const words = { reason: "offensive", detail: "" } as const;
    const fay = { userId: FRIEND, handle: "fay", displayName: "Fay Fictief", friendCode: null };
    await reportAndRemember(api, client, "user-a", { kind: "person", id: FRIEND }, words);
    await blockAndEvict(api, client, "user-a", fay);
    expect(client.getQueryData(blocksKey("user-a"))).toMatchObject({ people: [fay] });
    expect(reportedIn(client, "user-a")).toHaveLength(1);

    const late = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await server.fetch(input, init);
      await late.promise;
      return response;
    });
    const again = blockAndEvict(api, client, "user-a", fay).catch((e: unknown) => e);
    await settle();
    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    late.resolve();
    expect(await again).toBeInstanceOf(Error);
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(await fetchBlocks(api)).toEqual({ ready: true, people: [] }); // B's own
  });

  it("a sign-out forgets a recommendation that is not finished, also one on its way", async () => {
    const { app, server } = await aWithAFriend();
    const { recommendings } = app;
    const ids = { userId: "user-a", householdId: "house" };
    const unclear = recommendKey({ ...ids, vintageId: "vintage-1" });
    const underWay = recommendKey({ ...ids, vintageId: "vintage-2" });
    const send = (key: string, vintageId: string) => {
      recommendings.edit(key, { picked: [FRIEND], note: "A's words" });
      return recommendings.send(key, {
        api: app.api,
        householdId: "house",
        vintageId,
        stillHere: () => true,
        to: [FRIEND],
        friends: [FRIEND],
      });
    };
    app.network.mockRejectedValueOnce(new TypeError("Network request failed"));
    await send(unclear, "vintage-1");
    expect(recommendings.state(unclear)).toMatchObject({ note: "A's words" });
    const late = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await server.fetch(input, init);
      await late.promise;
      return response;
    });
    const sending = send(underWay, "vintage-2");
    await settle();
    await app.signOut();
    late.resolve();
    await sending;
    for (const key of [unclear, underWay])
      expect(recommendings.state(key)).toMatchObject({
        submission: { key: "", delivered: [], unsure: [] },
        picked: [],
        note: "",
        write: { status: "idle" },
      });
  });

  it("another household keeps them: they belong to the person", async () => {
    const { app, server } = await aWithAFriend();
    const second = server.household("Household A, the second", []);
    dropOtherHouseholds(app.queryClient, "user-a", second.id);
    expect(app.queryClient.getQueryData(friendsKey("user-a"))).toBeDefined();
    expect(app.queryClient.getQueryData(friendKey("user-a", FRIEND))).toBeDefined();
  });

  it("removing a friend forgets what they shared and asks for the lists again", async () => {
    const { app } = await aWithAFriend();
    const write = createFriendWriter<{ ok: true }>({
      refresh: () => refreshFriends(app.queryClient, "user-a", AFTER_REMOVAL),
      current: () => true,
    });
    const outcome = await write.run(FRIEND, () =>
      removeAndEvict(app.api, app.queryClient, "user-a", FRIEND),
    );
    expect(outcome.status).toBe("done");
    expect(everything(app)).not.toContain("Shared Riesling");
    expect(everything(app)).not.toContain("Cuvée Tip");
    expect(app.queryClient.getQueryState(friendKey("user-a", FRIEND))).toBeUndefined();
    for (const key of [friendsKey, sharingKey, recommendationsKey])
      expect(app.queryClient.getQueryState(key("user-a"))?.isInvalidated).toBe(true);
    // read again, nothing of theirs is left
    await expect(fetchFriend(app.api, FRIEND)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await fetchRecommendations(app.api)).items).toEqual([]);
  });

  it("a wine saved to the wishlist marks the recommendations and a cached wishlist as old", async () => {
    const { app, friends, recommendationId } = await aWithAFriend();
    app.queryClient.setQueryData(["wishlist", "user-a", "house"], []);
    app.queryClient.setQueryData(["wishlist", "user-b", "house"], []);
    await saveRecommendation(app.api, recommendationId);
    await refreshAfterSave(app.queryClient, "user-a");
    expect(friends.recommendationsTo("user-a")[0]?.savedAt).not.toBeNull();
    const old = (key: readonly unknown[]) => app.queryClient.getQueryState(key)?.isInvalidated;
    expect(old(recommendationsKey("user-a"))).toBe(true);
    expect(old(["wishlist", "user-a", "house"])).toBe(true);
    expect(old(["wishlist", "user-b", "house"])).toBe(false);
  });

  it("a request A sent whose answer comes after B signed in shows nothing, and refreshes nothing of B's", async () => {
    const { app, open, server } = await aWithAFriend();
    const late = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await server.fetch(input, init);
      await late.promise;
      return response;
    });
    const refresh = vi.fn(() => refreshFriends(app.queryClient, "user-a"));
    const write = createFriendWriter({
      refresh,
      current: () => app.session.getSnapshot().userId === "user-a",
    });
    const asking = write.run("user-b", () => sendRequest(app.api, "user-b"));
    await settle();
    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    await open("user-b");
    late.resolve();
    expect(await asking).toEqual({ status: "dropped" });
    expect(refresh).not.toHaveBeenCalled();
    // A's request did reach the server, and B sees it as what it is: a request, by account name.
    expect((await fetchFriends(app.api)).incoming.map((r) => r.handle)).toEqual(["ann"]);
    for (const trace of ["Fay", "Shared Riesling", "AAAA2345"])
      expect(everything(app)).not.toContain(trace);
  });
});

describe("helping the shared wine list: the choice is the person's own", () => {
  it("A's no goes at the sign-out, a late answer brings nothing back, and B has B's own", async () => {
    const { server } = world();
    const app = launch(server, fakeStorage());
    await app.session.restore();
    await app.session.adopt(tokens(1));
    const { api, queryClient: client } = app;
    await saveContribution(api, client, "user-a", false);
    expect(client.getQueryData(contributionKey("user-a"))).toMatchObject({ active: false });

    const late = deferred<void>();
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await server.fetch(input, init);
      await late.promise;
      return response;
    });
    const again = saveContribution(api, client, "user-a", true).catch((e: unknown) => e);
    await settle();
    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    late.resolve();
    expect(await again).toBeInstanceOf(Error);
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(await fetchContribution(api)).toEqual({
      mode: "opt_out",
      contribute: null,
      active: true,
    });
  });
});

describe("bringing the old Wijnkelder app's cellar over", () => {
  /** A signed in with the cellar open, and the import screen for household A with an invented backup chosen. */
  async function aWithABackup(keychain = fakeStorage(), once = false) {
    const w = world();
    if (once) w.a.imports = [];
    const app = launch(w.server, keychain);
    await app.session.restore();
    await app.session.adopt(tokens(1));
    await app.openCellar("user-a");
    const backup = oldBackup();
    const clock = { waited: 0 };
    const generation = app.api.generation();
    const options = { generation, household: w.a.id };
    const flow = createImportFlow({
      choose: async () => ({
        status: "read",
        value: { name: "old.json", backup, file: fingerprint(backup) },
      }),
      plan: (b, scoreScale) =>
        importWijnkelder(app.api, { backup: b, scoreScale, language: "en", dryRun: true }, options),
      write: (b, scoreScale, onSend, once) =>
        importWijnkelder(
          app.api,
          { backup: b, scoreScale, language: "en", dryRun: false, once },
          { ...options, beforeSend: onSend },
        ),
      look: () => lookInCellar(app.api, w.a.id),
      status: (key) => importStatus(app.api, w.a.id, key),
      newKey: () => "00000000-0000-4000-8000-000000000001",
      marks: app.importMarks,
      owner: { userId: "user-a", householdId: w.a.id },
      refresh: () => refreshAfterChange(app.queryClient, "user-a"),
      current: () => app.api.generation() === generation,
      sameSession: () => app.api.generation() === generation,
      householdChanged: () => undefined,
      clocks: { now: () => Date.now() + clock.waited, running: () => clock.waited },
    });
    flow.attach();
    await flow.choose();
    return { ...w, app, flow, keychain, clock };
  }
  const imports = (server: FakeCellr) =>
    server.requests.filter((r) => r.path === "/import/wijnkelder");

  it("the dry run writes nothing; a lost answer is found in the cellar, and nothing is added twice", async () => {
    const { a, app, clock, flow, server } = await aWithABackup();
    expect(flow.state()).toMatchObject({ step: "review", review: { caution: null } });
    expect(a.bottles).toEqual([]);

    app.faults.dropNextWriteResponse();
    await flow.confirm();
    expect(flow.state().step).toBe("unsure");
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "unsure", look: { kind: "almost" } });
    clock.waited += SETTLE_MS;
    await flow.check();
    expect(flow.state()).toEqual({ step: "done", outcome: null, bottles: 5 });
    expect(a.bottles).toHaveLength(6); // and the opened one
    expect(imports(server)).toHaveLength(2); // the dry run, and one import
  });

  it("a server that keeps imports: a lost answer is asked for, and the same file asks first after a sign-out too", async () => {
    const { a, app, flow, keychain, server } = await aWithABackup(undefined, true);
    app.faults.dropNextWriteResponse();
    await flow.confirm();
    await flow.check();
    expect(flow.state()).toMatchObject({ step: "done", outcome: { written: { bottles: 5 } } });
    expect(a.bottles).toHaveLength(6);
    expect(imports(server).filter((r) => r.method === "POST")).toHaveLength(2);
    expect(keychain.items.has(importMarksKey("local"))).toBe(false);
    expect((await importStatus(app.api, a.id, "no-such-key")).state).toBe("unknown");
  });

  it("a sign-out forgets what was brought over, also in the Keychain", async () => {
    const { app, flow, keychain } = await aWithABackup();
    await flow.confirm();
    expect(keychain.items.has(importMarksKey("local"))).toBe(true);
    await app.signOut();
    expect(keychain.items.size).toBe(0);
  });

  it("signed out and B signed in while it was on its way: nothing is shown, refreshed or remembered for B", async () => {
    const { app, b, flow, keychain, server } = await aWithABackup();
    const late = deferred<void>();
    app.network.mockImplementation(async (input, init) => {
      const response = await server.fetch(input, init);
      if (String(input).endsWith("/import/wijnkelder")) await late.promise;
      return response;
    });
    const sending = flow.confirm();
    await vi.waitFor(() => expect(imports(server)).toHaveLength(2));
    await app.signOut();
    await app.session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    late.resolve();
    await sending;
    expect(flow.state()).toMatchObject({ step: "review", busy: "sending" }); // that screen is gone
    expect(keychain.items.has(importMarksKey("local"))).toBe(false);
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);
    expect(b.bottles).toEqual([]);
  });

  it("another household active meanwhile: the server refuses it, and neither gets a bottle", async () => {
    const { a, flow, server } = await aWithABackup();
    const second = server.household("Household A, the second", []);
    server.member("user-a", second, "access-1", "access-2");
    await flow.confirm();
    expect(flow.state()).toMatchObject({ step: "review", problem: { kind: "failed" } });
    expect(a.bottles).toEqual([]);
    expect(second.bottles).toEqual([]);
    expect(imports(server)).toHaveLength(1); // the dry run: our own look found it out before the send
  });
});
