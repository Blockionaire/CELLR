import {
  checkValuation,
  type PriceMissReason,
  type RawValuation,
  RawValuationSchema,
  samePageKey,
  sizeUnsure,
} from "@cellr/domain";
import { valuationRequest } from "@/server/ai/prompts/valuation";
import type { GenerateObjectRequest } from "@/server/ai/types";
import type { EvalWine } from "./wines";

/** What the app asks for: the euro and Dutch, as most of its people. */
const PERSON = { currency: "EUR", language: "Dutch" } as const;

export type Phase = "old" | "new";

/** The answer as it came, checked only for its shape, so it can be judged again by any later check. */
const asItCame = (value: unknown): unknown => (RawValuationSchema.parse(value), value);

/**
 * What a round asks. "old" is the app's own question, limits included. There is no new prompt to ask now: the one that was
 * measured on 24 December 2026 failed and is not in the code any more; its saved answers can still be judged (README.md).
 * The next one to be measured goes here.
 */
export function requestFor(phase: Phase, w: EvalWine): GenerateObjectRequest<unknown> {
  if (phase === "new") throw new Error("There is no new prompt to ask.");
  return { ...valuationRequest({ ...w, ...PERSON }), parse: asItCame };
}

export interface Judged {
  kind: "value" | "other vintages" | "none";
  lowCents: number | null;
  highCents: number | null;
  reason: PriceMissReason | null;
  pages: string[];
  /** No page states the bottle size: shown with a warning, in no total. */
  sizeUnsure?: boolean;
}

export const NOTHING: Judged = {
  kind: "none",
  lowCents: null,
  highCents: null,
  reason: null,
  pages: [],
};

/** By the check the app has now. */
export function judgeNew(
  answer: unknown,
  consulted: readonly string[],
  year: number | null,
): Judged {
  const { valuation, otherVintages, reason } = checkValuation(
    RawValuationSchema.parse(answer),
    PERSON.currency,
    consulted,
    year,
  );
  const cents = otherVintages?.cents ?? null;
  return {
    kind: valuation ? "value" : otherVintages ? "other vintages" : "none",
    lowCents: valuation?.lowCents ?? cents,
    highCents: valuation?.highCents ?? cents,
    reason,
    pages: (valuation ?? otherVintages)?.sources.map((s) => s.url) ?? [],
    sizeUnsure: sizeUnsure(valuation?.sources ?? []),
  };
}

/** By the check before this change: a range from the model was required, and a stated 750 ml. */
export function judgeOld(
  answer: unknown,
  consulted: readonly string[],
  year: number | null,
): Judged {
  const raw = answer as RawValuation & { low?: number | null; high?: number | null };
  if (typeof raw.low !== "number" || typeof raw.high !== "number") return NOTHING;
  const seen = new Set(consulted.flatMap((u) => samePageKey(u) ?? []));
  const fitting = raw.sources.filter(
    (s) =>
      s.same_wine &&
      s.price !== null &&
      s.price > 0 &&
      s.bottle_ml === 750 &&
      s.vintage === year &&
      seen.has(samePageKey(s.url) ?? ""),
  );
  const cents = fitting.map((s) => Math.round(s.price! * 100));
  if (cents.length === 0) return NOTHING;
  const lowCents = Math.min(...cents);
  const highCents = Math.max(...cents);
  if (highCents > lowCents * 10) return NOTHING;
  return { kind: "value", lowCents, highCents, reason: null, pages: fitting.map((s) => s.url) };
}
