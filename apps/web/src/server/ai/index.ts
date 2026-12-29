import "server-only";
import { getAiEnv } from "@/server/env";
import { holdAiBudget, holdAiBudgetFor, releaseAiBudget } from "@/server/privileged/ai-budget";
import { budgetModeOf, withBudget } from "./budget";
import { attemptGate, withConsent, type ConsentCheck } from "./consent";
import { createEvaluationOpenAiProvider } from "./evaluation";
import { planCall } from "./models";
import { createOpenAiProvider } from "./openai";
import type { LlmProvider } from "./types";

/**
 * The configured AI for one person, or null when there is no key: callers then take their plain, no-AI path.
 * `consent` is that person's check (./consent.ts): it is asked before the budget and again before every request the
 * provider sends, so no call is made for them without a current consent for its purpose. Every call that may go
 * ahead goes through the AI budget: that person's share of the day and month, then the platform's (a no-op when neither is
 * configured). `userId` is the person `consent` is for, from the verified session. `keep` keeps work alive after the
 * response (the platform's `after`): the give-back of a hold that arrived too late (./budget.ts).
 */
export function getLlmProvider(
  consent: ConsentCheck,
  userId: string,
  keep?: (work: Promise<void>) => void,
): LlmProvider | null {
  const env = getAiEnv();
  if (!env.apiKey) return null;
  const gate = attemptGate(consent);
  return withConsent(
    withBudget(
      createOpenAiProvider({ ...env, apiKey: env.apiKey }, fetch, gate),
      (request) => planCall(env, request),
      (task, estimate, need) =>
        holdAiBudgetFor(
          userId,
          task,
          estimate,
          budgetModeOf(task) === "closed" || need?.person === true,
          need?.person === true,
        ),
      releaseAiBudget,
      keep,
    ),
    gate,
  );
}

/**
 * EVALUATION ONLY (scripts/scan-eval): the configured AI behind the platform budget, for fixtures that are nobody's
 * data, so with no person's consent to ask (./evaluation.ts). Never for a request of the app: that is `getLlmProvider`.
 */
export function getEvaluationLlmProvider(): LlmProvider | null {
  const env = getAiEnv();
  if (!env.apiKey) return null;
  return withBudget(
    createEvaluationOpenAiProvider({ ...env, apiKey: env.apiKey }),
    (request) => planCall(env, request),
    holdAiBudget,
    releaseAiBudget,
  );
}

export type { AiErrorKind, AiResult, AiUsage, LlmProvider } from "./types";
