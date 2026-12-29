import { randomUUID } from "expo-crypto";
import { AppState } from "react-native";
import { createApiClient, type ApiClient, type Fetch } from "./api/client";
import { createUnsureWithdrawals, unsureKey, type UnsureWithdrawals } from "./api/consent";
import { withWriteFaults, type WriteFaults } from "./api/faults";
import { queryClient, refreshAfterChange, refreshKinds } from "./api/query-cache";
import { createBusy } from "./offline/busy";
import { connection } from "./offline/connection";
import { copyProgress } from "./offline/progress";
import { onPictureCame } from "./offline/picture-came";
import { createSavedCopies, type SavedCopies } from "./offline/saved-copy";
import { createCopyVault, savedCopyKey } from "./offline/vault";
import { createPersonRecovery, type PersonRecovery } from "./auth/person-recovery";
import { wipeKeychainOnFreshInstall } from "./auth/install-marker";
import { createSessionManager, type SessionManager } from "./auth/session";
import { createServerSignOut, signOut, type SignOutResult } from "./auth/sign-out";
import { createSupabaseAuthGateway, type AuthGateway } from "./auth/supabase-gateway";
import { createTokenStore } from "./auth/token-store";
import { ENVIRONMENTS, readConfig, type AppConfig } from "./config/env";
import { createInsightAsks, type InsightAsks } from "./features/cellar/insight-asks";
import { createHint, type Hint } from "./features/cellar/once-hint";
import { createRecommendings, type Recommendings } from "./features/friends/recommend-store";
import { entrances } from "./features/home/tonight-motion";
import { createImportMarks, importMarksKey, type ImportMarks } from "./features/import/marks";
import { createPriceRounds, type PriceRoundsStore } from "./features/insights/price-rounds";
import { movedNotes } from "./features/places/moved";
import { lastTaken } from "./features/places/rack3d/last-taken";
import { listWish } from "./features/onboarding/list-wish";
import { createReviewPrompt, type ReviewPrompt } from "./features/review/prompt";
import { REVIEW_PROMPT_ON } from "./features/review/rules";
import { createPinOffer, type PinOffer } from "./features/security/pin-offer";
import { createCamera, type DeviceCamera } from "./device/camera";
import { imageCache, limitPictures } from "./device/image-cache";
import { watchPhone } from "./device/network";
import { createLabelPictures } from "./device/label-pictures";
import { language } from "./device/language-file";
import { keepAwake } from "./device/awake";
import { batchFiles, ONE_SCAN_FOLDER, showPicture } from "./device/batch-files";
import { copyCipher, savedCopyFiles } from "./device/saved-copy-file";
import {
  cleanedMarkerFile,
  installMarkerFile,
  pinOfferMarkerFile,
  swipeHintMarkerFile,
  turnHintMarkerFile,
} from "./device/install-marker-file";
import { photoFileSystem } from "./device/photo-file-system";
import { priceRoundsFile } from "./device/price-rounds-file";
import { reviewDevice } from "./device/review-device";
import { keychainStorage } from "./device/secure-storage";
import { createBatchFlow, createBatchStore, type BatchFlow, type BatchStore } from "./scan/batch";
import { awakeWhileBusy } from "./scan/batch-awake";
import { createBatchKeep, keptBatchKey, keptScanKey, replacedScanKey } from "./scan/batch-keep";
import { createKeptBatches } from "./scan/batch-kept";
import { createBatchStart, type BatchStart } from "./scan/batch-start";
import {
  createAiConsentGate,
  meReader,
  settleFromAnswers,
  type AiConsentGate,
} from "./scan/consent-gate";
import { createScanFlow, type ScanFlow } from "./scan/flow";
import { createKeptScans, oneScanKeep } from "./scan/kept-scan";
import { createPhotoFileRegistry, type PhotoFileRegistry } from "./scan/photo-files";
import { bindScanToScope, scopeOf } from "./scan/scope";
import { createScanStore, type ScanStore } from "./scan/store";
import { heldPress } from "./ui/held-press";
import { wipeCleaners } from "./wipe";

/**
 * The app's wiring: one of everything, built once from the build-time configuration. What a wipe clears is decided
 * in wipe.ts.
 */
