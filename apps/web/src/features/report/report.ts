import { SubmitFeedbackSchema, type SubmitFeedback } from "@cellr/domain";

/**
 * REPORTING WHAT ANOTHER MEMBER ADDED, on the page of a wine: a tasting or a label photo. It does what the iPhone app's
 * Report does (apps/mobile-expo/src/features/report): what is sent is which item it is (its kind and ids), never its
 * words or picture, through the feedback endpoint. Own content is never offered.
 *
 * `reportFeedback` is the only place that knows where a report goes. A report with a reason, straight to the queue for
 * reports, is `POST /reports` once the server has it (pull request 318): a tasting's id here is the id it asks for.
 */
export type ReportKind = "tasting" | "photo";

export interface ReportTarget {
  kind: ReportKind;
  /** The item's own id (a tasting's, a photo's). */
  id: string;
  /** Who added it: their user id. Without it nothing is offered (it cannot be told from one's own). */
  authorId: string | null | undefined;
  householdId: string | null;
  /** More ids that help find it (the wine's vintage, a bottle). Ids only, never text. */
  refs?: Readonly<Record<string, string | null>>;
}

/** A plain id: anything else is not sent. */
const ID = /^[\w-]{1,64}$/;
const plain = (value: string | null | undefined): value is string =>
  typeof value === "string" && ID.test(value);

/** Report is offered only for someone else's item whose author is known. */
export const canReport = (target: Pick<ReportTarget, "authorId">, myUserId: string): boolean =>
  plain(target.authorId) && target.authorId !== myUserId;

/** Which item a Report button is for. "Reported" belongs to that item only: a photo put in its place starts afresh. */
export const reportKey = (target: Pick<ReportTarget, "kind" | "id" | "householdId">): string =>
  JSON.stringify([target.householdId, target.kind, target.id]);

/** The feedback that carries a report, in the form the app sends it: one id per line, so the team can find the item. */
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
    message: ["Content report from the website's Report action.", ...lines].join("\n"),
    location: `report: ${target.kind}`,
    device: null,
  });
}
