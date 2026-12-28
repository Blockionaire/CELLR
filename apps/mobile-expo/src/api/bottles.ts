import type {
  AddBottlesResult,
  BottleActionResult,
  CreateWine,
  RackUnit,
  RackView,
  WineSummary,
} from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";
import { landings, landingSpot } from "./landings";

/**
 * The writes this proof makes, through the same /api/v1 routes the web app uses, with the bearer token. Never a
 * Supabase table, function or Storage bucket directly (the lint rules refuse @supabase/* outside the Auth gateway).
 */

/** `POST /api/v1/wines`: the wine, or the existing one when the household or the catalogue already has it. */
export const createWine = (
  api: ApiClient,
  wine: CreateWine,
  options?: RequestOptions,
): Promise<WineSummary> => api.post<WineSummary>("/wines", wine, options);

export interface NewBottle {
  wineId: string;
  year: number | null;
  /** The scanned photo the server kept; the bottle wears it. */
  imageId: string | null;
  /** Made once per add and sent again, unchanged, with every retry of it (contract §3.3). */
  idempotencyKey: string;
}

/**
 * `POST /api/v1/bottles`: ONE bottle, without a place yet (placement is its own step). The server adds it once per
 * `idempotencyKey` (`add_bottles_once`): a retry after a lost answer gets the first answer back with `replayed`, and
 * no second bottle.
 */
export const addBottle = (
  api: ApiClient,
  bottle: NewBottle,
  options?: RequestOptions,
): Promise<AddBottlesResult> =>
  api.post<AddBottlesResult>(
    "/bottles",
    {
      wineId: bottle.wineId,
      year: bottle.year,
      quantity: 1,
      locationId: null,
      ...(bottle.imageId ? { imageId: bottle.imageId } : {}),
      idempotencyKey: bottle.idempotencyKey,
    },
    options,
  );

/** An add by hand (features/add/manual.ts): everything `POST /bottles` takes that the app offers. */
export interface NewBottles {
  wineId: string;
  year: number | null;
  /** 1 to MAX_BOTTLES_PER_ADD (the server's limit). */
  quantity: number;
  /** The place, or null: not placed yet. */
  locationId: string | null;
  /** The first bottle's spot in that place; the others take the next free spots. */
  slot: { row: number; col: number } | null;
  /** Per bottle, in the household's currency; null when not given. */
  priceCents: number | null;
  /** A calendar day (YYYY-MM-DD), or null. */
  purchasedAt: string | null;
  /** The scanned photo the server kept, which the bottles wear (a scan's add); absent for an add by hand. */
  imageId?: string | null;
  /** Each bottle's size in millilitres; absent: an ordinary bottle (750), as the server takes it. */
  formatMl?: number;
  /** Made once per add and sent again, unchanged, with every retry of it (contract §3.3). */
  idempotencyKey: string;
}

/**
 * `POST /api/v1/bottles` for an add by hand, or a scan's add with its details (scan/flow.ts, scan/batch.ts):
 * `quantity` bottles, in one place (the first on `slot`, or the place's next free spots) or none. Once per
 * `idempotencyKey`, as `addBottle`. A spot taken meanwhile is a 409 and adds nothing (never another spot instead).
 */
export const addBottles = (
  api: ApiClient,
  input: NewBottles,
  options?: RequestOptions,
): Promise<AddBottlesResult> =>
  api
    .post<AddBottlesResult>(
      "/bottles",
      {
        wineId: input.wineId,
        year: input.year,
        quantity: input.quantity,
        locationId: input.locationId,
        ...(input.locationId !== null && input.slot ? { slot: input.slot } : {}),
        priceCents: input.priceCents,
        purchasedAt: input.purchasedAt,
        ...(input.imageId ? { imageId: input.imageId } : {}),
        ...(input.formatMl === undefined ? {} : { formatMl: input.formatMl }),
        idempotencyKey: input.idempotencyKey,
      },
      options,
    )
    .then((result) => {
      // bottles that went to a spot slide into it (landings.ts); an answer about another, earlier add moves nothing
      const answer = result as Partial<AddBottlesResult> | undefined;
      if (
        input.locationId !== null &&
        (answer?.placed ?? 0) > 0 &&
        Array.isArray(answer?.bottleIds) &&
        !answer?.replayedDifferent
      ) {
        const first = result.firstSlot ?? input.slot;
        landings.note(
          result.bottleIds,
          first ? landingSpot(input.locationId, first.row, first.col) : null,
        );
      }
      return result;
    });

/** `GET /api/v1/racks`: every place of the household with what sits in each spot. */
export const fetchRacks = (api: ApiClient, signal?: AbortSignal): Promise<RackView> =>
  api.get<RackView>("/racks", signal ? { signal } : undefined);

export interface Spot {
  locationId: string;
  row: number;
  col: number;
}

/**
 * `PATCH /api/v1/bottles/:id { action: "move", to }`: the plain placement every household has. Not the Smart Cellar
 * route (`/smart-cellar/bottles/:id/move`), which answers 404 unless the placement feature is switched on and 403
 * in production. Sending the same move again is harmless: a bottle that is already on that spot is answered as it
 * is, and nothing changes.
 */
export const moveBottle = (
  api: ApiClient,
  bottleId: string,
  to: Spot,
  options?: RequestOptions,
): Promise<BottleActionResult> =>
  api
    .patch<BottleActionResult>(
      `/bottles/${encodeURIComponent(bottleId)}`,
      { action: "move", to },
      options,
    )
    .then(landed);

/** A bottle a write put in a spot slides into it (landings.ts). The answer as it came. */
export function landed(result: BottleActionResult): BottleActionResult {
  // an answer without the bottle (an older server) moves nothing
  const bottle = (result as Partial<BottleActionResult> | undefined)?.bottle;
  if (bottle && bottle.locationId !== null && bottle.row !== null && bottle.col !== null)
    landings.note([bottle.id], landingSpot(bottle.locationId, bottle.row, bottle.col));
  return result;
}

/** The spots of a place that hold no bottle, shelf by shelf, front to back. */
export function freeSpots(unit: RackUnit): Spot[] {
  const taken = new Set(
    unit.bottles.filter((b) => b.row !== null && b.col !== null).map((b) => `${b.row}:${b.col}`),
  );
  const free: Spot[] = [];
  for (let row = 1; row <= unit.rows; row += 1)
    for (let col = 1; col <= unit.cols; col += 1)
      if (!taken.has(`${row}:${col}`)) free.push({ locationId: unit.id, row, col });
  return free;
}

/** Whether this spot of the place holds a bottle, and which. */
export const bottleAt = (unit: RackUnit, row: number, col: number) =>
  unit.bottles.find((b) => b.row === row && b.col === col) ?? null;
