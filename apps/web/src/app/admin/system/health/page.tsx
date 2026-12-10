import { notFound } from "next/navigation";
import {
  HEALTH_STATUS_LABEL,
  PROBE_KIND_LABEL,
  type HealthStatus,
  type ProbeHealth,
  type ProbeKind,
} from "@cellr/domain";
import {
  HEALTH_COLOR,
  HEALTH_GLYPH,
  age,
  headline,
  historyStrip,
  reasonText,
} from "@/features/admin/system/health-model";
import {
  adminArchitecture,
  adminHealth,
  adminHealthConfig,
  adminSharedRacksPrivacy,
  getAdminSession,
  type AdminSharedRacksPrivacyView,
} from "@/server/admin/service";
import { cn } from "@/ui/cn";
import { SubmitButton } from "@/features/admin/submit-button";
import { Notice, PageTitle, Pill, Section, Tab, link, quiet, type Tone } from "../../_ui";
import { measureNowAction } from "../actions";

export const dynamic = "force-dynamic";

/**
 * System › Health (System Intelligence sprint 2): what the monitor measured, judged now. Server-rendered, read with a
 * hard limit: when monitoring is down this page says so and the rest of the admin (and the map) is unaffected.
 * Missing or stale measurements read unknown, never healthy; every check says what it does not prove.
 */
const TONE: Record<HealthStatus, Tone> = {
  healthy: "ok",
  degraded: "warn",
  failed: "danger",
  unknown: "neutral",
};

const UNAVAILABLE = {
  not_installed:
    "The health database step (supabase/migrations/20261124000047_system_health.sql) has not been applied to this database, so nothing is measured or stored yet.",
  not_configured:
    "SUPABASE_SERVICE_ROLE_KEY is not configured on this server, so the monitor can neither measure nor read.",
  error:
    "The stored measurements could not be read. That can itself mean the database is in trouble.",
  timeout:
    "The stored measurements did not arrive within 4 seconds. That can itself mean the database is in trouble.",
} as const;

const MONITOR_TEXT = {
  running: "Running: rounds arrive on schedule.",
  late: "Late: the last round is older than one interval.",
  failing:
    "Failing: the newest round could not be recorded. The results below are older than they look; the database may refuse writes.",
  stopped:
    "Stopped: no round in the last 30 minutes. Every check below reads unknown until rounds come again.",
  never: "Never ran: no round has been recorded here yet.",
} as const;

/** What "Measure now" did, by the result's kind (the only thing the URL carries). Unknown kinds show nothing. */
const RESULT = {
  recorded: { tone: "ok", text: "Measured: the results below are new." },
  skipped: {
    tone: "warn",
    text: "Not measured: a round ran less than a minute ago. The results below are from it.",
  },
  not_configured: {
    tone: "warn",
    text: "Not measured: the service role is not configured on this server.",
  },
  not_installed: {
    tone: "warn",
    text: "Not measured: the health database step (migration 0047) is not applied here.",
  },
  database_unreachable: {
    tone: "danger",
    text: "Not measured: the database did not take the round. That is itself a failure to look into.",
  },
  record_failed: { tone: "danger", text: "Not measured: the results could not be stored." },
} as const satisfies Record<string, { tone: Tone; text: string }>;

/** What the list shows: everything, or one kind of result. "Problems" is failed or degraded. */
const SHOWS = ["all", "problems", "healthy", "unknown"] as const;
type Show = (typeof SHOWS)[number];
const SHOW_LABEL: Record<Show, string> = {
  all: "All",
  problems: "Problems",
  healthy: "Healthy",
  unknown: "Unknown",
};
const inShow = (show: Show, status: HealthStatus) =>
  show === "all" ||
  (show === "problems" ? status === "failed" || status === "degraded" : status === show);
/** Worst first, so a problem is never below a list of passing checks. */
const RANK: Record<HealthStatus, number> = { failed: 0, degraded: 1, unknown: 2, healthy: 3 };

const KIND_ORDER: readonly ProbeKind[] = [
  "monitor",
  "infrastructure",
  "job",
  "traffic",
  "delivery",
];

function Status({ status }: { status: HealthStatus }) {
  return (
    <Pill tone={TONE[status]}>
      <span aria-hidden="true" className="mr-1">
        {HEALTH_GLYPH[status]}
      </span>
      {HEALTH_STATUS_LABEL[status]}
    </Pill>
  );
}

