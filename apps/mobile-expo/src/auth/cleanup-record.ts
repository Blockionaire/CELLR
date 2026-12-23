import type { InstallMarker } from "./install-marker";

/**
 * WHETHER EVERY CLEANER OF THE LAST WIPE HAS RUN, remembered across a restart (auth/session.ts, rule 8).
 *
 * The fact lives in a marker in the app's own sandbox, "cleaned" (device/install-marker-file.ts). It holds nothing:
 * its existence is the fact, so no personal data is stored. A missing marker means a cleaner may be owed, and that
 * is the safe reading of every case this file cannot tell apart:
 * - a wipe takes the marker away BEFORE it starts (a sign-out already when it begins), and writes it back only after
 *   every cleaner has run: a kill at any moment in between leaves it missing;
 * - a cleaner that failed leaves it missing, also across any number of restarts, until one run of all of them worked;
 * - a fresh install has none (iOS deletes it with the app; the caches go with it, so running the cleaners is cheap);
 * - an upgrade from a version without the marker has none either: that version may have let someone in after a
 *   restart over a failed cleaner, so the cleaners run once more;
 * - a marker that cannot be read counts as missing.
 *
 * Running the cleaners when nothing was owed is harmless at launch: nothing in memory belongs to anyone yet, and
 * what is on disk (photo files, the image cache) belongs to nobody signed in now.
 *
 * `remove` must have deleted the file before its promise is returned, like the install marker's.
 */
export type CleanedMarker = Pick<InstallMarker, "exists" | "write" | "remove">;

export interface CleanupRecord {
  /**
   * A wipe begins: records that its cleaners are owed (the marker is taken away synchronously). Answers a mark for
   * `settle`; a later `owe` makes that mark stale.
   */
  owe(): number;
  /** At launch: whether a cleaner may be owed from an earlier launch. Never throws: unreadable counts as owed. */
  owedAtLaunch(): Promise<boolean>;
  /**
   * Every cleaner has run for the debt that `mark` stands for: the marker is written back, unless a newer debt came
   * meanwhile. Never throws: a marker that stays missing only means the next launch runs the cleaners again.
   */
  settle(mark: number): Promise<void>;
  /**
   * A debt is owed and is not on disk: the marker may still be there, so a restart would forget it. The wipe's
   * error then gives no restart advice (session.ts, rule 7).
   */
  unrecorded(): boolean;
}

/** Without a marker (tests that are not about restarts): a debt is remembered in memory only, as before. */
export function createCleanupRecord(marker?: CleanedMarker): CleanupRecord {
  let debts = 0;
  /** A debt was asked for and has not been settled. */
  let owing = false;
  /** Known to be missing on disk: a removal worked, and no write has come since. */
  let missing = false;

  const takeAway = (): Promise<void> => {
    if (!marker) return Promise.resolve();
    return marker.remove().then(
      () => {
        missing = true;
      },
      () => {
        // Still there, or still missing if it was: a failed delete changes nothing on disk.
      },
    );
  };

  return {
    owe() {
      debts += 1;
      owing = true;
      void takeAway();
      return debts;
    },
    async owedAtLaunch() {
      if (!marker) return false;
      try {
        missing = !(await marker.exists());
        return missing;
      } catch {
        return true;
      }
    },
    async settle(mark) {
      if (mark !== debts) return;
      owing = false; // every cleaner has run: nothing is owed, whatever the disk says
      if (!marker) return;
      try {
        await marker.write();
      } catch {
        return; // still missing (`write` fails when the file is not there afterwards): run again next launch
      }
      if (mark === debts) {
        missing = false;
        return;
      }
      // A new wipe began while the marker was being written: its debt must not be hidden by this write.
      missing = false;
      await takeAway();
    },
    unrecorded: () => marker !== undefined && owing && !missing,
  };
}
