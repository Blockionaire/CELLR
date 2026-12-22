import type { Me } from "@cellr/domain";
import type { QueryClient } from "@tanstack/react-query";
import { fetchMe } from "../../api/cellar";
import type { ApiClient } from "../../api/client";
import { setActiveHousehold } from "../../api/households";
import { meKey } from "../../api/keys";
import { dropOtherHouseholds } from "../../api/query-cache";

/**
 * WHAT THE PROFILE'S WRITES DO TO THE CACHED ANSWERS (WP8). Plain functions over the query cache, so that
 * residue.test.ts runs exactly these.
 *
 * Another household active means: the new `Me` goes into the cache at once, and every answer of the person's other
 * households is dropped (`dropOtherHouseholds`, api/query-cache.ts) before anything of the new one is shown. The root
 * layout does the same whenever `Me` names another household (also one chosen on the web); doing it here as well
 * means it has happened before the write's caller goes on. The tabs then start again: Places and Profile are keyed by
 * person and household (their `_layout.tsx`).
 */

/** After the active household changed: its `Me`, and nothing left of the other households. */
export function afterSwitch(client: QueryClient, userId: string, me: Me): void {
  client.setQueryData(meKey(userId), me);
  if (me.activeHouseholdId) dropOtherHouseholds(client, userId, me.activeHouseholdId);
}

/**
 * After a profile or household write went through: `Me` and the households' members are fetched again. What is on
 * its way is cancelled first, so that an answer from before the write is not handed out as the new one (as
 * `refreshAfterChange` explains, api/query-cache.ts).
 */
export async function refreshAccount(client: QueryClient, userId: string): Promise<void> {
  const groups = [{ queryKey: ["me", userId] }, { queryKey: ["members", userId] }];
  await Promise.all(groups.map((filters) => client.cancelQueries(filters)));
  await Promise.all(groups.map((filters) => client.invalidateQueries(filters)));
}

/**
 * After leaving or deleting a household: the server forgets an active household I am no longer in (`me()` answers
 * null), and the guard would then show onboarding although I still have others. So when `Me` has no active one but
 * households remain, the first of them is made active, as a switch. With none left, `Me` says so and onboarding
 * follows. When this cannot reach the server, `Me` is marked out of date and fetched again later.
 */
export async function settleActive(options: {
  api: ApiClient;
  client: QueryClient;
  userId: string;
}): Promise<"kept" | "switched" | "none"> {
  const { api, client, userId } = options;
  try {
    let me = await fetchMe(api);
    let outcome: "kept" | "switched" | "none" = "kept";
    if (me.activeHouseholdId === null && me.households.length > 0) {
      me = await setActiveHousehold(api, me.households[0]!.id);
      outcome = "switched";
    } else if (me.activeHouseholdId === null) outcome = "none";
    afterSwitch(client, userId, me);
    return outcome;
  } catch (error) {
    await refreshAccount(client, userId).catch(() => undefined);
    throw error;
  }
}
