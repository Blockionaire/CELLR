import type { QueryClient } from "@tanstack/react-query";
import { createQueryCacheCleaner } from "./api/query-cache";
import type { Cleaner } from "./auth/session";

/**
 * WHAT A WIPE CLEARS, besides the session itself: the session manager runs these on sign-out and whenever a session
 * ends by itself. A new cache that can hold anything of a person or a household (images, a queued upload, a file)
 * must be given a cleaner here in the same change (contract §3.5, protocol T10). runtime.ts wires exactly this list,
 * and the sign-out tests use it too, so they cannot drift apart.
 *
 * The Auth gateway is not on it: it holds nothing between calls (supabase-gateway.ts).
 */
export function wipeCleaners(client: QueryClient): Cleaner[] {
  return [createQueryCacheCleaner(client)];
}
