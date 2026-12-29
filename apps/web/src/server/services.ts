import "server-only";
import { after } from "next/server";
import { createFeedbackRepository } from "@/server/feedback/repository";
import { createFeedbackService } from "@/server/feedback/service";
import { getLlmProvider } from "@/server/ai";
import { createAnalyticsRepository } from "@/server/analytics/repository";
import { createAnalyticsService } from "@/server/analytics/service";
import { removeAccountAvatar, removeAccountContent } from "@/server/account/content";
import { createAccountService } from "@/server/account/service";
import { canDeleteAccounts, deleteAuthUser } from "@/server/privileged/account";
import {
  createAccountAvatarStore,
  createAccountContentStore,
} from "@/server/privileged/account-content";
import { pinStatus, removePin, setPin } from "@/server/privileged/pin";
import { createAuthGateway } from "@/server/auth/gateway";
import { createAuthService } from "@/server/auth/service";
import {
  DomainError,
  hasSommelierPart,
  scanSwitchesFor,
  type ProfileLanguage,
} from "@cellr/domain";
import { createAddLookup, createKnownAddKeys } from "@/server/cellar/add-lookup";
import { createArrivalsRepository } from "@/server/cellar/arrivals";
import { createFoundBy } from "@/server/cellar/found-by";
import { createProducerCorrection } from "@/server/cellar/producer-correction";
import { createBottleAddOnce, createCellarRepository } from "@/server/cellar/repository";
import { createCellarPages, createVintagePages } from "@/server/cellar/pages";
import { createImportOnce } from "@/server/cellar/import-once";
import { createCellarService } from "@/server/cellar/service";
import type { RequestContext } from "@/server/context";
import { aiConsentCheck, createHouseholdRepository } from "@/server/households/repository";
import { recordAiUsage } from "@/server/privileged/ai-usage";
import { countPriceLookup } from "@/server/privileged/price-lookups";
import { createImageRepository } from "@/server/images/repository";
import { createImageService } from "@/server/images/service";
import { createExportRepository } from "@/server/export/repository";
import { createExportService } from "@/server/export/service";
import { createFriendsRepository } from "@/server/friends/repository";
import { createFriendsService } from "@/server/friends/service";
import { createSafetyRepository } from "@/server/safety/repository";
import { createSafetyService } from "@/server/safety/service";
import { getTranslations } from "next-intl/server";
import { sendFriendNotice } from "@/server/privileged/friend-notices";
import { createAvatarRepository, createAvatarService } from "@/server/households/avatar";
import { createBottleLibraryRepository } from "@/server/bottle-library/repository";
import { createBottleLibraryService } from "@/server/bottle-library/service";
import {
  purgeBottleArtFiles,
  purgeBottlePhotos,
  removeBottlePhotos,
  storeBottlePhoto,
} from "@/server/privileged/bottle-library";
import { createHouseholdService } from "@/server/households/service";
import { createRateLimitRepository } from "@/server/ratelimit/repository";
import { createRateLimiter, LIMITS, scanLimitOf } from "@/server/ratelimit/service";
import { noteScanRead } from "@/server/privileged/catalog-reads";
import {
  claimSharedProfileResearch,
  publishSharedProfile,
  releaseSharedProfileResearch,
} from "@/server/privileged/shared-profiles";
import { createContributionService } from "@/server/catalog/contribution";
import { createCatalogSearchRepository } from "@/server/catalog/search-repository";
import { createCatalogSearchService } from "@/server/catalog/search";
import { createWineResolver } from "@/server/catalog/resolver";
import { createWineSourcesRepository, createWineSourcesService } from "@/server/catalog/sources";
import { createRatingsRepository, createRatingsService } from "@/server/ratings/service";
import { createScanRepository } from "@/server/scans/repository";
import { createScanService } from "@/server/scans/service";
import { createSommelierService } from "@/server/sommelier/service";
import { createSommelierIntelligence } from "@/server/sommelier/intelligence";
import { createSommelierFallback } from "@/server/sommelier/parts/fallback";
import { createSommelierChatService } from "@/server/sommelier/conversation";
import { createSommelierConversationRepository } from "@/server/sommelier/repository";
import { recordSommelierExchange } from "@/server/privileged/sommelier-conversations";
import { createPurchaseCheckRepository } from "@/server/purchase-check/repository";
import { createPurchaseCheckService } from "@/server/purchase-check/service";
import { createStatsService } from "@/server/stats/service";
import { createInsightPages } from "@/server/insights/pages";
import { createInsightsRepository, windowOf } from "@/server/insights/repository";
import { createInsightsService, toInsightView } from "@/server/insights/service";
import {
  planAutoProfile,
  runAutoProfile,
  type AutoProfileDeps,
  type AutoProfilePlan,
} from "@/server/insights/auto-profile";
import { readPriceMonth } from "@/server/privileged/price-month";
import {
  autoProfileCanRun,
  getFeatures,
  getScanBeta,
  getRatingWeights,
  getSommelierParts,
  getPlacementAccess,
  isAdviceOpen,
  getPushEnv,
  getSmartCellarAccess,
  getScanGate,
} from "@/server/env";
import {
  completeScanSession,
  itemsOfScanSession,
  noteScanSession,
  recordScanSession,
  scanPlanOf,
  startScanSession,
} from "@/server/privileged/scan-sessions";
import { createScanSessionRepository } from "@/server/scan-sessions/repository";
import { createScanSessionService } from "@/server/scan-sessions/service";
import { createPushRepository } from "@/server/push/repository";
import { createPushService } from "@/server/push/service";
import { verifiedCellarWrites } from "@/server/privileged/cellar-writes";
import { aiConsentWrites, profileWrites, serverCalls } from "@/server/privileged/server-calls";
import { aiSpendClaims } from "@/server/privileged/ai-spend-claims";
import { createSmartCellarRepository } from "@/server/smart-cellar/repository";
import { createSmartCellarService, toUnitView } from "@/server/smart-cellar/service";
import { createTasteRepository } from "@/server/taste/repository";
import { createTasteService } from "@/server/taste/service";
import { createWishlistRepository } from "@/server/wishlist/repository";
import { createWishlistService } from "@/server/wishlist/service";

