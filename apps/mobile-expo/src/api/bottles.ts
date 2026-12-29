import {
  knownMessage,
  type AddBottlesResult,
  type BottleActionResult,
  type CreateWine,
  type RackUnit,
  type RackView,
  type WineSummary,
} from "@cellr/domain";
import { ApiError, type ApiClient, type RequestOptions } from "./client";
import { noteServerProfile } from "./server-profiles";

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
  api
    .post<AddBottlesResult>(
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
    )
    // the server may write the profile itself: the wine's page reads it again for a while (server-profiles.ts)
    .then(noteServerProfile);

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
 * Whether `addBottles` was refused for where the bottles were to go, as someone else changed it meanwhile: the spot was
 * taken (409), the place was deleted (404), or it has fewer shelves now (422). This try added nothing, and another place
 * may be chosen for the same key: an earlier try that did go through is then still answered from that key. Not the 409
 * that says these bottles were added before and have left the cellar since: no other place changes that.
 */
export const placeRefused = (error: unknown): boolean => {
  if (!(error instanceof ApiError)) return false;
  const why = knownMessage(error.serverMessage);
  if (error.code === "CONFLICT") return why !== "addedAndGone";
  return why === "placeMissing" || why === "spotMissing";
};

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
    // the server may write the profile itself: the wine's page reads it again for a while (server-profiles.ts)
    .then(noteServerProfile);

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
  api.patch<BottleActionResult>(
    `/bottles/${encodeURIComponent(bottleId)}`,
    { action: "move", to },
    options,
  );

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
