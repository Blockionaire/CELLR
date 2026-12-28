import {
  matchesSearch,
  type BottleView,
  type CellarItem,
  type PlacedBottle,
  type RackUnit,
  type RackView,
} from "@cellr/domain";
import { bottleOn } from "./drag-model";
import { findBottle } from "./model";

/**
 * PUTTING A BOTTLE IN AN EMPTY SPOT, as far as it can be decided without a screen (fill-spot-sheet.tsx): what the
 * tapped spot is by now, which bottles can go in it, and what became of a move whose answer was lost. Sending one is
 * fill-spot-flow.ts. Everything is
 * read from the newest answers; only which spot was tapped is remembered.
 */

/** The spot that was tapped. */
export interface Target {
  unitId: string;
  row: number;
  col: number;
}

/** What the tapped spot is in the newest places. `gone`: its place was deleted, or made smaller than this spot. */
export type SpotNow =
  | { kind: "free"; unit: RackUnit }
  | { kind: "taken"; unit: RackUnit; bottle: PlacedBottle }
  | { kind: "gone" };

export function spotNow(view: Pick<RackView, "units">, target: Target): SpotNow {
  const unit = view.units.find((u) => u.id === target.unitId);
  const inside =
    unit !== undefined &&
    target.row >= 1 &&
    target.col >= 1 &&
    target.row <= unit.rows &&
    target.col <= unit.cols;
  if (!inside) return { kind: "gone" };
  const bottle = bottleOn(unit, target);
  return bottle ? { kind: "taken", unit, bottle } : { kind: "free", unit };
}

// ---- How big each bottle is --------------------------------------------------------------------------------------

/** An ordinary bottle, in millilitres: the one size that is not named. */
export const STANDARD_ML = 750;

/**
 * The size of a bottle in millilitres; `reading`: it is being asked for; null: not known, which is said. Never guessed
 * to be an ordinary one: a magnum must not go into a spot for a bottle of 75 cl unseen.
 */
export type BottleSize = number | "reading" | null;

/**
 * What the cellar's list says of the size of every bottle of a vintage: 75 cl when it names no sizes, or the one size it
 * names. `mixed`: there are several, and only the wine's page says which bottle is which.
 */
export type ListedSizes = ReadonlyMap<string, number | "mixed">;

export const listedSizes = (
  items: readonly Pick<CellarItem, "vintageId" | "formats">[],
): ListedSizes =>
  new Map(
    items.map(({ vintageId, formats = [] }) => [
      vintageId,
      formats.length > 1 ? "mixed" : (formats[0]?.ml ?? STANDARD_ML),
    ]),
  );

/**
 * What the phone has of the sizes of bottles that do not tell their own: an answer from a server that does not send it
 * yet, or a saved copy from before. Nothing of it is asked otherwise (`sizesToAsk`).
 */
export interface SizesKnown {
  /** The cellar's list; undefined: not there (yet). */
  listed: ListedSizes | undefined;
  /** The bottles on a vintage's own page; undefined: not there (yet). */
  bottlesOf: (vintageId: string) => readonly Pick<BottleView, "id" | "formatMl">[] | undefined;
  /** Whether the list, or that vintage's page, is still on its way. */
  reading: (vintageId: string | null) => boolean;
}

/** So many wines' pages are asked at most for their bottles' sizes; the size of the others is "not known". */
export const PAGES_AT_MOST = 10;

/**
 * What must be asked to know how big these bottles are: nothing when they say it themselves. Else the cellar's list, and
 * the pages of the first wines in several sizes, each once.
 */
export function sizesToAsk(
  unplaced: readonly Pick<PlacedBottle, "vintageId" | "formatMl">[],
  listed: ListedSizes | undefined,
): { list: boolean; pages: string[] } {
  const silent = unplaced.filter((b) => b.formatMl === undefined).map((b) => b.vintageId);
  return {
    list: silent.length > 0,
    pages: [...new Set(silent)].filter((id) => listed?.get(id) === "mixed").slice(0, PAGES_AT_MOST),
  };
}

