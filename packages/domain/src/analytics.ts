import { z } from "zod";

/**
 * The complete list of product events. Adding one is a deliberate act: we mainly want to learn what
 * friends and family actually use, not to watch them. First-party only, no IP or user-agent stored.
 */
export const ANALYTICS_EVENTS = [
  "account_created",
  "household_created",
  "household_joined",
  "invite_created",
  "wine_scan_started",
  "wine_scan_completed",
  "wine_scan_failed",
  "bottle_added",
  // Unified scan review: how a reviewed scan ended (added or wished) and how its wine was settled (the match, a
  // candidate, another wine, a new wine). Words only: never the wine, the label's text or the photo.
  "scan_review_completed",
  // The scan review's invitation to send whole-bottle photos for the 2D library: its step (shown, accepted, later,
  // kept, sent, failed, not_needed), how many photos, new or existing wine, scan mode. Never a photo or a wine.
  "bottle_photo_invite",
  // Scanner 2.0, Bulk Scan. How a batch ended (counts of photos, wines, bottles, skipped, failed), each "add all
  // reviewed" (bottles added, adds that failed), and a Bulk Scan that was refused by the plan (the reason word).
  // Counts and words only: never a wine, a photo, a place or a price.
  "bulk_scan_completed",
  "bulk_scan_added",
  "bulk_scan_gated",
  "bottle_opened",
  "rating_created",
  "sommelier_question_asked",
  "tonight_recommendation_generated",
  "3d_cellar_opened",
  "3d_bottle_selected",
  "drink_soon_viewed",
  "import_completed",
  // Wine Intelligence (WI-06). One event per search field that was used, and one per finished Koopcheck: counts
  // and a few coarse labels only. Never the text typed, a wine, a price or anything about a person's taste.
  "wine_search_session",
  "purchase_check_completed",
] as const;

export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];

/**
 * Event properties are small, flat and anonymous by construction: short keys, scalar values,
 * and no value that looks like an email address (the commonest accidental leak).
 */
export const AnalyticsPropsSchema = z
  .record(
    z.string().regex(/^[a-z][a-z0-9_]{0,31}$/, "Property names are snake_case."),
    z.union([
      z
        .string()
        .max(100)
        .refine((s) => !s.includes("@"), "Properties must not contain personal data."),
      z.number().finite(),
      z.boolean(),
    ]),
  )
  .refine((props) => Object.keys(props).length <= 10, "At most 10 properties.");

export const TrackEventSchema = z.object({
  name: z.enum(ANALYTICS_EVENTS),
  props: AnalyticsPropsSchema.default({}),
  householdId: z.uuid().optional(),
});

export type TrackEvent = z.infer<typeof TrackEventSchema>;
