import "server-only";
import { DomainError } from "@cellr/domain";
import { logError, logWarn } from "@/server/log";
import { createServiceClient } from "./client";
import { isMissingFunction } from "./db-errors";

let warned = false;

/**
 * Counts one request for a sign-in code ("code") or one try of one ("check"), per visitor and per e-mail address
 * (`sign_in_budget`, migration 0092), before anything about the address is looked up: whoever is refused learns nothing
 * about it. RATE_LIMITED, with the seconds to wait (a quarter of an hour at most, unless a whole hour's or day's
 * budget is gone), when one is used up. The database keeps only salted hashes that last about a day.
 *
 * `source`: the visitor's address as the platform saw it (`clientSource`). Null when the server cannot know it, and the
 * same for "unknown" and "unreadable": the PIN gives those one shared bucket, but here that would let one missing header
 * keep everybody from a code. Only the address's own budget then applies.
 *
 * It fails OPEN, unlike the PIN's budget: a code still has Supabase Auth's own limits behind it, and without this count
 * people must still be able to sign in. Until the migration is applied that is one log line per server instance. Applied,
 * the database itself counts nothing until its clean-up job has run there once.
 */
export async function spendSignInBudget(
  step: "code" | "check",
  email: string,
  source: string | null,
): Promise<void> {
  const db = createServiceClient();
  if (!db) return;
  const { data, error } = await db.rpc("sign_in_budget", {
    p_step: step,
    p_email: email,
    p_source: source?.includes(":") ? source : "", // "v4:…" or "v6:…"
  });
  if (error) {
    if (!isMissingFunction(error)) logError("sign_in_budget_failed", error);
    else if (!warned) {
      warned = true;
      logWarn("sign_in_budget_missing", { reason: "migration_0092_not_applied" });
    }
    return;
  }
  const answer = data[0];
  if (answer?.allowed !== false) return;
  throw new DomainError("RATE_LIMITED", undefined, {
    retryable: true,
    limit: {
      name: step === "code" ? "sign_in_code" : "sign_in_check",
      ...LIMIT[step],
      retryAfterSeconds: answer.retry_after,
    },
  });
}

/** What one visitor may do for one address (migration 0092), as the answer names it. */
const LIMIT = {
  code: { max: 5, windowSeconds: 900 },
  check: { max: 10, windowSeconds: 900 },
} as const;