export default async function AdminSystemHealthPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getAdminSession();
  if (!session) notFound();
  const params = await searchParams;
  const result =
    typeof params.result === "string" && Object.hasOwn(RESULT, params.result)
      ? RESULT[params.result as keyof typeof RESULT]
      : null;
  const show: Show =
    typeof params.show === "string" && (SHOWS as readonly string[]).includes(params.show)
      ? (params.show as Show)
      : "all";
  const [view, privacy] = await Promise.all([
    adminHealth(session),
    adminSharedRacksPrivacy(session),
  ]);
  const config = adminHealthConfig(session);
  const names = new Map(adminArchitecture(session).registry.components.map((c) => [c.id, c.name]));

  return (
    <>
      <PageTitle
        title="Health"
        crumbs={[{ label: "System", href: "/admin/system" }, { label: "Health" }]}
        note="What the monitor measured, judged now. A check proves only what it measures: a pass means that aspect answered, not that the feature works for people. Missing or old measurements show as unknown, never as healthy."
      >
        <form action={measureNowAction} className="w-full sm:w-auto">
          <SubmitButton
            pending="Measuring…"
            className={`${quiet} w-full sm:w-auto`}
            testId="measure-now"
          >
            Measure now
          </SubmitButton>
        </form>
      </PageTitle>
      {result && (
        <Notice tone={result.tone} testId="health-message">
          {result.text}
        </Notice>
      )}

      {view.state === "unavailable" ? (
        <Notice tone="warn" testId="health-unavailable">
          <p className="font-semibold text-ink">Health is not available</p>
          <p className="mt-1">{UNAVAILABLE[view.reason]}</p>
          <p className="mt-1">
            The architecture map and the rest of CELLR are not affected. The external heartbeat and
            uptime check (below) are what notice a full outage.
          </p>
        </Notice>
      ) : (
        <Board view={view} names={names} show={show} />
      )}

      <Section
        title="Outside CELLR: who notices a full outage"
        id="outside"
        tag="Read-only"
        note="This page runs inside CELLR, so it cannot report CELLR being down. These run outside it; their state is set in GitHub and the server's settings (OPERATIONS.md)."
      >
        <ul
          className="grid grid-cols-1 gap-2 text-small sm:grid-cols-2"
          data-testid="health-config"
        >
          <ConfigItem
            on={config.roundTrigger}
            title="Round trigger (/api/cron/health, every 10 min from outside)"
            yes={`This server accepts the trigger (${config.dedicatedRoundSecret ? "its own CELLR_HEALTH_ROUND_SECRET" : "the shared CRON_SECRET; a separate CELLR_HEALTH_ROUND_SECRET is recommended"}). Whether something calls it on time shows only as the monitor's state above.`}
            no="Neither CELLR_HEALTH_ROUND_SECRET nor a CRON_SECRET of 16+ characters is set: nothing can start rounds but Measure now."
          />
          <ConfigItem
            on={config.pingUrl}
            title="Dead man's switch (uptime provider)"
            yes="After every recorded round the monitor calls the configured URL; the provider alerts when the calls stop."
            no="Not configured (CELLR_HEALTH_PING_URL): nothing outside CELLR notices when rounds stop."
          />
          <ConfigItem
            on={config.readyToken}
            title="Readiness check (/api/health/ready)"
            yes="Open to an uptime provider with its token: one word, 503 when the monitor stopped or infrastructure failed."
            no="Not configured (CELLR_HEALTH_READY_TOKEN): the endpoint answers 404."
          />
          <ConfigItem
            on={config.github && config.vercel}
            title="CI and deployment status"
            yes="Read from GitHub and Vercel with read-only tokens."
            no={`Not configured${config.github ? " for Vercel" : config.vercel ? " for GitHub" : ""}: those checks read unknown.`}
          />
        </ul>
      </Section>

      <SharedRacksPrivacy view={privacy} />
    </>
  );
}

const PRIVACY_UNAVAILABLE = {
  not_installed:
    "Shared Racks (supabase/migrations/20261216000066_shared_racks.sql) is not applied to this database: there is nothing to retain.",
  not_configured:
    "SUPABASE_SERVICE_ROLE_KEY is not configured on this server, so the counts cannot be read.",
  timeout: "The counts did not arrive within 4 seconds.",
  error: "The counts could not be read.",
} as const;

const ATTENTION = {
  requests_past_due: "A privacy request is past its one-month answer date.",
  requests_granted_overdue:
    "A granted privacy request was not closed within 32 days of its decision: close it in System › Privacy.",
  retention_late: "The retention has not run in the last 3 hours (shared-racks-retention, hourly).",
  retention_behind: "The retention left work older than its period: see Overdue.",
} as const;

