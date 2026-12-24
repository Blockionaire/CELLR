import "server-only";
import { z } from "zod";
import { CONTENT_REPORT_KINDS, CONTENT_REPORT_REASONS } from "@cellr/domain";
import type { AdminSession } from "@/server/admin/access";
import { adminRpc } from "./reviews-admin";

/**
 * REPORTS OF PEOPLE AND WHAT THEY WROTE, FOR THE ADMIN (docs/SOCIAL-SAFETY.md): one page of a state, and marking one
 * handled (or open again). Each checks the admin session; the database functions are service-role only.
 *
 * "missing" = the database step (20270105000086_social_safety.sql) is not taken yet; null = no service role.
 */
export const REPORTS_PAGE_SIZE = 25;
export const REPORT_STATES = ["new", "handled"] as const;
export type ReportState = (typeof REPORT_STATES)[number];

/** The copy made when it was reported: names and text only. */
const ReportedSchema = z.object({
  displayName: z.string().nullish(),
  handle: z.string().nullish(),
  text: z.string().nullish(),
  producer: z.string().nullish(),
  wine: z.string().nullish(),
  year: z.number().nullish(),
});

export const ReportsPageSchema = z.object({
  counts: z.object({ new: z.number(), handled: z.number() }),
  rows: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(CONTENT_REPORT_KINDS),
      reason: z.enum(CONTENT_REPORT_REASONS),
      detail: z.string().nullable(),
      content: ReportedSchema,
      subjectId: z.uuid(),
      reporterId: z.uuid().nullable(),
      subjectReporters: z.number(),
      createdAt: z.string(),
      handledAt: z.string().nullable(),
      note: z.string().nullable(),
    }),
  ),
});
export type ReportsPage = z.infer<typeof ReportsPageSchema>;

export const contentReports = (session: AdminSession, state: ReportState, page: number) =>
  adminRpc(
    session,
    "admin_content_reports",
    { p_status: state, p_limit: REPORTS_PAGE_SIZE, p_offset: (page - 1) * REPORTS_PAGE_SIZE },
    (d) => ReportsPageSchema.parse(d),
  );

export const HandleReportSchema = z.object({
  id: z.uuid(),
  state: z.enum(REPORT_STATES),
  note: z.string().trim().max(500),
});

/** False: it is gone, or a newer open report of the same thing already stands. */
export const setContentReport = (
  session: AdminSession,
  input: z.infer<typeof HandleReportSchema>,
) =>
  adminRpc(
    session,
    "admin_set_content_report",
    {
      p_report: input.id,
      p_status: input.state,
      p_admin: session.userId,
      p_note: input.note || null,
    },
    (d) => d === true,
  );
