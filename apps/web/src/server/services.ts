import "server-only";
import { createFeedbackRepository } from "@/server/feedback/repository";
import { createFeedbackService } from "@/server/feedback/service";
import { getLlmProvider } from "@/server/ai";
import { createAnalyticsRepository } from "@/server/analytics/repository";
import { createAnalyticsService } from "@/server/analytics/service";
import { createAccountService } from "@/server/account/service";
import { canDeleteAccounts, deleteAuthUser } from "@/server/privileged/account";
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
import { createBottleAddOnce, createCellarRepository } from "@/server/cellar/repository";
import { createCellarService } from "@/server/cellar/service";
import type { RequestContext } from "@/server/context";
import { createHouseholdRepository } from "@/server/households/repository";
import { recordAiUsage } from "@/server/privileged/ai-usage";
import { createImageRepository } from "@/server/images/repository";
import { createImageService } from "@/server/images/service";
import { createExportRepository } from "@/server/export/repository";
import { createExportService } from "@/server/export/service";
import { createFriendsRepository } from "@/server/friends/repository";
import { createFriendsService } from "@/server/friends/service";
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
import { createInsightsRepository } from "@/server/insights/repository";
import { createInsightsService } from "@/server/insights/service";
import {
  getFeatures,
  getScanBeta,
  getRatingWeights,
  getSommelierParts,
  getPlacementAccess,
  isAdviceOpen,
  getPushEnv,
  getSmartCellarAccess,
  getScanGate,
  getSharedRacksAccess,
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
import { createSmartCellarRepository } from "@/server/smart-cellar/repository";
import { createSmartCellarService, toUnitView } from "@/server/smart-cellar/service";
import { createSharedRacksRepository } from "@/server/shared-racks/repository";
import { createSharedRacksService } from "@/server/shared-racks/service";
import { createTasteRepository } from "@/server/taste/repository";
import { createTasteService } from "@/server/taste/service";
import { createWishlistRepository } from "@/server/wishlist/repository";
import { createWishlistService } from "@/server/wishlist/service";
import { privacyGuard, privacyLedgerConfig } from "@/server/privacy-ledger";
import { createDeletionRequests } from "@/server/privacy-ledger/deletion-request";
import { createPrivacySubjects, declinedRequest } from "@/server/privacy-ledger/subjects";

/**
 * Composition root. Routes and Server Components get services from here, never repositories.
 * Everything built from a RequestContext runs AS that user, so row-level security applies.
 */
export function servicesFor(ctx: RequestContext) {
  // The Privacy Recovery Ledger (inert unless CELLR_PRIVACY_LEDGER is on): every destructive privacy action below is
  // written to it before it runs, or refused with "try again later" when it cannot be (nothing is deleted then).
  const guard = privacyGuard();
  const subjects = createPrivacySubjects(ctx.db, ctx.userId);
  const limiter = createRateLimiter(createRateLimitRepository(ctx.db));
  const cellars = createCellarRepository(ctx.db);
  const household = async () => {
    const found = await cellars.getActiveHousehold(ctx.userId);
    if (!found) throw new DomainError("NOT_FOUND", "Create or join a household first.");
    return found;
  };
  const images = createImageService(createImageRepository(ctx.db), household, guard);
  // The signed-in person's own taste, in the active household: their answers and their own tastings only.
  const tasteRepo = createTasteRepository(ctx.db);
  const taste = createTasteService({
    repo: tasteRepo,
    userId: ctx.userId,
    household,
  });
  const library = createBottleLibraryService({
    repo: createBottleLibraryRepository(ctx.db),
    // always under this request's verified user, never a client-supplied id
    store: (bytes) => storeBottlePhoto(ctx.userId, bytes),
    remove: (paths) => removeBottlePhotos(ctx.userId, paths),
    guard,
    // a withdrawal is written to the ledger only for the person's own contribution (resolved as them first)
    mine: subjects.submission,
  });
  const cellar = createCellarService(cellars, {
    userId: ctx.userId,
    // an "add" that carries a key is done once (Scanner 2.0); without the database step: as before
    addOnce: createBottleAddOnce(ctx.db),
    bottleArt: (wineIds) => library.art(wineIds),
    // `insights` is built further down; it is only asked when a suggestion is made, never here.
    reservations: () => insights.reservations(),
    drinkWindows: () => insights.windows(),
  });
  const smartCellarAccess = getSmartCellarAccess();
  const smartCellarRepo = createSmartCellarRepository(ctx.db);
  const smartCellar = createSmartCellarService({
    repo: smartCellarRepo,
    household,
    access: smartCellarAccess,
    placement: getPlacementAccess(),
    advice: isAdviceOpen(),
  });
  const householdDeps = { userId: ctx.userId, email: ctx.email, afterDelete: purgeBottleArtFiles };
  const households = createHouseholdService(createHouseholdRepository(ctx.db), {
    ...householdDeps,
    guard,
  });
  // Inside an account deletion, which writes all of its actions to the ledger at once beforehand.
  const householdsInAccountDeletion = createHouseholdService(
    createHouseholdRepository(ctx.db),
    householdDeps,
  );
  const insightsRepo = createInsightsRepository(ctx.db);
  const insights = createInsightsService({
    repo: insightsRepo,
    household,
    vintage: (vintageId) => cellar.vintage(vintageId),
    fillWine: (wineId, patch) => cellar.updateWine(wineId, patch),
    locale: async () => (await households.me()).locale,
    llm: getLlmProvider(),
    spend: () => limiter.enforce(LIMITS.insights),
    spendValuation: () => limiter.enforce(LIMITS.valuations),
    publishShared: publishSharedProfile,
    claimShared: claimSharedProfileResearch,
    releaseShared: releaseSharedProfileResearch,
    recordUsage: ({ householdId, task, status, usage }) =>
      recordAiUsage({ userId: ctx.userId, householdId, task, status, usage }),
  });
  const wishlist = createWishlistService({
    repo: createWishlistRepository(ctx.db),
    household,
    wineExists: async (wineId) => (await cellars.getWine(wineId)) !== null,
    bottlesByWine: async (householdId) => {
      const counts = new Map<string, number>();
      for (const row of await cellars.listInventory(householdId))
        counts.set(row.wineId, (counts.get(row.wineId) ?? 0) + 1);
      return counts;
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
  const spendScan = async () => limiter.enforce(scanLimitOf(await scanSessions.allowance()));
  const features = getFeatures();
  // The scanner's two switches for this person: the deployment's, plus the scanner beta's when they are on its list
  // (C5-OWNER-CHECKLIST.md §7). Everyone else keeps exactly CELLR_FEATURES'.
  const scan = scanSwitchesFor(features, ctx.userId, getScanBeta());
  // Everything it reads, it reads as the signed-in person (row-level security and the search's own membership check).
  const wineResolver = createWineResolver({
    ownWines: (householdId) => cellars.listOwnWines(householdId),
    findByText: scanRepo.findByText,
    search: createCatalogSearchRepository(ctx.db).search,
  });
  const avatars = createAvatarService(createAvatarRepository(ctx.db), ctx.userId, guard);
  // Inside an account deletion (written to the ledger beforehand): the photo goes with the account.
  const avatarsInAccountDeletion = createAvatarService(createAvatarRepository(ctx.db), ctx.userId);
  const imagesInAccountDeletion = createImageService(createImageRepository(ctx.db), household);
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
    llm: getLlmProvider(),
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
  return {
    avatars,
    library,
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
    ratings: (() => {
      const ratings = createRatingsService({
        repo: createRatingsRepository(ctx.db),
        householdId: async () => (await household()).id,
        features: {
          ratings: getFeatures().catalog_ratings,
          community: getFeatures().community_reviews,
        },
        weights: getRatingWeights(),
      });
      return {
        ...ratings,
        // my own review, taken down by me: resolved as me first, so an id that is not mine gets no ledger record
        remove: (reviewId: string) =>
          guard(
            () => subjects.review(reviewId),
            () => ratings.remove(reviewId),
          ),
      };
    })(),
    catalogSearch: createCatalogSearchService({
      repo: createCatalogSearchRepository(ctx.db),
      householdId: async () => (await household()).id,
      spend: () => limiter.enforce(LIMITS.catalogSearch),
    }),
    households,
    /**
     * Deleting a household (owner only): its photos first (they are found through it), then the household with its
     * rows. Written to the ledger as one action before either step; its files belong to it by their folder.
     */
    deleteHousehold: async (id: string) => {
      await households.assertOwner(id);
      await guard([{ kind: "household", fields: [id], auth: "user" }], async () => {
        await imagesInAccountDeletion.purge(id);
        await householdsInAccountDeletion.deleteHousehold(id);
      });
    },
    cellar: {
      ...cellar,
      deleteTasting: (bottleId: string) =>
        guard(
          () => subjects.tastings(bottleId),
          () => cellar.deleteTasting(bottleId),
        ),
    },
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
      llm: getLlmProvider(),
      spendScan,
      recordUsage: ({ householdId, task, status, usage }) =>
        recordAiUsage({ userId: ctx.userId, householdId, task, status, usage }),
    }),
    account: createAccountService({
      userId: ctx.userId,
      email: ctx.email,
      me: () => households.me(),
      household: (id) => households.getHousehold(id),
      purgePhotos: (id) => imagesInAccountDeletion.purge(id),
      purgeAvatar: () => avatarsInAccountDeletion.purge(),
      purgeBottlePhotos: async () => {
        await purgeBottlePhotos(ctx.userId);
        // the 2D pictures of households that went with the account
        await purgeBottleArtFiles().catch(() => {});
      },
      deleteHousehold: (id) => householdsInAccountDeletion.deleteHousehold(id),
      leaveHousehold: (id) => householdsInAccountDeletion.removeMember(id, ctx.userId),
      canDelete: canDeleteAccounts,
      deleteUser: deleteAuthUser,
      guard,
    }),
    // While the privacy ledger is unreachable: "delete my account as soon as it can be done" (ledger on only)
    deletionRequest: createDeletionRequests({
      db: ctx.db,
      email: ctx.email,
      enabled: privacyLedgerConfig().enabled,
    }),
    wishlist,
    taste,
    feedback: createFeedbackService({
      repo: createFeedbackRepository(ctx.db),
      spend: () => limiter.enforce(LIMITS.feedback),
    }),
    // The Smart Cellar API (sprint 1C): closed unless CELLR_SMART_CELLAR opens it, and never writing on production.
    smartCellar,
    // Shared racks (ADR-010): closed unless CELLR_SHARED_RACKS opens it; on production only for the closed pilot's
    // people, decided for THIS request's signed-in person. Everything runs as that person, through the database's own
    // functions; no identity is passed along.
    sharedRacks: createSharedRacksService({
      repo: createSharedRacksRepository(ctx.db),
      access: getSharedRacksAccess(ctx.userId),
    }),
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
      // the person's own shared-rack data (ADR-010 §15), only where Shared Racks is open for them
      sharedRacks: getSharedRacksAccess(ctx.userId).open
        ? async () => {
            const racks = createSharedRacksRepository(ctx.db);
            const head = await racks.myExportHead();
            return head ? { head, history: () => racks.myHistory() } : null;
          }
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
    friends: (() => {
      const friendsRepo = createFriendsRepository(ctx.db);
      const friends = createFriendsService({
        repo: friendsRepo,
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
              ? t("wishNoteWith", { name: recommendedBy, note })
              : t("wishNote", { name: recommendedBy })
            ).slice(0, 500),
            maxPriceCents: null,
          });
        },
      });
      // whatever is between us (a friendship, or a request either way), and a request I decline: written first
      const between = async (otherId: string) =>
        ((await friendsRepo.list()) ?? [])
          .filter((f) => f.userId === otherId)
          .map((f) => ({
            kind: "friendship" as const,
            fields: [f.friendshipId],
            auth: "user" as const,
          }));
      return {
        ...friends,
        remove: (otherId: string) =>
          guard(
            () => between(otherId),
            () => friends.remove(otherId),
          ),
        // declining deletes the request: only a request to me that is still pending (resolved as me first), so an id
        // that is not mine gets no ledger record
        respond: (friendshipId: string, accept: boolean) =>
          guard(
            async () => (accept ? [] : declinedRequest(await friendsRepo.list(), friendshipId)),
            () => friends.respond(friendshipId, accept),
          ),
      };
    })(),
    push: (() => {
      const push = createPushService({
        repo: createPushRepository(ctx.db),
        env: getPushEnv(),
        wines: () => cellar.noticeWines(),
      });
      return {
        ...push,
        unsubscribe: (endpoint: string) =>
          guard(
            () => subjects.push(endpoint),
            () => push.unsubscribe(endpoint),
          ),
      };
    })(),
    sommelier,
    // The general sommelier's kept conversation and the ratings of its answers (migration 0046).
    sommelierChat: (() => {
      const chat = createSommelierChatService({
        ask: (request, observe, context) => sommelier.ask(request, observe, context),
        repo: createSommelierConversationRepository(ctx.db),
        // always for this request's verified user, never a client-supplied id
        record: (entry) => recordSommelierExchange({ ...entry, userId: ctx.userId }),
        userId: ctx.userId,
        householdId: async () => (await household()).id,
      });
      return { ...chat, clear: () => guard(subjects.conversations, () => chat.clear()) };
    })(),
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
      llm: getLlmProvider(),
      spendScan,
      recordUsage: ({ householdId, task, status, usage }) =>
        recordAiUsage({ userId: ctx.userId, householdId, task, status, usage }),
    }),
    pin: {
      status: () => pinStatus(ctx.userId),
      set: async (pin: string) => {
        await setPin(ctx.userId, pin);
        return { ready: true, enabled: true };
      },
      remove: async () => {
        await removePin(ctx.userId);
        return { ready: true, enabled: false };
      },
    },
    analytics: createAnalyticsService(createAnalyticsRepository(ctx.db), limiter),
    limiter,
  };
}

/** Auth works before anyone is signed in, so it is not tied to a RequestContext. */
export async function getAuthService() {
  return createAuthService(await createAuthGateway());
}
