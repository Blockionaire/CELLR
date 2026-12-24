import Link from "next/link";
import { notFound } from "next/navigation";
import { parseAdminPage, type ContentReportKind, type ContentReportReason } from "@cellr/domain";
import { adminReports, getAdminSession } from "@/server/admin/service";
import {
  Message,
  NO_SERVICE_ROLE,
  Notice,
  PageTitle,
  Pager,
  Pill,
  Tab,
  date,
  input,
  link,
  num,
  small,
} from "../_ui";
import { setReportAction } from "./actions";

export const dynamic = "force-dynamic";

type ReportState = (typeof adminReports.states)[number];

const KIND: Record<ContentReportKind, string> = {
  person: "Person",
  recommendation: "Recommendation",
  review: "Published review",
  note: "Tasting note",
};
const REASON: Record<ContentReportReason, string> = {
  offensive: "Offensive",
  harassment: "Harassment",
  impersonation: "Pretends to be someone else",
  spam: "Spam",
  other: "Other",
};
const STATE: Record<ReportState, string> = { new: "New", handled: "Handled" };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const href = (state: ReportState, page = 1) =>
  `/admin/reports?state=${state}${page > 1 ? `&page=${page}` : ""}`;

/**
 * Reports of people and what they wrote (docs/SOCIAL-SAFETY.md): the longest waiting first. It shows the copy made when
 * it was reported. What is done about it is done elsewhere (a review: Community reviews); here it is marked handled.
 */
export default async function AdminReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getAdminSession();
  if (!session) notFound();
  const params = await searchParams;
  const state: ReportState = first(params.state) === "handled" ? "handled" : "new";
  const page = parseAdminPage(params.page);
  const result = await adminReports.list(session, state, page);
  const title = (
    <PageTitle
      title="Reports"
      crumbs={[{ label: "Reports" }]}
      note="People and texts reported by others. Look at new ones within a day. Kept 6 months after handling, 12 months at most."
    />
  );
  if (result === "missing" || result === null)
    return (
      <>
        {title}
        <Notice>
          {result === null
            ? NO_SERVICE_ROLE
            : "The database step for this page (supabase/migrations/20270105000086_social_safety.sql) has not been run yet."}
        </Notice>
      </>
    );
  return (
    <>
      {title}
      <Message text={first(params.msg) ?? null} />
      <nav aria-label="State" className="mb-4 flex flex-wrap gap-2">
        {adminReports.states.map((s) => (
          <Tab key={s} href={href(s)} current={s === state}>
            {STATE[s]} ({num(result.counts[s])})
          </Tab>
        ))}
      </nav>
      {result.rows.length === 0 ? (
        <Notice>{state === "new" ? "No new reports." : "No handled reports."}</Notice>
      ) : (
        <ul className="flex flex-col gap-4">
          {result.rows.map((r) => {
            const wine = [r.content.producer, r.content.wine, r.content.year]
              .filter(Boolean)
              .join(" ");
            return (
              <li key={r.id} className="rounded-card bg-surface p-4 ring-1 ring-hairline">
                <div className="flex flex-wrap items-center gap-2 text-small">
                  <Pill tone={state === "new" ? "warn" : "neutral"}>{KIND[r.kind]}</Pill>
                  <span>
                    {REASON[r.reason]} · {date(r.createdAt)}
                    {r.handledAt && ` · handled ${date(r.handledAt)}`}
                  </span>
                </div>
                <p className="mt-2 text-small text-ink">
                  About{" "}
                  <Link href={`/admin/users/${r.subjectId}`} className={link}>
                    {r.content.displayName || "(no name)"}
                    {r.content.handle && ` (@${r.content.handle})`}
                  </Link>{" "}
                  · reported by {num(r.subjectReporters)}{" "}
                  {r.subjectReporters === 1 ? "person" : "people"} in all ·{" "}
                  {r.reporterId ? (
                    <Link href={`/admin/users/${r.reporterId}`} className={link}>
                      this reporter
                    </Link>
                  ) : (
                    "this reporter's account is gone"
                  )}
                </p>
                {wine && <p className="mt-2 text-small font-medium text-ink">{wine}</p>}
                {r.content.text && (
                  <blockquote className="mt-2 whitespace-pre-line border-l-2 border-hairline pl-3 text-body text-ink">
                    {r.content.text}
                  </blockquote>
                )}
                {r.detail && (
                  <p className="mt-2 whitespace-pre-line text-small text-ink-2">
                    Reporter: {r.detail}
                  </p>
                )}
                {r.kind === "review" && (
                  <p className="mt-2 text-small">
                    <Link href="/admin/reviews" className={link}>
                      Hide or remove it under Community reviews
                    </Link>
                  </p>
                )}
                {r.note && <p className="mt-2 text-small text-ink-2">Note: {r.note}</p>}
                <form action={setReportAction} className="mt-3 flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={r.id} />
                  {state === "new" && (
                    <input
                      aria-label="Note (what was done)"
                      name="note"
                      maxLength={500}
                      placeholder="Note (what was done)"
                      className={input}
                    />
                  )}
                  <button
                    name="state"
                    value={state === "new" ? "handled" : "new"}
                    className={small}
                  >
                    {state === "new" ? "Mark as handled" : "Open again"}
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      )}
      <Pager
        page={page}
        pages={Math.max(1, Math.ceil(result.counts[state] / adminReports.pageSize))}
        href={(p) => href(state, p)}
      />
    </>
  );
}
