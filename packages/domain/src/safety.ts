import { z } from "zod";
import type { PersonCard } from "./friends";

/**
 * SAFETY BETWEEN PEOPLE (App Store guideline 1.2; docs/SOCIAL-SAFETY.md): blocking a person, and reporting a person or
 * something they wrote. The database decides what each does (migration 0086); these are the shapes both clients use.
 */

// ---- Blocking ---------------------------------------------------------------------------------------------

export const BlockSchema = z.object({ userId: z.uuid() });

export interface BlockedPerson extends PersonCard {
  blockedAt: string;
}

export interface BlocksView {
  /** False until the database step for blocking and reporting has been taken: offer neither. */
  ready: boolean;
  /** Whom I block, newest first. Who blocks me is never told. */
  people: BlockedPerson[];
}

// ---- Reporting --------------------------------------------------------------------------------------------

/**
 * What can be reported, and what its `id` names: the person's user id; a recommendation I received; a published review;
 * a tasting whose note I can read (a friend's, or in my household).
 */
export const CONTENT_REPORT_KINDS = ["person", "recommendation", "review", "note"] as const;
export type ContentReportKind = (typeof CONTENT_REPORT_KINDS)[number];

export const CONTENT_REPORT_REASONS = [
  "offensive",
  "harassment",
  "impersonation",
  "spam",
  "other",
] as const;
export type ContentReportReason = (typeof CONTENT_REPORT_REASONS)[number];

export const CONTENT_REPORT_DETAIL_MAX = 500;

export const ContentReportSchema = z.object({
  kind: z.enum(CONTENT_REPORT_KINDS),
  id: z.uuid(),
  reason: z.enum(CONTENT_REPORT_REASONS),
  /** In the reporter's own words, optional. */
  detail: z.string().trim().max(CONTENT_REPORT_DETAIL_MAX).default(""),
});
export type ContentReport = z.infer<typeof ContentReportSchema>;
