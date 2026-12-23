import "server-only";
import type { AiSpendClaims, AiSpendKey } from "@/server/privileged/ai-spend-claims";

/**
 * The spend claims as migration 0087 gives them out, in memory, for tests of the service: one holder per household,
 * vintage and kind, each with a token of its own. What the database itself guarantees (atomicity, membership, expiry)
 * is proven in supabase/tests/99_ai_spend_claim.test.sql and scripts/db-ai-spend-claim-concurrency.sh.
 */
export function memorySpendClaims(options: { seconds?: number } = {}) {
  const held = new Map<string, string>();
  const asked: AiSpendKey[] = [];
  const released: string[] = [];
  let tokens = 0;
  const nameOf = (key: AiSpendKey) => `${key.householdId}:${key.vintageId}:${key.kind}`;
  const claims: AiSpendClaims = {
    async claim(key) {
      asked.push(key);
      if (held.has(nameOf(key))) return { token: null };
      const token = `spend-${++tokens}`;
      held.set(nameOf(key), token);
      return { token, seconds: options.seconds ?? 300 };
    },
    async running(key) {
      return held.has(nameOf(key));
    },
    async release(key, token) {
      if (held.get(nameOf(key)) !== token) return;
      held.delete(nameOf(key));
      released.push(token);
    },
  };
  return { claims, held, asked, released };
}
