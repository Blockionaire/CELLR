/**
 * A picture's flight between two pages (ui/flight.tsx), without React Native, so it runs under Node: the web's shared
 * element (`share="wine-morph"` in apps/web/src/features/cellar/wine-picture.tsx, 420 ms on its spring, the two
 * pictures crossing over in the first 260 ms). A tapped card's picture flies to the place its page keeps for it, and
 * back to the card when that page is left by its back button.
 *
 * Every flight ends, whatever happens: a page that never shows its place, a page left while the picture is still on its
 * way, a second card tapped at once. Then the picture fades where it is, or is simply gone, and nothing it hid stays
 * hidden. A flight is never longer than CAP_MS.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How long a picture waits at its card for its page to show where it lands; then it fades there. */
export const WAIT_MS = 600;
/** How long it may wait on a page that is still loading, at the place the page keeps for it; then it fades. */
export const PARK_MS = 4000;
/** No flight lasts longer than this, from the tap: then it is gone, and everything it hid shows again. */
export const CAP_MS = 6000;
/** The web's spring (`--ease-spring`: about stiffness 300, damping 26), for Animated.spring. */
export const FLIGHT_SPRING = { stiffness: 300, damping: 26, mass: 1 } as const;
/** Of the flight's way, how much the two pictures take to cross over: the web's 260 ms of 420. */
export const CROSS_OVER = 260 / 420;

/** What the page lands the picture on: its own picture, or the place a page that is still loading keeps for it. */
export type Landing = "picture" | "place";

/**
 * `waiting` at its card for the page to show where it lands; `flying` (its way is `stops`, one leg after another);
 * `parked` on the place of a page that is still loading; `fading` where it is (landed, or given up), then gone.
 */
export type Phase = "waiting" | "flying" | "parked" | "fading";

export interface Flight<Face> {
  id: number;
  /** What the flight is of: a wine's vintage id. */
  key: string;
  /** Which card it left from (more than one card may show the same wine). */
  source: string;
  /** `in`: from a card to its page; `out`: back from the page to the card. */
  direction: "in" | "out";
  phase: Phase;
  /** Its way: the card first, then each place it is sent to. Going out it is flown backwards, to the card. */
  stops: Rect[];
  /** How many legs it is to have flown once this one is done. */
  legs: number;
  /** The pictures it shows: the card's, and the page's. */
  faces: Face;
}

export interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Whether a measured rectangle is a real one on the screen (a view not laid out yet measures 0 by 0). */
export const real = (r: Rect | null | undefined): r is Rect =>
  r !== null &&
  r !== undefined &&
  r.width > 0 &&
  r.height > 0 &&
  [r.x, r.y, r.width, r.height].every(Number.isFinite);

