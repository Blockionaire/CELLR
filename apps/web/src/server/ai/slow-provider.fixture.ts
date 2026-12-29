import "server-only";
import type { AiEnv } from "@/server/env";
import { withBudget } from "./budget";
import { withConsent } from "./consent";
import { planCall } from "./models";
import { createOpenAiProvider } from "./openai";

/**
 * TESTS ONLY: the app's own provider (consent, then the budget, then the model, as `getLlmProvider` stacks them) on a
 * clock the test holds, where each step takes the time it is given. The answers are the model's, in order.
 */
export function slowProvider(took: {
  /** The hold in the budget. */
  hold?: number;
  /** Each request to the model. */
  answer?: number;
  /** Each consent check right before a request, in order (0 when there are no more). */
  consent?: number[];
  answers?: unknown[];
}) {
  const clock = { t: 0 };
  let sent = 0;
  const env: AiEnv & { apiKey: string } = {
    apiKey: "sk-test",
    baseUrl: "https://ai.example/v1",
    visionModel: "gpt-5.4-mini",
    chatModel: "gpt-5.4-mini",
    adviceModel: "gpt-5.4-mini",
    reasoningEffort: "none",
  };
  const answers = [...(took.answers ?? [])];
  const consent = [...(took.consent ?? [])];
  const fetcher = (async () => {
    sent += 1;
    clock.t += took.answer ?? 0;
    return Response.json({
      choices: [{ message: { content: JSON.stringify(answers.shift()) } }],
      usage: { prompt_tokens: 900, completion_tokens: 60 },
    });
  }) as unknown as typeof fetch;
  const llm = withConsent(
    withBudget(
      createOpenAiProvider(env, fetcher, async () => {
        clock.t += consent.shift() ?? 0;
        return true;
      }),
      (request) => planCall(env, request),
      async () => {
        clock.t += took.hold ?? 0;
        return "hold-1";
      },
    ),
    async () => true,
  );
  return { llm, clock, sent: () => sent };
}
