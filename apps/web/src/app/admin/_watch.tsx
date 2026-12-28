import Link from "next/link";
import type { WatchWarning } from "@cellr/domain";
import type { adminOverview } from "@/server/admin/service";
import { Kpi, Kpis, Notice, Section, num, pct, usd } from "./_ui";

type Overview = Awaited<ReturnType<typeof adminOverview>>;
type Watch = Overview["watch"];
type PersonLimits = Overview["personLimits"];

/** What one person may use, in words: "$2 a day, $3 a month, after the first $4". */
export function personLimitText({ daily, monthly, start }: PersonLimits): string {
  const limits = [
    ...(daily === null ? [] : [`${usd(daily)} a day`]),
    ...(monthly === null ? [] : [`${usd(monthly)} a month`]),
  ];
  if (limits.length === 0) return "no limit set (AI_BUDGET_PERSON_DAILY_USD, …_MONTHLY_USD)";
  return limits.join(", ") + (start === null ? "" : `, after the first ${usd(start)}`);
}

const UNREADABLE: Record<"missing" | "failed" | "none", string> = {
  missing: "This needs 20270111000092_open_signup_guards.sql. Until then nothing is counted.",
  failed: "These numbers could not be read just now. The rest of this page is not affected.",
  none: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server, so there is nothing to read.",
};

/** What each warning says, and where to look. The thresholds are in packages/domain/src/admin.ts (WATCH). */
export function warningText(w: WatchWarning): { text: string; href: string; link: string } {
  const ai = { href: "/admin/ai", link: "Open AI & costs" };
  const users = { href: "/admin/users", link: "Open Users" };
  switch (w.kind) {
    case "budget-unset":
      return {
        text: "No total limit for the AI is set (AI_BUDGET_DAILY_USD, AI_BUDGET_MONTHLY_USD). With sign-up open, nothing stops the spending.",
        ...ai,
      };
    case "budget":
      return {
        text: `The AI has used ${pct(w.share)} of ${w.period === "day" ? "today's" : "this month's"} limit. When it is used up, everybody goes on without the AI until ${w.period === "day" ? "midnight UTC" : "the next month"}.`,
        ...ai,
      };
    case "not-counting":
      return {
        text: "Sign-in codes are not counted yet, and nobody is refused: the job that deletes the counts (sign-in-counts-purge) has not run on this database. It runs every hour, at 12 past.",
        href: "/admin/system/health",
        link: "Open System health",
      };
    case "codes":
      return {
        text: `Many sign-in codes: ${num(w.hour)} this hour, ${num(w.day)} in 24 hours, on the website alone. Check how many e-mails the plan still allows today: when they run out, nobody gets a code.`,
        ...users,
      };
    case "address":
      return {
        text: `${num(w.hour)} sign-in codes were asked for in one hour of the last day for one and the same e-mail address. Somebody may be bothering its owner. CELLR does not keep which address.`,
        ...users,
      };
    case "accounts":
      return {
        text: `Many new accounts: ${num(w.hour)} in the last hour, ${num(w.day)} in 24 hours. The week before it was about ${num(w.usual)} a day.`,
        ...users,
      };
    case "refused":
      return {
        text: `${num(w.day)} requests for a code, or tries of one, were refused in 24 hours. One person who mistypes gives a few; this many is more likely a script.`,
        ...users,
      };
  }
}

/** Is an open sign-up being abused? The warnings first, then the numbers behind them. */
export function SignUpWatch({ watch, personLimits }: { watch: Watch; personLimits: PersonLimits }) {
  if (!watch || typeof watch === "string")
    return (
      <Section title="Sign-up and spending">
        <Notice testId="sign-up-watch">{UNREADABLE[watch ?? "none"]}</Notice>
      </Section>
    );
  const { numbers: n, warnings } = watch;
  return (
    <Section
      title="Sign-up and spending"
      note="Numbers only: no address or name is kept for this. Codes and refusals are counted on the website; the iPhone app asks for its codes at Supabase directly, so those are not in here (its new accounts are)."
    >
      <div data-testid="sign-up-watch" data-warnings={warnings.length}>
        {warnings.length === 0 ? (
          <Notice tone="ok">Nothing unusual.</Notice>
        ) : (
          warnings.map((w) => {
            const { text, href, link } = warningText(w);
            return (
              <Notice key={w.kind === "budget" ? w.period : w.kind} tone="warn" className="mb-3">
                {text}{" "}
                <Link href={href} prefetch={false} className="font-medium underline">
                  {link}
                </Link>
              </Notice>
            );
          })
        )}
        <Kpis>
          <Kpi
            label="New accounts, 24 hours"
            value={num(n.accounts_24h)}
            hint={`${num(n.accounts_1h)} in the last hour · ${num(n.accounts_week_before)} in the week before`}
          />
          <Kpi
            label="Sign-in codes, 24 hours"
            value={n.counting ? num(n.codes_24h) : "Not counted"}
            hint={
              n.counting ? `${num(n.codes_1h)} this hour · website only` : "See the notice above"
            }
          />
          <Kpi
            label="Refused, 24 hours"
            value={n.counting ? num(n.refused_24h) : "Not counted"}
            hint="Codes asked for or tried too often · website only"
          />
          <Kpi
            label="Unfinished accounts"
            value={num(n.unfinished)}
            hint="Asked for a code more than 7 days ago and never signed in"
          />
          <Kpi
            label="AI today, busiest person"
            value={usd(n.ai_person_day)}
            hint={`Per person: ${personLimitText(personLimits)}`}
          />
          <Kpi
            label="AI this month, deleted accounts"
            value={usd(n.ai_deleted_month)}
            hint="What accounts that are gone had used. Much of it: accounts may be made again and again for a new start"
          />
          <Kpi
            label="AI calls never settled"
            value={num(n.holds_unsettled)}
            hint="Cut off or never written down, so the cost is not known. What was held still counts towards that person's start"
          />
          <Kpi
            label="AI spent outside the limits"
            value={usd(n.ai_no_hold_usd)}
            hint={`${num(n.ai_no_hold)} paid calls whose place in the budget was gone: in no day, month or total`}
          />
        </Kpis>
      </div>
    </Section>
  );
}
