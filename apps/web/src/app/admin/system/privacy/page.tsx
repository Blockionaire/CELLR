import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import {
  ADMIN_SHARED_RACK_OUTCOMES,
  SHARED_RACK_EXTENSION_REASONS,
  SHARED_RACK_REQUEST_KINDS,
  sharedRackRequestDue,
  type AdminSharedRackOutcome,
  type AdminSharedRackRequest,
} from "@cellr/domain";
import { getAdminSession, sharedRackRequests } from "@/server/admin/service";
import { SubmitButton } from "@/features/admin/submit-button";
import {
  Notice,
  PageTitle,
  Pill,
  Section,
  button,
  date,
  input,
  quiet,
  small,
  smallDanger,
  type Tone,
} from "../../_ui";
import {
  closeRequestAction,
  decideRequestAction,
  extendRequestAction,
  forgetPersonAction,
  lookUpPersonAction,
  openRequestAction,
  removePersonAction,
  verifyIdentityAction,
} from "./actions";
import { PERSON_COOKIE, PERSON_MAX } from "./person";

export const dynamic = "force-dynamic";

/**
 * System › Privacy (ADR-010 §15, migration 0066 section 9): a privacy request about Shared Racks, handled from receipt
 * to closing without SQL. The admin names the person exactly as their request does (account name or account id) and
 * sees only that person's requests that are not finished: kind, scope, state and deadlines. NEVER their data: access
 * and portability are answered by the person's own export, which no admin handles. The register itself is the audit:
 * the database records which admin decided and closed each request, and when.
 */

const KIND: Record<AdminSharedRackRequest["kind"], string> = {
  access: "Access (art. 15)",
  portability: "Portability (art. 20)",
  rectification: "Rectification (art. 16)",
  erasure: "Erasure (art. 17)",
  objection: "Objection (art. 21)",
  restriction: "Restriction (art. 18)",
};
const REASON: Record<(typeof SHARED_RACK_EXTENSION_REASONS)[number], string> = {
  complexity: "Complexity of the request",
  number_of_requests: "Number of requests",
};

const RESULT: Partial<
  Record<AdminSharedRackOutcome | "no_service_role" | "missing", [Tone, string]>
> = {
  opened: ["ok", "The request is registered. It is due a month after the day it was received."],
  verified: ["ok", "The person's identity is recorded as verified."],
  already_verified: ["neutral", "The identity was already recorded as verified."],
  extended: ["ok", "The deadline is extended. Tell the person why, within the first month."],
  already_extended: [
    "warn",
    "This request was already extended once; it cannot be extended again.",
  ],
  too_late: [
    "warn",
    "The first month has passed: a deadline can only be extended within a month of receipt. Answer the request now.",
  ],
  not_verified: ["warn", "Verify the person's identity before granting the request."],
  granted: [
    "ok",
    "Granted. Access and portability: tell the person to download their own export now (Profile › Export); close the request once they have it.",
  ],
  refused: [
    "ok",
    "Refused. Tell the person why, and that they may complain to the supervisory authority.",
  ],
  closed: ["ok", "Closed. Anything held for this request is applied now."],
  not_decided: ["warn", "Decide the request before closing it."],
  removed: [
    "ok",
    "The person is no longer a member of any shared rack. Their own bottles are untouched.",
  ],
  not_found: ["warn", "No account matches exactly what was typed (or the request is gone)."],
  invalid: ["warn", "That was not complete or not valid. Nothing was changed."],
  forbidden: ["danger", "The database did not accept this admin account. Nothing was changed."],
  missing: ["warn", "The shared racks database step (0066) is not applied here."],
  no_service_role: ["warn", "The service role is not configured on this server."],
};

const isResult = (v: unknown): v is keyof typeof RESULT =>
  typeof v === "string" &&
  ((ADMIN_SHARED_RACK_OUTCOMES as readonly string[]).includes(v) ||
    v === "no_service_role" ||
    v === "missing" ||
    v.startsWith("already_"));

