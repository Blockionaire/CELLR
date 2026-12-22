import type { HouseholdSummary, Me } from "@cellr/domain";
import type { ApiClient } from "../../api/client";
import { createHousehold, joinHousehold, setActiveHousehold } from "../../api/onboarding";
import { mayHaveHappened, sessionGone } from "../places/writes";

/**
 * THE HOUSEHOLD STEP OF ONBOARDING (WP7): start a household, join one with an invite code, or open one the person
 * already belongs to. When it is done, `GET /me` names an active household, and the root layout's guard
 * (src/app/_layout.tsx) moves the person on to Home: this module puts that answer in the cache and never navigates.
 *
 * The rules:
 * 1. One write at a time. A second tap while one is on its way sends nothing.
 * 2. Never resent by the app. A failure is shown; the person decides to try again.
 * 3. A lost answer never makes a second household unnoticed. `POST /households` is not idempotent, so after an
 *    attempt that may have gone through (no answer, a server error) the next attempt first reads `GET /me`: a
 *    household that was not there before the first attempt is that attempt's, and it is opened instead of sending
 *    again. Only when `GET /me` shows none is the write sent again. The same holds for joining, where a repeat could
 *    otherwise be refused because the first attempt used the code's last use.
 * 4. Joining a household the person already belongs to spends no use of the code (the server's `join_household`);
 *    it is said in plain words, with a way to open that household.
 * 5. After a household is made or joined, it is made the active one when the server did not do so already
 *    (`PUT /households/active`): that is a different write, sent once. When it fails, the household is kept as
 *    `pending`, and the next attempt opens it rather than making another.
 * 6. A write belongs to the person it started for: when its answer comes after a sign-out, a session that ended or
 *    the screen going away, nothing is shown or stored (`dropped`).
 */

export interface ChooserDeps {
  api: ApiClient;
  /** `GET /me`, fresh, into the query cache (the guard reads it there). */
  reloadMe: () => Promise<Me>;
  /** An answer of `GET /me`'s shape (from `PUT /households/active`) into the query cache. */
  showMe: (me: Me) => void;
  /** Whether the person and the screen this was made for are still the ones on screen. */
  current: () => boolean;
}

export type ChooseResult =
  /** The household is the active one now; the guard moves the person on. */
  | { status: "done"; household: HouseholdSummary; foundAfterLostAnswer: boolean }
  /** The code is for a household the person already belongs to: nothing changed. */
  | { status: "alreadyMember"; household: HouseholdSummary }
  /**
   * Nothing to open yet. `uncertain`: the write may have gone through. `pending`: the household is there, but could
   * not be made the active one.
   */
  | { status: "failed"; error: unknown; uncertain: boolean; pending: HouseholdSummary | null }
  /** Another write was still on its way: this one was not sent. */
  | { status: "refused" }
  /** The person, the session or the screen it was for is gone: nothing is shown. */
  | { status: "dropped" };

export interface HouseholdChooser {
  create(input: { name: string; currency: string }): Promise<ChooseResult>;
  join(code: string): Promise<ChooseResult>;
  /**
   * Make one of the person's households the active one (one they already had, or `pending`). One they already had
   * never becomes `pending`: when opening it fails, a later `create` or `join` still does what it says.
   */
  open(household: HouseholdSummary): Promise<ChooseResult>;
  busy(): boolean;
  /** The last attempt may have gone through: the next one checks `GET /me` first. */
  uncertain(): boolean;
  /** A household made or joined that could not be opened yet. */
  pending(): HouseholdSummary | null;
}

/** `households`: what `GET /me` listed when the step opened, so a household that appears later is told apart. */
export function createHouseholdChooser(
  deps: ChooserDeps,
  households: readonly HouseholdSummary[],
): HouseholdChooser {
  const before = new Set(households.map((h) => h.id));
  let running = false;
  let uncertain = false;
  let pending: HouseholdSummary | null = null;

  /** One write at a time, and nothing shown for a person or screen that has gone. */
  async function run(work: () => Promise<ChooseResult>): Promise<ChooseResult> {
    if (running) return { status: "refused" };
    running = true;
    try {
      const result = await work();
      return deps.current() || result.status === "refused" ? result : { status: "dropped" };
    } catch (error) {
      if (sessionGone(error) || !deps.current()) return { status: "dropped" };
      return { status: "failed", error, uncertain, pending };
    } finally {
      running = false;
    }
  }

  /** Makes `household` the active one, unless `GET /me` already names one (rule 5). */
  async function activate(
    household: HouseholdSummary,
    foundAfterLostAnswer: boolean,
    known?: Me,
  ): Promise<ChooseResult> {
    const me = known ?? (await deps.reloadMe());
    if (!deps.current()) return { status: "dropped" };
    if (me.activeHouseholdId === null) {
      const switched = await setActiveHousehold(deps.api, household.id);
      if (!deps.current()) return { status: "dropped" };
      deps.showMe(switched);
    }
    pending = null;
    return { status: "done", household, foundAfterLostAnswer };
  }

  /** Rule 3: after an attempt that may have gone through, a household that appeared since is that attempt's. */
  async function foundAfterLostAnswer(): Promise<ChooseResult | null> {
    if (!uncertain) return null;
    const me = await deps.reloadMe();
    const fresh = me.households.find((h) => !before.has(h.id));
    if (!fresh) {
      uncertain = false; // `GET /me` came after the attempt and shows nothing: it did not go through
      return null;
    }
    uncertain = false;
    pending = fresh;
    return activate(fresh, true, me);
  }

  async function send(
    write: () => Promise<HouseholdSummary>,
    kind: "create" | "join",
  ): Promise<ChooseResult> {
    if (pending) return activate(pending, false);
    const found = await foundAfterLostAnswer();
    if (found) return found;
    let household: HouseholdSummary;
    try {
      household = await write();
    } catch (error) {
      if (!sessionGone(error) && mayHaveHappened(error)) uncertain = true;
      throw error;
    }
    if (kind === "join" && before.has(household.id)) return { status: "alreadyMember", household };
    pending = household;
    return activate(household, false);
  }

  return {
    create: (input) => run(() => send(() => createHousehold(deps.api, input), "create")),
    join: (code) => run(() => send(() => joinHousehold(deps.api, code), "join")),
    open: (household) => run(() => activate(household, false)),
    busy: () => running,
    uncertain: () => uncertain,
    pending: () => pending,
  };
}
