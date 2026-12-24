import { planCall } from "@/server/ai/models";
import { costOf, estimateCost, priceOf } from "@/server/ai/pricing";
import type { LlmProvider } from "@/server/ai/types";
import type { AiEnv } from "@/server/env";
import type { Ledger } from "./ledger";
import { type Phase, requestFor } from "./versions";
import type { EvalWine } from "./wines";

/** An answer as it was saved: judged again as often as needed, for free. */
export interface Saved {
  id: string;
  phase: Phase;
  at: string;
  answer: unknown;
  consulted: string[];
  webCalls: number;
  costMicro: number | null;
}

/** On top of the app's own high estimate: pages that turn out longer than it counts on. */
const MARGIN = 1.25;
/** This many failures in a row are no bad luck (a refused key, no credit): stop paying for them. */
const FAILURES_IN_A_ROW = 3;

/** The most one call is expected to cost, held before it is sent. */
export function reservationFor(env: AiEnv, phase: Phase, w: EvalWine): number {
  const request = requestFor(phase, w);
  const { model, maxOutputTokens } = planCall(env, request);
  if (!priceOf(model)) throw new Error(`No price is known for the model "${model}".`);
  return Math.ceil(
    MARGIN *
      estimateCost({
        model,
        promptChars: request.system.length + request.user.length,
        images: 0,
        maxOutputTokens,
        webSearch: true,
        searches: request.maxSearches!,
      }),
  );
}

export type Ended = "done" | "ceiling" | "over its reservation" | "failures";

/** Asks one wine after another, each at most once, until they are done or the money is. */
export async function ask(options: {
  env: AiEnv;
  provider: LlmProvider;
  phase: Phase;
  wines: readonly EvalWine[];
  ledger: Ledger;
  has: (phase: Phase, id: string) => boolean;
  save: (answer: Saved) => void;
  say: (line: string) => void;
  now?: () => Date;
}): Promise<Ended> {
  const { env, provider, phase, wines, ledger, has, save, say, now = () => new Date() } = options;
  let failures = 0;
  for (const w of wines) {
    if (has(phase, w.id)) continue;
    const held = ledger.reserve(`${phase} ${w.id}`, reservationFor(env, phase, w));
    if (!held) return "ceiling";
    const result = await provider.generateObject(requestFor(phase, w));
    const costMicro = costOf(result.usage).usdMicro;
    const within = held.settle(costMicro);
    if (result.ok) {
      failures = 0;
      save({
        id: w.id,
        phase,
        at: now().toISOString(),
        answer: result.value,
        consulted: result.consulted ?? [],
        webCalls: result.usage.webSearchCalls ?? 0,
        costMicro,
      });
    } else failures += 1;
    say(
      `${w.id}: ${result.ok ? "answered" : `failed (${result.kind})`}; $${(ledger.spent() / 1e6).toFixed(3)} so far`,
    );
    if (!within) return "over its reservation";
    if (failures === FAILURES_IN_A_ROW) return "failures";
  }
  return "done";
}
