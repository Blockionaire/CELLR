import { vercelProductionIn } from "./smart-cellar-release";
import { PRODUCTION_DATABASE_HOSTS, databaseAddressIn, hostOf } from "./smart-cellar-write-target";

/**
 * WHICH DEPLOYMENT MAY TALK TO WHICH DATABASE (preview isolation, owner decision 2026-12-13).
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
 * Production's address is known by name (PRODUCTION_DATABASE_HOSTS), but a name can only ever be refused in the
 * spellings someone thought of: a custom domain or a proxy in front of production is production too. So a build that
 * is not production does not ask "is this production?" but "is this a database known NOT to be production?": the
 * local stack, or an approved staging project (lib/staging-databases.ts, from the reviewed list the catalogue tools
 * use). Anything else fails closed.
 *
 * Three moments, three degrees of strictness:
 *
 *   - `next dev` (the development server; next.config.ts passes its phase): never the production database, whatever
 *     VERCEL and VERCEL_ENV say. Next loads `.env*` files before its configuration, so a file pulled from Vercel's
 *     Production environment brings production's markers along; on a development machine they prove nothing. Any
 *     other database is the developer's business: the local stack, staging, or a project of their own.
 *   - AT BUILD (next.config.ts, every other phase: `next build`, and `next start`): strict. A build that is not
 *     PROVEN to be a Vercel production build (lib/smart-cellar-release.ts: VERCEL "1", VERCEL_ENV "production",
 *     VERCEL_TARGET_ENV "production" or unset; and the deployment's own identity, VERCEL_DEPLOYMENT_ID or VERCEL_URL,
 *     which a pulled file does not carry) must have the local stack or an approved staging project. Production's
 *     address, another address and an address that cannot be read are refused. A refusal here fails the build: the
 *     deployment is never created, and whatever was live before stays live.
 *   - AT RUN TIME (lib/public-env.ts, the one place the address is read): only a deployment that SAYS it is not
 *     production is refused, and only for production's address or one that cannot be read. Missing markers are not
 *     judged here, on purpose. The two refusals do not cost the same: a strict check at build costs a failed
 *     deployment while the previous one keeps serving; a strict check while serving would cost production itself, for
 *     everyone, the moment a marker is absent where this code runs. The build already demanded the proof, and a
 *     deployment runs with the variables it was built with, so the strict check would add nothing on Vercel and could
 *     only ever take the real app down.
 *
 * The production address is a public identifier, not a secret (PRODUCTION_DATABASE_HOSTS). Messages name no value.
 */
export type IsolationEnv = Readonly<Record<string, string | undefined>>;

/**
 * What the configured database is.
 *   - `production`: one of PRODUCTION_DATABASE_HOSTS.
 *   - `staging`: an approved staging project (the hosts passed in, lib/staging-databases.ts). A positive match.
 *   - `local`: a loopback address, the local stack on this machine. A positive match.
 *   - `other`: an address that can be read and is none of these: a developer's own project, or a name that may well
 *     be production's under another spelling (a custom domain, a proxy). Never trusted outside production.
 *   - `unreadable`: an address is set, but no host can be read from it (not a URL, not http(s), credentials in it).
 *   - `unknown`: no address at all (unset, empty, or nothing but blank and invisible characters).
 */
export type DatabaseKind = "production" | "staging" | "local" | "other" | "unreadable" | "unknown";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * The host as DNS resolves it. A fully qualified name may end in a dot ("example.co." is "example.co"), and a URL
 * keeps that dot in its host: without this, production's address written with a trailing dot would not be recognised.
 */
function resolvedHostOf(url: string): string | null {
  const host = hostOf(url)?.replace(/\.+$/, "");
  return host ? host : null;
}

/**
 * The kind of database configured. `stagingHosts`: the approved staging projects' hosts (lib/staging-databases.ts).
 * The address is read the one way the clients are given it (`databaseAddressIn`, lib/smart-cellar-write-target.ts):
 * invisible characters around it cannot hide production from this judgement and then be trimmed away before the
 * clients connect.
 */
