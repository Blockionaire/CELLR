import type { RackView } from "@cellr/domain";
import { errorText, whereLabel, type Translate } from "./copy";
import { findBottle } from "./model";
import type { MovedMany } from "./move-many";

/**
 * What the move screen says under "2 of 3 moved" (move-many-screen.tsx): why each of the others stayed, what stopped the
 * run, and what the next tap does. `still`: how many are left to move. Once none is, because the one whose answer was lost
 * moved after all, what stopped the run is over, and is not said any more.
 */
export function whyNotAll(
  t: Translate,
  view: RackView,
  { stayed, stopped, left }: MovedMany & { left: number },
  still: number,
): { lines: string[]; wrong: boolean } {
  const goesOn = still > 0;
  const lines = [
    ...stayed.map(({ bottleId, error }) => {
      const why = errorText(t, error);
      const where = findBottle(view, bottleId);
      // it left the cellar: it is nowhere, which is not the same as having no place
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
    left > 0 ? t("mobile.places.moveMany.noRoom", { count: left }) : null,
    stopped && goesOn ? errorText(t, stopped.error) : null,
    stopped?.open && goesOn ? t("mobile.places.moveMany.open") : null,
    goesOn ? t("mobile.places.moveMany.goOn", { count: still }) : null,
  ].filter((line): line is string => Boolean(line));
  // the same reason for several that have no place is said once
  return { lines: [...new Set(lines)], wrong: stayed.length > 0 || (stopped !== null && goesOn) };
}
