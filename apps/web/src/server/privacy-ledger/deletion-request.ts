import "server-only";
import { DomainError } from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { mapDbError } from "@/server/db/errors";

/**
 * "Deletion requested": the smallest alternative while the ledger cannot be written and an account deletion is
 * therefore refused. Nothing is deleted now; the registration (the person's own, as themselves) is carried out by the
 * relay as soon as the ledger answers again (privileged/privacy-ledger-deferred.ts), and meanwhile nothing is pushed
 * to them. The person can withdraw it until then. It lives only in the primary database until it is carried out (a
 * restore from a backup made before it loses it: ADR-001). Only offered while the ledger is on.
 */
export function createDeletionRequests(deps: { db: Db; email: string | null; enabled: boolean }) {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const typeIt = () => new DomainError("VALIDATION", "Type your email address exactly to confirm.");
  return {
    /**
     * Registers it. The typed address is checked here for a clear answer, and again by the database against the
     * person's own account (privacy_ledger_request_deletion), so a direct call cannot skip it. Registering again
     * changes nothing (a blocked request stays blocked).
     */
    async register(confirmEmail: string): Promise<{ registered: true }> {
      if (!deps.enabled) throw new DomainError("NOT_FOUND");
      if (!deps.email || !same(confirmEmail, deps.email)) throw typeIt();
      const { error } = await deps.db.rpc("privacy_ledger_request_deletion", {
        p_email: confirmEmail,
      });
      if (error?.code === "22023") throw typeIt();
      if (error) throw mapDbError(error);
      return { registered: true };
    },
    /** Withdraws it (waiting or blocked); nothing happens when there is none. */
    async withdraw(): Promise<{ withdrawn: boolean }> {
      if (!deps.enabled) throw new DomainError("NOT_FOUND");
      const { data, error } = await deps.db.rpc("privacy_ledger_withdraw_deletion");
      if (error) throw mapDbError(error);
      return { withdrawn: data === true };
    },
    async mine(): Promise<{ state: "waiting" | "blocked" | null }> {
      if (!deps.enabled) return { state: null };
      const { data, error } = await deps.db.rpc("privacy_ledger_my_deletion_request");
      if (error) throw mapDbError(error);
      return { state: data === "waiting" || data === "blocked" ? data : null };
    },
  };
}
