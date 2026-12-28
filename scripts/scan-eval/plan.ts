/** What a comparison fixed on its way, kept next to its answers: later steps may not quietly change it. */
export interface Plan {
  pilot: number[];
  /** The candidate as it was when the other photos were first read; null while it may still change. */
  frozen: string | null;
  /** The one limit of all runs, from the first request on. (Absent in a plan of before this was kept.) */
  limitUsd?: number;
  /** The answer key and the scoring as they were at that same moment, as hashes. */
  judged?: { key: string; scoring: string };
}

/** The plan with its limit, or null: another limit than the one it started with is refused. */
export const withLimit = (plan: Plan, limitUsd: number): Plan | null =>
  plan.limitUsd !== undefined && plan.limitUsd !== limitUsd ? null : { ...plan, limitUsd };

/**
 * What the report says about how it was judged. A key or a rule may be corrected after the other photos were read, but
 * never in silence: whoever reads the result has to know, and to ask for the outcome before and after.
 */
export function judgedNote(plan: Plan, now: NonNullable<Plan["judged"]>): string {
  if (plan.frozen === null) return "";
  if (!plan.judged)
    return "Not recorded: the answer key and the scoring as they were when the other photos were first read.";
  const changed = [
    ...(plan.judged.key === now.key ? [] : ["the answer key"]),
    ...(plan.judged.scoring === now.scoring ? [] : ["the scoring"]),
  ];
  return changed.length === 0
    ? "The answer key and the scoring are as they were when the other photos were first read."
    : `CHANGED since the other photos were first read: ${changed.join(" and ")}. Report the outcome before and after.`;
}
