import { SubmitFeedbackSchema, type SubmitFeedback } from "@cellr/domain";
import type { ApiClient } from "../../api/client";
import { sendFeedback } from "../../api/feedback";

/**
 * REPORTING SOMEONE ELSE'S CONTENT (App Store guideline 1.2): a way to flag what another person added, sent to the
 * CELLR team through the existing feedback endpoint (`POST /feedback`, api/feedback.ts). What is sent is what the
 * item is (its kind and ids), never its words or picture: the team looks it up. Own content is never offered.
 *
 * Reusable for every place that shows another person's content: a household's tastings and photos now, and a
 * friend's shared content later. A new place adds a kind here (and its words in the `mobile.report` messages).
 */
export const REPORT_KINDS = ["tasting", "photo", "note", "review", "profile"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export interface ReportTarget {
  kind: ReportKind;
  /** The item's own id (a tasting's, a photo's). */
  id: string;
  /** Who added it: their user id. Without it nothing is offered (it cannot be told from one's own). */
  authorId: string | null | undefined;
  /** Where it lives: a household (or, later, a friendship). */
  householdId?: string | null | undefined;
  /** More ids that help find it (a wine's vintage, a bottle). Ids only, never text. */
  refs?: Readonly<Record<string, string | null | undefined>>;
}

/** A plain id (a UUID or a slug): anything else is not sent. */
const ID = /^[\w-]{1,64}$/;
const plain = (value: string | null | undefined): value is string =>
  typeof value === "string" && ID.test(value);

/**
 * Which item a Report button is for: its household, kind and id. The button's state ("Reported") belongs to that item
 * only, so a photo replaced on the same screen, another household's item or another kind starts afresh.
 */
export const reportKey = (target: Pick<ReportTarget, "kind" | "id" | "householdId">): string =>
  JSON.stringify([target.householdId ?? null, target.kind, target.id]);

/** Report is offered only for someone else's item whose author is known. */
export function canReport(target: Pick<ReportTarget, "authorId">, myUserId: string): boolean {
  return plain(target.authorId) && target.authorId !== myUserId;
}

/**
 * The feedback that carries a report: category "other", where = "report: <kind>", and a message of ids only, one per
 * line, so the team can find the item. A value that is not a plain id is left out rather than sent.
 */
export function reportFeedback(target: ReportTarget): SubmitFeedback {
  const fields: [string, string | null | undefined][] = [
    ["kind", target.kind],
    ["id", target.id],
    ["author", target.authorId],
    ["household", target.householdId],
    ...Object.entries(target.refs ?? {}),
  ];
  const lines = fields.flatMap(([key, value]) =>
    ID.test(key) && plain(value) ? [`${key}: ${value}`] : [],
  );
  return SubmitFeedbackSchema.parse({
    category: "other",
    message: ["Content report from the app's Report action.", ...lines].join("\n"),
    location: `report: ${target.kind}`,
    device: null,
  });
}

/**
 * Sends a report. "sent" once the server took it; "failed" otherwise, which may still mean it arrived (an answer
 * lost on the way): the person is told so, and sending again is their choice (a report twice is harmless).
 */
export async function sendReport(api: ApiClient, target: ReportTarget): Promise<"sent" | "failed"> {
  try {
    await sendFeedback(api, reportFeedback(target));
    return "sent";
  } catch {
    return "failed";
  }
}
