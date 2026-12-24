import { getRuntime } from "../../runtime";

/**
 * Whether this build has the friends area (config/env.ts, EXPO_PUBLIC_CELLR_FRIENDS). Off: its screens are not in the
 * stack (app/_layout.tsx), nothing on Home, in Profile or on a wine's page leads to it, and none of its requests is
 * made. The one place that asks, so that no screen decides for itself.
 */
export function friendsOn(): boolean {
  const result = getRuntime();
  return result.ok && result.runtime.config.friends;
}
