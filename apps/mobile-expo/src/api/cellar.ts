import type { CellarView, Me } from "@cellr/domain";
import type { ApiClient } from "./client";

/**
 * The two reads this proof makes, with the response types of the API's own contract (@cellr/domain).
 *
 * Every cache key starts with the person and, for cellar data, the household it belongs to: an answer fetched for
 * one account or household can never be shown for another, even if a wipe were missed.
 */
export const meKey = (userId: string) => ["me", userId] as const;
export const cellarKey = (userId: string, householdId: string) =>
  ["cellar", userId, householdId] as const;
/** The household's places and what sits in each spot (api/bottles.ts, fetchRacks). */
export const racksKey = (userId: string, householdId: string) =>
  ["racks", userId, householdId] as const;

/** The kinds of answer that belong to one household; dropped when the active household changes. */
export const HOUSEHOLD_KINDS: readonly string[] = ["cellar", "racks"];

/** Who am I, my households and which one is active. */
export const fetchMe = (api: ApiClient, signal?: AbortSignal): Promise<Me> =>
  api.get<Me>("/me", signal ? { signal } : undefined);

/** What is in the active household's cellar right now (the server decides which household: the profile's). */
export const fetchCellar = (api: ApiClient, signal?: AbortSignal): Promise<CellarView> =>
  api.get<CellarView>("/cellar", signal ? { signal } : undefined);