export function databaseKindIn(env: IsolationEnv, stagingHosts: readonly string[]): DatabaseKind {
  const address = databaseAddressIn(env);
  if (address === undefined) return "unknown";
  const host = resolvedHostOf(address);
  if (host === null) return "unreadable";
  // production first, as everywhere else: nothing can make it something else
  if (PRODUCTION_DATABASE_HOSTS.includes(host)) return "production";
  if (LOOPBACK.has(host)) return "local";
  return stagingHosts.includes(host) ? "staging" : "other";
}

/**
 * Why a deployment is refused.
 *   - `preview`: it says it is not production, and it has production's address.
 *   - `unmarked`: it has production's address, and nothing proves it is a Vercel production build.
 *   - `development`: a development server (or a build run as development) with production's address.
 *   - `unapproved`: not proven production, and its database is neither the local stack nor an approved staging project.
 *   - `unreadable`: not proven production, and its database address is set but cannot be read.
 */
export type IsolationReason = "preview" | "unmarked" | "development" | "unapproved" | "unreadable";

export type IsolationVerdict = { allowed: true } | { allowed: false; reason: IsolationReason };

const ALLOWED: IsolationVerdict = Object.freeze({ allowed: true });
const refuse = (reason: IsolationReason): IsolationVerdict => ({ allowed: false, reason });

/** Set to something other than blank. */
function filled(value: string | undefined): boolean {
  return value !== undefined && value.trim() !== "";
}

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

/**
 * Positive proof of a Vercel production BUILD: the production markers, the deployment's own identity, and not a
 * development run. `vercel env pull --environment=production` writes VERCEL "1" and VERCEL_ENV "production" into a
 * file, but not the identity of a deployment (which exists only once Vercel builds one), so such a file is no proof.
 */
export function vercelProductionBuildIn(env: IsolationEnv): boolean {
  if (!vercelProductionIn(env)) return false;
  if (env.NODE_ENV === "development") return false;
  return filled(env.VERCEL_DEPLOYMENT_ID) || filled(env.VERCEL_URL);
}

/**
 * `next dev`: never production's database, whatever the markers say; a database that cannot be read is refused too.
 * Everything else is the developer's business (the local stack, staging, a project of their own).
 */
export function developmentIsolationIn(
  env: IsolationEnv,
  stagingHosts: readonly string[],
): IsolationVerdict {
  const kind = databaseKindIn(env, stagingHosts);
  if (kind === "production") return refuse("development");
  if (kind === "unreadable") return refuse("unreadable");
  return ALLOWED;
}

/**
 * The strict judgement, for a build and for `next start` (both load next.config.ts): outside a proven Vercel
 * production build, only a positive match (the local stack, an approved staging project) is allowed.
 */
export function buildIsolationIn(
  env: IsolationEnv,
  stagingHosts: readonly string[],
): IsolationVerdict {
  const kind = databaseKindIn(env, stagingHosts);
  // a missing address is somebody else's error (the build has no secrets, and reaches no database with it)
  if (kind === "unknown") return ALLOWED;
  // production may be given any database: refusing it here could only cost the real app its release
  if (vercelProductionBuildIn(env)) return ALLOWED;
  if (kind === "local" || kind === "staging") return ALLOWED;
  if (kind === "production") {
    if (declaresNonProduction(env)) return refuse("preview");
    return refuse(env.NODE_ENV === "development" ? "development" : "unmarked");
  }
  return refuse(kind === "unreadable" ? "unreadable" : "unapproved");
}

/** What next.config.ts judges: the development server, or a build (`development` is its phase). */
export function configIsolationIn(
  env: IsolationEnv,
  { development, stagingHosts }: { development: boolean; stagingHosts: readonly string[] },
): IsolationVerdict {
  return development
    ? developmentIsolationIn(env, stagingHosts)
    : buildIsolationIn(env, stagingHosts);
}