export interface Runtime {
  config: AppConfig;
  session: SessionManager;
  auth: AuthGateway;
  api: ApiClient;
  scans: ScanStore;
  scan: ScanFlow;
  /** The one camera, and the one list of files a wipe deletes: a wine's own photo, the profile photo and the export use them too. */
  camera: DeviceCamera;
  files: PhotoFileRegistry;
  /** The batch scan in progress (scan/batch.ts): several bottles in a row. */
  batches: BatchStore;
  batch: BatchFlow;
  /** What was asked about a kept batch since the app started. */
  batchStart: BatchStart;
  /** And about the one scan that was not saved (scan/kept-scan.ts). */
  scanStart: BatchStart;
  /** Withdrawals of AI consent that got no answer, per person (api/consent.ts): until settled, no photo goes. */
  unsureWithdrawals: UnsureWithdrawals;
  /** The one gate before anything of a wine goes to the AI: a label photo, a wine profile, a value (WP3). */
  consentGate: AiConsentGate;
  /** The asks for a wine's profile or value under way: one per wine, whichever page shows it. */
  insightAsks: InsightAsks;
  /** Recommendations to friends that are not finished: one per wine, whichever page shows it. */
  recommendings: Recommendings;
  /** Which backups of the old Wijnkelder app this phone brought over (features/import): never twice without asking. */
  importMarks: ImportMarks;
  /** The copy of the cellar on this phone, for when CELLR cannot be reached (docs/mobile/SAVED-CELLAR.md). */
  savedCopies: SavedCopies;
  /** The look-ups of missing prices (features/insights): one round per person and household, outside the screens. */
  priceRounds: PriceRoundsStore;
  /** The offer to set a PIN after signing in: once per install (features/security/pin-offer.ts). */
  pinOffer: PinOffer;
  /** Apple's own question for a rating, after something went well (features/review/rules.ts). Off until launch. */
  review: ReviewPrompt;
  /** That a row of the cellar's list can be swiped: shown once to each person (features/cellar/swipe-hint.ts). */
  swipeHint: Hint;
  /** That the bottle on a wine's page can be turned: shown once to each person (features/cellar/turn-hint.ts). */
  turnHint: Hint;
  /** A production build: there a GET /me without `aiConsent` is no consent (api/consent.ts). */
  production: boolean;
  /** The debug switch "drop the next write's answer" (protocol T6): development builds only, else null. */
  faults: WriteFaults | null;
  signOut(): Promise<SignOutResult>;
}

export type RuntimeResult = { ok: true; runtime: Runtime } | { ok: false; problems: string[] };

