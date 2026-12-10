import "server-only";
import {
  AdminSharedRackRequestsSchema,
  AdminSharedRackStepSchema,
  SharedRacksPrivacyOpsSchema,
  type AdminSharedRackRequests,
  type AdminSharedRackStep,
  type SharedRackExtensionReason,
  type SharedRackRequestKind,
  type SharedRacksPrivacyOps,
} from "@cellr/domain";
import { assertAdmin, type AdminSession } from "@/server/admin/access";
import { createServiceClient } from "./client";
import { isMissingStep } from "./db-errors";

/**
 * Shared Racks privacy and retention, for System › Health (migration 20261216000066_shared_racks.sql, section 8): the
 * operator's counts from public.admin_shared_racks_privacy(), with the service role. Counts and two moments only: never
 * a name, an id or a rack's name (the schema is strict and refuses anything more).
 * "missing" = the migration is not applied here; null = no service role.
 */
export async function readSharedRacksPrivacy(
  session: AdminSession,
): Promise<SharedRacksPrivacyOps | "missing" | null> {
  assertAdmin(session);
  const db = createServiceClient();
  if (!db) return null;
  const { data, error } = await db.rpc("admin_shared_racks_privacy");
  if (error) {
    if (isMissingStep(error, "admin_shared_racks_privacy")) return "missing";
    throw Object.assign(new Error("admin_shared_racks_privacy failed"), {
      code: error.code || "unknown",
    });
  }
  return SharedRacksPrivacyOpsSchema.parse(data);
}

// ---- System › Privacy: handling a request about shared racks, without SQL (0066, section 9) -------------------------
// Every call takes the verified admin session again and passes the admin's OWN account id, which the database records
// on the request as who decided and who closed it. The person is named by what the admin typed (an exact handle or
// account id); the database answers that person's unfinished requests and nothing of their data. Access and
// portability are answered by the person's own export: no function here ever returns it.

type Rpc =
  | "admin_shared_rack_requests"
  | "admin_shared_rack_request_open"
  | "admin_shared_rack_request_verify"
  | "admin_shared_rack_request_extend"
  | "admin_shared_rack_request_decide"
  | "admin_shared_rack_request_close"
  | "admin_shared_rack_remove_person";

async function call(session: AdminSession, fn: Rpc, args: Record<string, unknown>) {
  assertAdmin(session);
  const db = createServiceClient();
  if (!db) return null;
  // (the argument names are checked by the database itself: the generated types know each function separately)
  const rpc = db.rpc.bind(db) as unknown as (
    f: Rpc,
    a: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
  const { data, error } = await rpc(fn, { p_admin: session.userId, ...args });
  if (error) {
    if (isMissingStep(error, fn)) return "missing" as const;
    throw Object.assign(new Error(`${fn} failed`), { code: error.code || "unknown" });
  }
  return data as unknown;
}

/** That person's requests that are not finished ("missing": 0066 is not applied here; null: no service role). */
export async function findSharedRackRequests(
  session: AdminSession,
  person: string,
): Promise<AdminSharedRackRequests | "missing" | null> {
  const data = await call(session, "admin_shared_rack_requests", { p_person: person });
  return data === null || data === "missing" ? data : AdminSharedRackRequestsSchema.parse(data);
}

const step = async (session: AdminSession, fn: Rpc, args: Record<string, unknown>) => {
  const data = await call(session, fn, args);
  return data === null || data === "missing" ? data : AdminSharedRackStepSchema.parse(data);
};

export type SharedRackStepResult = AdminSharedRackStep | "missing" | null;

/** A request received outside the app, registered for all of the person's shared racks. */
export const openSharedRackRequest = (
  session: AdminSession,
  person: string,
  kind: SharedRackRequestKind,
  receivedAt: Date,
): Promise<SharedRackStepResult> =>
  step(session, "admin_shared_rack_request_open", {
    p_person: person,
    p_kind: kind,
    p_received_at: receivedAt.toISOString(),
  });

export const verifySharedRackRequest = (session: AdminSession, request: string) =>
  step(session, "admin_shared_rack_request_verify", { p_request: request });

export const extendSharedRackRequest = (
  session: AdminSession,
  request: string,
  reason: SharedRackExtensionReason,
  months: 1 | 2,
) =>
  step(session, "admin_shared_rack_request_extend", {
    p_request: request,
    p_reason: reason,
    p_months: months,
  });

export const decideSharedRackRequest = (session: AdminSession, request: string, grant: boolean) =>
  step(session, "admin_shared_rack_request_decide", { p_request: request, p_grant: grant });

export const closeSharedRackRequest = (session: AdminSession, request: string) =>
  step(session, "admin_shared_rack_request_close", { p_request: request });

/** An operator's removal from every shared rack of the person: counts only. */
export const removeSharedRackPerson = (session: AdminSession, person: string) =>
  step(session, "admin_shared_rack_remove_person", { p_person: person });
