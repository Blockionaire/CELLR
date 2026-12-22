import "server-only";
import { type AiConsentPurpose } from "@cellr/domain";
import type { AiResult, AiTask, GenerateObjectRequest, LlmProvider } from "./types";

/**
 * NO AI CALL WITHOUT THE PERSON'S CONSENT (WP3, migration 0082). Every provider a request gets is bound to the
 * request's verified person (`servicesFor(ctx)`), and asks, immediately before each attempt to reach the provider,
 * whether that person has a current consent for the purpose of the task:
 *
 * - before anything else, in front of the platform budget (`withConsent`, outermost): a refused call holds no budget
 *   and sends nothing;
 * - again before every request the provider itself makes (openai.ts: the first attempt and the one repair), so a
 *   withdrawal that lands while a call is under way stops the next attempt.
 *
 * It fails closed: no record, a withdrawn or outdated one, a record that cannot be read (a database error, the table
 * missing) and a check that throws all mean no. A refused call answers `{ ok: false, kind: "consent" }`; each feature
 * then takes its path without the AI (manual entry, the plain answer), and nothing retries it by itself.
 */

/** Which consent each task needs. The type makes the choice unavoidable for a new task. */
export const AI_TASK_PURPOSE: Readonly<Record<AiTask, AiConsentPurpose>> = {
  label_extraction: "wine",
  purchase_check: "wine",
  wine_insight: "wine",
  wine_valuation: "wine",
  sommelier_chat: "sommelier",
};

/** Asks the database, for the request's own person, whether they have a current consent for a purpose. */
export type ConsentCheck = (purpose: AiConsentPurpose) => Promise<boolean>;

/** The gate for one task: the check for its purpose, where anything but a plain `true` is no. */
export type AttemptGate = (task: AiTask) => Promise<boolean>;

export function attemptGate(check: ConsentCheck): AttemptGate {
  return async (task) => {
    const purpose = Object.hasOwn(AI_TASK_PURPOSE, task) ? AI_TASK_PURPOSE[task] : null;
    if (!purpose) return false;
    try {
      return (await check(purpose)) === true;
    } catch {
      return false;
    }
  };
}

/** The answer of a call the gate refused before anything was sent: no cost, no budget hold. */
export function refusedForConsent<T>(model: string): AiResult<T> {
  return {
    ok: false,
    kind: "consent",
    usage: { model, tokensIn: 0, tokensOut: 0, latencyMs: 0, notSent: true, reported: true },
  };
}

/**
 * A refused call that sent nothing and holds nothing: there is no usage to record (and the usage table has no
 * status for it). A refusal before the repair still records the first attempt, which was sent and paid for.
 */
export const sentNothing = (result: AiResult<unknown>): boolean =>
  !result.ok &&
  result.kind === "consent" &&
  result.usage.notSent === true &&
  result.usage.budgetHold === undefined;

/** The gate in front of a provider (in front of its budget too), and `mayUse` for the services' early checks. */
export function withConsent(provider: LlmProvider, gate: AttemptGate): LlmProvider {
  return {
    async generateObject<T>(request: GenerateObjectRequest<T>): Promise<AiResult<T>> {
      if (!(await gate(request.task))) return refusedForConsent<T>("");
      return provider.generateObject(request);
    },
    mayUse: gate,
  };
}
