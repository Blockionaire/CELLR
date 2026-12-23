import "server-only";
import type { BlockedPerson, ContentReport } from "@cellr/domain";
import { mapDbError } from "@/server/db/errors";
import type { ServerCalls } from "@/server/privileged/server-calls";

/** Blocking and reporting, always as this request's person. "missing" = the database step (0086) is not taken yet. */
export interface SafetyRepository {
  blocked(): Promise<BlockedPerson[] | "missing">;
  /** false = nobody (any more) under that id. */
  block(userId: string): Promise<boolean | "missing">;
  unblock(userId: string): Promise<void | "missing">;
  /** false = nothing of someone else's that this person can see under that id. */
  report(report: ContentReport): Promise<boolean | "missing">;
}

/** Null for a database without 0086 (PostgREST or Postgres does not know the function); any other error is thrown. */
async function answer<T>(
  query: PromiseLike<{ data: T | null; error: { code?: string; message?: string } | null }>,
): Promise<{ data: T | null } | null> {
  const { data, error } = await query;
  if (error && (error.code === "PGRST202" || error.code === "42883")) return null;
  if (error) throw mapDbError(error);
  return { data };
}

export function createSafetyRepository(
  calls: Pick<
    ServerCalls,
    "blockPerson" | "unblockPerson" | "blockedPeople" | "submitContentReport"
  >,
): SafetyRepository {
  return {
    async blocked() {
      const found = await answer(calls.blockedPeople());
      if (!found) return "missing";
      return (found.data ?? []).map((p) => ({
        userId: p.user_id,
        handle: p.handle,
        displayName: p.display_name,
        friendCode: null, // never someone else's code (0079)
        blockedAt: p.blocked_at,
      }));
    },
    async block(userId) {
      const done = await answer(calls.blockPerson({ p_user: userId }));
      return done ? done.data === "blocked" : "missing";
    },
    async unblock(userId) {
      if (!(await answer(calls.unblockPerson({ p_user: userId })))) return "missing";
    },
    async report({ kind, id, reason, detail }) {
      const done = await answer(
        calls.submitContentReport({
          p_kind: kind,
          p_ref: id,
          p_reason: reason,
          ...(detail ? { p_detail: detail } : {}),
        }),
      );
      return done ? done.data === "received" : "missing";
    },
  };
}