/**
 * How long one account deletion request spends taking the person's content out (server/account/content.ts) before it
 * answers "not finished yet, try again": well inside the iPhone app's 20-second wait and the route's maxDuration,
 * with room for the steps after it (the last check and deleting the sign-in).
 */
export const ACCOUNT_CONTENT_BUDGET_MS = 10_000;

/**
 * Keeps `work` alive after the response through the platform's `after`, so the function is not frozen before it is
 * done. Outside a request (where `after` is not available) it simply runs on.
 */
function keepAfterResponse(work: Promise<void>): void {
  try {
    after(() => work);
  } catch {
    void work;
  }
}

/**
 * Composition root. Routes and Server Components get services from here, never repositories.
 * Reads use the session. Named server writes take their identity from this verified context.
 */
export function servicesFor(ctx: RequestContext) {
  const limiter = createRateLimiter(createRateLimitRepository(ctx.userId));
  // The one AI provider of this request, bound to its verified person: no call is made for them without a current
  // consent for its purpose, checked fresh before every attempt (server/ai/consent.ts, migration 0082).
  // A late budget hold is given back after the response, kept alive by the platform (server/ai/budget.ts).
  const llm = getLlmProvider(aiConsentCheck(ctx.db, ctx.userId), ctx.userId, keepAfterResponse);
  const writer = verifiedCellarWrites(ctx);
  // the database functions only the server calls, always as this request's verified person (0078)
  const calls = serverCalls(ctx.userId);
  // which Auth session this is, from its verified token: a proof of an e-mail code is recorded for it (migration 0083)
  const signIn = ctx.signIn ?? { sessionId: null };
  const stepUpCaller = { userId: ctx.userId, email: ctx.email, sessionId: signIn.sessionId };
  const cellars = { ...createCellarRepository(ctx.db, calls), updateStorage: writer.updateStorage };
  const household = async () => {
    const found = await cellars.getActiveHousehold(ctx.userId);
    if (!found) throw new DomainError("NOT_FOUND", "Create or join a household first.");
    return found;
  };
  const images = createImageService(createImageRepository(ctx), household);
  // The signed-in person's own taste, in the active household: their answers and their own tastings only.
  const tasteRepo = createTasteRepository(ctx.db);
  const taste = createTasteService({
    repo: tasteRepo,
    userId: ctx.userId,
    household,
  });
  const library = createBottleLibraryService({
    repo: createBottleLibraryRepository(ctx.db, calls),
    // always under this request's verified user, never a client-supplied id
    store: (bytes) => storeBottlePhoto(ctx.userId, bytes),
    remove: (paths) => removeBottlePhotos(ctx.userId, paths),
  });
  // who made a wine can be corrected (0100); without the database step nobody is offered it
  const producers = createProducerCorrection(ctx.db, calls);
  const cellar = createCellarService(cellars, {
    userId: ctx.userId,
    // an "add" that carries a key is done once (Scanner 2.0); without the database step: as before
    addOnce: createBottleAddOnce(ctx.db),
    // a Wijnkelder backup comes over once (0091); without the database step: as before
    importOnce: createImportOnce(ctx.db),
    producers,
    bottleArt: (wineIds) => library.art(wineIds),
    // `insights` is built further down; it is only asked when a suggestion is made, never here.
    reservations: () => insights.reservations(),
    drinkWindows: () => insights.windows(),
    // only the cellar's own list asks for these two (cellar.browse)
    foundBy: createFoundBy(ctx.db),
    profiles: (householdId) => insightsRepo.listForCellar(householdId),
  });
  const smartCellarAccess = getSmartCellarAccess();
  const smartCellarRepo = { ...createSmartCellarRepository(ctx.db), ...writer.smart };
  const smartCellar = createSmartCellarService({
    repo: smartCellarRepo,
    household,
    access: smartCellarAccess,
    placement: getPlacementAccess(),
    advice: isAdviceOpen(),
  });
  const households = createHouseholdService(createHouseholdRepository(ctx.db), {
    userId: ctx.userId,
    email: ctx.email,
    afterDelete: purgeBottleArtFiles,
    // the person's AI consent is written by the server for them alone (20270101000082)
    aiConsent: aiConsentWrites(ctx.userId),
  });
  // profiles and valuations are written by the server for this person (0079); the rest is read as them
  const insightsRepo = createInsightsRepository(ctx.db, profileWrites(ctx.userId));
  const insights = createInsightsService({
    repo: insightsRepo,
    household,
    vintage: (vintageId) => cellar.vintage(vintageId),
    fillWine: (wineId, patch) => cellar.updateWine(wineId, patch),
    locale: async () => (await households.me()).locale,
    alone: async () => {
      const me = await households.me();
      return me.households.find((h) => h.id === me.activeHouseholdId)?.memberCount === 1;
    },
    llm,
    spend: () => limiter.enforce(LIMITS.insights),
    spendValuation: () => limiter.enforce(LIMITS.valuations),
    // what this household, and this person, may still look up this month (AI_PRICES_HOUSEHOLD_MONTHLY_USD)
    priceMonth: (householdId) => readPriceMonth({ householdId, userId: ctx.userId }),
    stock: (householdId) => cellars.listInventory(householdId),
    publishShared: publishSharedProfile,
    // one paid call at a time per household, vintage and kind (0087): without this claim nothing is spent
    spendClaims: aiSpendClaims(ctx.userId),
    // after the answer went out: counting never holds a lookup up
    countPriceLookup: (count) => after(() => countPriceLookup(count)),
    claimShared: claimSharedProfileResearch,
    releaseShared: releaseSharedProfileResearch,
    recordUsage: ({ householdId, task, status, usage }) =>
      recordAiUsage({ userId: ctx.userId, householdId, task, status, usage }),
  });
  const wishlist = createWishlistService({
    userId: ctx.userId,
    repo: createWishlistRepository(ctx.db),
    household,
    wineExists: async (wineId) => (await cellars.getWine(wineId)) !== null,
    bottlesByWine: async (householdId) => {
      const counts = new Map<string, number>();
      for (const row of await cellars.listInventory(householdId))
        counts.set(row.wineId, (counts.get(row.wineId) ?? 0) + 1);
      return counts;
    },
    names: (userIds) => createHouseholdRepository(ctx.db).getDisplayNames(userIds),
    // a wish's full card: reads as the person, with no AI, budget or writes to reach for
    card: {
      vintages: createVintagePages(ctx.db),
      insights: createInsightPages(ctx.db),
      sharedProfiles: (wineId, language) =>
        createPurchaseCheckRepository(ctx.db).listSharedProfiles(wineId, language),
      bottleArt: (wineIds) => library.art(wineIds),
      locale: async () => (await households.me()).locale,
    },
  });
  const scanRepo = createScanRepository(ctx.db);
  // Batches on the server and the plan behind them (Scanner 2.0). Plans and sessions are written with the service
  // role, always for this request's verified person in their active household; nothing here takes an id from the
  // client except the session's own, which the database checks against both.
  const scanSessions = createScanSessionService({
    repo: createScanSessionRepository({
      scanPlanOf,
      startScanSession,
      noteScanSession,
      recordScanSession,
      itemsOfScanSession,
      completeScanSession,
    }),
    gate: getScanGate(),
    userId: ctx.userId,
    householdId: async () => (await household()).id,
  });
  // The scan budget follows the household's plan; with the default allowance it is LIMITS.scans, and no plan is read.
  // A scan reserves its place first and gives it back when no label was read (B9, migration 0097): a failed one never
  // counts. Without 0097 it is counted as before. Uploads, the person's AI money share and the platform budget still
  // count every attempt and every paid call, so failing on purpose is never free without end.
  const scanRoom = async () => limiter.ticket(scanLimitOf(await scanSessions.allowance()));
  const features = getFeatures();
  // The scanner's two switches for this person: the deployment's, plus the scanner beta's when they are on its list
  // (C5-OWNER-CHECKLIST.md §7). Everyone else keeps exactly CELLR_FEATURES'.
  const scan = scanSwitchesFor(features, ctx.userId, getScanBeta());
  // Everything it reads, it reads as the signed-in person: under row-level security, or (the catalogue search) by the
  // server as them, with the search's own membership check.
  const wineResolver = createWineResolver({
    ownWines: (householdId) => cellars.listOwnWines(householdId),
    findByText: scanRepo.findByText,
    search: createCatalogSearchRepository(calls).search,
  });
  const avatars = createAvatarService(createAvatarRepository(ctx), ctx.userId);
  // Sommelier 3.0's engines: only where the deployment names the switch (never under `all`). They read the same
  // household-scoped inventory, the household's own wine profiles and the person's own taste; no retailer source
  // is connected, so buying advice is a style.
  const intelligence = features.sommelier_engine
    ? createSommelierIntelligence({
        cellar: () => cellar.inventory(),
        profiles: async (vintageIds) =>
          tasteRepo.listInsights((await household()).id, [...vintageIds]),
        taste: () => taste.profile(),
        offers: null,
        buying: features.sommelier_buying,
        now: () => new Date(),
      })
    : null;
  // Sommelier V1+ parts (CELLR_SOMMELIER); empty unless the deployment names them.
  const sommelierParts = getSommelierParts();
  // The `fallback` part (P7): the same engines, asked only when V1 has no model answer. Built of their own, with
  // or without `sommelier_engine`, and always without buying advice or a retailer source: no price is ever shown.
  const sommelierFallback = hasSommelierPart(sommelierParts, "fallback")
    ? createSommelierFallback({
        intelligence: createSommelierIntelligence({
          cellar: () => cellar.inventory(),
          profiles: async (vintageIds) =>
            tasteRepo.listInsights((await household()).id, [...vintageIds]),
          taste: () => taste.profile(),
          offers: null,
          buying: false,
          now: () => new Date(),
        }),
        spend: () => limiter.enforce(LIMITS.sommelierEngine),
      })
    : null;
  const sommelier = createSommelierService({
    intelligence,
    fallback: sommelierFallback,
    spendEngine: () => limiter.enforce(LIMITS.sommelierEngine),
    cellar: () => cellar.inventory(),
    // Read only: the same household-scoped (RLS) reads the cellar screens use.
    storage: () => cellar.storage(),
    racks: () => cellar.racks(),
    tonight: (request, personal) => cellar.tonight(request, personal),
    taste: () => taste.profile(),
    llm,
    parts: sommelierParts,
    // Sommelier Interactive UX: the app's counted facts with an answer, only where the deployment names the switch.
    interactive: features.sommelier_interactive,
    // The `annotate` part: the household's own wine profiles, for the few wines an answer shows (read as the person).
    profiles: async (vintageIds) => tasteRepo.listInsights((await household()).id, [...vintageIds]),
    spend: () => limiter.enforce(LIMITS.chat),
    householdId: async () => (await household()).id,
    locale: async () => (await households.me()).locale,
    recordUsage: ({ householdId, task, status, usage }) =>
      recordAiUsage({ userId: ctx.userId, householdId, task, status, usage }),
  });
  const arrivals = createArrivalsRepository(ctx.db, ctx.userId);
  const autoProfileDeps = (): AutoProfileDeps => ({
    enabled: autoProfileCanRun(),
    householdOf: arrivals.householdOf,
    isActive: async (householdId) => (await household()).id === householdId,
    bottlesOf: arrivals.bottlesOf,
    // the same check a tap makes before anything is claimed or spent (insights/service.ts)
    consented: async () => (llm?.mayUse ? await llm.mayUse("wine_insight") : false),
    firstsSince: arrivals.firstsSince,
    reuse: async (vintageId, householdId) =>
      (await insights.reuse(vintageId, { householdId })).insight !== null,
    generate: async (vintageId, householdId, deadline) => {
      await insights.generate(vintageId, { automatic: true, householdId, deadline });
    },
  });
  return {
    avatars,
    library,
    /**
     * The automatic wine profile after an add (A5, docs/AUTO-PROFILE.md): only with CELLR_AUTO_PROFILE on, only for
     * a wine that came in for the first time, bound to the household that received the bottles, through the same
     * consent, claim and limit as a tap and a budget hold that must succeed. Called after the add answered; never
     * throws.
     */
    planAutoProfile: (added: Parameters<typeof planAutoProfile>[1], startedAt: number) =>
      planAutoProfile(autoProfileDeps(), added, startedAt),
    runAutoProfile: (
      added: Parameters<typeof runAutoProfile>[1],
      plan: Extract<AutoProfilePlan, { start: true }>,
    ) => runAutoProfile(autoProfileDeps(), added, plan),
    /** Home's one bottle-photo invitation, in the household Home shows; none when anything is missing. */
    bottlePhotoInvite: async () => {
      try {
        return await library.invite((await household()).id);
      } catch {
        return null;
      }
    },
    contribution: createContributionService(ctx.db, ctx.userId),
    // What a wine page may credit (`sources_panel`): read as the person; the route is closed without the feature.
    wineSources: createWineSourcesService({
      repo: createWineSourcesRepository(ctx.db),
      householdId: async () => (await household()).id,
    }),
    // Ratings and community reviews (`catalog_ratings`, `community_reviews`): read and written as the person
    ratings: createRatingsService({
      repo: createRatingsRepository(ctx.db),
      householdId: async () => (await household()).id,
      features: {
        ratings: getFeatures().catalog_ratings,
        community: getFeatures().community_reviews,
      },
      weights: getRatingWeights(),
    }),
    catalogSearch: createCatalogSearchService({
      repo: createCatalogSearchRepository(calls),
      householdId: async () => (await household()).id,
      spend: () => limiter.enforce(LIMITS.catalogSearch),
    }),
    households,
    cellar,
    // Many wines' pages in one answer, for the app's saved copy: reads as the person, with no AI, budget or writes.
    cellarPages: createCellarPages({
      userId: ctx.userId,
      household,
      vintages: createVintagePages(ctx.db),
      insights: createInsightPages(ctx.db),
      favorites: () => cellars.listFavoriteWineIds(ctx.userId),
      producersCorrectable: () => producers.available(),
      bottleArt: (wineIds) => library.art(wineIds),
      insightView: toInsightView,
      windowOf,
    }),
    images,
    scanSessions,
    // Which adds of a batch already went through (asked when a batch is picked up again): reads only, as this person.
    addLookup: createAddLookup({
      keys: createKnownAddKeys(ctx.db),
      repo: cellars,
      householdId: async () => (await household()).id,
    }),
    scans: createScanService({
      images,
      recall: scanRepo.recall,
      findByText: scanRepo.findByText,
      art: (wineIds) => library.art(wineIds),
      // the person is this request's verified user, never a client-supplied id
      noteRead: (read) => noteScanRead({ ...read, userId: ctx.userId }),
      wines: async () => cellars.listWines((await household()).id),
      // The `scan_resolver` feature: a reading is matched against a bounded set of candidates, read as the person.
      ...(scan.scan_resolver
        ? {
            resolve: wineResolver.resolve,
            // under the person's own row-level security: only a wine their household can see comes back
            wineById: (wineId: string) => cellars.getWine(wineId),
          }
        : {}),
      // `scan_record_text` (needs `scan_resolver`): the printed text may name a record of a source shown to people,
      // proposed as a new wine without the model. Read as the person; with no public source it finds nothing.
      ...(scan.scan_record_text
        ? {
            recordText: {
              find: scanRepo.findRecordsByText,
              ownWines: (householdId: string) => cellars.listOwnWines(householdId),
            },
          }
        : {}),
      householdId: async () => (await household()).id,
      llm,
      scanRoom,
      recordUsage: ({ householdId, task, status, usage }) =>
        recordAiUsage({ userId: ctx.userId, householdId, task, status, usage }),
    }),
    account: createAccountService({
      userId: ctx.userId,
      email: ctx.email,
      me: () => households.me(),
      household: (id) => households.getHousehold(id),
      // by my id, with the service role (migration 0085); within the app's 20-second wait, with room for the rest
      removeContent: async () => {
        const store = createAccountContentStore();
        if (!store) return "unfinished";
        return removeAccountContent(store, ctx.userId, { budgetMs: ACCOUNT_CONTENT_BUDGET_MS });
      },
      contentLeft: async () =>
        (await createAccountContentStore()?.ready(ctx.userId)) ?? { ready: false, stuck: [] },
      // the photo off my profile and its file listed, waiting for one being put on it meanwhile (0089); before that
      // migration, the file my profile names
      purgeAvatar: () =>
        removeAccountAvatar(createAccountAvatarStore(), ctx.userId, () => avatars.purge()),
      purgeBottlePhotos: async () => {
        await purgeBottlePhotos(ctx.userId);
        // the 2D pictures of households that went with the account
        await purgeBottleArtFiles().catch(() => {});
      },
      leaveHousehold: (id) => households.removeMember(id, ctx.userId),
      canDelete: canDeleteAccounts,
      deleteUser: deleteAuthUser,
    }),
    wishlist,
    taste,
    feedback: createFeedbackService({
      repo: createFeedbackRepository(ctx.userId),
      spend: () => limiter.enforce(LIMITS.feedback),
    }),
    // The Smart Cellar API (sprint 1C): closed unless CELLR_SMART_CELLAR opens it, and never writing on production.
    smartCellar,
    export: createExportService({
      repo: createExportRepository(ctx.db),
      household,
      householdName: async (id) =>
        (await households.me()).households.find((h) => h.id === id)?.name ?? "",
      places: (householdId) => cellars.listStorage(householdId),
      favorites: async (householdId) => {
        const starred = new Set(await cellars.listFavoriteWineIds(ctx.userId));
        return (await cellars.listWines(householdId))
          .filter((w) => starred.has(w.id))
          .map((w) => ({ producer: w.producer, wine: w.name }));
      },
      wishlist: () => wishlist.list(),
      // export version 2 (sprint 1C): only where the Smart Cellar API reads
      smartPlaces: smartCellarAccess.reads
        ? async (householdId) => (await smartCellarRepo.listPlaces(householdId)).map(toUnitView)
        : null,
    }),
    stats: createStatsService({
      household,
      rows: async (id) => {
        const [rows, known] = await Promise.all([
          cellars.listInventory(id),
          insights.windows().catch(() => new Map<string, { from: number; until: number }>()),
        ]);
        return rows.map((r) => ({ ...r, aiWindow: known.get(r.vintageId) ?? null }));
      },
      opened: (id) => cellars.listRecentlyOpened(id, 1000),
      scores: (id) => cellars.listScores(id),
      values: async (id) => (await insightsRepo.listValues(id)) ?? [],
      spans: (id) => cellars.listBottleSpans(id),
      valuations: async (id) => (await insightsRepo.allValuations(id)) ?? [],
      ownValues: async (id) => (await insightsRepo.listOwnValues(id)) ?? new Map(),
    }),
    insights,
    friends: createFriendsService({
      repo: createFriendsRepository(ctx.db, calls),
      userId: ctx.userId,
      notify: sendFriendNotice,
      saveToWishlist: async ({ recommendedBy, note, year, ...wine }) => {
        const t = await getTranslations("friends");
        const created = await cellar.createWine({
          producer: wine.producer,
          name: wine.name,
          type: wine.type,
          ...(wine.countryCode ? { countryCode: wine.countryCode } : {}),
          ...(wine.region ? { region: wine.region } : {}),
        });
        await wishlist.add({
          wineId: created.id,
          year,
          note: (note
            ? t("wishNoteWith", { name: recommendedBy ?? t("someone"), note })
            : t("wishNote", { name: recommendedBy ?? t("someone") })
          ).slice(0, 500),
          maxPriceCents: null,
        });
      },
    }),
    // blocking and reporting people (0086)
    safety: createSafetyService(createSafetyRepository(calls)),
    push: createPushService({
      repo: createPushRepository(ctx.db, ctx.userId),
      env: getPushEnv(),
      wines: () => cellar.noticeWines(),
    }),
    sommelier,
    // The general sommelier's kept conversation and the ratings of its answers (migration 0046).
    sommelierChat: createSommelierChatService({
      ask: (request, observe, context) => sommelier.ask(request, observe, context),
      repo: createSommelierConversationRepository(ctx.db),
      // always for this request's verified user, never a client-supplied id
      record: (entry) => recordSommelierExchange({ ...entry, userId: ctx.userId }),
      userId: ctx.userId,
      householdId: async () => (await household()).id,
    }),
    // Koopcheck: read only. Its photo is never kept (no bottle image, no catalogue signal), nothing is written.
    purchaseCheck: createPurchaseCheckService({
      images,
      findByText: scanRepo.findByText,
      householdId: async () => (await household()).id,
      inventory: () => cellar.inventory(),
      traits: (wineIds) => createPurchaseCheckRepository(ctx.db).listWineTraits(wineIds),
      insights: (householdId, vintageIds) => tasteRepo.listInsights(householdId, vintageIds),
      taste: () => taste.evidence(),
      // The `purchase_intel` feature: what is already known about the chosen catalogue wine is read (as the
      // person) and reused. Two reads; no model, no budget, no write.
      ...(features.purchase_intel
        ? {
            knowledge: async (wineId: string, language: ProfileLanguage) => {
              const repo = createPurchaseCheckRepository(ctx.db);
              const [catalog, profiles] = await Promise.all([
                repo.getCatalogWine(wineId),
                repo.listSharedProfiles(wineId, language),
              ]);
              return { catalog, profiles };
            },
            locale: async () => (await households.me()).locale,
          }
        : {}),
      llm,
      scanRoom,
      recordUsage: ({ householdId, task, status, usage }) =>
        recordAiUsage({ userId: ctx.userId, householdId, task, status, usage }),
    }),
    pin: {
      status: () => pinStatus(ctx.userId, signIn),
      /**
       * Only with a recent email code (`setPin`): REAUTH_REQUIRED otherwise. The change used that code's proof up
       * (migration 0083: one proof, one change), so another change asks for a code first: `confirmed` false.
       */
      set: async (pin: string) => {
        await setPin(ctx.userId, pin, signIn);
        return { ready: true, enabled: true, confirmed: false };
      },
      /**
       * No email code needed: removing only takes a way in away, and the email code always remains. Answers the state
       * as it is now, read back (`confirmed` included: removing uses no proof up, so one still unused still allows
       * the next PIN without a code).
       */
      remove: async () => {
        await removePin(ctx.userId);
        return pinStatus(ctx.userId, signIn);
      },
      sendCode: async (captchaToken?: string) => {
        await (await getAuthService()).sendPinStepUpCode(stepUpCaller, captchaToken);
        return { ok: true };
      },
      confirmCode: async (code: string) => {
        await (await getAuthService()).confirmPinStepUpCode(stepUpCaller, code);
        return pinStatus(ctx.userId, signIn);
      },
    },
    analytics: createAnalyticsService(createAnalyticsRepository(ctx), limiter),
    limiter,
  };
}

/** Auth works before anyone is signed in, so it is not tied to a RequestContext. */
export async function getAuthService() {
  return createAuthService(await createAuthGateway());
}
