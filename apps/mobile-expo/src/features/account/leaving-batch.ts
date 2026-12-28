import type { BatchFlow } from "../../scan/batch";
import type { Left } from "../../scan/batch-kept";

/**
 * AN UNFINISHED BULK SCAN BELONGS TO ONE HOUSEHOLD (docs/mobile/KEPT-BATCH.md). Making another household active, and
 * leaving or deleting its own, ends it: the person is told before, with how many bottles it still holds, and it is
 * deleted when what they chose has gone through, not a moment earlier. When that fails, the batch is still there.
 */
export interface LeavingBatch {
  /** Null: nothing would be lost, or the iPhone did not say; then nothing is said and nothing deleted. */
  left: Left | null;
  /** To call once the household is left, before the app shows another one. Never rejects. */
  gone: () => Promise<void>;
}

export async function leavingBatch(
  batch: Pick<BatchFlow, "unfinished" | "abandon">,
  householdId: string | null,
): Promise<LeavingBatch> {
  const left = householdId ? await batch.unfinished(householdId).catch(() => null) : null;
  return {
    left,
    // what could not be deleted is never shown in the other household, and asked about there (kept-question.tsx)
    gone: async () => {
      if (left && householdId) await batch.abandon(householdId).catch(() => undefined);
    },
  };
}