/**
 * Shared Racks privacy and retention (ADR-010 §15): counts only, never a name, an id or a rack's name. The runbook for
 * requests is docs/sprints/smart-cellar-3d/SHARED-RACKS-PRIVACY-ASSESSMENT.md; requests are handled in System › Privacy.
 */
function SharedRacksPrivacy({ view }: { view: AdminSharedRacksPrivacyView }) {
  return (
    <Section
      title="Shared Racks: privacy and retention"
      id="shared-racks-privacy"
      tag="Read-only"
      note="Whether the hourly retention runs and keeps up, and whether privacy requests are answered within their month. No names, ids or rack names are read here."
    >
      {view.state === "unavailable" ? (
        <p className="text-small text-ink-2" data-testid="shared-racks-privacy-unavailable">
          {PRIVACY_UNAVAILABLE[view.reason]}
        </p>
      ) : (
        <div data-testid="shared-racks-privacy" className="space-y-3 text-small">
          {view.attention.length > 0 ? (
            <ul className="space-y-1" data-testid="shared-racks-privacy-attention">
              {view.attention.map((a) => (
                <li key={a}>
                  <Pill tone={a === "requests_past_due" ? "danger" : "warn"}>Attention</Pill>{" "}
                  {ATTENTION[a]}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ink-2">Nothing needs attention.</p>
          )}
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Count
              label="Last run"
              value={
                view.ops.lastRun ? view.ops.lastRun.ranAt.slice(0, 16).replace("T", " ") : "never"
              }
            />
            <Count label="Runs (90 days)" value={view.ops.runs90d} />
            <Count label="Open requests" value={view.ops.requests.open} />
            <Count label="Past due" value={view.ops.requests.pastDue} />
            <Count
              label="Nearest due"
              value={
                view.ops.requests.nearestDue ? view.ops.requests.nearestDue.slice(0, 10) : "none"
              }
            />
            <Count label="Objections in effect" value={view.ops.requests.objections} />
            <Count label="Restrictions in effect" value={view.ops.requests.restrictions} />
            <Count label="Legal holds in force" value={view.ops.requests.holds.active} />
            <Count
              label="Oldest hold"
              value={
                view.ops.requests.holds.oldestDays === null
                  ? "none"
                  : `${view.ops.requests.holds.oldestDays} days`
              }
            />
            <Count
              label="Held without a break, 60+ days"
              value={view.ops.requests.holds.continuous.over60Days}
            />
            <Count
              label="Longest unbroken hold"
              value={
                view.ops.requests.holds.continuous.longestDays === null
                  ? "none"
                  : `${view.ops.requests.holds.continuous.longestDays} days`
              }
            />
            <Count
              label="Granted, not closed (32+ days)"
              value={view.ops.requests.grantedOverdue}
            />
            <Count
              label="Archived 12+ months with bottles"
              value={`${view.ops.archivedWithBottles.racks} (${view.ops.archivedWithBottles.bottles} bottles)`}
            />
          </dl>
          {view.ops.lastRun && (
            <p className="text-caption text-ink-2" data-testid="shared-racks-privacy-last-run">
              Last run: {view.ops.lastRun.invitations} invitations, {view.ops.lastRun.memberships}{" "}
              ended memberships and {view.ops.lastRun.racks} racks deleted;{" "}
              {view.ops.lastRun.historyLines} history lines anonymised;{" "}
              {view.ops.lastRun.racksSettled} racks settled; {view.ops.lastRun.requestsClosed}{" "}
              granted requests closed as their hold expired; {view.ops.lastRun.requests} privacy
              requests deleted.
            </p>
          )}
          <p className="text-caption text-ink-2" data-testid="shared-racks-privacy-overdue">
            Overdue (more than two days past their period): {view.ops.overdue.invitations}{" "}
            invitations, {view.ops.overdue.memberships} ended memberships,{" "}
            {view.ops.overdue.historyLines} history lines, {view.ops.overdue.racksUnsettled} empty
            archived racks not settled, {view.ops.overdue.racks} racks, {view.ops.overdue.requests}{" "}
            requests, {view.ops.overdue.departures} departures not yet cleared.
          </p>
        </div>
      )}
    </Section>
  );
}

function Count({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-[12px] bg-raised/70 px-3 py-2">
      <dt className="text-caption text-ink-2">{label}</dt>
      <dd className="font-semibold text-ink tnum">{value}</dd>
    </div>
  );
}

function ConfigItem({
  on,
  title,
  yes,
  no,
}: {
  on: boolean;
  title: string;
  yes: string;
  no: string;
}) {
  return (
    <li className="rounded-[14px] border border-hairline bg-surface p-3">
      <p className="flex items-center gap-2 font-semibold text-ink">
        <Pill tone={on ? "ok" : "neutral"}>{on ? "Configured" : "Not configured"}</Pill>
        {title}
      </p>
      <p className="mt-1 text-caption text-ink-2">{on ? yes : no}</p>
    </li>
  );
}

type Available = Extract<Awaited<ReturnType<typeof adminHealth>>, { state: "available" }>;

function Board({
  view,
  names,
  show,
}: {
  view: Available;
  names: ReadonlyMap<string, string>;
  show: Show;
}) {
  const o = view.overview;
  const now = new Date(o.now);
  const head = headline(o.counts);
  const measured = new Set(o.components.map((c) => c.componentId));
  const unmeasured = [...names].filter(([id]) => !measured.has(id));
  const problems = o.probes
    .filter((p) => p.status === "failed" || p.status === "degraded")
    .sort((a, b) => RANK[a.status] - RANK[b.status]);
  const count: Record<Show, number> = {
    all: o.probes.length,
    problems: problems.length,
    healthy: o.counts.healthy,
    unknown: o.counts.unknown,
  };
  return (
    <>
      <div
        className="mb-6 rounded-[18px] border border-hairline bg-surface p-4"
        data-testid="health-headline"
        data-status={head.status}
        data-monitor={o.monitor.state}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Status status={head.status} />
          <p className="text-title font-semibold text-ink">{head.text}</p>
        </div>
        <p
          className={cn(
            "mt-2 text-small",
            o.monitor.state === "running" ? "text-ink-2" : "font-medium text-peak-ink",
          )}
          data-testid="health-monitor"
        >
          Monitor: {MONITOR_TEXT[o.monitor.state]}
          {o.monitor.lastRound?.finishedAt &&
            ` Last round ${age(o.monitor.ageSec)} (${o.monitor.lastRound.trigger}${o.monitor.lastRound.outcome === "partial" ? ", some checks could not run" : ""}).`}
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-small sm:grid-cols-4">
          {(["failed", "degraded", "unknown", "healthy"] as const).map((s) => (
            <div
              key={s}
              className="flex items-center gap-2 rounded-[12px] bg-raised/70 px-3 py-2"
              data-count={s}
            >
              <span
                aria-hidden="true"
                className="grid size-5 shrink-0 place-items-center rounded-full text-[0.7rem] font-bold text-white"
                style={{ background: HEALTH_COLOR[s] }}
              >
                {HEALTH_GLYPH[s]}
              </span>
              <dt className="text-ink-2">{HEALTH_STATUS_LABEL[s]}</dt>
              <dd className="ml-auto font-semibold text-ink tnum">{o.counts[s]}</dd>
            </div>
          ))}
        </dl>
      </div>

      {problems.length > 0 && show === "all" && (
        <nav
          aria-label="Checks that need attention"
          className="mb-6 rounded-[14px] border border-fading-ink/30 bg-fading-bg/40 p-3"
          data-testid="health-problems"
        >
          <p className="px-1 text-small font-semibold text-ink">Needs attention</p>
          <ul className="mt-1">
            {problems.map((p) => (
              <li key={p.probe.id}>
                <a
                  href={`#probe-${p.probe.id}`}
                  className="flex min-h-11 items-center gap-2 rounded-[10px] px-1 text-small hover:bg-surface/70"
                >
                  <Status status={p.status} />
                  <span className="min-w-0 flex-1 font-medium text-ink">{p.probe.label}</span>
                  <span className="shrink-0 text-caption text-ink-2">{reasonText(p.reason)}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <nav
        aria-label="Show checks"
        className="mb-5 flex flex-wrap gap-2"
        data-testid="health-filter"
      >
        {SHOWS.map((s) => (
          <Tab
            key={s}
            href={s === "all" ? "/admin/system/health" : `/admin/system/health?show=${s}`}
            current={s === show}
            count={count[s]}
          >
            {SHOW_LABEL[s]}
          </Tab>
        ))}
      </nav>
      {show !== "all" && count[show] === 0 && (
        <p
          className="mb-6 rounded-[14px] border border-dashed border-hairline p-6 text-small text-ink-2"
          data-testid="health-filter-empty"
        >
          {show === "problems"
            ? "No check failed or is degraded right now. That is only what the checks measure; unknown checks are not counted as passing."
            : show === "healthy"
              ? "No check has a current, passing measurement."
              : "Every check has a current measurement."}
        </p>
      )}

      {KIND_ORDER.map((kind) => {
        const probes = o.probes
          .filter((p) => p.probe.kind === kind && inShow(show, p.status))
          .sort((a, b) => RANK[a.status] - RANK[b.status]);
        if (!probes.length) return null;
        return (
          <Section key={kind} title={PROBE_KIND_LABEL[kind]} id={`kind-${kind}`}>
            <ul className="space-y-2">
              {probes.map((p) => (
                <ProbeRow
                  key={p.probe.id}
                  p={p}
                  names={names}
                  strip={historyStrip(view.history, p.probe.id, now)}
                />
              ))}
            </ul>
          </Section>
        );
      })}

      <Section
        title="Components"
        id="components"
        note="A component is as healthy as the worst of its checks, and unknown when any of them has no current measurement."
      >
        <ul className="flex flex-wrap gap-2" data-testid="health-components">
          {o.components.map((c) => (
            <li
              key={c.componentId}
              data-component={c.componentId}
              data-status={c.status}
              className="flex items-center gap-2 rounded-full border border-hairline bg-surface px-3 py-1 text-small"
            >
              <Status status={c.status} />
              <span className="text-ink">{names.get(c.componentId) ?? c.componentId}</span>
            </li>
          ))}
        </ul>
        <details className="mt-3 text-small text-ink-2">
          <summary className="cursor-pointer font-medium text-ink">
            {unmeasured.length} components no check measures
          </summary>
          <p className="mt-2">
            They are not healthy or unhealthy here: nothing measures them. Their state shows only
            through the components they depend on.
          </p>
          <p className="mt-1">{unmeasured.map(([, n]) => n).join(" · ")}</p>
        </details>
        <p className="mt-3 text-small">
          <a href="/admin/system" className={link}>
            See them on the architecture map
          </a>
        </p>
      </Section>
    </>
  );
}

function ProbeRow({
  p,
  names,
  strip,
}: {
  p: ProbeHealth;
  names: ReadonlyMap<string, string>;
  strip: ReturnType<typeof historyStrip>;
}) {
  const facts = Object.entries(p.detail).filter(([, v]) => v !== null);
  return (
    <li
      id={`probe-${p.probe.id}`}
      className="scroll-mt-24 rounded-[14px] border border-hairline bg-surface p-3"
      data-probe={p.probe.id}
      data-status={p.status}
      data-reason={p.reason}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Status status={p.status} />
        <span className="font-semibold text-ink">{p.probe.label}</span>
        <span className="text-caption text-ink-2">{reasonText(p.reason)}</span>
        {p.measuredAt ? (
          <span className="text-caption text-ink-2 tnum sm:ml-auto">
            {p.latencyMs !== null && `${p.latencyMs} ms · `}
            measured {age(p.ageSec)}
            {p.status === "unknown" && p.lastStatus && p.reason === "stale"
              ? ` · last said ${HEALTH_STATUS_LABEL[p.lastStatus].toLowerCase()}`
              : ""}
          </span>
        ) : (
          <span className="text-caption text-ink-2 sm:ml-auto">no measurement</span>
        )}
      </div>
      <div
        className="mt-2 flex h-3 gap-px"
        role="img"
        aria-label={`Last 24 hours: ${strip.filter((s) => s.status === null).length} of ${strip.length} half-hours without a measurement`}
      >
        {strip.map((s) => (
          <span
            key={s.from}
            title={`${s.from.slice(11, 16)} UTC: ${s.status ? HEALTH_STATUS_LABEL[s.status] : "no measurement"}`}
            className={cn("flex-1 rounded-[2px]", !s.status && "border border-hairline")}
            style={s.status ? { background: HEALTH_COLOR[s.status] } : undefined}
          />
        ))}
      </div>
      <details className="mt-2 text-caption text-ink-2">
        <summary className="cursor-pointer py-2">
          Speaks for {p.probe.components.map((c) => names.get(c) ?? c).join(", ")}
          {facts.length > 0 &&
            ` · ${facts.map(([k, v]) => `${k} ${typeof v === "boolean" ? (v ? "yes" : "no") : v}`).join(", ")}`}
        </summary>
        <p className="mt-1">
          <span className="font-semibold text-ink">Proves:</span> {p.probe.proves}
        </p>
        <p className="mt-1">
          <span className="font-semibold text-ink">Does not prove:</span> {p.probe.doesNotProve}
        </p>
      </details>
    </li>
  );
}
