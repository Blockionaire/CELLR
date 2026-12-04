import { isAdminUser, parseAdminAllowlist } from "./admin";
import type { FeatureFlags } from "./features";

/**
 * THE SCANNER BETA (C5, `docs/sprints/ratings/C5-OWNER-CHECKLIST.md` §7). `CELLR_FEATURES` switches the scanner for
 * everyone in a deployment. The beta turns the new scanner on for a few named people in production while everyone
 * else keeps the scanner they have. It is not a flag platform: two settings, both read only on the server.
 *
 *   CELLR_SCAN_BETA_USER_IDS   Supabase Auth user ids, comma-separated, at most 50. Fails closed like the admin list:
 *                              unset, empty, or any entry that is not a user id makes the whole list empty.
 *   CELLR_SCAN_BETA            which scanner switches those people get: `scan_resolver`, optionally with
 *                              `scan_record_text`. Any other name is ignored, and `scan_record_text` without
 *                              `scan_resolver` gives nothing (the same rule as CELLR_FEATURES).
 *
 * Both are needed: an id list without switches turns nothing on, and so do switches without an id list. The beta only
 * adds: a switch the deployment already has stays on for everyone. Undo: remove either setting and redeploy.
 */
export type ScanSwitch = "scan_resolver" | "scan_record_text";

export interface ScanBeta {
  readonly users: ReadonlySet<string>;
  readonly switches: ReadonlySet<ScanSwitch>;
}

export const NO_SCAN_BETA: ScanBeta = Object.freeze({
  users: new Set<string>(),
  switches: new Set<ScanSwitch>(),
});

export function parseScanBeta(
  userIds: string | null | undefined,
  switches: string | null | undefined,
): ScanBeta {
  const users = parseAdminAllowlist(userIds);
  const names = new Set(
    (switches ?? "")
      .slice(0, 200)
      .split(",")
      .map((s) => s.trim().toLowerCase()),
  );
  const resolver = names.has("scan_resolver");
  const on = new Set<ScanSwitch>();
  if (resolver) on.add("scan_resolver");
  if (resolver && names.has("scan_record_text")) on.add("scan_record_text");
  if (users.size === 0 || on.size === 0) return NO_SCAN_BETA;
  return Object.freeze({ users, switches: on });
}

/** The scanner switches for one signed-in person: the deployment's, plus the beta's when they are on its list. */
export function scanSwitchesFor(
  flags: FeatureFlags,
  userId: string | null | undefined,
  beta: ScanBeta,
): Readonly<Record<ScanSwitch, boolean>> {
  const inBeta = isAdminUser(userId, beta.users);
  const resolver = flags.scan_resolver || (inBeta && beta.switches.has("scan_resolver"));
  const recordText =
    resolver && (flags.scan_record_text || (inBeta && beta.switches.has("scan_record_text")));
  return Object.freeze({ scan_resolver: resolver, scan_record_text: recordText });
}
