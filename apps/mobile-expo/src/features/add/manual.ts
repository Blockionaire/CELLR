import type { AddBottlesResult } from "@cellr/domain";
import { addBottles, createWine } from "../../api/bottles";
import { ApiError, type ApiClient } from "../../api/client";
import type { WineChoice } from "../../scan/store";
import { mayHaveHappened, sessionGone } from "../places/writes";
import type { Details } from "./details";

/**
 * ADD A BOTTLE BY HAND (WP5): which wine (found in the catalogue search, or typed as a new one), the bottles'
 * details, where they go (the PlacePicker, or not placed yet), then one `POST /api/v1/bottles`. The rules are the
 * scanner's (scan/flow.ts), for any number of bottles:
 *
 * 1. One key per add. The idempotency key is made when the add begins and sent unchanged with every attempt to save
 *    it, also after another wine, place or detail was chosen: the server then answers what was added the first time
 *    (`replayedDifferent`) and adds nothing. Only "Add another", after a save, begins a new add with a new key.
 * 2. One attempt at a time; nothing is retried behind the person's back.
 * 3. A new wine is created first (`POST /wines`, which answers the existing one when it is there) and its id kept,
 *    so the next attempt does not create it again.
 * 4. A failure says whether it may have gone through (no answer, a server error): `uncertain`. A spot taken
 *    meanwhile (409) is certain, adds nothing, and is never swapped for another spot by the server.
 * 5. An add belongs to the screen, person and household it began in (`current`): when its answer comes after any of
 *    them changed, it lands nowhere. A save that went through still refreshes the cellar and the places (`changed`),
 *    within the session that made it.
 *
 * The state lives in memory only, in the screen that made it (keyed by person and household), so a wipe or another
 * household takes it away with the screen. Leaving while a save may have gone through asks first.
 */

/** Where the bottles go: a place, with the first bottle's spot (the others take the next free spots), or none. */
export interface Placement {
  locationId: string;
  /** The first bottle's spot; null: the next free spots of the place. */
  slot: { row: number; col: number } | null;
  /** The place's name, for the done state. */
  label: string;
}

export interface ManualAdd {
  /** Made when the add begins; sent with every attempt to save it. */
  key: string;
  wine: WineChoice | null;
  /** The wine's id once known (a new wine is created on the first attempt and reused by the next). */
  wineId: string | null;
  attempts: number;
  busy: boolean;
  /** The last failure, for the screen to word. Cleared by the next attempt. */
  error: unknown;
  /** Some attempt may have gone through without an answer: the key must not be lost. */
  uncertain: boolean;
  /** The server's answer: after a replay, the FIRST add's wine, year and bottles. */
  saved: AddBottlesResult | null;
  /** Where the bottles were asked to go, when saved. */
  placed: Placement | null;
}

export type SaveOutcome = "saved" | "failed" | "refused" | "dropped";

export interface ManualAddFlow {
  get(): ManualAdd;
  subscribe(listener: () => void): () => void;
  chooseWine(wine: WineChoice): void;
  /** Saves the bottles, or tries again with the same key. */
  save(details: Details, place: Placement | null): Promise<SaveOutcome>;
  /** After a save: a new add, with a new key. Refused while a save may still be on its way. */
  again(): boolean;
}

/** The screen, person or household the add was for is gone. */
class AddGoneError extends Error {
  constructor() {
    super("The add was ended.");
    this.name = "AddGoneError";
  }
}

/** Whether a failed save may have gone through: the next attempt must carry the same key. */
export const saveMayHaveHappened = mayHaveHappened;

/** Whether the spot asked for was taken meanwhile (409): certain, nothing added; pick another one. */
export const spotTaken = (error: unknown): boolean =>
  error instanceof ApiError && error.code === "CONFLICT";

export function createManualAdd(deps: {
  api: ApiClient;
  /** A new UUID for an add's idempotency key. */
  newKey: () => string;
  /** Whether the screen, person and household this add began in are still the ones on screen. */
  current: () => boolean;
  /** Told when bottles were saved, within the session that saved them (the cellar and the places change). */
  changed?: () => void;
}): ManualAddFlow {
  const { api } = deps;
  const fresh = (): ManualAdd => ({
    key: deps.newKey(),
    wine: null,
    wineId: null,
    attempts: 0,
    busy: false,
    error: null,
    uncertain: false,
    saved: null,
    placed: null,
  });
  let state = fresh();
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ManualAdd>) => {
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    chooseWine(wine) {
      if (state.busy || state.saved) return;
      // The key stays: if an earlier attempt did go through, the server answers that one and adds nothing.
      set({ wine, wineId: null, error: null });
    },

    async save(details, place) {
      if (state.busy || state.saved || !state.wine) return "refused";
      const started = state.key;
      const generation = api.generation();
      const ours = () => deps.current() && state.key === started;
      const options = {
        beforeSend: () => {
          if (!ours()) throw new AddGoneError();
        },
      };
      const wine = state.wine;
      set({ busy: true, error: null, attempts: state.attempts + 1 });
      try {
        const wineId =
          state.wineId ??
          (wine.kind === "existing"
            ? wine.wine.id
            : (await createWine(api, wine.wine, options)).id);
        if (!ours()) return "dropped";
        set({ wineId });
        const saved = await addBottles(
          api,
          {
            wineId,
            year: details.year,
            quantity: details.quantity,
            locationId: place?.locationId ?? null,
            slot: place?.slot ?? null,
            priceCents: details.priceCents,
            purchasedAt: details.purchasedAt,
            idempotencyKey: started,
          },
          options,
        );
        // Also when the screen went away meanwhile: the cellar changed, for the same person.
        if (api.generation() === generation) deps.changed?.();
        if (!ours()) return "dropped";
        set({ busy: false, saved, placed: place, uncertain: false });
        return "saved";
      } catch (error) {
        if (error instanceof AddGoneError || sessionGone(error) || !ours()) return "dropped";
        set({
          busy: false,
          error,
          // Once an attempt may have gone through, it stays so until one succeeds.
          uncertain: state.uncertain || saveMayHaveHappened(error),
        });
        return "failed";
      }
    },

    again() {
      if (state.busy || (state.uncertain && !state.saved)) return false;
      state = fresh();
      for (const listener of [...listeners]) listener();
      return true;
    },
  };
}
