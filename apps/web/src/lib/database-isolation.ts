import { vercelProductionIn } from "./smart-cellar-release";
import { PRODUCTION_DATABASE_HOSTS, hostOf } from "./smart-cellar-write-target";

/**
 * WHICH DEPLOYMENT MAY TALK TO THE PRODUCTION DATABASE (preview isolation, owner decision 2026-12-13).
 *
 * The rule: CELLR's production database is served by a Vercel PRODUCTION deployment and by nothing else. A preview
 * (every pull request gets one), a custom environment, or a build nobody marked as production must be given another
 * database (staging, or the local stack), and refuses to exist when it is given production's.
 *
 * Why this is in code as well as in the hosted settings: the real separation is that production's keys are defined
 * for Vercel's Production environment only (docs/review-environment/PREVIEW-ISOLATION.md). That is a setting a person can get wrong
 * later (a variable ticked for "Preview" again, a new variable copied to every environment). This file makes that
 * mistake fail closed and visibly, instead of silently putting unreviewed branch code in front of people's cellars.
 *
 * What it cannot do: it judges the database ADDRESS this app is configured with. It cannot see which project a secret
 * key belongs to, and code on a branch can remove the check. It is the second lock, not the first.
 *
 * Two moments, two degrees of strictness:
 *
 *   - AT BUILD (next.config.ts): strict. The production address needs positive proof of a Vercel production
 *     deployment (lib/smart-cellar-release.ts: VERCEL "1", VERCEL_ENV "production", and VERCEL_TARGET_ENV
 *     "production" or unset). No markers at all is refused too. A refusal here fails the build: the deployment is
 *     never created, and whatever was live before stays live. The same file is loaded by `next dev`, and the same
 *     judgement holds there: a development machine is not a production deployment, so it works on the local stack
 *     or on staging and never on production (there is no exception and no switch for it).
 *   - AT RUN TIME (lib/public-env.ts, the one place the address is read): only a deployment that SAYS it is not
 *     production is refused. Missing markers are not judged here, on purpose. The two refusals do not cost the
 *     same: a strict check at build costs a failed deployment while the previous one keeps serving; a strict check
 *     while serving would cost production itself, for everyone, the moment a marker is absent where this code runs.
 *     The build already demanded the markers, and a deployment runs with the variables it was built with, so the
 *     strict check would add nothing on Vercel and could only ever take the real app down.
 *
 * The production address is a public identifier, not a secret (PRODUCTION_DATABASE_HOSTS). Messages name no value.
 */
export type IsolationEnv = Readonly<Record<string, string | undefined>>;

/** What the configured database is. `test` is a hosted database that is not production (staging). */
export type DatabaseKind = "production" | "test" | "local" | "unknown";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * The host as DNS resolves it. A fully qualified name may end in a dot ("example.co." is "example.co"), and a URL
 * keeps that dot in its host: without this, production's address written with a trailing dot would pass for a test
 * database. The list of production hosts is a deny-list, so every spelling of a host must meet it.
 */
function resolvedHostOf(url: string | undefined): string | null {
  const host = hostOf(url)?.replace(/\.+$/, "");
  return host ? host : null;
}

export function databaseKindIn(env: IsolationEnv): DatabaseKind {
  const host = resolvedHostOf(env.NEXT_PUBLIC_SUPABASE_URL);
  if (host === null) return "unknown";
  // production first, as everywhere else: nothing can make it something else
  if (PRODUCTION_DATABASE_HOSTS.includes(host)) return "production";
  return LOOPBACK.has(host) ? "local" : "test";
}

export type IsolationVerdict =
  | { allowed: true }
  /** `preview`: the deployment says it is not production. `unmarked`: nothing says it is production. */
  | { allowed: false; reason: "preview" | "unmarked" };

const ALLOWED: IsolationVerdict = Object.freeze({ allowed: true });

/** A marker that names an environment other than production. Unset, empty or blank names nothing. */
function namesNonProduction(value: string | undefined): boolean {
  const name = value?.trim();
  return name !== undefined && name !== "" && name !== "production";
}

/**
 * A Vercel deployment that itself says it is something other than production. An empty marker says nothing: the run
 * time check refuses on this alone, so a blank variable must never read as "not production" and take production down.
 * The strict build check does not depend on it, because it demands positive proof first.
 */
function declaresNonProduction(env: IsolationEnv): boolean {
  return namesNonProduction(env.VERCEL_ENV) || namesNonProduction(env.VERCEL_TARGET_ENV);
}

/** The strict judgement, for a build and for `next dev` (both load next.config.ts). */
export function buildIsolationIn(env: IsolationEnv): IsolationVerdict {
  if (databaseKindIn(env) !== "production") return ALLOWED;
  if (vercelProductionIn(env)) return ALLOWED;
  if (declaresNonProduction(env)) return { allowed: false, reason: "preview" };
  // everything else, `next dev` on a developer's machine included: nothing says this is production
  return { allowed: false, reason: "unmarked" };
}

/** The judgement while serving: refuses only what declares itself not to be production. */
export function runtimeIsolationIn(env: IsolationEnv): IsolationVerdict {
  if (databaseKindIn(env) !== "production") return ALLOWED;
  return declaresNonProduction(env) ? { allowed: false, reason: "preview" } : ALLOWED;
}

const MESSAGES = {
  preview:
    "Preview isolation: this deployment is not a production deployment, but it is configured with CELLR's " +
    "production database. Refused. Give the Preview environment the staging project's address and keys " +
    "(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY): " +
    "docs/review-environment/PREVIEW-ISOLATION.md.",
  unmarked:
    "Preview isolation: this build or development server is configured with CELLR's production database, and " +
    "nothing marks it as a Vercel production deployment (VERCEL, VERCEL_ENV). Refused. Use the local stack or " +
    "the staging project: docs/review-environment/PREVIEW-ISOLATION.md.",
} as const;

export class PreviewIsolationError extends Error {
  readonly reason: "preview" | "unmarked";
  constructor(reason: "preview" | "unmarked") {
    super(MESSAGES[reason]);
    this.name = "PreviewIsolationError";
    this.reason = reason;
  }
}

/** Throws where a build or a development server may not be given the production database (next.config.ts). */
export function assertBuildIsolation(env: IsolationEnv): void {
  const verdict = buildIsolationIn(env);
  if (!verdict.allowed) throw new PreviewIsolationError(verdict.reason);
}

/** Throws where a running deployment says it is not production and has the production database. */
export function assertRuntimeIsolation(env: IsolationEnv): void {
  const verdict = runtimeIsolationIn(env);
  if (!verdict.allowed) throw new PreviewIsolationError(verdict.reason);
}

/**
 * The label a deployment shows so nobody mistakes it for the real thing: "staging" on a hosted database that is not
 * production. Nothing on production, and nothing on the local stack (a developer knows where they are, and the
 * end-to-end pictures stay as they are).
 */
export function environmentLabelIn(env: IsolationEnv): "staging" | null {
  return databaseKindIn(env) === "test" ? "staging" : null;
}
