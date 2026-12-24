import type { HistoryItem } from "@cellr/domain";
import type { Place } from "../../api/cellar";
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

export async function takeOut(
  api: {
    remove(bottleId: string, reason: OutReason): Promise<{ previous: Place }>;
    /** Every bottle that left the cellar, newest first, straight from the server. */
    history(): Promise<{ items: readonly Pick<HistoryItem, "bottleId" | "status">[] }>;
  },
  bottle: TakeOutBottle,
  reason: OutReason,
  /** An earlier try may have gone through. */
  uncertain: boolean,
): Promise<Taken> {
  const look = async (): Promise<Taken | null> => {
    const left = (await api.history()).items.find((item) => item.bottleId === bottle.id);
    if (!left) return null;
    if (left.status !== reason) return { status: "elsewhere", was: left.status };
    const { locationId, row, col } = bottle;
    return { status: "out", reason, previous: { locationId, row, col }, repeated: true };
  };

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
