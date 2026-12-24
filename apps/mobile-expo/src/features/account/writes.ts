import { CreateHouseholdSchema, type HouseholdSummary, type Me } from "@cellr/domain";
import { fetchMe } from "../../api/cellar";
import { ApiError, type ApiClient } from "../../api/client";
import { createHousehold, joinHousehold, setActiveHousehold } from "../../api/households";
import { mayHaveHappened, sessionGone } from "../places/writes";
import { appeared } from "./model";

/**
 * THE PROFILE'S HOUSEHOLD WRITES THAT TAKE MORE THAN ONE REQUEST (WP8), as plain functions so that their tests run
 * exactly these. The screens run them through the write runner (one at a time, dropped when the person or the screen
 * went away); what these remember between two taps is what makes "Try again" safe.
 *
 * Onboarding's household step (features/onboarding/household.ts) keeps the same rules for a person with no
 * household yet; it is not reused here because Profile always makes the new household the active one, also when
 * another one is, and matches a household that appeared by its name.
 */

export type AddMode = "create" | "join";

export interface HouseholdAdder {
  /**
   * Start a household (`value`: its name, checked) or join one (`value`: the invite code), then make it the active
   * one. Answers the household and `Me` with it active. Throws what failed; the next call does what is left:
   * 1. a household certainly made or joined, but not made active yet (for whatever reason, 429 too), is only made
   *    active: never made or joined a second time;
   * 2. after an attempt that may have gone through (no answer, a server error), `GET /me` is read first: a household
   *    that was not there before (and, for a new one, has that name) is that attempt's, and it is opened instead;
   * 3. only otherwise is the write sent again.
   * A new household is made in `currency` (EUR when none is given); joining ignores it.
   */
  add(
    mode: AddMode,
    value: string,
    currency?: string,
  ): Promise<{ household: HouseholdSummary; me: Me }>;
}

/** `households`: what `GET /me` listed when the screen opened, so that one appearing later is told apart. */
export function createHouseholdAdder(
  api: ApiClient,
  households: readonly HouseholdSummary[],
): HouseholdAdder {
  const before = new Set(households.map((h) => h.id));
  /** Per way in: an attempt may have gone through, so every later one looks before it sends. */
  const maybe: Record<AddMode, boolean> = { create: false, join: false };
  /** Per way in: made or joined, not active yet. */
  const pending: Record<AddMode, HouseholdSummary | null> = { create: null, join: null };

  async function send(mode: AddMode, value: string, currency?: string): Promise<HouseholdSummary> {
    try {
      return mode === "create"
        ? await createHousehold(api, CreateHouseholdSchema.parse({ name: value, currency }))
        : await joinHousehold(api, value);
    } catch (error) {
      if (!sessionGone(error) && mayHaveHappened(error)) maybe[mode] = true;
      throw error;
    }
  }

  return {
    async add(mode, value, currency) {
      let made = pending[mode];
      if (!made && maybe[mode]) {
        const now = await fetchMe(api);
        made = appeared(before, now.households, mode === "create" ? value : undefined);
      }
      made ??= await send(mode, value, currency);
      pending[mode] = made;
      const me = await setActiveHousehold(api, made.id);
      pending[mode] = null;
      return { household: made, me };
    },
  };
}

export interface Removals {
  /**
   * `send` removes something (a member, myself, a household), then `settle` does what must follow (the active
   * household, cache.ts `settleActive`). `key` names what is removed. Throws what failed; the next call for that key
   * does what is left:
   * 1. once `send` went through, a retry only settles: it never sends again (it would be answered 404 and shown as a
   *    failure, although the removal is done);
   * 2. after a `send` that may have gone through, a 404 means it did: done;
   * 3. a certain refusal, a 404 on the first try included, is shown as it is.
   */
  run(key: string, send: () => Promise<void>, settle?: () => Promise<unknown>): Promise<void>;
}

export function createRemovals(): Removals {
  const sent = new Set<string>();
  const maybe = new Set<string>();
  const gone = (error: unknown) => error instanceof ApiError && error.code === "NOT_FOUND";
  return {
    async run(key, send, settle) {
      if (!sent.has(key)) {
        try {
          await send();
        } catch (error) {
          if (!(maybe.has(key) && gone(error))) {
            if (!sessionGone(error) && mayHaveHappened(error)) maybe.add(key);
            throw error;
          }
        }
        sent.add(key);
        maybe.delete(key);
      }
      await settle?.();
      sent.delete(key); // all done: someone removed and invited back can be removed again
    },
  };
}
