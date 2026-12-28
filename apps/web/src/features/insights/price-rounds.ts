import {
  PriceRounds,
  readKeptPrices,
  type KeptPrices,
  type PriceAnswer,
  type PriceGapsView,
  type PriceStep,
} from "@cellr/domain";
import { api, ApiError } from "@/lib/api";

/**
 * THE ROUND THAT LOOKS UP MISSING PRICES, ON THE WEBSITE: the domain's `PriceRounds` (packages/domain/src/price-rounds.ts,
 * where its rules are) with the real endpoints and what is kept in this browser.
 *
 * - One per scope (`<userId>:<householdId>`) for as long as the site is open, outside the screens: going to another page
 *   does not stop it.
 * - Kept in `localStorage`, under the scope: vintage ids, counts and moments, never a name or a price. It is what makes a
 *   round go on after a reload, and what leaves a wine alone for which nothing was found. Signing out removes it.
 * - Two tabs: one asks at a time (a Web Lock per scope, where the browser has them). Without it, the server still pays
 *   once per wine.
 * - Nothing here throws: without storage it works for this visit.
 */

type MinimalStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

const PREFIX = "cellr-prices:v1:";
export const priceRoundsKey = (scope: string) => `${PREFIX}${scope}`;

function browserStorage(): MinimalStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // reading the property itself can throw where storage is blocked
  }
}

/** What an answer that is an error means for the round. */
export function answerOfError(error: unknown): PriceAnswer {
  if (!(error instanceof ApiError)) return { result: "failed" };
  switch (error.code) {
    // It may have reached the server, and been paid for.
    case "NETWORK":
      return { result: "lost" };
    // Refused before anything was done: someone else signed in, or another household is the active one.
    case "UNAUTHENTICATED":
    case "PERSON_CHANGED":
    case "HOUSEHOLD_CHANGED":
      return { result: "left" };
    default:
      return { result: "failed" };
  }
}

/** The two calls, for one household: a list of another one is not taken for this one's. */
export function priceCalls(
  householdId: string,
  via: Pick<typeof api, "get" | "post"> = api,
): { gaps: () => Promise<PriceGapsView>; ask: (vintageId: string) => Promise<PriceAnswer> } {
  return {
    async gaps() {
      const view = await via.get<PriceGapsView>("/cellar/prices");
      if (view.householdId !== householdId) throw new Error("another household is active");
      return view;
    },
    ask: (vintageId) =>
      via.post<PriceStep>("/cellar/prices", { vintageId }).catch((e: unknown) => answerOfError(e)),
  };
}

/** One tab at a time per scope, where the browser has Web Locks; everywhere else every round goes ahead. */
const exclusiveFor =
  (scope: string) =>
  async (body: () => Promise<void>): Promise<"ran" | "busy"> => {
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    if (!locks) {
      await body();
      return "ran";
    }
    return locks.request(priceRoundsKey(scope), { ifAvailable: true }, async (lock) => {
      if (!lock) return "busy" as const;
      await body();
      return "ran" as const;
    });
  };

interface Kept {
  rounds: PriceRounds;
  /** Who wants to hear that prices were found: the screens that are open. */
  found: Set<() => void>;
}
const open = new Map<string, Kept>();

/** The round of this person in this household; the same one for every screen. */
export function priceRoundsOf(
  scope: string,
  options: { storage?: MinimalStorage | null; calls?: ReturnType<typeof priceCalls> } = {},
): Kept {
  const have = open.get(scope);
  if (have) return have;
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const key = priceRoundsKey(scope);
  const found = new Set<() => void>();
  const kept: Kept = {
    found,
    rounds: new PriceRounds({
      ...(options.calls ?? priceCalls(scope.slice(scope.indexOf(":") + 1))),
      load: () => readKeptPrices(storage?.getItem(key)),
      save: (state: KeptPrices) => storage?.setItem(key, JSON.stringify(state)),
      exclusive: exclusiveFor(scope),
      onFound: () => found.forEach((listener) => listener()),
    }),
  };
  // Never on the server, which draws this for everyone: a round there would outlive its request.
  if (typeof window !== "undefined") open.set(scope, kept);
  return kept;
}

/**
 * Stops every round and removes what is kept of any, of every account and household on this device: signing out, and
 * deleting the account. A look-up that is still on its way keeps nothing any more. Never throws.
 */
export function clearPriceRounds(storage: MinimalStorage | null = browserStorage()): void {
  for (const { rounds } of open.values()) rounds.end();
  open.clear();
  try {
    if (!storage) return;
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    for (const key of keys) if (key?.startsWith(PREFIX)) storage.removeItem(key);
  } catch {
    // nothing to remove
  }
}