export function sizeOf(
  bottle: Pick<PlacedBottle, "bottleId" | "vintageId" | "formatMl">,
  known: SizesKnown,
): BottleSize {
  if (bottle.formatMl !== undefined) return bottle.formatMl;
  const listed = known.listed?.get(bottle.vintageId);
  if (listed === undefined) return known.reading(null) ? "reading" : null;
  if (listed !== "mixed") return listed;
  const ml = known.bottlesOf(bottle.vintageId)?.find((b) => b.id === bottle.bottleId)?.formatMl;
  return ml ?? (known.reading(bottle.vintageId) ? "reading" : null);
}

/**
 * The sizes to name beside bottles that are chosen together (several of one wine, move-many-screen.tsx): none when all
 * are ordinary ones; else every one's, also the ordinary ones', so that a magnum among them stands out.
 */
export function sizesToName(
  bottles: readonly { id: string; formatMl?: number }[],
): ReadonlyMap<string, number | null> {
  const sizes = bottles.map(({ id, formatMl = null }) => [id, formatMl] as const);
  return new Map(sizes.every(([, ml]) => ml === STANDARD_ML) ? [] : sizes);
}

/** Sizes in the order the bottles go, neighbours alike taken together. */
export function sizesInOrder(
  sizes: Iterable<number | null>,
): { size: number | null; count: number }[] {
  const runs: { size: number | null; count: number }[] = [];
  for (const size of sizes) {
    const last = runs.at(-1);
    if (last && last.size === size) last.count += 1;
    else runs.push({ size, count: 1 });
  }
  return runs;
}

// ---- The rows ----------------------------------------------------------------------------------------------------

/** One row to choose: a vintage of a wine in one size, with its bottles that have no place yet. */
export interface WineRow {
  key: string;
  size: BottleSize;
  /** Never empty; alike as far as the row says, so any of them may go. */
  bottles: readonly [PlacedBottle, ...PlacedBottle[]];
}

/** The bottles without a place as rows, in the order the server gives them. */
export function rowsToPlace(
  unplaced: readonly PlacedBottle[],
  size: (bottle: PlacedBottle) => BottleSize,
): WineRow[] {
  const rows = new Map<string, WineRow>();
  for (const bottle of unplaced) {
    const ml = size(bottle);
    const key = `${bottle.vintageId}:${ml ?? "unknown"}`;
    const row = rows.get(key);
    rows.set(key, { key, size: ml, bottles: row ? [...row.bottles, bottle] : [bottle] });
  }
  return [...rows.values()];
}

/** From more rows than this the sheet has a search. */
export const SEARCH_FROM = 10;

/** The rows in which every word typed appears: who made it, its name, its year, its region. */
export const findRows = (rows: readonly WineRow[], query: string): WineRow[] =>
  rows.filter(({ bottles: [b] }) =>
    matchesSearch(
      [b.producer, b.wineName, b.year === null ? "NV" : String(b.year), b.region ?? ""],
      query,
    ),
  );

/**
 * The bottle a tap on a row sends. After a try that may have gone through (`tried`) it is that same bottle while it is
 * still in the row: the server answers one that is on the spot already as it is, where another would be refused.
 */
export const bottleToSend = (row: WineRow, tried: string | null): PlacedBottle =>
  row.bottles.find((b) => b.bottleId === tried) ?? row.bottles[0];

// ---- A move whose answer was lost --------------------------------------------------------------------------------

/**
 * What the places, read again, say of a move that may have gone through: `there`: it did. `elsewhere`: the bottle was
 * put somewhere else meanwhile. `gone`: it left the cellar. `open`: it still has no place, which may yet change while
 * the lost request is on its way: the same bottle can be tapped again.
 */
export type Outcome = "there" | "elsewhere" | "gone" | "open";

export function outcomeOf(view: RackView, target: Target, bottleId: string): Outcome {
  const where = findBottle(view, bottleId);
  if (where.kind === "gone") return "gone";
  if (where.kind === "unplaced") return "open";
  const { unit, bottle } = where;
  return unit.id === target.unitId && bottle.row === target.row && bottle.col === target.col
    ? "there"
    : "elsewhere";
}
