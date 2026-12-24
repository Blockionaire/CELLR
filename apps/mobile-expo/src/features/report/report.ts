import {
  SubmitFeedbackSchema,
  type ContentReport,
  type ContentReportReason,
  type SubmitFeedback,
} from "@cellr/domain";
import type { QueryClient } from "@tanstack/react-query";
import type { ApiClient } from "../../api/client";
import { sendFeedback } from "../../api/feedback";
import { reportedKey } from "../../api/keys";
import { ReportRefusedError, SafetyNotReadyError, sendContentReport } from "../../api/safety";
import { errorText, type Translate } from "../places/copy";

/**
 * REPORTING SOMEONE, OR WHAT SOMEONE ELSE ADDED (App Store guideline 1.2), for every screen: a friend, a found person,
 * a request, a recommendation, a friend's tasting note, and in a household another member's tasting or label photo.
 * One form (report-form.tsx), a reason and optional words. Own content is never offered.
 *
 * Where it goes is decided here and nowhere else:
 * - `POST /reports` (api/safety.ts) for every kind the server has: a person, a recommendation, a written tasting note.
 *   The server copies the text itself, for the admin queue;
 * - `POST /feedback` for what it has no kind for: a label photo, and a tasting without a written note. That report
 *   holds ids, the reason and the reporter's own words, never the item's words or picture;
 * - a household's tasting note also goes to `/feedback` on a server that cannot take reports yet, because that way
 *   worked before `/reports` was there. A person and a recommendation then get "not available yet".
 */
export type ReportSubject = Pick<ContentReport, "kind" | "id"> | HouseholdItem;

export interface HouseholdItem {
  kind: "tasting" | "photo";
  /** The item's own id (a tasting's, a photo's). */
  id: string;
  /** Who added it: their user id. Without it nothing is offered (it cannot be told from one's own). */
  authorId: string | null | undefined;
  householdId?: string | null | undefined;
  /** A tasting with words of their own in it, which is what the server can take. */
  written?: boolean;
  /** More ids that help find it (a wine's vintage, a bottle). Ids only, never text. */
  refs?: Readonly<Record<string, string | null | undefined>>;
}

/** What the person fills in. */
export interface ReportWords {
  reason: ContentReportReason;
  detail: string;
}

/** A plain id (a UUID or a slug): anything else is not sent. */
const ID = /^[\w-]{1,64}$/;
const plain = (value: string | null | undefined): value is string =>
  typeof value === "string" && ID.test(value);

/** Whether `POST /reports` is where it goes. */
const forReports = (subject: ReportSubject): boolean =>
  !inHousehold(subject) || (subject.kind === "tasting" && subject.written === true);

const inHousehold = (subject: ReportSubject): subject is HouseholdItem =>
  subject.kind === "tasting" || subject.kind === "photo";

/**
 * Which item a report is about. The form's state and "Reported" belong to that item only, so a photo replaced on the
 * same screen, another household's item or another kind starts afresh.
 */
export const reportKey = (
  subject: Pick<ContentReport, "kind" | "id"> | Pick<HouseholdItem, "kind" | "id" | "householdId">,
): string =>
  JSON.stringify([
    "householdId" in subject ? (subject.householdId ?? null) : null,
    subject.kind,
    subject.id,
  ]);

/** Report is offered only for someone else's item whose author is known. */
export function canReport(target: Pick<HouseholdItem, "authorId">, myUserId: string): boolean {
  return plain(target.authorId) && target.authorId !== myUserId;
}

/**
 * The feedback that carries a report the server has no kind for: category "other", where = "report: <kind>", ids one
 * per line, the reason and the reporter's words. A value that is not a plain id is left out rather than sent.
 */
export function reportFeedback(target: HouseholdItem, words: ReportWords): SubmitFeedback {
  const fields: [string, string | null | undefined][] = [
    ["kind", target.kind],
    ["id", target.id],
    ["author", target.authorId],
    ["household", target.householdId],
    ...Object.entries(target.refs ?? {}),
    ["reason", words.reason],
  ];
  const lines = fields.flatMap(([key, value]) =>
    ID.test(key) && plain(value) ? [`${key}: ${value}`] : [],
  );
  const detail = words.detail.trim();
  return SubmitFeedbackSchema.parse({
    category: "other",
    message: [
      "Content report from the app's Report action.",
      ...lines,
      ...(detail ? ["", detail] : []),
    ].join("\n"),
    location: `report: ${target.kind}`,
    device: null,
  });
}

/** Sends a report the way its kind goes (above). A failure is thrown, for the write runner to judge. */
export async function sendReport(
  api: ApiClient,
  subject: ReportSubject,
  words: ReportWords,
): Promise<{ ok: true }> {
  const typed = { reason: words.reason, detail: words.detail.trim() };
  if (!inHousehold(subject))
    return sendContentReport(api, { kind: subject.kind, id: subject.id, ...typed });
  const generation = api.generation(); // both requests are of the person who reports
  if (forReports(subject))
    try {
      return await sendContentReport(
        api,
        { kind: "note", id: subject.id, ...typed },
        { generation },
      );
    } catch (error) {
      if (!(error instanceof SafetyNotReadyError)) throw error;
    }
  return sendFeedback(api, reportFeedback(subject, typed), { generation });
}

/**
 * What I reported since the app started or I signed in, as `reportKey`s: in memory with the person's other answers, so
 * it goes at sign-out. The server does not say that a report was there already; this is how the app can.
 */
export const reportedIn = (client: QueryClient, userId: string): readonly string[] =>
  client.getQueryData<readonly string[]>(reportedKey(userId)) ?? [];

/** `sendReport`, remembered as part of the same write, whether or not the form is still open. */
export async function reportAndRemember(
  api: ApiClient,
  client: QueryClient,
  userId: string,
  subject: ReportSubject,
  words: ReportWords,
): Promise<{ ok: true }> {
  const done = await sendReport(api, subject, words);
  const key = reportKey(subject);
  client.setQueryData<readonly string[]>(reportedKey(userId), (now = []) =>
    now.includes(key) ? now : [...now, key],
  );
  return done;
}

/**
 * A report or a block that failed, in words: those of the route that refused. The feedback route's limit is an hour's,
 * also when a household's note went there because the server cannot take reports yet. Null: the session ended.
 */
export function safetyErrorText(t: Translate, error: unknown): string | null {
  if (error instanceof SafetyNotReadyError) return t("mobile.report.notReady");
  if (error instanceof ReportRefusedError)
    return error.code === "RATE_LIMITED" ? t("mobile.report.limit") : t("mobile.report.gone");
  return errorText(t, error);
}
