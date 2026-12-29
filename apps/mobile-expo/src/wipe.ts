import type { QueryClient } from "@tanstack/react-query";
import type { UnsureWithdrawals } from "./api/consent";
import { createQueryCacheCleaner } from "./api/query-cache";
import type { Cleaner } from "./auth/session";
import type { InsightAsks } from "./features/cellar/insight-asks";
import type { Hint } from "./features/cellar/once-hint";
import type { Recommendings } from "./features/friends/recommend-store";
import type { Entrances } from "./features/home/tonight-motion";
import type { ImportMarks } from "./features/import/marks";
import type { ListWish } from "./features/onboarding/list-wish";
import type { PriceRoundsStore } from "./features/insights/price-rounds";
import type { ReviewPrompt } from "./features/review/prompt";
import type { movedNotes } from "./features/places/moved";
import type { lastTaken } from "./features/places/rack3d/last-taken";
import type { BatchStore } from "./scan/batch";
import type { BatchKeep } from "./scan/batch-keep";
import type { Language } from "./i18n/language";
import type { SavedCopies } from "./offline/saved-copy";
import type { PhotoFileRegistry } from "./scan/photo-files";
import type { OneScanKeep } from "./scan/kept-scan";
import type { ScanStore } from "./scan/store";

/**
 * WHAT A WIPE CLEARS, besides the session itself: the session manager runs these on sign-out and whenever a session
 * ends by itself. A new cache that can hold anything of a person or a household (images, a queued upload, a file)
 * must be given a cleaner here in the same change (contract §3.5, protocol T10). runtime.ts wires exactly this list,
 * and the sign-out and residue tests use it too, so they cannot drift apart.
 *
 * In this order, and each one runs even when an earlier one failed (session.ts):
 * 1. the scan in progress: the pending add with its idempotency key, what the label said, the saved bottle; and the
 *    batch scan in progress (scan/batch.ts): its photos, their keys, answers and results;
 * 2. the photo files on disk;
 * 3. the image view's memory and disk caches;
 * 4. the cache of API answers;
 * 5. the AI consent withdrawals that got no answer, in memory and their Keychain item (api/consent.ts);
 * 6. the asks for a wine's profile or value that are under way (features/cellar/insight-asks.ts);
 * 7. the recommendations that are not finished: whom they went to and their words (features/friends/recommend-store.ts);
 * 8. which backups of the old Wijnkelder app were brought over, in memory and their Keychain item
 *    (features/import/marks.ts);
 * 9. which bottles Home's Tonight card has shown: the ids of wines, in memory (features/home/tonight-motion.ts);
 * 10. the last bottle taken out of each place in 3D, and the bottles just moved for a wine's page, both in memory
 *     (features/places/rack3d/last-taken.ts, features/places/moved.ts);
 * 11. the copy of the cellar for a phone without internet: its Keychain item first, then all of its files
 *     (offline/saved-copy.ts). Its label pictures are in the image view's caches: they went with 3.
 * 12. that the swipe in the cellar's list was shown, and
 * 13. that the bottle on a wine's page can be turned: an empty file each (features/cellar/once-hint.ts), so that the
 *     next person is shown them too;
 * 14. the look-ups of missing prices, going on or stopped, and which wines nothing was found for: in memory and their
 *     file (features/insights/price-rounds.ts);
 * 15. the batch scan kept on the device: its Keychain item first, then its photos and all else (scan/batch-keep.ts), and
 *     the one scan that was not saved, the same way, with the note that one made room (scan/kept-scan.ts).
 * 16. that whoever was in onboarding has a list to bring over, in memory (features/onboarding/list-wish.ts).
 * 17. what counts towards asking for a rating: how often something went well, since when, and when something went wrong
 *     (features/review). The date of the last ask stays, and is all that stays: Apple counts its prompts for the phone,
 *     and it says nothing of whom.
 * 18. which language the app speaks for whom: in memory and its file (i18n/language.ts).
 *
 * Every cleaner must also be safe to run at launch, with nobody signed in yet: when a wipe may not have finished (a
 * cleaner failed, the app was killed halfway, a fresh install, an upgrade), the next launch runs them all again before
 * the Keychain is read (session.ts, rule 8). Data a cleaner can find only through this launch's memory is not found
 * then: keep it in a place a fresh launch can clear too (as the camera modules' folders are).
 *
 * The Auth gateway is not on it: it holds nothing between calls (supabase-gateway.ts).
 */

/** The image view's caches (device/image-cache.ts). */
export interface ImageCache {
  clear(): Promise<void>;
}

export interface WipeParts {
  queryClient: QueryClient;
  scans: ScanStore;
  batches: Pick<BatchStore, "clear">;
  photoFiles: Pick<PhotoFileRegistry, "wipe">;
  imageCache: ImageCache;
  unsureWithdrawals: Pick<UnsureWithdrawals, "clear">;
  insightAsks: Pick<InsightAsks, "clear">;
  recommendings: Pick<Recommendings, "clear">;
  importMarks: Pick<ImportMarks, "clear">;
  entrances: Pick<Entrances, "clear">;
  lastTaken: Pick<typeof lastTaken, "clear">;
  movedNotes: Pick<typeof movedNotes, "clear">;
  savedCopy: Pick<SavedCopies, "forget">;
  swipeHint: Pick<Hint, "clear">;
  turnHint: Pick<Hint, "clear">;
  priceRounds: Pick<PriceRoundsStore, "clear">;
  keptBatch: Pick<BatchKeep, "clear">;
  keptScan: Pick<OneScanKeep, "wipe">;
  listWish: Pick<ListWish, "clear">;
  review: Pick<ReviewPrompt, "forget">;
  language: Pick<Language, "clear">;
}

export function wipeCleaners(parts: WipeParts): Cleaner[] {
  return [
    () => parts.scans.clear(),
    () => parts.batches.clear(),
    () => parts.photoFiles.wipe(),
    () => parts.imageCache.clear(),
    createQueryCacheCleaner(parts.queryClient),
    () => parts.unsureWithdrawals.clear(),
    () => parts.insightAsks.clear(),
    () => parts.recommendings.clear(),
    () => parts.importMarks.clear(),
    () => parts.entrances.clear(),
    () => parts.lastTaken.clear(),
    () => parts.movedNotes.clear(),
    () => parts.savedCopy.forget(),
    () => parts.swipeHint.clear(),
    () => parts.turnHint.clear(),
    () => parts.priceRounds.clear(),
    () => parts.keptBatch.clear(),
    () => parts.keptScan.wipe(),
    () => parts.listWish.clear(),
    () => parts.review.forget(),
    () => parts.language.clear(),
  ];
}
