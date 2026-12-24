import "server-only";
import { DomainError } from "@cellr/domain";
import { mapDbError } from "@/server/db/errors";
import { logError } from "@/server/log";
import { createServiceClient } from "./client";
import { aiNeedsDatabaseStep, isMissingFunction } from "./db-errors";

/** What a household pays the AI for, kept once per vintage: a value, or a wine profile. */
export type AiSpendKind = "value" | "profile";

/** One answer that may be paid for: whose, of which vintage, and what. */
export interface AiSpendKey {
  householdId: string;
  vintageId: string;
  kind: AiSpendKind;
}

/** `token` null: another request is paying for this answer now. Otherwise it is this one's, for `seconds`. */
export type AiSpendClaim = { token: string; seconds: number } | { token: null };

/** The claim cannot be asked, so nobody may spend: the AI is "away", and asking again later may work. */
const cannotAsk = () => new DomainError("AI_UNAVAILABLE", undefined, { retryable: true });

function client() {
  const db = createServiceClient();
  if (!db) throw cannotAsk();
  return db;
}

/**
 * A refusal of the person or the wine is said as what it is; everything else is logged and means: do not spend. With the
 * function missing (its migration was not applied) asking again does not help, and it says so; with the database away
 * it may.
 */
function refusal(event: string, error: { code?: string; message?: string }): DomainError {
  const known = mapDbError(error);
  if (known.code === "FORBIDDEN" && error.message === "not_a_member") return known;
  if (known.code === "NOT_FOUND" && error.message === "not_found") return known;
  logError(event, error, { code: error.code ?? null });
  return isMissingFunction(error) ? aiNeedsDatabaseStep() : cannotAsk();
}

/**
 * THE CLAIM THAT COMES BEFORE EVERY PAID PROFILE AND VALUATION (migration 0087): one request per household, vintage and
 * kind may pay at a time. Always for this request's verified person, whose membership the database checks again.
 *
 * It fails CLOSED: `claim` either answers, or throws and nothing may be spent. There is no "go ahead anyway".
 */
export function aiSpendClaims(userId: string) {
  const args = (key: AiSpendKey) => ({
    p_household_id: key.householdId,
    p_vintage_id: key.vintageId,
    p_kind: key.kind,
    // last, so no field of the key can ever name someone else
    p_actor: userId,
  });
  return {
    async claim(key: AiSpendKey): Promise<AiSpendClaim> {
      const { data, error } = await client().rpc("claim_ai_spend", args(key));
      if (error) throw refusal("ai_spend_claim_failed", error);
      const answer = data as { granted?: unknown; token?: unknown; seconds?: unknown } | null;
      if (answer?.granted === false) return { token: null };
      if (
        answer?.granted === true &&
        typeof answer.token === "string" &&
        typeof answer.seconds === "number" &&
        answer.seconds > 0
      )
        return { token: answer.token, seconds: answer.seconds };
      logError("ai_spend_claim_failed", new Error("unexpected answer"));
      throw cannotAsk();
    },

    /** Whether another request is still paying for this answer. */
    async running(key: AiSpendKey): Promise<boolean> {
      const { data, error } = await client().rpc("ai_spend_running", args(key));
      if (error) throw refusal("ai_spend_running_failed", error);
      return data === true;
    },

    /** Gives the claim back with its token. Never throws: a claim that cannot be given back expires by itself. */
    async release(key: AiSpendKey, token: string): Promise<void> {
      const db = createServiceClient();
      if (!db) return;
      const { error } = await db.rpc("release_ai_spend", {
        p_household_id: key.householdId,
        p_vintage_id: key.vintageId,
        p_kind: key.kind,
        p_token: token,
      });
      if (error) logError("ai_spend_release_failed", error, { code: error.code ?? null });
    },
  };
}
export type AiSpendClaims = ReturnType<typeof aiSpendClaims>;
