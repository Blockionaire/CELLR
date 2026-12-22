import type { CellarView, Me } from "@cellr/domain";
import type { ApiClient } from "./client";

/**
 * The two reads the proof made, with the response types of the API's own contract (@cellr/domain). Their cache
 * keys are in keys.ts.
 */

/** Who am I, my households and which one is active. */
export const fetchMe = (api: ApiClient, signal?: AbortSignal): Promise<Me> =>
  api.get<Me>("/me", signal ? { signal } : undefined);

/** What is in the active household's cellar right now (the server decides which household: the profile's). */
export const fetchCellar = (api: ApiClient, signal?: AbortSignal): Promise<CellarView> =>
  api.get<CellarView>("/cellar", signal ? { signal } : undefined);