export function createFlights<Face>(timers: Timers = realTimers) {
  let flight: Flight<Face> | null = null;
  let landing: Landing | null = null;
  /** A picture that arrived while the flight was on its way to a place: the leg after this one. */
  let next: Rect | null = null;
  let ids = 0;
  const listeners = new Set<() => void>();
  /** Where each card a flight left from was, by wine: the way back (if that card is still there). */
  const from = new Map<string, { source: string; rect: Rect; faces: Face }>();
  const mounted = new Map<string, number>();
  let wait: unknown = null;
  let cap: unknown = null;

  const emit = () => {
    for (const listener of listeners) listener();
  };
  const stopWait = () => {
    if (wait !== null) timers.clear(wait);
    wait = null;
  };
  const set = (made: Flight<Face> | null) => {
    flight = made;
    emit();
  };
  const end = () => {
    stopWait();
    if (cap !== null) timers.clear(cap);
    cap = null;
    landing = null;
    next = null;
    if (flight) set(null);
  };
  const fade = () => {
    stopWait();
    if (flight && flight.phase !== "fading") set({ ...flight, phase: "fading" });
  };
  const waitFor = (ms: number, id: number) => {
    stopWait();
    wait = timers.set(() => {
      wait = null;
      if (flight?.id === id) fade();
    }, ms);
  };
  const start = (made: Omit<Flight<Face>, "id">) => {
    end();
    const id = ++ids;
    set({ ...made, id });
    cap = timers.set(() => {
      cap = null;
      if (flight?.id === id) end();
    }, CAP_MS);
    return id;
  };
  const leg = (to: Rect) => {
    if (!flight) return;
    set({ ...flight, phase: "flying", stops: [...flight.stops, to], legs: flight.legs + 1 });
  };

  return {
    get: (): Flight<Face> | null => flight,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** A card is on the screen (`source`); its way back is kept only while it is. */
    mount(source: string): () => void {
      mounted.set(source, (mounted.get(source) ?? 0) + 1);
      return () => {
        const left = (mounted.get(source) ?? 1) - 1;
        if (left > 0) return void mounted.set(source, left);
        mounted.delete(source);
        for (const [key, way] of from) if (way.source === source) from.delete(key);
      };
    },

    /** A card was tapped: its picture lifts off where it is, and waits for its page to show where it lands. */
    launch(key: string, source: string, rect: Rect, faces: Face): number | null {
      if (!real(rect)) return null;
      from.set(key, { source, rect, faces });
      const id = start({
        key,
        source,
        direction: "in",
        phase: "waiting",
        stops: [rect],
        legs: 0,
        faces,
      });
      waitFor(WAIT_MS, id);
      return id;
    },

    /**
     * The page of `key` shows where the picture lands (`rect`, on the screen): the picture itself, or the place a page
     * that is still loading keeps for it. Answers whether a flight was waiting for it.
     */
    arrive(key: string, rect: Rect, as: Landing): boolean {
      if (!flight || flight.key !== key || flight.direction !== "in" || !real(rect)) return false;
      if (flight.phase === "waiting") {
        stopWait();
        landing = as;
        leg(rect);
        return true;
      }
      if (as !== "picture" || landing !== "place") return false;
      landing = "picture";
      if (flight.phase === "parked") {
        stopWait();
        leg(rect);
      } else next = rect; // still on its way to the place: on from there
      return true;
    },

    /** A leg was flown (`legs`, as the flight had it). */
    done(id: number, legs: number): void {
      if (!flight || flight.id !== id || flight.phase !== "flying" || flight.legs !== legs) return;
      if (flight.direction === "out") return end();
      if (next) {
        const to = next;
        next = null;
        return leg(to);
      }
      if (landing === "place") {
        set({ ...flight, phase: "parked" });
        return waitFor(PARK_MS, id);
      }
      fade(); // landed on the page's own picture, which shows beneath it now
    },

    /** It has faded. */
    gone(id: number): void {
      if (flight?.id === id) end();
    },

    /**
     * The page of `key` is no longer in front (left, covered, or gone): a picture on its way there is gone at once, and
     * the way back is forgotten, so a page of this wine opened later some other way (History, a scan, the 3D cellar)
     * never flies to the card's old place.
     */
    leave(key: string): void {
      from.delete(key);
      if (flight?.key === key && flight.direction === "in") end();
    },

    /**
     * The page of `key` could not be loaded: a picture waiting for it, or on the place it kept, fades where it is at
     * once, instead of hovering over the page's message.
     */
    giveUp(key: string): void {
      if (flight?.key === key && flight.direction === "in") fade();
    },

    /**
     * The page of `key` is left by its back button, its picture at `rect`: back to the card it came from, if that card
     * is still there. Answers whether it flies.
     */
    back(key: string, rect: Rect): boolean {
      const way = from.get(key);
      if (!way || !mounted.has(way.source) || !real(rect) || !real(way.rect)) return false;
      // still on its way in: it is not where the way back starts (leaving the page simply ends it)
      if (flight?.key === key && flight.direction === "in" && flight.phase !== "fading")
        return false;
      from.delete(key); // flown once: the next time the page is opened from a card, that card is the way back
      start({
        key,
        source: way.source,
        direction: "out",
        phase: "flying",
        stops: [way.rect, rect],
        legs: 1,
        faces: way.faces,
      });
      return true;
    },

    /** Whether the card `source` is to hide its own picture: it is in the air. */
    hidesCard(source: string): boolean {
      return flight !== null && flight.source === source && flight.phase !== "fading";
    },

    /** Whether the page of `key` is to hide its picture: the flying one is not there yet (or is leaving with it). */
    hidesPicture(key: string): boolean {
      if (!flight || flight.key !== key) return false;
      return flight.direction === "out" || flight.phase !== "fading";
    },
  };
}

export type Flights<Face> = ReturnType<typeof createFlights<Face>>;

export interface Range {
  inputRange: number[];
  outputRange: number[];
  extrapolate: "extend" | "clamp";
}

const centre = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/**
 * The page's picture in the air, laid out at the last of `stops` and moved from there: along the flight's progress `p`
 * (0 at the card, 1 at the first place, and so on) its centre follows the stops' centres and its height their heights,
 * at one scale, so it never stretches. Past the ends it goes on (the spring overshoots a hair and settles).
 */
export function pictureWay(stops: Rect[]) {
  const end = stops[stops.length - 1]!;
  const c = centre(end);
  const inputRange = stops.map((_, i) => i);
  const along = (value: (r: Rect) => number): Range => ({
    inputRange,
    outputRange: stops.map(value),
    extrapolate: "extend",
  });
  return {
    x: along((r) => centre(r).x - c.x),
    y: along((r) => centre(r).y - c.y),
    scale: along((r) => r.height / end.height),
    // it comes in over the first part of the first leg, and stays
    opacity: { inputRange: [0, CROSS_OVER], outputRange: [0, 1], extrapolate: "clamp" } as Range,
  };
}

/**
 * The card's picture in the air, laid out where the card is and moved from there towards the first place, at one
 * scale; it goes over the first part of the way.
 */
export function cardWay(card: Rect, to: Rect) {
  const a = centre(card);
  const b = centre(to);
  return {
    x: { inputRange: [0, 1], outputRange: [0, b.x - a.x], extrapolate: "extend" } as Range,
    y: { inputRange: [0, 1], outputRange: [0, b.y - a.y], extrapolate: "extend" } as Range,
    scale: {
      inputRange: [0, 1],
      outputRange: [1, to.height / card.height],
      extrapolate: "extend",
    } as Range,
    opacity: { inputRange: [0, CROSS_OVER], outputRange: [1, 0], extrapolate: "clamp" } as Range,
  };
}
