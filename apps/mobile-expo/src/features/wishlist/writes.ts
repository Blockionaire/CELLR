import {
  knownMessage,
  parseMoneyToCents,
  parseWishYear,
  type AddBottlesResult,
  type AddWish,
  type UpdateWish,
  type WineSummary,
  type WishlistItem,
} from "@cellr/domain";
import { createWine } from "../../api/bottles";
import { ApiError, type ApiClient, type RequestOptions } from "../../api/client";
import { addWish, fetchWishlist, removeWish, updateWish } from "../../api/wishlist";
import { mayHaveHappened } from "../../api/write-runner";
import type { WineChoice } from "../../scan/store";

/**
 * THE WISHLIST'S WRITES, and what a repeat after a lost answer means. The routes take no idempotency key; the list
 * itself is the guard: one wish per wine and vintage in a household, whoever of them made it. So:
 *
 * 1. After an attempt that may have gone through, the list decides, never the refusal alone: "already on your
 *    wishlist" is this add's own first attempt only when the wish that is there says exactly what was sent (wine,
 *    vintage, note and price). Another member's wish for the same wine with other details is a plain refusal.
 * 2. Other details (or another wine) after such an attempt are not sent before that attempt is settled: when it did go
 *    through, the person hears so (`earlier`) and nothing is sent, so one add never makes two wishes unnoticed.
 * 3. An add belongs to the screen, person and household it began in (`current`), as adding a bottle does
 *    (features/add/manual.ts): that is checked right before each of its requests leaves, also after a wait for a token.
 * 4. A removal that finds nothing is done.
 * 5. An edit sends only the fields that were changed, so what another member changed meanwhile stays.
 *
 * Not covered: a request the server is still working on when the list is read (after the client gave up waiting).
 * Plain TypeScript, tested against the stand-in API.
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

// ---- What is there ---------------------------------------------------------------------------------

/** The screen, person or household the write was for is gone: nothing more is sent. */
class WishGoneError extends Error {
  constructor() {
    super("The wish was ended.");
    this.name = "WishGoneError";
  }
}

const only = (current: () => boolean): RequestOptions => ({
  beforeSend: () => {
    if (!current()) throw new WishGoneError();
  },
});

const sameWish = (a: AddWish, b: AddWish): boolean =>
  a.wineId === b.wineId &&
  a.year === b.year &&
  a.note === b.note &&
  a.maxPriceCents === b.maxPriceCents;

/** The wish on the list that says exactly this, or null. */
async function findWish(
  api: ApiClient,
  wish: AddWish,
  options: RequestOptions,
): Promise<WishlistItem | null> {
  const { items } = await fetchWishlist(api, undefined, options);
  return items.find((item) => sameWish(item, wish)) ?? null;
}

/**
 * `POST /wishlist`, over all attempts of one wish. `open()` is what was sent and may have gone through without an
 * answer, until the list or an answer settled it.
 */
function createPost(api: ApiClient, options: RequestOptions) {
  let open: AddWish | null = null;
  return {
    open: () => open,
    /** Whether the open attempt went through: its wish on the list, or null. Settled either way. */
    async settle(): Promise<WishlistItem | null> {
      if (!open) return null;
      const found = await findWish(api, open, options);
      open = null;
      return found;
    },
    async send(wish: AddWish): Promise<void> {
      try {
        await addWish(api, wish, options);
        open = null;
      } catch (error) {
        if (mayHaveHappened(error)) open = wish;
        if (!open || !alreadyThere(error)) throw error;
        const found = await findWish(api, wish, options);
        open = null;
        if (!found) throw error;
      }
    },
  };
}

// ---- Adding ----------------------------------------------------------------------------------------

/** "That wine is already on your wishlist." */
const alreadyThere = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.code === "CONFLICT" &&
  knownMessage(error.serverMessage) === "onWishlist";

export type WishAdded =
  | { kind: "added" }
  /** An earlier attempt with other details had gone through: that wish is on the list, and nothing more was sent. */
  | { kind: "earlier"; wish: WishlistItem };

export interface WishAdd {
  /** For the runner's `run`: a new wine first (once, its id kept for the next attempt), then the wish. */
  send: (wine: WineChoice, values: WishValues) => () => Promise<WishAdded>;
  /** Whether an attempt may have gone through that is not settled yet. */
  open: () => boolean;
}

/** One wish being added, over all its attempts. `current`: its screen, person and household are still on screen. */
export function createWishAdd(api: ApiClient, current: () => boolean): WishAdd {
  const options = only(current);
  const post = createPost(api, options);
  let made: { choice: WineChoice; id: string } | null = null;
  /** The wine's id, when it is known without a request. */
  const idOf = (choice: WineChoice): string | null =>
    choice.kind === "existing" ? choice.wine.id : made?.choice === choice ? made.id : null;
  return {
    open: () => post.open() !== null,
    send: (choice, values) => async () => {
      const known = idOf(choice);
      const open = post.open();
      if (open && !(known !== null && sameWish(open, { wineId: known, ...values }))) {
        const wish = await post.settle();
        if (wish) return { kind: "earlier", wish };
      }
      let wineId = known;
      if (wineId === null && choice.kind === "new") {
        wineId = (await createWine(api, choice.wine, options)).id;
        made = { choice, id: wineId };
      }
      await post.send({ wineId: wineId!, ...values });
      return { kind: "added" };
    },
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

export interface PutBack {
  send: () => Promise<"back">;
  open: () => boolean;
}

/** Undo of one removal: the same wish again, a new one with the same values. */
export function createPutBack(api: ApiClient, item: WishlistItem, current: () => boolean): PutBack {
  const post = createPost(api, only(current));
  const { wineId, year, note, maxPriceCents } = item;
  return {
    open: () => post.open() !== null,
    send: async () => {
      await post.send({ wineId, year, note, maxPriceCents });
      return "back";
    },
  };
}

// ---- Editing ---------------------------------------------------------------------------------------

export interface WishEdit {
  /** What to send for these values, or null when nothing was changed. */
  patch: (values: WishValues) => UpdateWish | null;
  /** For the runner's `run`. */
  send: (patch: UpdateWish) => () => Promise<WishlistItem>;
}

/**
 * One wish being edited, against what it said when the sheet opened. A field that was sent without an answer is sent
 * again with the next attempt, also when it was typed back meanwhile: the server may have the other value by now.
 */
export function createWishEdit(api: ApiClient, item: WishlistItem): WishEdit {
  const unsure = new Set<string>();
  return {
    patch(values) {
      const patch: UpdateWish = {};
      if (values.year !== item.year || unsure.has("year")) patch.year = values.year;
      if (values.note !== item.note || unsure.has("note")) patch.note = values.note;
      if (values.maxPriceCents !== item.maxPriceCents || unsure.has("maxPriceCents"))
        patch.maxPriceCents = values.maxPriceCents;
      return Object.keys(patch).length === 0 ? null : patch;
    },
    send: (patch) => async () => {
      try {
        return await updateWish(api, item.id, patch);
      } catch (error) {
        if (mayHaveHappened(error)) for (const field of Object.keys(patch)) unsure.add(field);
        throw error;
      }
    },
  };
}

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
