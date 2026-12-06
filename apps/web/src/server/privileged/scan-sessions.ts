import "server-only";
import type { ScanPlan } from "@cellr/domain";
import { logError } from "@/server/log";
import { createServiceClient } from "./client";
import { isMissingStep } from "./db-errors";

/**
 * Scan plans and batch sessions (migration 20261210000060), with the service role: people cannot start, fill or
 * close a session themselves, and cannot read or change their household's plan. Every call here names the person and
 * the household; both come from this request's verified session (server/services.ts), never from the client, and the
 * database checks again that the person belongs to the household.
 *
 * Each function answers what the database answered, as it is (server/scan-sessions/repository.ts reads it), or NULL
 * when there is nothing to ask: no service key in this deployment, or the migration has not been run yet. Any other
 * failure is thrown, so that a caller never mistakes "the database is down" for "there are no sessions here".
 * Logged with codes only: no id of a person, a household or a photo.
 */
type Raw = Promise<unknown | null>;

async function call(
  name:
    | "scan_plan_of"
    | "scan_session_start"
    | "scan_session_note"
    | "scan_session_record"
    | "scan_session_items"
    | "scan_session_complete",
  args: Record<string, unknown>,
): Raw {
  const db = createServiceClient();
  if (!db) return null;
  const { data, error } = await db.rpc(name, args as never);
  if (error) {
    if (isMissingStep(error, name)) return null;
    logError("scan_session_call_failed", error, { fn: name, code: error.code ?? null });
    throw error;
  }
  return data as unknown;
}

export const scanPlanOf = (householdId: string): Raw =>
  call("scan_plan_of", { p_household: householdId });

export const startScanSession = (input: {
  householdId: string;
  userId: string;
  policy: "open" | "premium";
  introAllowance: number;
}): Raw =>
  call("scan_session_start", {
    p_household: input.householdId,
    p_user: input.userId,
    p_policy: input.policy,
    p_intro_allowance: input.introAllowance,
  });

export interface SessionRef {
  sessionId: string;
  householdId: string;
  userId: string;
}

export const noteScanSession = (ref: SessionRef, item: string): Raw =>
  call("scan_session_note", {
    p_session: ref.sessionId,
    p_household: ref.householdId,
    p_user: ref.userId,
    p_item: item,
  });

/**
 * Settles a reading and, in the same database transaction, keeps its answer with the photo (`answer`: the stored
 * photo's id and what the scan answered), so the device can ask for it again instead of paying for a second reading.
 */
export const recordScanSession = (
  ref: SessionRef,
  item: string,
  kind: string,
  answer: { imageId: string; result: unknown } | null = null,
): Raw =>
  call("scan_session_record", {
    p_session: ref.sessionId,
    p_household: ref.householdId,
    p_user: ref.userId,
    p_item: item,
    p_kind: kind,
    p_image: answer?.imageId ?? null,
    p_result: answer?.result ?? null,
  });

/** The photos of a batch and the answer kept for each, for the person who started it. Reads only. */
export const itemsOfScanSession = (ref: SessionRef): Raw =>
  call("scan_session_items", {
    p_session: ref.sessionId,
    p_household: ref.householdId,
    p_user: ref.userId,
  });

export const completeScanSession = (ref: SessionRef, summary: Record<string, number>): Raw =>
  call("scan_session_complete", {
    p_session: ref.sessionId,
    p_household: ref.householdId,
    p_user: ref.userId,
    p_summary: summary,
  });

/**
 * Grants or takes away Premium for a household. Not called by any route or screen: it is here for an operator's
 * script or a future admin action, and so the one way a plan changes is written down in code. False when there is no
 * service key or the migration has not been run.
 */
export async function setScanPlan(householdId: string, plan: ScanPlan): Promise<boolean> {
  const db = createServiceClient();
  if (!db) return false;
  const { error } = await db.rpc("scan_plan_set", { p_household: householdId, p_plan: plan });
  if (error) {
    if (isMissingStep(error, "scan_plan_set")) return false;
    logError("scan_plan_set_failed", error, { code: error.code ?? null });
    throw error;
  }
  return true;
}
