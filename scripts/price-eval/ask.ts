import { planCall } from "@/server/ai/models";
import { costOf, estimateCost, priceOf } from "@/server/ai/pricing";
import type { LlmProvider } from "@/server/ai/types";
import type { AiEnv } from "@/server/env";
import type { Ledger } from "./ledger";
import type { Trace } from "./trace";
import { type Phase, requestFor } from "./versions";
import type { EvalWine } from "./wines";

/** An answer as it was saved: judged again as often as needed, for free. */
export interface Saved {
  id: string;
  phase: Phase;
  at: string;
  /** Why there is no answer, when the call was made and gave none (a time-out, cut off, no search); else null. */
  failed: string | null;
  answer: unknown;
  consulted: string[];
  webCalls: number;
  costMicro: number | null;
  latencyMs: number;
  /** What the provider's raw answer said about each web call. */
  trace: Trace | null;
}

/** This many failures in a row are no bad luck (a refused key, no credit): stop paying for them. */
const FAILURES_IN_A_ROW = 3;

/** The most one call is expected to cost, as the app itself holds it (with its room for long pages), before it is sent. */
export function reservationFor(env: AiEnv, phase: Phase, w: EvalWine): number {
  const request = requestFor(phase, w);
  const { model, maxOutputTokens } = planCall(env, request);
  if (!priceOf(model)) throw new Error(`No price is known for the model "${model}".`);
  return estimateCost({
    model,
    promptChars: request.system.length + request.user.length,
    images: 0,
    maxOutputTokens,
    webSearch: true,
    searches: request.maxSearches!,
  });
}

export type Ended =
  "done" | "ceiling" | "over its reservation" | "failures" | "the first call failed";

/**
 * These are the wine's result, like an answer: it is not asked a second time. A refused key, a busy provider or a lost
 * connection gave no result at all; that wine can still be asked, and until then counts as nothing found.
 */
const SAVED_FAILURES = new Set(["timeout", "invalid", "refused"]);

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
  /** What the last raw answer said (./trace.ts). */
  trace?: () => Trace | null;
  /** The HTTP status of the last answer, null when none came. */
  httpStatus?: () => number | null;
  now?: () => Date;
}): Promise<Ended> {
  const { env, provider, phase, wines, ledger, has, save, say } = options;
  const { now = () => new Date(), trace = () => null, httpStatus = () => null } = options;
  let failures = 0;
  let calls = 0;
  for (const w of wines) {
    if (has(phase, w.id)) continue;
    const held = ledger.reserve(`${phase} ${w.id}`, reservationFor(env, phase, w));
    if (!held) return "ceiling";
    const result = await provider.generateObject(requestFor(phase, w));
    calls += 1;
    const costMicro = costOf(result.usage).usdMicro;
    const within = held.settle(costMicro);
    failures = result.ok ? 0 : failures + 1;
    const seen = trace();
    // the app fails an answer without a completed search, or without a page from one, too
    const failed = !result.ok
      ? [result.kind, seen?.incomplete].filter(Boolean).join(", ")
      : result.consulted?.length
        ? null
        : "no search with a page";
    if (result.ok || SAVED_FAILURES.has(result.kind))
      save({
        id: w.id,
        phase,
        at: now().toISOString(),
        failed,
        answer: result.ok ? result.value : null,
        consulted: result.ok ? (result.consulted ?? []) : [],
        webCalls: result.usage.webSearchCalls ?? 0,
        costMicro,
        latencyMs: result.usage.latencyMs,
        trace: seen,
      });
    const seconds = Math.round(result.usage.latencyMs / 1000);
    say(
      `${w.id}: ${failed === null ? "answered" : `failed (${failed})`} in ${seconds} s; $${(ledger.spent() / 1e6).toFixed(3)} so far`,
    );
    if (!within) return "over its reservation";
    // a refused key or request looks like this, and the next call would only be refused as well
    if (calls === 1 && !result.ok) {
      say(`The first call failed: HTTP ${httpStatus() ?? "no answer"}. Nothing more is sent.`);
      return "the first call failed";
    }
    if (failures === FAILURES_IN_A_ROW) return "failures";
  }
  return "done";
}
