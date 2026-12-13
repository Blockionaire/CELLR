import { isAdminUser, parseAdminAllowlist } from "@cellr/domain";
import { internalPreviewIn } from "./smart-cellar-renderer-gate";
import { productionReleaseIn } from "./smart-cellar-release";
import { writeTargetIn } from "./smart-cellar-write-target";

/**
 * Whether the Shared Racks API (/api/v1/shared-racks, ADR-010) answers in this deployment FOR THIS PERSON, and whether
 * it may write. A gate of its own, decided on the server: nothing the browser holds opens it, and the database having
 * the shared-rack step (migration 0066) switches NOTHING on. Only this does.
 *
 * CELLR_SHARED_RACKS, read on the server only, must be exactly "1". Then it is OPEN in exactly two cases:
 *   1. INTERNAL PREVIEWS, for everyone signed in: `next dev` (NODE_ENV "development", unless the environment says it
 *      is production) and a Vercel PREVIEW deployment (VERCEL_ENV "preview", and no custom target environment).
 *      Writes need, in addition, a database known NOT to be production (lib/smart-cellar-write-target.ts: the local
 *      stack, or the isolated test database this deployment declares by name). A preview that shares the production
 *      database can at most read, and there the migration is not applied, so it reads "not set up".
 *   2. THE CLOSED PILOT ON PRODUCTION (owner decision 2026-12-06: first a closed pilot, then a separate GO), for the
 *      signed-in people named in CELLR_SHARED_RACKS_PILOT_USER_IDS ONLY, and only on the AUTHORIZED PRODUCTION RELEASE
 *      (lib/smart-cellar-release.ts: a Vercel production deployment that declares, exactly, the production database
 *      it connects to). The list is Supabase Auth user ids, comma-separated, at most 50, with the rules of every
 *      named-person list in CELLR (the admin list, the scanner beta: packages/domain admin.ts): unset, empty, or any
 *      entry that is not a user id makes the whole list EMPTY. There is no wildcard. Who asks is the person of the
 *      request, from their session on the server (never a value the browser sends). The release clause is what
 *      authorizes writing to that production database, as it is for Smart Cellar.
 *
 * CLOSED, whatever is set: everyone on production who is not on the list (every route answers 404, as if it did not
 * exist; no screen renders, requests or downloads anything of it), a production deployment that is not the authorized
 * release, a production build that carries no Vercel marker (it cannot be told what it is), a custom Vercel
 * environment, and anyone not signed in. With CELLR_SHARED_RACKS_PILOT_USER_IDS unset (as it is), production is
 * closed for everybody: merging this changes nothing there. Opening it for everyone is a separate owner GO and a
 * reviewed change of this file. ADR-010 §9.
 *
 * KILL SWITCH: unsetting CELLR_SHARED_RACKS closes it everywhere, the pilot included. Independent of every Smart
 * Cellar gate: none of them opens this, and this opens none of them (the pilot only reuses the release DECLARATION,
 * CELLR_SMART_CELLAR_PRODUCTION_DATABASE, to know that this is the authorized production deployment).
 */
export type SharedRacksEnv = Readonly<Record<string, string | undefined>>;

export interface SharedRacksAccess {
  /** The routes answer (reads). */
  open: boolean;
  /** The routes may change something. */
  writes: boolean;
}

export const SHARED_RACKS_CLOSED: SharedRacksAccess = Object.freeze({ open: false, writes: false });

/** The pilot's people (CELLR_SHARED_RACKS_PILOT_USER_IDS): fails closed, exactly like the admin and beta lists. */
export function sharedRacksPilotUsersIn(env: SharedRacksEnv): ReadonlySet<string> {
  return parseAdminAllowlist(env.CELLR_SHARED_RACKS_PILOT_USER_IDS);
}

/**
 * The rule, on an environment and the signed-in person handed to it (null: nobody is signed in). The app asks
 * through `getSharedRacksAccess(userId)` in src/server/env.ts, per request.
 */
export function sharedRacksAccessIn(
  env: SharedRacksEnv,
  userId: string | null | undefined,
): SharedRacksAccess {
  if (env.CELLR_SHARED_RACKS !== "1") return SHARED_RACKS_CLOSED;
  if (internalPreviewIn(env))
    return Object.freeze({ open: true, writes: writeTargetIn(env).verified });
  if (productionReleaseIn(env) && isAdminUser(userId, sharedRacksPilotUsersIn(env)))
    return Object.freeze({ open: true, writes: true });
  return SHARED_RACKS_CLOSED;
}
