import "server-only";
import type { AiEnv } from "@/server/env";
import type { AttemptGate } from "./consent";
import { createOpenAiProvider } from "./openai";
import type { LlmProvider } from "./types";

/**
 * EVALUATION ONLY: the gate of a provider that sends no person's data (the scan and Sommelier evaluations in
 * `scripts/`, the opt-in live test). Their photos and cellars are fixtures, so there is nobody whose consent could be
 * asked. The app never builds a provider this way: it uses `getLlmProvider(consent)` (./index.ts), bound to the
 * request's person, and `evaluation.test.ts` fails when anything under `src/` outside this folder imports this file
 * or `getEvaluationLlmProvider`.
 */
export const NO_PERSON_EVALUATION_ONLY: AttemptGate = async () => true;

/** The OpenAI provider for an evaluation (see `NO_PERSON_EVALUATION_ONLY`); never for a person's request. */
export function createEvaluationOpenAiProvider(
  env: AiEnv & { apiKey: string },
  fetcher: typeof fetch = fetch,
): LlmProvider {
  return createOpenAiProvider(env, fetcher, NO_PERSON_EVALUATION_ONLY);
}