export default async function PrivacyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getAdminSession();
  if (!session) notFound();
  const sp = await searchParams;
  const result = isResult(sp.result) ? RESULT[sp.result] : undefined;
  const typed = (await cookies()).get(PERSON_COOKIE)?.value ?? "";
  const person = typed && typed.length <= PERSON_MAX ? typed : null;
  const found = person ? await sharedRackRequests.find(session, person) : null;
  const now = new Date();
  const today = now.toISOString().slice(0, 10);

  return (
    <>
      <PageTitle
        title="Privacy requests"
        crumbs={[{ label: "System", href: "/admin/system" }, { label: "Privacy" }]}
        note="Requests about Shared Racks under the GDPR, from receipt to closing. Name the person exactly as their request does; you see their unfinished requests and deadlines, never their data. Access and portability are answered by their own export."
      />
      {result && (
        <Notice tone={result[0]} testId="privacy-message">
          {result[1]}
        </Notice>
      )}

      <Section
        title="Person"
        tag="Editable"
        note="Their exact account name (with or without @) or account id, as given in the request. Kept for 15 minutes on this page only."
      >
        <div className="flex flex-wrap items-end gap-2">
          {/* keyed by the person, so that clearing them empties the field (an uncontrolled field keeps its value) */}
          <form
            key={person ?? ""}
            action={lookUpPersonAction}
            className="flex flex-wrap items-end gap-2"
          >
            <label className="flex flex-col gap-1 text-small text-ink-2">
              Account name or id
              <input
                name="person"
                required
                maxLength={PERSON_MAX}
                autoComplete="off"
                defaultValue={person ?? ""}
                className={input}
                data-testid="privacy-person"
              />
            </label>
            <SubmitButton pending="Looking up…" className={button} testId="privacy-look-up">
              Look up
            </SubmitButton>
          </form>
          {person && (
            <form action={forgetPersonAction}>
              <SubmitButton pending="Clearing…" className={quiet} testId="privacy-clear">
                Clear
              </SubmitButton>
            </form>
          )}
        </div>
      </Section>

      {person && found === "missing" && (
        <Notice tone="warn" testId="privacy-unavailable">
          {RESULT.missing?.[1]}
        </Notice>
      )}
      {person && found === null && (
        <Notice tone="warn" testId="privacy-unavailable">
          {RESULT.no_service_role?.[1]}
        </Notice>
      )}
      {person && found && typeof found === "object" && found.outcome !== "found" && (
        <Notice tone="warn" testId="privacy-not-found">
          {RESULT[found.outcome]?.[1]}
        </Notice>
      )}
      {person && found && typeof found === "object" && found.outcome === "found" && (
        <>
          <Section
            title="Unfinished requests"
            note="Open and granted requests of this person. Closed and refused ones stay in the register for 24 months, for accountability, and are not shown."
          >
            {found.requests.length === 0 ? (
              <p className="text-small text-ink-2" data-testid="privacy-no-requests">
                No unfinished requests.
              </p>
            ) : (
              <ul className="grid gap-3" data-testid="privacy-requests">
                {found.requests.map((r) => (
                  <RequestCard key={r.id} r={r} now={now.getTime()} />
                ))}
              </ul>
            )}
          </Section>

          <Section
            title="Register a request"
            tag="Editable"
            note="For all of this person's shared racks. The deadline is a month after the day it was received."
          >
            <form action={openRequestAction} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-small text-ink-2">
                Right
                <select name="kind" required className={input} data-testid="privacy-kind">
                  {SHARED_RACK_REQUEST_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {KIND[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-small text-ink-2">
                Received on
                <input
                  type="date"
                  name="receivedOn"
                  required
                  max={today}
                  defaultValue={today}
                  className={input}
                  data-testid="privacy-received"
                />
              </label>
              <SubmitButton pending="Registering…" className={button} testId="privacy-open">
                Register
              </SubmitButton>
            </form>
          </Section>

          <Section
            title="Remove from every shared rack"
            tag="Editable"
            note="Only when the person asks to be taken out and cannot do it themselves, or when it is necessary. To the other members it reads as an ordinary departure. Their bottles stay theirs; full erasure of everything is the deletion of their account."
          >
            <form action={removePersonAction} className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-small text-ink-2">
                <input type="checkbox" name="confirm" value="remove" required />I have checked the
                reason and the person&apos;s identity
              </label>
              <SubmitButton pending="Removing…" className={smallDanger} testId="privacy-remove">
                Remove
              </SubmitButton>
            </form>
          </Section>
        </>
      )}
    </>
  );
}

function RequestCard({ r, now }: { r: AdminSharedRackRequest; now: number }) {
  const due = sharedRackRequestDue(r);
  const late = r.status === "open" && Date.parse(due) < now;
  return (
    <li
      className="rounded-[12px] bg-raised/70 p-3"
      data-testid="privacy-request"
      data-status={r.status}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-ink">{KIND[r.kind]}</span>
        <Pill tone={r.status === "granted" ? "ok" : late ? "danger" : "neutral"}>
          {r.status === "granted" ? "Granted" : late ? "Open · past due" : "Open"}
        </Pill>
        <Pill tone={r.identityVerified ? "ok" : "warn"}>
          {r.identityVerified ? "Identity verified" : "Identity not verified"}
        </Pill>
        {r.scope === "one_rack" && <Pill>One rack</Pill>}
      </div>
      <p className="mt-1 text-caption text-ink-2">
        Received {date(r.receivedAt)} · due {date(due)}
        {r.extendedTo && r.extensionReason ? ` (extended: ${REASON[r.extensionReason]})` : ""}
        {r.decidedAt ? ` · decided ${date(r.decidedAt)}` : ""}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {r.status === "open" && !r.identityVerified && (
          <form action={verifyIdentityAction}>
            <input type="hidden" name="request" value={r.id} />
            <SubmitButton pending="Saving…" className={small} testId="privacy-verify">
              Identity verified
            </SubmitButton>
          </form>
        )}
        {r.status === "open" && (
          <>
            <form action={decideRequestAction}>
              <input type="hidden" name="request" value={r.id} />
              <input type="hidden" name="decision" value="grant" />
              <SubmitButton pending="Granting…" className={small} testId="privacy-grant">
                Grant
              </SubmitButton>
            </form>
            <form action={decideRequestAction}>
              <input type="hidden" name="request" value={r.id} />
              <input type="hidden" name="decision" value="refuse" />
              <SubmitButton pending="Refusing…" className={smallDanger} testId="privacy-refuse">
                Refuse
              </SubmitButton>
            </form>
          </>
        )}
        {r.status === "open" && !r.extendedTo && (
          <form action={extendRequestAction} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="request" value={r.id} />
            <select name="reason" aria-label="Reason to extend" className={input}>
              {SHARED_RACK_EXTENSION_REASONS.map((x) => (
                <option key={x} value={x}>
                  {REASON[x]}
                </option>
              ))}
            </select>
            <select name="months" aria-label="By how many months" className={input}>
              <option value="1">1 month</option>
              <option value="2">2 months</option>
            </select>
            <SubmitButton pending="Extending…" className={small} testId="privacy-extend">
              Extend
            </SubmitButton>
          </form>
        )}
        {r.status === "granted" && (
          <form action={closeRequestAction}>
            <input type="hidden" name="request" value={r.id} />
            <SubmitButton pending="Closing…" className={small} testId="privacy-close">
              Close
            </SubmitButton>
          </form>
        )}
      </div>
    </li>
  );
}
