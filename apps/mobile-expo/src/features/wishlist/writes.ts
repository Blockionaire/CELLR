import {
  knownMessage,
  parseMoneyToCents,
  parseWishYear,
  type AddBottlesResult,
  type AddWish,
  type WineSummary,
  type WishlistItem,
} from "@cellr/domain";
import { createWine } from "../../api/bottles";
import { ApiError, type ApiClient } from "../../api/client";
import { addWish, removeWish } from "../../api/wishlist";
import { mayHaveHappened } from "../../api/write-runner";
import type { WineChoice } from "../../scan/store";

/**
 * THE WISHLIST'S WRITES, and what a repeat after a lost answer means. The routes take no idempotency key; the list
 * itself is the guard: one wish per wine and vintage in a household. So an add that is refused as "already on your
 * wishlist" went through before when, and only when, the very same wish was sent before without an answer; otherwise
 * it is a plain refusal. A removal that finds nothing is done. Plain TypeScript, tested against the stand-in API.
 */

// ---- What was typed --------------------------------------------------------------------------------

export interface WishText {
  year: string;
  price: string;
  note: string;
}

export type WishValues = Pick<AddWish, "year" | "maxPriceCents" | "note">;

export const EMPTY_WISH: WishText = { year: "", price: "", note: "" };

export const wishTextOf = (item: WishValues): WishText => ({
  year: item.year === null ? "" : String(item.year),
  price: item.maxPriceCents === null ? "" : (item.maxPriceCents / 100).toFixed(2),
  note: item.note ?? "",
});

/** The values to send, or which fields are not right yet (as the web checks them, `useWishFields`). */
export function checkWish(
  text: WishText,
): { ok: true; values: WishValues } | { ok: false; year: boolean; price: boolean } {
  const year = parseWishYear(text.year);
  const maxPriceCents = text.price.trim() === "" ? null : parseMoneyToCents(text.price);
  if (year === undefined || maxPriceCents === undefined)
    return { ok: false, year: year === undefined, price: maxPriceCents === undefined };
  const note = text.note.trim();
  return { ok: true, values: { year, maxPriceCents, note: note === "" ? null : note } };
}

// ---- Adding ----------------------------------------------------------------------------------------

/** "That wine is already on your wishlist." */
const alreadyThere = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.code === "CONFLICT" &&
  knownMessage(error.serverMessage) === "onWishlist";

export interface WishAdd {
  /** For the runner's `run`: a new wine first (once, its id kept for the next attempt), then the wish. */
  send: (wine: WineChoice, values: WishValues) => () => Promise<"added">;
  /** For the runner's `run`: "already on your wishlist" is this very add's own first attempt. */
  settled: (error: unknown) => "added" | undefined;
}

/** One wish being added, over all its attempts. */
export function createWishAdd(api: ApiClient): WishAdd {
  let made: { choice: WineChoice; id: string } | null = null;
  let last = "";
  /** What was sent and may have gone through without an answer. */
  const maybe = new Set<string>();
  return {
    send: (choice, values) => async () => {
      if (made?.choice !== choice)
        made = {
          choice,
          id: choice.kind === "existing" ? choice.wine.id : (await createWine(api, choice.wine)).id,
        };
      const wish: AddWish = { wineId: made.id, ...values };
      last = JSON.stringify([wish.wineId, wish.year, wish.maxPriceCents, wish.note]);
      try {
        await addWish(api, wish);
      } catch (error) {
        if (mayHaveHappened(error)) maybe.add(last);
        throw error;
      }
      return "added";
    },
    settled: (error) => (alreadyThere(error) && maybe.has(last) ? "added" : undefined),
  };
}

// ---- Removing, and putting back --------------------------------------------------------------------

/** Takes a wish off the list; one that is gone already (someone else, or a first try) is off the list too. */
export async function takeOff(api: ApiClient, wishId: string): Promise<"removed"> {
  try {
    await removeWish(api, wishId);
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "NOT_FOUND")) throw error;
  }
  return "removed";
}

/** Undo: the same wish again, a new one with the same values. */
export const putBack = (api: ApiClient, item: WishlistItem) => async (): Promise<"back"> => {
  await addWish(api, {
    wineId: item.wineId,
    year: item.year,
    note: item.note,
    maxPriceCents: item.maxPriceCents,
  });
  return "back";
};

/** Undo after a lost answer: the wish is on the list, which is what was asked. */
export const putBackSettled = (error: unknown): "back" | undefined =>
  alreadyThere(error) ? "back" : undefined;

// ---- Bought it -------------------------------------------------------------------------------------

/** The wish's wine, as the add flow takes a wine that exists. */
export const wineOfWish = (item: WishlistItem): WineSummary => ({
  id: item.wineId,
  producer: item.producer,
  name: item.wineName,
  type: item.type,
  countryCode: item.countryCode,
  region: item.region,
});

/** Whether the bottles that were saved are of the wish's wine: another one chosen on the way leaves the wish. */
export const boughtTheWish = (item: WishlistItem, saved: AddBottlesResult): boolean =>
  saved.wine.id === item.wineId;
