import type { Me } from "@cellr/domain";
import type { BatchFlow } from "../../scan/batch";
import type { Unfinished } from "../../scan/batch-kept";

/**
 * AN UNFINISHED BULK SCAN BELONGS TO ONE HOUSEHOLD (docs/mobile/KEPT-BATCH.md). Making another household active, and
 * leaving or deleting its own, ends it: the person is told before, with how many bottles it still holds, and it is
 * deleted when what they chose has gone through, not a moment earlier. When that fails, the batch is still there. Only
 * the batch they were told of goes: not one begun in the same household while the request was on its way.
 */
export interface LeavingBatch {
  /** Null: nothing would be lost, or the iPhone did not say; then nothing is said and nothing deleted. */
  left: Unfinished | null;
  /**
   * Makes another household active (`request`), and deletes the batch once the server said so. A request that fails
   * leaves it, and so does one that answers the same household as before (an invite code of the one that is active).
   */
  switching: <R extends { me: Pick<Me, "activeHouseholdId"> }>(
    request: () => Promise<R>,
  ) => Promise<R>;
  /** To call once the household is left or deleted, before the app shows another one. Never rejects. */
  gone: () => Promise<void>;
}

export async function leavingBatch(
  batch: Pick<BatchFlow, "unfinished" | "abandon">,
  householdId: string | null,
): Promise<LeavingBatch> {
  const left = householdId ? await batch.unfinished(householdId).catch(() => null) : null;
  // what could not be deleted is never shown in the other household, and asked about there (kept-question.tsx)
  const gone = async () => {
    if (left) await batch.abandon(left).catch(() => undefined);
  };
  return {
    left,
    gone,
    async switching(request) {
      const answer = await request();
      if (answer.me.activeHouseholdId !== householdId) await gone();
      return answer;
    },
  };
}

/**
 * The question before a household is left or another one made active, while a batch of it is unfinished. Without one it
 * goes on at once, unless it is `always` asked. One question at a time. `ask` calls `yes` when the person goes on, and
 * nothing when they cancel.
 */
export function createBatchWarning() {
  let asking = false;
  return async (of: {
    batch: Pick<BatchFlow, "unfinished" | "abandon">;
    householdId: string | null;
    /** The screen still stands, for the same person. */
    current: () => boolean;
    always: boolean;
    ask: (left: Unfinished | null, yes: () => void) => void;
    then: (batch: LeavingBatch) => void;
  }): Promise<void> => {
    if (asking) return;
    asking = true;
    const batch = await leavingBatch(of.batch, of.householdId);
    asking = false;
    if (!of.current()) return;
    if (!batch.left && !of.always) return of.then(batch);
    of.ask(batch.left, () => of.then(batch));
  };
}
