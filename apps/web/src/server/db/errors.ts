import "server-only";
import { DomainError } from "@cellr/domain";

interface DbError {
  code?: string | undefined;
  message?: string | undefined;
}

/**
 * Translates Postgres / PostgREST errors into domain errors (and therefore human copy).
 * Codes we raise ourselves: 54000 rate_limited · P0001 last_owner, not_found · 23514 slot_out_of_bounds / location_in_use,
 * and since migrations 0043-0045 (Smart Cellar 3D): 23514 slot_index_ambiguous / layout_semantics_change /
 * zones_not_a_split / depth_not_enabled, and 55P03 zone_place_busy; since 0085 P0001 account_deleting / household_closing;
 * since 0089 P0001 wish_notes_differ (and 40001 merge_wishes_changed, answered in server/cellar/repository.ts);
 * since 0096 P0001 merge_photos_twice / merge_photo_other_wine / merge_review_of_other / merge_lookup_running.
 */
export function mapDbError(error: DbError): DomainError {
  const code = error.code ?? "";
  const message = error.message ?? "";

  if (code === "42501") return new DomainError("FORBIDDEN", undefined, { cause: error });
  // The 21st Wijnkelder backup into one household in 24 hours (0091): trying again in a minute does not help.
  if (message === "too_many_imports")
    return new DomainError(
      "RATE_LIMITED",
      "A lot has been brought into this cellar today. You can bring over more tomorrow.",
    );
  if (code === "54000" || message === "rate_limited")
    return new DomainError("RATE_LIMITED", undefined, { retryable: true });
  if (message === "last_owner") {
    return new DomainError(
      "CONFLICT",
      "You're the last owner. Delete the household instead, or hand it over first.",
    );
  }
  if (message === "not_found") return new DomainError("NOT_FOUND");
  // The person's account deletion is under way (0085): nothing new of theirs is taken until it finishes, or until it
  // has been given up for 15 minutes. Certain and plain, not a server error.
  if (message === "account_deleting")
    return new DomainError(
      "CONFLICT",
      "Your account is being deleted, so nothing can be added to it right now. Finish deleting it, or try again in 15 minutes.",
    );
  // A household claimed by its only member's account deletion (0085); join_household itself answers as for an
  // unknown code, so this is the backstop for any other way in.
  if (message === "household_closing")
    return new DomainError("CONFLICT", "That household is being deleted, so it can't be joined.");
  // Merging two wines both wished for the same year, the extra's wish with words of its own in its note (0089): that
  // wish would go with the extra, so the merge is refused. Names no person and no note.
  if (message === "wish_notes_differ")
    return new DomainError(
      "CONFLICT",
      "Both wines are on your wishlist for the same year, and their notes are not the same. Give both wishes the same note, or clear the note on this wine's wish, then merge again.",
    );
  // A merge that would put something out of its owner's reach, or lose what is being paid for (0096). Names no person.
  if (message === "merge_photos_twice")
    return new DomainError(
      "CONFLICT",
      "After this merge one wine would hold two sets of bottle photos from the same person, and only one can stay. On the CELLR website, open one of these wines and withdraw its photos, or ask whoever in your household sent them. Then merge again. Photos already used for a picture can't be withdrawn: if both sets were, keep both wines.",
    );
  if (message === "merge_photo_other_wine")
    return new DomainError(
      "CONFLICT",
      "Bottle photos of this wine were reviewed as another wine than the one you chose. Merge it with the wine it really is, or keep both wines.",
    );
  if (message === "merge_review_of_other")
    return new DomainError(
      "CONFLICT",
      "Someone else in your household published a review of this wine, and merging would delete it. Ask them to delete it first, or to merge the wines themselves if theirs is the only one.",
    );
  if (message === "merge_lookup_running")
    return new DomainError(
      "CONFLICT",
      "A price or profile of this wine is being looked up right now, so it can't be merged yet. Try again in a few minutes.",
    );
  if (message === "already_contributed")
    return new DomainError("CONFLICT", "You already sent photos of this wine. Thank you!");
  // The filter for names and notes others see (0086).
  if (message === "objectionable_name" || message === "objectionable_text")
    return new DomainError("VALIDATION", "Some of these words can offend people. Choose others.");
  if (message === "slot_out_of_bounds")
    return new DomainError("VALIDATION", "That spot doesn't exist in this rack.");
  if (message === "location_in_use") {
    return new DomainError(
      "CONFLICT",
      "There are still bottles in the part you're removing. Move them first.",
    );
  }
  // A bottle behind another one, moved by a writer that named no index: refused, never guessed (0043).
  if (message === "slot_index_ambiguous") return new DomainError("CONFLICT");
  // What an index means would change under the bottles of a place more than one deep (0043).
  if (message === "layout_semantics_change")
    return new DomainError("CONFLICT", "There are still bottles in it. Move them out first.");
  // A zone row written directly while its place is being changed or a bottle is being placed in it (0044): the
  // write is refused at once instead of waiting in an order that could deadlock. Trying again is the remedy.
  if (message === "zone_place_busy")
    return new DomainError("CONFLICT", undefined, { retryable: true });
  // An account at its device allowance (0072): final, not something to try again.
  if (message === "push_device_limit") {
    return new DomainError(
      "CONFLICT",
      "Notifications are already on for ten devices. Turn them off on one of them first.",
    );
  }
  if (message === "zones_not_a_split") {
    return new DomainError(
      "VALIDATION",
      "The zones must cover every shelf once, from top to bottom.",
    );
  }
  if (code === "23505") return new DomainError("CONFLICT", "That already exists.");
  if (code === "23503")
    return new DomainError("CONFLICT", "That is still in use, so it can't be removed yet.");
  if (["23514", "23502", "22023", "22P02", "22001"].includes(code))
    return new DomainError("VALIDATION");
  if (code === "PGRST116") return new DomainError("NOT_FOUND");
  if (code === "PGRST301" || /jwt/i.test(message)) return new DomainError("UNAUTHENTICATED");
  return new DomainError("INTERNAL", undefined, { cause: error, retryable: true });
}

/**
 * A table that arrives with a database step the owner has not run yet. Until then the feature says so kindly
 * instead of breaking the app.
 * PGRST205: not in the schema cache · 42P01: no such relation · PGRST200: a join to it cannot be found either.
 */
export const isMissingTable = (error: { code?: string | undefined }) =>
  error.code === "PGRST205" || error.code === "42P01" || error.code === "PGRST200";

/** PostgREST's "no such column" (its schema cache) or Postgres's own: a database step not taken yet. */
export const missingColumn = (error: { code?: string | undefined }) =>
  error.code === "PGRST204" || error.code === "42703";
