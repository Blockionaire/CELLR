/**
 * WHETHER A FINGER IS ON THE 3D VIEW, across its gestures (turn, pinch, two-finger move): each begins and ends on its
 * own, and a pinch can end while a turn goes on. The page holds still while any one of them is going. Each call
 * answers the new state when it changed, and null when it did not: the view tells the page only then. A gesture that
 * ends twice, or ends without having begun, changes nothing.
 */
export interface Touches {
  begin: (gesture: string) => boolean | null;
  end: (gesture: string) => boolean | null;
  /** Every gesture is over (the view is going away). */
  clear: () => boolean | null;
  readonly touching: boolean;
}

export function createTouches(): Touches {
  const active = new Set<string>();
  const update = (change: () => void): boolean | null => {
    const was = active.size > 0;
    change();
    const now = active.size > 0;
    return now === was ? null : now;
  };
  return {
    begin: (gesture) => update(() => active.add(gesture)),
    end: (gesture) => update(() => active.delete(gesture)),
    clear: () => update(() => active.clear()),
    get touching() {
      return active.size > 0;
    },
  };
}