export function createRuntime(config: AppConfig): Runtime {
  const auth = createSupabaseAuthGateway({
    supabaseUrl: config.supabaseUrl,
    publishableKey: config.supabasePublishableKey,
  });
  const store = createTokenStore({
    storage: keychainStorage,
    environment: config.environment,
    environments: ENVIRONMENTS,
    binding: config.binding,
  });
  const scans = createScanStore();
  const batches = createBatchStore();
  const insightAsks = createInsightAsks();
  const recommendings = createRecommendings(randomUUID);
  // AI consent withdrawals that got no answer, kept in the Keychain across a restart and wiped with everything else.
  const unsureWithdrawals = createUnsureWithdrawals({
    storage: keychainStorage,
    key: unsureKey(config.environment),
  });
  const importMarks = createImportMarks({
    storage: keychainStorage,
    key: importMarksKey(config.environment),
  });
  const priceRounds = createPriceRounds(priceRoundsFile);
  const production = config.environment === "production";
  const photoFiles = createPhotoFileRegistry(photoFileSystem);
  // Made below, once there is a session and a client; a wipe clears the vault itself until then.
  let savedCopies: SavedCopies | null = null;
  const vault = createCopyVault({
    storage: keychainStorage,
    key: savedCopyKey(config.environment),
    files: savedCopyFiles(config.environment),
    cipher: copyCipher,
  });
  const keptBatch = createBatchKeep({
    storage: keychainStorage,
    key: keptBatchKey(config.environment),
    files: batchFiles(config.environment),
    cipher: copyCipher,
  });
  const keptScan = oneScanKeep(
    createBatchKeep({
      storage: keychainStorage,
      key: keptScanKey(config.environment),
      files: batchFiles(config.environment, ONE_SCAN_FOLDER),
      cipher: copyCipher,
    }),
    { storage: keychainStorage, key: replacedScanKey(config.environment) },
  );
  const savedCopy = { forget: () => savedCopies?.forget() ?? vault.delete() };
  const swipeHint = createHint(swipeHintMarkerFile);
  const turnHint = createHint(turnHintMarkerFile);
  const review = createReviewPrompt({ on: REVIEW_PROMPT_ON, device: reviewDevice });
  const session = createSessionManager({
    store,
    refresh: (refreshToken) => auth.refresh(refreshToken),
    beforeFirstRead: () => wipeKeychainOnFreshInstall(installMarkerFile, store),
    installMarker: installMarkerFile,
    cleanedMarker: cleanedMarkerFile,
    cleaners: wipeCleaners({
      queryClient,
      scans,
      batches,
      photoFiles,
      imageCache,
      unsureWithdrawals,
      insightAsks,
      recommendings,
      importMarks,
      entrances,
      lastTaken,
      movedNotes,
      savedCopy,
      swipeHint,
      turnHint,
      priceRounds,
      keptBatch,
      keptScan,
      listWish,
      review,
      language,
    }),
  });
  const platformFetch: Fetch = (input, init) => fetch(input, init);
  const debug = __DEV__ ? withWriteFaults(platformFetch) : null;
  /** What the filler of the saved copy gives way to (offline/filler.ts). */
  const busy = createBusy([scans, batches]);
  // Set once the scan flow exists, below: the client is made first.
  let recoverPerson: PersonRecovery = Object.assign(async () => undefined, {
    household: async () => undefined,
  });
  const api = createApiClient({
    baseUrl: config.apiBaseUrl,
    session,
    fetch: debug?.fetch ?? platformFetch,
    // The server refused the person a request was made for (H5): start over for the verified person
    // (auth/person-recovery.ts).
    onPersonChanged: (userId) => void recoverPerson(userId),
    // Every household write names the household the screens show; the server refuses it when that is no longer the
    // active one (R-NAT-7, api/household-header.ts), and `GET /me` is then read again by the same recovery (one
    // owner), after which a scan of the other household is dropped (scan/scope.ts) and the keyed screens start again.
    expectedHousehold: () => scopeOf(session.getSnapshot().userId, queryClient).householdId,
    onHouseholdChanged: () => void recoverPerson.household(),
    // Without a connection, or with a copy on screen that the server has not confirmed: nothing but reads.
    mayWrite: () => !connection.readOnly(),
    onAnswer: connection.answered,
    onWriteFailed: review.trouble,
    onWaiting: busy.waiting,
    offline: { now: () => connection.get().phoneOffline, subscribe: connection.subscribe },
  });
  const endServerSession = createServerSignOut({ baseUrl: config.apiBaseUrl });

  // The one gate before anything of a wine goes to the AI, read afresh every time (WP3). The single scan and the
  // batch scan share it, so a withdrawal stops both.
  const consentGate = createAiConsentGate({
    readMe: meReader({
      api,
      client: queryClient,
      currentUser: () => session.getSnapshot().userId,
    }),
    unsure: unsureWithdrawals,
    production,
  });
  priceRounds.connect({
    api,
    gate: consentGate,
    scope: () => scopeOf(session.getSnapshot().userId, queryClient),
    found: (userId) => void refreshKinds(queryClient, userId, ["home", "cellar", "wine", "stats"]),
  });
  AppState.addEventListener("change", (state) => {
    if (state === "active") priceRounds.wake();
  });
  const camera = createCamera(photoFiles);
  const currentUser = () => session.getSnapshot().userId;
  // A scan belongs to the household active when it began (scan/scope.ts): never saved in another one.
  const currentHousehold = () => scopeOf(session.getSnapshot().userId, queryClient).householdId;
  // A saved or placed bottle changes the cellar and the places, also when it lands after the scanner was left.
  const changed = (userId: string) => void refreshAfterChange(queryClient, userId);
  // Who may go on with what this iPhone kept. A saved copy names a household, but not for sure.
  const who = () => {
    const userId = currentUser();
    const id = currentHousehold();
    if (userId === null) return null;
    const unsure = connection.get().copy === "shown";
    return { userId, household: id === undefined ? ("unknown" as const) : { id }, unsure };
  };
  const keptScans = createKeptScans({
    keep: keptScan,
    store: scans,
    readFile: (uri) => photoFiles.read(uri),
    show: showPicture(photoFiles),
    who,
  });
  const scan = createScanFlow({
    kept: keptScans,
    api,
    store: scans,
    camera,
    files: photoFiles,
    newKey: randomUUID,
    currentUser,
    currentHousehold,
    consent: consentGate,
    changed,
  });
  // The batch goes on after the app was closed (scan/batch-kept.ts).
  const kept = createKeptBatches({
    keep: keptBatch,
    store: batches,
    readFile: (uri) => photoFiles.read(uri),
    forgetFile: (uri) => photoFiles.forget([uri]),
    show: showPicture(photoFiles),
    who,
  });
  const batchStart = createBatchStart();
  const scanStart = createBatchStart();
  const batch = createBatchFlow({
    waits: batchStart.again,
    offline: connection.readOnly,
    api,
    kept,
    store: batches,
    camera,
    files: photoFiles,
    newKey: randomUUID,
    currentUser,
    currentHousehold,
    consent: consentGate,
    changed,
  });
  recoverPerson = createPersonRecovery({
    api,
    session,
    client: queryClient,
    dropScan: async (userId) => {
      insightAsks.clear();
      recommendings.clear();
      if (scans.get()?.userId === userId) await scan.discard();
      // dropped whatever it is doing: `end` would refuse while a photo is on its way or bottles are being added
      if (batches.get()?.userId === userId) await batch.scopeChanged(null, undefined);
    },
  });
  // The first GET /me that says consent is not current settles a withdrawal that got no answer, also one kept in the
  // Keychain from the launch before (scan/consent-gate.ts).
  settleFromAnswers({ client: queryClient, unsure: unsureWithdrawals, production });
  // And every one of them says which language the account has: the app and the account speak the same (i18n/language.ts).
  language.connect({ api, client: queryClient, session });
  // Listens from before the first `GET /me`: it decides when the copy may be shown, and when it must go.
  savedCopies = createSavedCopies({
    client: queryClient,
    session,
    api,
    vault,
    connection,
    clearPictures: () => imageCache.clear(),
    labelPictures: createLabelPictures({ baseUrl: config.apiBaseUrl, session }),
    onPicture: onPictureCame,
    busy,
    progress: copyProgress,
    dropPress: () => heldPress.drop(),
  });
  limitPictures();
  const everythingKept = {
    written: async () => void (await Promise.all([kept.written(), keptScans.written()])),
  };
  watchPhone(connection, savedCopies, everythingKept, batch, heldPress);
  awakeWhileBusy(batches, keepAwake);
  // a batch that stopped without a connection goes on when there is one
  let mayWrite = !connection.readOnly();
  connection.subscribe(() => {
    const before = mayWrite;
    mayWrite = !connection.readOnly();
    if (!mayWrite || before) return;
    batch.online();
    language.online();
  });
  // Another person or household: the scan and the batch of the one before are dropped, also while a step of either
  // is on its way.
  for (const flow of [scan, batch])
    bindScanToScope({
      flow,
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
  // The photo files a killed launch left behind go now, before the first screen, in the background: the list is
  // taken at once (nothing of this launch has a photo yet), what cannot go stays for the next start, and every file
  // a keeper names is left (scan/photo-files.ts; a registry user that keeps files across a restart calls `keep`
  // above this line). A batch and a scan that are kept need none of them: they are sealed, in folders of their own.
  void photoFiles.sweep();
  return {
    config,
    session,
    auth,
    api,
    scans,
    scan,
    camera,
    files: photoFiles,
    batches,
    batch,
    batchStart,
    scanStart,
    unsureWithdrawals,
    consentGate,
    insightAsks,
    recommendings,
    importMarks,
    savedCopies,
    priceRounds,
    pinOffer: createPinOffer(pinOfferMarkerFile),
    review,
    swipeHint,
    turnHint,
    production,
    faults: debug?.faults ?? null,
    signOut: () => signOut({ session, endServerSession }),
  };
}

let cached: RuntimeResult | null = null;

export function getRuntime(): RuntimeResult {
  if (cached) return cached;
  const parsed = readConfig();
  cached = parsed.ok
    ? { ok: true, runtime: createRuntime(parsed.config) }
    : { ok: false, problems: parsed.problems };
  return cached;
}
