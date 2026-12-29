import type { RackView } from "@cellr/domain";
import { errorText, whereLabel, type Translate } from "./copy";
import { findBottle } from "./model";
import type { MovedMany } from "./move-many";

/**
 * What the move screen says under "2 of 3 moved" (move-many-screen.tsx): why each of the others stayed, what stopped the
 * run, and what the next tap does. `asked`: the bottles it was about; one that is neither moved nor in the cellar any more
 * left it meanwhile (someone opened it or took it out), and that is said, for all of them together. `still`: how many are left to move. Once none is, because the one whose answer was lost
 * moved after all, what stopped the run is over, and is not said any more.
 */
export function whyNotAll(
  t: Translate,
  view: RackView,
  { moved, stayed, stopped, left, asked }: MovedMany & { left: number; asked: readonly string[] },
  still: number,
): { lines: string[]; wrong: boolean } {
  const goesOn = still > 0;
  const gone = new Set(
    asked.filter(
      (id) => findBottle(view, id).kind === "gone" && !moved.some((step) => step.bottleId === id),
    ),
  );
  const here = stayed.filter(({ bottleId }) => !gone.has(bottleId));
  const lines = [
    ...here.map(({ bottleId, error }) => {
      const why = errorText(t, error);
      const where = findBottle(view, bottleId);
      if (!why || where.kind === "gone") return why;
      const spot =
        where.kind === "placed"
          ? whereLabel(t, {
              unit: where.unit.label,
              row: where.bottle.row!,
              col: where.bottle.col!,
            })
          : t("vintage.notPlaced");
      return `${spot}: ${why}`;
    }),
    gone.size > 0 ? t("mobile.places.moveMany.gone", { count: gone.size }) : null,
    left > 0 ? t("mobile.places.moveMany.noRoom", { count: left }) : null,
    stopped && goesOn ? errorText(t, stopped.error) : null,
    stopped?.open && goesOn ? t("mobile.places.moveMany.open") : null,
    goesOn ? t("mobile.places.moveMany.goOn", { count: still }) : null,
  ].filter((line): line is string => Boolean(line));
  // the same reason for several that have no place is said once
  return { lines: [...new Set(lines)], wrong: here.length > 0 || (stopped !== null && goesOn) };
}
