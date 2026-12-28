/**
 * Something the app shows a person once, so that they know it is there: that a row of the list can be swiped
 * (swipe-hint.ts), that the bottle on a wine's page can be turned (turn-hint.ts).
 *
 * What is kept is an empty file that says "shown" and nothing of whom (device/install-marker-file.ts). A wipe takes
 * it away (wipe.ts), so the next person who signs in on this phone is shown it too. It is written before anything
 * moves, and a hint that cannot be remembered is not given: it never comes a second time. Someone who does it
 * themselves before that has found it already, and is shown nothing.
 */
export interface HintMarker {
  exists(): Promise<boolean>;
  write(): Promise<void>;
  remove(): Promise<void>;
}

export function createHint(marker: HintMarker) {
  /** Given, or not needed, since the last wipe. */
  let known = false;
  return {
    /** Takes the one hint: true exactly once for each person. Never rejects. */
    async take(): Promise<boolean> {
      if (known) return false;
      known = true;
      try {
        if (await marker.exists()) return false;
        await marker.write();
        return true;
      } catch {
        return false;
      }
    },
    /** For the next person. */
    async clear(): Promise<void> {
      known = false;
      await marker.remove();
    },
  };
}

export type Hint = ReturnType<typeof createHint>;
