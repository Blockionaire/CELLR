/**
 * A PRESS THAT WAITS FOR THE SERVER'S ANSWER. A wine's page can be a saved one for a moment, with a connection
 * (offline/saved-copy.ts, rule 6): nothing on it may change anything yet, and mostly the answer is there within a
 * second. A press in that time is not lost: its button shows that it waits, and does what it does once the page is the
 * server's. When the answer does not come, the button is off and says why, and nothing happens later by surprise.
 *
 * One press waits at a time, the last one. Any other press on the page takes its place (ui/press.tsx), and leaving the
 * page, the app leaving the front (device/network.ts) and the end of the session (offline/saved-copy.ts) end it.
 */
export interface HeldPress {
  /** `by`: the button. `what`: what it does, in words. A button that does something else by then does not do it. */
  hold(by: object, what: string): void;
  /** Whether this button's press waits. */
  has(by: object): boolean;
  /** Nothing waits any more; with `by`, only when it is that button's. */
  drop(by?: object): void;
  /** Takes it: true once, when this button's press waited and still means the same. */
  take(by: object, what: string): boolean;
  subscribe(listener: () => void): () => void;
}

export function createHeldPress(): HeldPress {
  let held: { by: object; what: string } | null = null;
  const listeners = new Set<() => void>();
  const set = (next: typeof held) => {
    if (next === held) return;
    held = next;
    for (const listener of [...listeners]) listener();
  };
  return {
    hold: (by, what) => set({ by, what }),
    has: (by) => held?.by === by,
    drop: (by) => {
      if (by === undefined || held?.by === by) set(null);
    },
    take(by, what) {
      if (held?.by !== by) return false;
      const same = held.what === what;
      set(null);
      return same;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** The app's own. */
export const heldPress = createHeldPress();

/** Where a wine's page stands: an ordinary one, one that waits for its answer in silence, or one that says it is saved. */
export type PageStage = "no" | "quiet" | "said";

/** What becomes of a press that waits, now. */
export const heldNow = (now: {
  stage: PageStage;
  /** Nothing can be changed, on this page or in the app. */
  readOnly: boolean;
  /** The button is off for a reason of its own by now. */
  off: boolean;
}): "waits" | "goes" | "stops" =>
  now.readOnly ? "stops" : now.stage === "quiet" ? "waits" : now.off ? "stops" : "goes";

/** Where a button stands that needs a part of the page which may still be the saved one (ui/until-fetched.tsx). */
export const fromLate = (now: {
  page: PageStage;
  late: boolean;
  fetching: boolean;
}): { stage: PageStage; off: boolean } =>
  now.page !== "no" || !now.late
    ? { stage: now.page, off: false }
    : now.fetching
      ? { stage: "quiet", off: false }
      : { stage: "no", off: true };
