import "server-only";
import { getAiEnv } from "@/server/env";
import { holdAiBudget } from "@/server/privileged/ai-budget";
import { withBudget } from "./budget";
import { attemptGate, withConsent, type ConsentCheck } from "./consent";
import { planCall } from "./models";
import { createOpenAiProvider } from "./openai";
import type { LlmProvider } from "./types";

/**
 * The configured AI for one person, or null when there is no key: callers then take their plain, no-AI path.
 * `consent` is that person's check (./consent.ts): it is asked before the budget and again before every request the
 * provider sends, so no call is made for them without a current consent for its purpose. Every call that may go
 * ahead goes through the platform-wide budget (a no-op when no budget is configured).
 */
export function getLlmProvider(consent: ConsentCheck): LlmProvider | null {
  const env = getAiEnv();
  if (!env.apiKey) return null;
  const gate = attemptGate(consent);
  return withConsent(
    withBudget(
      createOpenAiProvider({ ...env, apiKey: env.apiKey }, fetch, gate),
      (request) => planCall(env, request),
      holdAiBudget,
    ),
    gate,
  );
}

export type { AiErrorKind, AiResult, AiUsage, LlmProvider } from "./types";
