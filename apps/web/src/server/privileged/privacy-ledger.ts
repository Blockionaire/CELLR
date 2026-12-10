import "server-only";
import { z } from "zod";
import { PRL_ORIGINS } from "@cellr/domain";
import type { LedgerDb } from "@/server/privacy-ledger/ledger";
import type { AckRow, RelayDb, RelayWork } from "@/server/privacy-ledger/relay";
import { getLedgerConfig } from "@/server/privacy-ledger/settings";
import { createServiceClient } from "./client";

/**
 * The Privacy Recovery Ledger's database side (migration 0067), with the service role. Only ids and HMAC subjects
 * cross here; the HMAC key never reaches the database. Every function throws when the service role is missing: the
 * callers turn that into "try again later" (a destructive action) or a failed relay pass (retried by the cron).
 */

function client() {
  const db = createServiceClient();
  if (!db) throw new Error("privacy ledger: service role not configured");
  return db;
}
const failed = (what: string, e: { code?: string } | null) =>
  Object.assign(new Error(`privacy ledger ${what} failed`), { code: e?.code || "unknown" });

const AckSchema = z.object({
  actionId: z.string().uuid(),
  phase: z.enum(["intent", "commit", "failure"]),
  day: z.string(),
  kind: z.string().nullable().optional().default(null),
  ref: z.array(z.string()).nullable().optional().default(null),
  origin: z.enum(PRL_ORIGINS).nullable().optional().default(null),
});
const AcksSchema = z.array(AckSchema);
const WorkSchema = z.object({
  outbox: z.array(
    z.object({
      id: z.number().int(),
      kind: z.string(),
      ref: z.array(z.string()),
      actor: z.enum(["user", "service", "system"]),
      young: z.boolean(),
    }),
  ),
  pending: z.array(
    z.object({ actionId: z.string().uuid(), kind: z.string(), subject: z.string() }),
  ),
  recent: z.array(z.object({ kind: z.string(), subject: z.string() })),
  unshipped: AcksSchema,
});

export const ledgerDb: LedgerDb = {
  async pend(actionId, kind, subject, auth) {
    const { error } = await client().rpc("privacy_ledger_pend", {
      p_action: actionId,
      p_kind: kind,
      p_subject: subject,
      p_auth: auth,
    });
    if (error) throw failed("pend", error);
  },
  async close(actionId) {
    const { error } = await client().rpc("privacy_ledger_close", { p_action: actionId });
    if (error) throw failed("close", error);
  },
};

export const relayDb: RelayDb = {
  async work(limit): Promise<RelayWork> {
    const { data, error } = await client().rpc("privacy_ledger_relay_work", { p_limit: limit });
    if (error) throw failed("work", error);
    return WorkSchema.parse(data) as RelayWork;
  },
  async assign(rows): Promise<AckRow[]> {
    const { data, error } = await client().rpc("privacy_ledger_relay_assign", { p_rows: rows });
    if (error) throw failed("assign", error);
    return AcksSchema.parse(data) as AckRow[];
  },
  async timeouts(minutes): Promise<AckRow[]> {
    const { data, error } = await client().rpc("privacy_ledger_relay_timeouts", {
      p_minutes: minutes,
    });
    if (error) throw failed("timeouts", error);
    return AcksSchema.parse(data) as AckRow[];
  },
  async shipped(items) {
    const { error } = await client().rpc("privacy_ledger_shipped", { p_items: items });
    if (error) throw failed("shipped", error);
  },
  async sealReady(day) {
    const { data, error } = await client().rpc("privacy_ledger_seal_ready", { p_day: day });
    if (error) throw failed("seal_ready", error);
    return data === true;
  },
};

const GateSchema = z.object({
  held: z.boolean(),
  days: z.record(z.string(), z.number().int()),
  acked: z.array(z.string().uuid()),
  verifiedAgeSec: z.number().int().nullable(),
  overrideActive: z.boolean(),
});
export type GateRow = z.infer<typeof GateSchema>;

/**
 * The release gate's database side: the hold, commits acknowledged per day since `from`, which of `ids` are acked,
 * how long ago the gate was last verified open here (the heartbeat), and whether the owner's override is active.
 */
export async function readLedgerGate(from: string, ids: readonly string[]): Promise<GateRow> {
  const { data, error } = await client().rpc("privacy_ledger_gate", {
    p_from: from,
    p_ids: [...ids],
  });
  if (error) throw failed("gate", error);
  return GateSchema.parse(data);
}

/** The gate was verified open: the heartbeat (the database keeps at most one an hour, never on a held database). */
export async function markGateVerified(): Promise<void> {
  const { error } = await client().rpc("privacy_ledger_gate_verified");
  if (error) throw failed("gate_verified", error);
}

/** Deletion requests waiting for the ledger (the relay carries them out). */
export const deferredDeletions = {
  async due(limit: number): Promise<string[]> {
    const { data, error } = await client().rpc("privacy_ledger_deferred_due", { p_limit: limit });
    if (error) throw failed("deferred_due", error);
    return z.array(z.string().uuid()).parse(data ?? []);
  },
  async attempt(userId: string, blocked: boolean): Promise<void> {
    const { error } = await client().rpc("privacy_ledger_deferred_attempt", {
      p_user: userId,
      p_blocked: blocked,
    });
    if (error) throw failed("deferred_attempt", error);
  },
  /** People whose deletion request waits: the push jobs send them nothing. Empty when the ledger is not installed. */
  async users(): Promise<Set<string>> {
    if (!getLedgerConfig().enabled) return new Set();
    const db = createServiceClient();
    if (!db) return new Set();
    const { data, error } = await db.rpc("privacy_ledger_deferred_users");
    if (error) return new Set();
    return new Set(z.array(z.string()).parse(data ?? []));
  },
};

export const LedgerStatusSchema = z.object({
  held: z.boolean(),
  pendingOpen: z.number().int(),
  inDoubt: z.number().int(),
  outboxBacklog: z.number().int(),
  oldestBacklogSec: z.number().int(),
  unledgered24h: z.number().int(),
  system24h: z.number().int(),
  unshipped: z.number().int(),
  deferredWaiting: z.number().int(),
  deferredBlocked: z.number().int(),
  /** Shared Racks' tables exist without the ledger's capture trigger (0067 applied before 0066). */
  srUncaptured: z.boolean(),
  /** The owner's override for a ledger outage is active (the release gate may be open in degraded mode). */
  overrideActive: z.boolean(),
});
export type LedgerStatus = z.infer<typeof LedgerStatusSchema>;

/** Numbers for Health (no id, no subject). */
export async function readLedgerStatus(): Promise<LedgerStatus> {
  const { data, error } = await client().rpc("privacy_ledger_status");
  if (error) throw failed("status", error);
  return LedgerStatusSchema.parse(data);
}
