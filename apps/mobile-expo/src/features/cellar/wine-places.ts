import type { PlacedBottle, RackUnit, RackView, VintageDetail } from "@cellr/domain";

/**
 * WHERE A WINE LIES (where-screen.tsx), from `GET /racks` (or its saved copy): each place that holds it, with its
 * bottles there, and the ones without a place. Plain data.
 */
export interface WinePlace {
  unit: RackUnit;
  /** Top to bottom, left to right. */
  bottles: PlacedBottle[];
}

export interface WinePlaces {
  places: WinePlace[];
  unplaced: PlacedBottle[];
}

const byOrder = (a: PlacedBottle, b: PlacedBottle) =>
  (a.row ?? 0) - (b.row ?? 0) || (a.col ?? 0) - (b.col ?? 0);

/** The place of the bottle that was asked for comes first; the others in the order of the places. */
export function winePlaces(
  view: RackView,
  vintageId: string,
  bottleId: string | null = null,
): WinePlaces {
  const places = view.units.flatMap((unit) => {
    const bottles = unit.bottles.filter((b) => b.vintageId === vintageId).sort(byOrder);
    return bottles.length > 0 ? [{ unit, bottles }] : [];
  });
  const asked = places.findIndex((p) => p.bottles.some((b) => b.bottleId === bottleId));
  if (asked > 0) places.unshift(...places.splice(asked, 1));
  return { places, unplaced: view.unplaced.filter((b) => b.vintageId === vintageId) };
}

/** What is lit: the bottle that was asked for while it lies in a place, else every bottle of this wine. */
export function litBottles({ places }: WinePlaces, bottleId: string | null): ReadonlySet<string> {
  const all = places.flatMap((p) => p.bottles.map((b) => b.bottleId));
  return new Set(bottleId !== null && all.includes(bottleId) ? [bottleId] : all);
}

const at = (id: string, locationId: string | null, row: number | null, col: number | null) =>
  row === null || col === null ? `${id}:` : `${id}:${locationId}:${row}:${col}`;

/** Whether the wine's own page knows its bottles elsewhere than these places do: someone moved one, or took one out. */
export function pageIsBehind(
  page: Pick<VintageDetail, "bottles">,
  { places, unplaced }: WinePlaces,
): boolean {
  const seen = new Set([
    ...places.flatMap(({ unit, bottles }) =>
      bottles.map((b) => at(b.bottleId, unit.id, b.row, b.col)),
    ),
    ...unplaced.map((b) => at(b.bottleId, null, null, null)),
  ]);
  return (
    seen.size !== page.bottles.length ||
    page.bottles.some((b) => !seen.has(at(b.id, b.locationId, b.row, b.col)))
  );
}
