import type { SessionStatus } from "../../auth/session";

/** Where the phone keeps that the introduction was seen (device/intro-marker.ts). */
export interface IntroMarker {
  exists(): boolean;
  write(): void;
}

/**
 * WHETHER THE INTRODUCTION WAS SEEN, on this phone only: nothing is sent, and it is not about a person. The phone is
 * asked once per launch. When it cannot say, the introduction counts as seen: it may never stand between someone and
 * signing in. A mark that cannot be written still counts until the app closes.
 */
export function createIntroStore(marker: IntroMarker) {
  let seen: boolean | null = null;
  const listeners = new Set<() => void>();
  const isSeen = (): boolean => {
    if (seen === null)
      try {
        seen = marker.exists();
      } catch {
        seen = true;
      }
    return seen;
  };
  return {
    seen: isSeen,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Read to its end, skipped, or not needed because someone is signed in: it does not come again. */
    finish() {
      if (isSeen()) return;
      seen = true;
      try {
        marker.write();
      } catch {
        // the next launch may show it once more; nothing else depends on it
      }
      for (const listener of [...listeners]) listener();
    },
  };
}

export type IntroStore = ReturnType<typeof createIntroStore>;

/**
 * Whether the introduction stands before sign-in: only once it is certain that nobody is signed in. While the session
 * is still being read it is not (someone signed in never sees it pass by), and in a build without its configuration
 * (`status` null) sign-in says what is wrong instead.
 */
export const introWanted = (status: SessionStatus | null, seen: boolean): boolean =>
  status === "signedOut" && !seen;