/**
 * The judgement while serving: refuses only what declares itself not to be production, and only for production's
 * address or one that cannot be read. Production itself (which declares nothing else) is never refused here.
 */
export function runtimeIsolationIn(env: IsolationEnv): IsolationVerdict {
  if (!declaresNonProduction(env)) return ALLOWED;
  // staging is not told apart here: only production's address and an unreadable one are refused while serving
  const kind = databaseKindIn(env, []);
  if (kind === "production") return refuse("preview");
  if (kind === "unreadable") return refuse("unreadable");
  return ALLOWED;
}

const USE_ANOTHER =
  "Use the local stack or the staging project: docs/review-environment/PREVIEW-ISOLATION.md.";

const MESSAGES: Record<IsolationReason, string> = {
  preview:
    "Preview isolation: this deployment is not a production deployment, but it is configured with CELLR's " +
    "production database. Refused. Give the Preview environment the staging project's address and keys " +
    "(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY): " +
    "docs/review-environment/PREVIEW-ISOLATION.md.",
  unmarked:
    "Preview isolation: this build is configured with CELLR's production database, and nothing proves it is a " +
    "Vercel production build (VERCEL, VERCEL_ENV, and the deployment's own VERCEL_DEPLOYMENT_ID or VERCEL_URL, which " +
    "a file pulled from Vercel does not carry). Refused. " +
    USE_ANOTHER,
  development:
    "Preview isolation: this development server (or development build) is configured with CELLR's production " +
    "database. Refused, whatever VERCEL and VERCEL_ENV say: a development machine is never production. " +
    USE_ANOTHER,
  unapproved:
    "Preview isolation: this build is not a Vercel production build, and its database is neither the local stack " +
    "nor an approved staging project (scripts/catalog-tools/approved-targets.json). Refused: an address nobody " +
    "approved may be production's under another name. Give it the staging project's address, or approve another " +
    "staging project in a reviewed pull request: docs/review-environment/PREVIEW-ISOLATION.md.",
  unreadable:
    "Preview isolation: the database address (NEXT_PUBLIC_SUPABASE_URL) is set, but no host can be read from it " +
    "(a plain http(s) address, without credentials in it). Refused outside production. " +
    USE_ANOTHER,
};

export class PreviewIsolationError extends Error {
  readonly reason: IsolationReason;
  constructor(reason: IsolationReason) {
    super(MESSAGES[reason]);
    this.name = "PreviewIsolationError";
    this.reason = reason;
  }
}

function assertVerdict(verdict: IsolationVerdict): void {
  if (!verdict.allowed) throw new PreviewIsolationError(verdict.reason);
}

/**
 * Throws where the development server or a build may not be given this database (next.config.ts, which passes
 * whether its phase is the development server, and the approved staging projects' hosts).
 */
export function assertConfigIsolation(
  env: IsolationEnv,
  context: { development: boolean; stagingHosts: readonly string[] },
): void {
  assertVerdict(configIsolationIn(env, context));
}

/** Throws where a running deployment says it is not production and has production's (or an unreadable) address. */
export function assertRuntimeIsolation(env: IsolationEnv): void {
  assertVerdict(runtimeIsolationIn(env));
}

/**
 * The label a deployment shows so nobody mistakes it for the real thing: "staging" on an approved staging project,
 * and only there (a positive match: a database this app cannot name is never called staging, so production reached
 * under another name shows no label either). Nothing on production, nothing on the local stack (a developer knows
 * where they are, and the end-to-end pictures stay as they are).
 */
export function environmentLabelIn(
  env: IsolationEnv,
  stagingHosts: readonly string[],
): "staging" | null {
  return databaseKindIn(env, stagingHosts) === "staging" ? "staging" : null;
}
