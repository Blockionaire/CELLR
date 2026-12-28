/**
 * "HOW DO PEOPLE KNOW IT WORKS LIKE THIS?": the first time someone has the cellar's list with wines on it, its first
 * row slides open once by itself, so that the heart behind it is seen, and closes again. Under Reduce Motion one plain
 * sentence above the list says it instead. With VoiceOver on nothing does: the heart on the row is a button of its own
 * there, and a swipe is VoiceOver's.
 *
 * What is kept is an empty file that says "shown" and nothing of whom (device/install-marker-file.ts). A wipe takes
 * it away (wipe.ts), so the next person who signs in on this phone is shown it too. It is written before the row
 * moves, and a hint that cannot be remembered is not given: it never comes a second time. Someone who swipes a row
 * before that has found it already, and is shown nothing.
 */
export interface HintMarker {
  exists(): Promise<boolean>;
  write(): Promise<void>;
  remove(): Promise<void>;
}

export function createSwipeHint(marker: HintMarker) {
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

export type SwipeHint = ReturnType<typeof createSwipeHint>;

/** How long the list has been there, its wines risen in, before its first row opens; and again if it was not seen. */
export const HINT_AFTER = 1400;
/** The sentence comes sooner: it moves the wines under it, and that is over before a finger is on one. */
export const WORDS_AFTER = 400;

/** How this page gives the hint, or null while it cannot. */
export function hintFor(page: {
  /** The list is the view that is chosen, and its page is in view. */
  list: boolean;
  /** Its first wine can be starred: there is one, and the phone is online. */
  stars: boolean;
  reduced: boolean;
  screenReader: boolean;
}): "row" | "words" | null {
  if (!page.list || !page.stars || page.screenReader) return null;
  return page.reduced ? "words" : "row";
}

/** Whether a row is on the screen whole: under the bar that sticks and above the tabs. */
export const inSight = (top: number, height: number, screen: number): boolean =>
  top >= UNDER_BAR && top + height <= screen - OVER_TABS;
const UNDER_BAR = 110;
const OVER_TABS = 90;
