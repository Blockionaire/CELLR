import {
  AUDIT_PROBLEMS,
  auditLedger,
  classifyActions,
  dayOf,
  horizonDay,
  restorePointSafe,
  type ActionView,
  type Keyring,
  type LedgerAudit,
  type PrlKind,
  type StoredObject,
} from "@cellr/domain";

/**
 * What the ledger says a restore must do, and every reason it cannot be trusted. Pure: the CLI lists and fetches.
 *
 * Fail closed (the restored environment stays held) on: any audit problem (unreadable, second version, delete
 * marker, bad MAC, unknown kid, altered or truncated record, a missing or broken seal, an action that contradicts
 * itself), no seal at all without the old database, a held action (an unconfirmed admin decision, or an expired authorization without a
 * commit) that no operator has resolved, an action of a kind this code cannot replay, and, without the old database,
 * a restore point not after the horizon (42 days, or go-live when that is later).
 */

/**
 * Kinds this code replays (scripts/privacy-ledger/src/replay.ts). A kind added to PRL_KINDS without a replay stays
 * out of this list: its actions are then refused (unsupported_kind), never skipped.
 */
export const REPLAYABLE_KINDS: readonly PrlKind[] = [
  "account",
  "household",
  "household_stay",
  "file",
  "tasting",
  "review",
  "friendship",
  "push",
  "conversation",
  "submission",
  "rack_stay",
  "request",
  "consent_off",
  "consent_on",
];

export const REFUSALS = [
  ...AUDIT_PROBLEMS,
  "no_seal",
  "held_actions",
  "unsupported_kind",
  "restore_point_before_horizon",
  "acks_without_records",
] as const;
export type Refusal = (typeof REFUSALS)[number];

export interface Assessment {
  audit: LedgerAudit;
  actions: ActionView[];
  /** Actions a restore applies: committed, resolved "apply", or authorized by the person and not confirmed. */
  applicable: ActionView[];
  refusals: Partial<Record<Refusal, number>>;
  horizon: string;
  ok: boolean;
  counts: Record<string, number>;
}

export function assess(opts: {
  keyring: Keyring;
  objects: readonly StoredObject[];
  now: Date;
  /** The restored database's restore point. */
  restorePoint: Date;
  /** The old database is available as a second source (the horizon does not bind then). */
  withOldDb: boolean;
}): Assessment {
  const today = dayOf(opts.now);
  const audit = auditLedger(opts.keyring, opts.objects, today);
  const refusals: Partial<Record<Refusal, number>> = {};
  for (const p of AUDIT_PROBLEMS) if (audit.problems[p] > 0) refusals[p] = audit.problems[p];
  // no seal yet (the go-live day itself): nothing proves the ledger whole, so only the old database can vouch for it
  if (audit.seals.length === 0 && !opts.withOldDb) refusals.no_seal = 1;
  // as of today (the restore's day), never the ledger's newest day: an authorization that expired during an outage
  // is held for an operator, not applied
  const actions = [...classifyActions(audit.records, audit.resolutions, today).values()];
  const held = actions.filter((a) => a.state === "hold").length;
  if (held) refusals.held_actions = held;
  const applicable = actions.filter((a) => a.state === "apply" || a.state === "apply_unconfirmed");
  const unsupported = applicable.filter(
    (a) => !a.kind || !REPLAYABLE_KINDS.includes(a.kind),
  ).length;
  if (unsupported) refusals.unsupported_kind = unsupported;
  const horizon = horizonDay(today, audit.goLiveDay);
  if (!opts.withOldDb && !restorePointSafe(dayOf(opts.restorePoint), horizon))
    refusals.restore_point_before_horizon = 1;
  const counts: Record<string, number> = {};
  for (const a of actions) counts[`${a.state}`] = (counts[a.state] ?? 0) + 1;
  return {
    audit,
    actions,
    applicable,
    refusals,
    horizon,
    ok: Object.keys(refusals).length === 0,
    counts,
  };
}

/** Acks the restored database shipped (since the horizon) whose record the ledger does not have. */
export function acksWithoutRecords(
  acks: ReadonlyArray<{ actionId: string; phase: string; day: string }>,
  objects: readonly StoredObject[],
  horizon: string,
): number {
  const keys = new Set(objects.map((o) => o.key));
  return acks.filter((a) => a.day > horizon && !keys.has(`v1/${a.day}/${a.actionId}.${a.phase}`))
    .length;
}
