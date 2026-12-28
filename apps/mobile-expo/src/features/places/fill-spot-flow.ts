import type { PlacedBottle, RackView } from "@cellr/domain";
import type { Spot } from "../../api/bottles";
import { outcomeOf, type SpotNow, type Target } from "./fill-spot";
import { moveFailure, type WriteResult } from "./writes";

/**
 * THE SHEET OF AN EMPTY SPOT, as far as it moves: what it shows, and what one tap on a bottle does. Plain TypeScript, so
 * its test drives it with the app's own client and write runner (fill-spot-flow.test.ts); the screen is
 * fill-spot-sheet.tsx.
 */

/** What the sheet shows. Only `choose` offers anything. */
export type SheetShows =
  | { kind: "reading" }
  | { kind: "gone" }
  /** The bottle that was sent lies here: for the moment before the sheet goes, or after an answer that was lost. */
  | { kind: "placed" }
  | { kind: "taken"; bottle: PlacedBottle }
  | { kind: "offline" }
  | { kind: "choose" };

export function sheetShows(
  now: SpotNow | null,
  { offline, tried }: { offline: boolean; tried: string | null },
): SheetShows {
  if (!now) return { kind: "reading" };
  if (now.kind === "gone") return { kind: "gone" };
  if (now.kind === "taken")
    return now.bottle.bottleId === tried
      ? { kind: "placed" }
      : { kind: "taken", bottle: now.bottle };
  return { kind: offline ? "offline" : "choose" };
}

export interface FillSteps {
  /** The screen's one write at a time (hooks.ts, usePlaceWrite). */
  run: (write: () => Promise<unknown>) => Promise<WriteResult<unknown>>;
  send: (bottleId: string, to: Spot) => Promise<unknown>;
  /** This bottle is really being sent: it may lie here even when no answer comes. */
  onSend: (bottleId: string) => void;
  /** The places, asked again; undefined when there are none. */
  reread: () => Promise<RackView | undefined>;
  /** Whether the screen it was for is still there. */
  current: () => boolean;
}

/**
 * Sends one bottle to the spot, once, and says whether it lies there. A tap while another bottle is on its way sends
 * nothing. After a failure that may have gone through, or that says the phone's picture is old, the places are read
 * again: the bottle may lie here after all.
 */
export async function placeBottle(
  bottleId: string,
  target: Target,
  { run, send, onSend, reread, current }: FillSteps,
): Promise<boolean> {
  const result = await run(() => {
    onSend(bottleId);
    return send(bottleId, { locationId: target.unitId, row: target.row, col: target.col });
  });
  if (result.status === "done") return true;
  if (result.status !== "failed" || moveFailure(result.error) === "refused") return false;
  const view = await reread();
  return current() && view !== undefined && outcomeOf(view, target, bottleId) === "there";
}
