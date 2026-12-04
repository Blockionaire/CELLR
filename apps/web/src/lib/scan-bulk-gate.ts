import {
  parseIntroBatches,
  parseScanAllowance,
  type BulkPolicy,
  type ScanAllowanceOverrides,
} from "@cellr/domain";

/**
 * Who may scan a batch ("Bulk Scan") in this deployment, and how many paid label readings a person gets per hour
 * (Scanner 2.0). Read on the server only; the app asks through `getScanGate()` in src/server/env.ts. The rules these
 * settings feed are in packages/domain/src/scan-plan.ts; what they do and do not protect is written down in
 * docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md.
 *
 * FOUR SETTINGS:
 *   CELLR_BULK_SCAN                  who may start a batch:
 *     unset or empty                   "open": everyone, as before Scanner 2.0. Nothing changes for anyone.
 *     "open"                           the same, said out loud.
 *     "premium"                        Premium households, plus the intro allowance below.
 *     anything else                    "premium". Someone meant to restrict it and mistyped: a typo must not leave
 *                                      the door open (fail closed).
 *   CELLR_BULK_SCAN_INTRO_BATCHES    under "premium": how many batches a household without Premium may start for
 *                                    free. A whole number from 0 to 100; unset or nonsense is 0.
 *   CELLR_SCAN_ALLOWANCE_FREE        paid readings per hour for a person in a household without Premium,
 *   CELLR_SCAN_ALLOWANCE_PREMIUM     and with Premium. A whole number from 1 to 500; unset or nonsense keeps today's
 *                                    200 an hour. No value means "unlimited".
 *
 * None of these sells anything: a household only has Premium when someone with database access granted it.
 */
export type ScanGateEnv = Readonly<Record<string, string | undefined>>;

export interface ScanGate {
  policy: BulkPolicy;
  /** Free batches for a household without Premium (only read under the `premium` policy). */
  introAllowance: number;
  /** Configured readings per hour, per plan; a plan left out keeps the default. */
  allowances: ScanAllowanceOverrides;
}

/** The bulk policy alone. Unset is open (today's behaviour); a value nobody recognises is premium (fail closed). */
export function bulkPolicyIn(env: ScanGateEnv): BulkPolicy {
  const raw = (env.CELLR_BULK_SCAN ?? "").trim().toLowerCase();
  if (raw === "" || raw === "open") return "open";
  return "premium";
}

export function scanGateIn(env: ScanGateEnv): ScanGate {
  const free = parseScanAllowance(env.CELLR_SCAN_ALLOWANCE_FREE);
  const premium = parseScanAllowance(env.CELLR_SCAN_ALLOWANCE_PREMIUM);
  return Object.freeze({
    policy: bulkPolicyIn(env),
    introAllowance: parseIntroBatches(env.CELLR_BULK_SCAN_INTRO_BATCHES),
    allowances: Object.freeze({
      ...(free === undefined ? {} : { free }),
      ...(premium === undefined ? {} : { premium }),
    }),
  });
}
