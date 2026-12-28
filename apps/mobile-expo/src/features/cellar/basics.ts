import type { CellarItem, CellarView, RackView } from "@cellr/domain";

/**
 * What a wine's page shows while it has nothing of its own. The list and the places come instead when nothing can be
 * changed anyway (`readOnly`): once the request failed, or a moment later (`late`), because a request can hang.
 * `missing` is whether the page may say that it is not saved: only when the request failed or the iPhone says there is no
 * connection. With a connection and the saved copy on screen the page is still on its way, and that is what it says.
 */
export function emptyPage(now: {
  failed: boolean;
  phoneOffline: boolean;
  readOnly: boolean;
  late: boolean;
  known: boolean;
}): { shows: "loading" | "basics" | "failure"; missing: boolean } {
  const missing = now.failed || (now.phoneOffline && now.late);
  if (now.readOnly && now.known && (missing || now.late)) return { shows: "basics", missing };
  return { shows: missing ? "failure" : "loading", missing };
}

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
