import {
  nextFreeSlots,
  type RackUnit,
  type RackView,
  type Slot,
  type WineType,
} from "@cellr/domain";
import type { Spot } from "../../api/bottles";
import type { ApiClient } from "../../api/client";
import { moveBottleTo, NO_PLACE, placeUnplaced, type NoPlace } from "../../api/places";
import { sessionGone } from "../../api/write-runner";
import type { Chosen } from "./chosen";
import { outcomeOf } from "./fill-spot";
import { findBottle } from "./model";
import { moveFailure } from "./writes";

/**
 * SEVERAL BOTTLES MOVED TOGETHER (move-screen.tsx), and moved back (the wine's page, its Undo). The server has no call
 * for several at once, so each is a request of its own, the same one a single bottle gets, one after the other. Plain
 * TypeScript: its test drives it with the app's own client against the stand-in server.
 */

/** One bottle on its way: where it was seen, and where it goes. */
export interface Step {
  bottleId: string;
  from: Spot | NoPlace;
  to: Spot | NoPlace;
}

/** Where a bottle is in these places, as a move's beginning; null when it is no longer in the cellar. */
export function placeOf(view: RackView, bottleId: string): Spot | NoPlace | null {
  const where = findBottle(view, bottleId);
  if (where.kind === "gone") return null;
  if (where.kind === "unplaced") return NO_PLACE;
  return { locationId: where.unit.id, row: where.bottle.row!, col: where.bottle.col! };
}

/**
 * The bottles into one place: the first on the spot that was tapped, the others on the next free ones after it, shelf by
 * shelf, and from the top again when the end is reached. A spot one of them lies in now does not count as free. `left`:
 * how many there is no room for; they stay where they are, and that is said. Null when the tapped spot is not free.
 */
export function planInto(
  view: RackView,
  bottleIds: readonly string[],
  unit: RackUnit,
  first: Slot,
): { steps: Step[]; left: number } | null {
  const taken = unit.bottles.flatMap((b) =>
    b.row !== null && b.col !== null ? [{ row: b.row, col: b.col }] : [],
  );
  const here = bottleIds.flatMap((bottleId) => {
    const from = placeOf(view, bottleId);
    return from ? [{ bottleId, from }] : [];
  });
  const free = nextFreeSlots(unit, taken, unit.rows * unit.cols);
  const begin = free.findIndex((s) => s.row === first.row && s.col === first.col);
  if (begin < 0) return null;
  const slots = [...free.slice(begin), ...free.slice(0, begin)].slice(0, here.length);
  return {
    steps: slots.map((slot, i) => ({
      ...here[i]!,
      to: { locationId: unit.id, row: slot.row, col: slot.col },
    })),
    left: here.length - slots.length,
  };
}

/**
 * Where a run of moves goes, for the picker to show; null when the bottles only come off their spots. `of`: how many it
 * was asked for, with the ones there is no room for.
 */
export function chosenOf(steps: readonly Step[], type: WineType, of: number): Chosen | null {
  const slots = steps.flatMap(({ to }) => (to.locationId === null ? [] : [to]));
  const [first] = slots;
  if (!first) return null;
  return {
    locationId: first.locationId,
    type,
    slots: slots.map(({ row, col }) => ({ row, col })),
    of,
  };
}

/** The same bottles off their spots; one that has none is left alone. */
export const planOut = (view: RackView, bottleIds: readonly string[]): Step[] =>
  bottleIds.flatMap((bottleId) => {
    const from = placeOf(view, bottleId);
    return from && from.locationId !== null ? [{ bottleId, from, to: NO_PLACE }] : [];
  });

/** A bottle that stayed where it was: the server said no, for this one. */
export interface Stayed {
  bottleId: string;
  error: unknown;
}

export interface MovedMany {
  moved: Step[];
  stayed: Stayed[];
  /**
   * What stopped the run before the last bottle: no connection, a server error, a limit. The bottles after it were not
   * tried. `open`: its answer was lost, so the one it stopped at may still turn out to have moved.
   */
  stopped: { step: Step; error: unknown; open: boolean } | null;
}

/** The same outcome once the places say that the bottle it stopped at moved after all: one more moved, nothing open. */
export const withLate = <M extends MovedMany>(run: M, step: Step): M => ({
  ...run,
  moved: [...run.moved, step],
  stopped: run.stopped && { ...run.stopped, open: false },
});

/**
 * The request for one: the same a single bottle gets. One that was seen without a place says so, and the server leaves it
 * alone when someone gave it one meanwhile.
 */
export const sendStep = (api: ApiClient, { bottleId, from, to }: Step): Promise<unknown> =>
  from.locationId === null && to.locationId !== null
    ? placeUnplaced(api, bottleId, to)
    : moveBottleTo(api, bottleId, to);

/** Whether the bottle lies where the step takes it. */
export function arrived(view: RackView, { bottleId, to }: Step): boolean {
  if (to.locationId === null) return findBottle(view, bottleId).kind === "unplaced";
  return outcomeOf(view, { unitId: to.locationId, row: to.row, col: to.col }, bottleId) === "there";
}

/**
 * Moves them one by one, in order. A bottle the server refuses (its spot was just taken, it left the cellar) is noted
 * and the rest go on. After an answer that was lost the places are read again: when the bottle lies there after all it
 * counts as moved, and the run goes on. When it does not lie there yet it stays open: the request may still be on its way
 * and get there later (`withLate`), so it is never said for certain that it did not move. Anything else stops the run, so that a phone without a connection does not send
 * twenty requests that cannot arrive. Nothing is sent twice. A session that ended throws, as for every write.
 */
export async function moveEach(
  steps: readonly Step[],
  {
    send,
    reread,
    onStep,
  }: {
    send: (step: Step) => Promise<unknown>;
    /** The places, straight from the server; undefined when they cannot be read. */
    reread: () => Promise<RackView | undefined>;
    /** So many have been dealt with. */
    onStep?: (done: number) => void;
  },
): Promise<MovedMany> {
  const moved: Step[] = [];
  const stayed: Stayed[] = [];
  for (const step of steps) {
    try {
      await send(step);
      moved.push(step);
    } catch (error) {
      if (sessionGone(error)) throw error;
      const kind = moveFailure(error);
      if (kind === "reload") stayed.push({ bottleId: step.bottleId, error });
      else {
        const view = kind === "uncertain" ? await reread() : undefined;
        if (!view || !arrived(view, step))
          return {
            moved,
            stayed,
            stopped: { step, error, open: kind === "uncertain" },
          };
        moved.push(step);
      }
    }
    onStep?.(moved.length + stayed.length);
  }
  return { moved, stayed, stopped: null };
}

/**
 * Undo: each back where it was. Only a bottle that still lies where this move put it: one that someone moved or took out
 * since is left alone (`since`), so an Undo never undoes someone else's change.
 */
export function planBack(
  view: RackView,
  moved: readonly Step[],
): { steps: Step[]; since: string[] } {
  const back = moved.filter((step) => arrived(view, step));
  return {
    steps: back.map(({ bottleId, from, to }) => ({ bottleId, from: to, to: from })),
    since: moved.filter((step) => !back.includes(step)).map((step) => step.bottleId),
  };
}
