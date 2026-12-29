import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { HEALTH_PROBE_TIMEOUT_MS, summarizeHealth } from "@cellr/domain";
import { getCronSecret, getHealthEnv } from "@/server/env";
import { jsonResponse } from "@/server/http-response";
import { logWarn } from "@/server/log";
import { healthPort, type HealthPort } from "@/server/privileged/health";
import { PROBES } from "./catalogue";
import { reasonOf, withTimeout } from "./probes";
import { runHealthRound, type RoundResult } from "./round";

/**
 * The health monitor's four HTTP endpoints (System Intelligence sprint 2, ADR-002):
 *
 *   GET /api/health         PUBLIC liveness: {"status":"ok"} and nothing else. No database, no detail, no version.
 *                           Answers as long as the app runs; an external uptime check watches it.
 *   GET /api/health/ready   readiness for an external uptime provider, with CELLR_HEALTH_READY_TOKEN: one word
 *                           for the whole system from the stored measurements (no probe runs). 200 while the
 *                           monitor runs (at most late: one lost round) and every infrastructure check is
 *                           measured and not failed; 503 otherwise. 404 while no token is configured.
 *   GET /api/health/watch   /admin's warnings for an open sign-up, for an external uptime provider, with the same
 *                           CELLR_HEALTH_READY_TOKEN: one word from a stored measurement (no probe runs): 200
 *                           "quiet", 503 "look" (a warning is up: look at /admin) or 503 "unknown" (not measured
 *                           lately, the previous hour's codes or the spending unreadable). Plain: watch.activity
 *                           (monitor E); ?part=budget: watch.budget (monitor F, all AI spending). 404 while no token is configured, or for another part.
 *   GET /api/cron/health    runs one round, with CELLR_HEALTH_ROUND_SECRET (or CRON_SECRET when that is not set). Says whether it was recorded and how
 *                           many infrastructure checks failed; 503 when nothing could be recorded.
 *
 * None of them ever returns a component's name, a reason, an error message or a configuration value.
 */

/** The request shows `Bearer <secret>`. Both sides are hashed first, so neither time nor length gives anything away. */
function bearerMatches(request: Request, secret: string): boolean {
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(
    digest(request.headers.get("authorization") ?? ""),
    digest(`Bearer ${secret}`),
  );
}

/** A cron secret shorter than this is treated as not set: it would guard the probe round too weakly. */
export const MIN_CRON_SECRET_LENGTH = 16;

export function handleLiveness(): Response {
  return jsonResponse({ status: "ok" });
}

const ROUND_HTTP: Record<RoundResult["kind"], number> = {
  recorded: 200,
  skipped: 200,
  not_configured: 503,
  not_installed: 503,
  database_unreachable: 503,
  record_failed: 503,
};

export async function handleHealthCron(request: Request): Promise<Response> {
  // its own secret when one is set (the caller then cannot start other cron work); otherwise CRON_SECRET
  const shared = getCronSecret();
  const secret =
    getHealthEnv().roundSecret ??
    (shared && shared.length >= MIN_CRON_SECRET_LENGTH ? shared : null);
  if (!secret) return jsonResponse({ ok: false, reason: "not_configured" }, 503);
  if (!bearerMatches(request, secret)) return jsonResponse({ ok: false }, 401);
  const result = await runHealthRound("heartbeat");
  const body =
    result.kind === "recorded"
      ? {
          ok: true,
          recorded: true,
          outcome: result.outcome,
          failedInfrastructure: result.failedInfrastructure,
        }
      : result.kind === "skipped"
        ? // a round ran less than a minute ago: report what IT found, so a skipped heartbeat cannot hide a failure
          {
            ok: true,
            recorded: false,
            reason: "too_soon",
            failedInfrastructure: result.failedInfrastructure,
          }
        : { ok: false, recorded: false, reason: result.kind };
  return jsonResponse(body, ROUND_HTTP[result.kind]);
}

export async function handleReadiness(
  request: Request,
  // tests give these; the route gives neither
  { port: given, now = () => new Date() }: { port?: HealthPort | null; now?: () => Date } = {},
): Promise<Response> {
  const token = getHealthEnv().readyToken;
  if (!token) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!bearerMatches(request, token)) return jsonResponse({ status: "unauthorized" }, 401);
  const port = given !== undefined ? given : healthPort(HEALTH_PROBE_TIMEOUT_MS);
  if (!port) return jsonResponse({ status: "unknown", monitor: "not_configured" }, 503);
  try {
    const latest = await withTimeout(port.latest(), HEALTH_PROBE_TIMEOUT_MS);
    const o = summarizeHealth(PROBES, latest, [], now());
    const infra = o.probes.filter((p) => p.probe.kind === "infrastructure");
    const failed = infra.some((p) => p.status === "failed");
    // an infrastructure check without a current measurement is not "ok": we cannot vouch for it
    const unmeasured = infra.some((p) => p.status === "unknown");
    const degraded = infra.some((p) => p.status === "degraded");
    // "late" still counts: one lost or delayed round must not page anyone while every measurement is current
    // (HEALTH_STALE_SEC). Rounds that stay away turn it "stopped", and the dead man's switch alerts too.
    const running = o.monitor.state === "running" || o.monitor.state === "late";
    const status = failed
      ? "failed"
      : !running || unmeasured
        ? "unknown"
        : degraded
          ? "degraded"
          : "ok";
    return jsonResponse(
      { status, monitor: o.monitor.state },
      status === "ok" || status === "degraded" ? 200 : 503,
    );
  } catch (e) {
    logWarn("health_ready_unreadable", { reason: reasonOf(e) });
    return jsonResponse({ status: "unknown", monitor: "unreadable" }, 503);
  }
}

const WATCH_PART: Readonly<Record<string, string>> = {
  activity: "watch.activity",
  budget: "watch.budget",
};

/** The one word GET /api/health/watch answers, from the stored measurement of its part; nothing else is said. */
export async function handleWatch(
  request: Request,
  // tests give these; the route gives neither
  { port: given, now = () => new Date() }: { port?: HealthPort | null; now?: () => Date } = {},
): Promise<Response> {
  const token = getHealthEnv().readyToken;
  if (!token) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!bearerMatches(request, token)) return jsonResponse({ status: "unauthorized" }, 401);
  const part = new URL(request.url).searchParams.get("part") ?? "activity";
  const probe = Object.hasOwn(WATCH_PART, part) ? WATCH_PART[part] : undefined;
  if (!probe) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const port = given !== undefined ? given : healthPort(HEALTH_PROBE_TIMEOUT_MS);
  if (!port) return jsonResponse({ status: "unknown" }, 503);
  try {
    const latest = await withTimeout(port.latest(), HEALTH_PROBE_TIMEOUT_MS);
    const o = summarizeHealth(PROBES, latest, [], now());
    // stale or missing reads unknown (summarizeHealth): an alert, because quiet cannot be vouched for
    const watch = o.probes.find((p) => p.probe.id === probe)?.status ?? "unknown";
    if (watch === "failed") return jsonResponse({ status: "look" }, 503);
    if (watch === "unknown") return jsonResponse({ status: "unknown" }, 503);
    return jsonResponse({ status: "quiet" });
  } catch (e) {
    logWarn("health_watch_unreadable", { reason: reasonOf(e) });
    return jsonResponse({ status: "unknown" }, 503);
  }
}
