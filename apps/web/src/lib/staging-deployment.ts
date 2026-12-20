import { databaseKindIn } from "./database-isolation";
import { vercelProductionIn } from "./smart-cellar-release";

/**
 * THE FIXED STAGING DEPLOYMENT (owner decision, 2026-12-20). Vercel Authentication guards every preview URL, so the
 * native app (apps/mobile-expo) cannot call one. On the free plan the one fixed staging address it can call is the
 * PRODUCTION target of a second Vercel project, `cellr-staging` (same repository, builds `main` only, previews
 * disabled; docs/TOOLS.md). Its deployments carry production's markers (VERCEL "1", VERCEL_ENV and
 * VERCEL_TARGET_ENV "production") while they are configured with the staging database.
 *
 * Such a deployment is a STAGING DEPLOYMENT, and the gates that tell a preview from production treat it as a preview
 * (each gate's file says whether it does), when BOTH hold:
 *
 *   1. it is a Vercel production deployment, exactly as lib/smart-cellar-release.ts recognises one (`vercelProductionIn`:
 *      never a preview, never a custom environment, never an unmarked build);
 *   2. the database it connects to (NEXT_PUBLIC_SUPABASE_URL, the server's own configuration, read the one way every
 *      judgement reads it) is an APPROVED STAGING PROJECT: one of the hosts passed in, which the app takes from the
 *      reviewed list in lib/staging-databases.ts and nowhere else. It is judged by `databaseKindIn`
 *      (lib/database-isolation.ts), which recognises production FIRST: a production host, in any spelling that code
 *      recognises (upper case, a trailing dot, invisible characters around it), is production and never staging.
 *
 * FAIL CLOSED. Anything else is not a staging deployment: production's own database, a database nobody approved
 * (production may hide behind another name), an address that cannot be read, no address, or no list of approved
 * hosts at all (the default where a caller passes none). Production's own behaviour does not depend on this file:
 * on production's database this answers false, and every gate decides as it did before.
 *
 * The hosts are a parameter, not an import, because lib/staging-databases.ts may be read by server/env.ts only (no
 * page may ship the staging project's name); server/env.ts passes them to the gates.
 */
export type StagingDeploymentEnv = Readonly<Record<string, string | undefined>>;

export function stagingDeploymentIn(
  env: StagingDeploymentEnv,
  stagingHosts: readonly string[],
): boolean {
  if (!vercelProductionIn(env)) return false;
  return databaseKindIn(env, stagingHosts) === "staging";
}
