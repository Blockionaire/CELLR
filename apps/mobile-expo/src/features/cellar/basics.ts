import type { CellarItem, CellarView, RackView } from "@cellr/domain";

/** What the cellar's list and the places know of one wine: its line in the list, and where each bottle lies. */
export function basicsOf(
  cellar: CellarView | undefined,
  racks: RackView | undefined,
  vintageId: string,
): {
  item: CellarItem | null;
  /** Null: a bottle that has no place yet. */
  spots: ({ unit: string; row: number; col: number } | null)[];
} {
  const item = cellar?.items.find((i) => i.vintageId === vintageId) ?? null;
  const placed = (racks?.units ?? []).flatMap((unit) =>
    unit.bottles
      .filter((b) => b.vintageId === vintageId && b.row !== null && b.col !== null)
      .map((b) => ({ unit: unit.label, row: b.row!, col: b.col! })),
  );
  const loose = (racks?.unplaced ?? []).filter((b) => b.vintageId === vintageId).map(() => null);
  return { item, spots: [...placed, ...loose] };
}
