import type { HistoryItem } from "@cellr/domain";
import type { Place } from "../../api/cellar";
import { unsettled, type WriteState } from "../../api/write-runner";
import { knownOf } from "./errors";

/**
 * TAKING A BOTTLE OUT WITHOUT OPENING IT (`PATCH /bottles/:id { action: "remove", reason }`), for a mistake, a broken
 * bottle or a gift. The server keeps two of those apart: "removed" (a mistake, broken) and "gifted".
 *
 * The server takes a bottle out only while it is in the cellar, so a second request cannot take out another one. But
 * its refusal ("That bottle is no longer in the cellar.") does not say why the bottle is gone: the first try may have
 * gone through, or someone in the household opened it. So after an answer that was lost, History is read before
 * anything is sent again: it names every bottle that left, and how. If it cannot be read, nothing is sent.
 */

/** Why, as the server keeps it: "removed" is a mistake or a broken bottle, "gifted" was given away. */
export type OutReason = "removed" | "gifted";

export type Taken =
  /** Out for the chosen reason. `repeated`: the first try had gone through; nothing was sent again. */
  | { status: "out"; reason: OutReason; previous: Place; repeated: boolean }
  /** It had left the cellar some other way: opened, or taken out for the other reason. Nothing was changed. */
  | { status: "elsewhere"; was: HistoryItem["status"] };

export interface TakeOutBottle extends Place {
  id: string;
}

interface Look {
  /** Every bottle that left the cellar, newest first, straight from the server. */
  history(): Promise<{ items: readonly Pick<HistoryItem, "bottleId" | "status">[] }>;
}

/** What History says became of the bottle; null when it has not left the cellar. Sends nothing. */
export async function lookForOut(
  api: Look,
  bottle: TakeOutBottle,
  reason: OutReason,
): Promise<Taken | null> {
  const left = (await api.history()).items.find((item) => item.bottleId === bottle.id);
  if (!left) return null;
  if (left.status !== reason) return { status: "elsewhere", was: left.status };
  const { locationId, row, col } = bottle;
  return { status: "out", reason, previous: { locationId, row, col }, repeated: true };
}

export async function takeOut(
  api: Look & { remove(bottleId: string, reason: OutReason): Promise<{ previous: Place }> },
  bottle: TakeOutBottle,
  reason: OutReason,
  /** An earlier try may have gone through. */
  uncertain: boolean,
): Promise<Taken> {
  const look = () => lookForOut(api, bottle, reason);

  if (uncertain) {
    const found = await look();
    if (found) return found;
  }
  try {
    const { previous } = await api.remove(bottle.id, reason);
    return { status: "out", reason, previous, repeated: false };
  } catch (error) {
    // The first try can still have arrived between the look and this request: look once more.
    if (uncertain && knownOf(error) === "notInCellar") {
      const found = await look();
      if (found) return found;
    }
    throw error;
  }
}

/**
 * What the page still holds when the open sheet is opened again: a result to show, a try to go on with, or nothing.
 * A result is over once its Undo is done, or was tried and the bottle is listed again. A try that may have gone through
 * stays, also when the list was fetched again and no longer has its bottle: only trying again says that it is out and
 * offers Undo, and without it the next bottle would stand ready to be taken out as well.
 */
export function heldTakeOut(held: {
  done: { bottleId: string } | null;
  undo: WriteState<unknown>;
  write: WriteState<unknown>;
  bottles: readonly { id: string }[];
}): "result" | "try" | null {
  const { done, undo, write, bottles } = held;
  const back = undo.status !== "idle" && bottles.some((b) => b.id === done?.bottleId);
  if (done && undo.status !== "done" && !back) return "result";
  return unsettled(write) ? "try" : null;
}

/**
 * Which bottle the button takes out. While a try is on its way or may have gone through: that try's. After a refusal:
 * only one the person chose or tried that is still there, never the next in the list, since the list is fetched again
 * then. Else the chosen one, or the first, the easiest to reach.
 */
export function bottleToTakeOut<T extends { id: string }>(
  bottles: readonly T[],
  chosen: string | null,
  tried: T | null,
  write: WriteState<unknown>,
): T | null {
  if (unsettled(write) && tried) return tried;
  const own = bottles.find((b) => b.id === chosen);
  if (own) return own;
  if (write.status === "failed") return bottles.find((b) => b.id === tried?.id) ?? null;
  return bottles[0] ?? null;
}

/**
 * Whether a failed try still has its message on the sheet, for opening a bottle and for taking one out: a definite
 * refusal is about the bottle that was tried, so not beside another one the person chose since.
 */
export const failureShown = (
  write: WriteState<unknown>,
  tried: string | null,
  chosen: string | null,
  selected: string | null,
): boolean =>
  write.status === "failed" &&
  (write.uncertain || chosen === null || chosen !== selected || chosen === tried);
