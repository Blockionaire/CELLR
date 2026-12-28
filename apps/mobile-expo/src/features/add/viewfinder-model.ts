import type { TakenFile } from "../../scan/flow";

/**
 * THE VIEWFINDER'S RULES, without a screen (viewfinder.tsx draws it, device/live-camera.tsx is the camera):
 *
 * - the camera is asked for when the scanner opens, never sooner, and after a refusal never again: then the scanner
 *   leads to Settings, and coming back from there is noticed;
 * - a camera that reports a fault, or says nothing for `START_MS`, has failed: iOS's own camera takes the photos then,
 *   and "Try the camera again" starts a new one;
 * - the camera view is on the screen only while the viewfinder is in front of the person, and every time it comes back
 *   it is a new one, which starts: no photo is taken before that view says it is ready. (expo-camera says so once per
 *   view, and iOS ends an app that asks a camera for a photo while it is still starting);
 * - one photo at a time. A photo that is not there after `SHOT_MS` (the app left the screen in the middle of it) is
 *   given up and the camera starts afresh, as expo-camera would refuse every next one; should its file still come, it
 *   is deleted;
 * - the light goes out whenever the camera stops.
 */
export const START_MS = 8_000;

/** The sensor's shape, held upright. */
const PHOTO_SHAPE = 3 / 4;

/**
 * Where the live picture goes in a viewfinder of this size: as large as it must be to fill it, in the photo's own
 * shape, its middle in the middle; the viewfinder cuts off what sticks out. expo-camera cuts every photo to the shape
 * of its view: with the photo's own shape nothing is cut, and the whole photo is read, as with iOS's own camera.
 */
export function previewFrame(finder: { width: number; height: number }) {
  const width = Math.max(finder.width, finder.height * PHOTO_SHAPE);
  const height = width / PHOTO_SHAPE;
  return { width, height, left: (finder.width - width) / 2, top: (finder.height - height) / 2 };
}

/** Whether a camera view belongs on the screen; `front` as `here` was told. */
export const showsCamera = (state: Pick<FinderState, "phase">, front: boolean): boolean =>
  front && (state.phase === "starting" || state.phase === "live");

/**
 * Whether the viewfinder is in front of the person. A photo inside the camera is let out first, whatever comes over
 * it (a photo of the tray opened, the control centre): it was taken, so it must not be lost. Another screen in front,
 * or none, ends it all the same.
 */
export const inFront = (at: {
  focused: boolean;
  active: boolean;
  paused: boolean;
  shooting: boolean;
}): boolean => at.focused && (at.shooting || (at.active && !at.paused));

/** Runs one piece of work at a time: started again meanwhile, it does nothing. A double tap is one tap. */
export function createOnce(): (work: () => Promise<void>) => Promise<void> {
  let busy = false;
  return async (work) => {
    if (busy) return;
    busy = true;
    try {
      await work();
    } finally {
      busy = false;
    }
  };
}

/** The ways out of the viewfinder: the two that leave the scanner, and the list of the photos taken. */
export type Way = "close" | "byHand" | "review";

export interface Ways {
  /** The way being taken: its button shows that it waits, and nothing else can be started. */
  get(): Way | null;
  subscribe(listener: () => void): () => void;
  /**
   * Takes this way: `first` is waited for (the photo inside the camera), then `go`. Only one is taken at a time, from
   * the tap on, drawn or not: another tap, on whichever button, does nothing. After the list all are open again. After
   * a way that leaves the scanner they open only if the scanner is in front `LEFT_MS` later, or comes in front again
   * after that (nothing came of it), as it can still be tapped while it slides away; or at once when leaving failed.
   */
  take(way: Way, go: () => Promise<void> | void, first?: () => Promise<void>): Promise<void>;
  /** The scanner is in front, again. */
  back(): void;
}

/** Longer than a screen takes to slide away. */
export const LEFT_MS = 1_500;

export function createWays(deps: {
  /** Whether the scanner is the screen in front. */
  inFront: () => boolean;
  /** Runs `run` in `ms`. */
  later?: (run: () => void, ms: number) => void;
}): Ways {
  const later = deps.later ?? ((run: () => void, ms: number) => void setTimeout(run, ms));
  let taking: Way | null = null;
  /** It had its time to leave the scanner: in front from now on, the scanner was not left. */
  let overdue = false;
  const listeners = new Set<() => void>();
  const set = (way: Way | null) => {
    taking = way;
    for (const listener of [...listeners]) listener();
  };
  const back = () => {
    if (!overdue || !deps.inFront()) return;
    overdue = false;
    set(null);
  };
  return {
    back,
    get: () => taking,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async take(way, go, first) {
      if (taking) return;
      set(way);
      let left = false;
      try {
        await first?.();
        await go();
        left = way !== "review";
      } finally {
        if (!left) set(null);
        else
          later(() => {
            overdue = true;
            back();
          }, LEFT_MS);
      }
    },
  };
}

/** Where the frame begins, and what it leaves free at the foot (`lifted`: under photos in the tray): the web's parts. */
const PART = { top: 0.16, foot: 0.28, lifted: 0.38 } as const;
type FrameRoom = Record<keyof typeof PART, number>;

/** The frame in a viewfinder this high; `least` is what stands above and below it, which it never runs into. */
export const framePlan = (height: number, least: FrameRoom): FrameRoom => ({
  top: Math.max(height * PART.top, least.top),
  foot: Math.max(height * PART.foot, least.foot),
  lifted: Math.max(height * PART.lifted, least.lifted),
});

/** How high the viewfinder must be for words this high to stand inside its frame (`framePlan`), clear of the foot. */
export function heightFor(words: number, least: FrameRoom, tray: boolean): number {
  const foot = tray ? "lifted" : "foot";
  return Math.ceil(
    Math.max(
      words + least.top + least[foot],
      (words + least[foot]) / (1 - PART.top),
      (words + least.top) / (1 - PART[foot]),
      words / (1 - PART.top - PART[foot]),
    ),
  );
}

export const SHOT_MS = 10_000;

export type FinderPhase =
  /** iOS is asking the person (or has not answered whether it must). */
  | "asking"
  /** Not allowed: only Settings can change it. */
  | "refused"
  /** Allowed, and no picture yet. */
  | "starting"
  | "live"
  | "failed";

export interface FinderState {
  phase: FinderPhase;
  /** Which camera view this is: a new one for every start. */
  attempt: number;
  light: boolean;
  /** A photo is being taken: the shutter waits for its file. */
  shooting: boolean;
}

export interface Finder {
  get(): FinderState;
  subscribe(listener: () => void): () => void;
  /** The scanner shows its viewfinder: asks for the camera if need be, and starts it. */
  open(): Promise<void>;
  /** The viewfinder went away: whatever is still on its way changes nothing any more. */
  close(): void;
  /**
   * Whether the viewfinder is in front of the person now (the app in the foreground, nothing over the screen). When it
   * no longer is, its camera view goes, and the next one starts when it is again.
   */
  here(now: boolean): void;
  /** The camera view of this attempt is on the screen. */
  shown(attempt: number): void;
  /**
   * The app left the foreground: said in iOS's own event, as coming back at once may never be drawn (`here`). The
   * camera is stopped then, so its view is done for, and the next one starts. One kept for the photo inside it goes
   * once that photo is out (or given up). However often it is said in one absence (iOS says "inactive", then
   * "background"), and `here` after it, there is one next view: one that was never shown is not replaced.
   */
  interrupted(): void;
  /** What the camera view of this attempt says. An earlier one's word counts for nothing. */
  ready(attempt: number): void;
  broken(attempt: number): void;
  retry(): void;
  toggleLight(): void;
  /** Takes a photo with `take`; null when the camera is not live or is taking one already. */
  shoot(take: () => Promise<TakenFile>): Promise<TakenFile | null>;
  /** Once no photo is being taken any more: before the viewfinder is left on purpose, so that none is lost. */
  settled(): Promise<void>;
}

export function createFinder(deps: {
  camera: {
    allowed(ask: boolean): Promise<boolean>;
    discard(file: TakenFile): Promise<void>;
  };
  /** Runs `run` in `ms`; answers how to call it off. */
  later?: (run: () => void, ms: number) => () => void;
}): Finder {
  const { camera } = deps;
  const later =
    deps.later ??
    ((run: () => void, ms: number) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    });
  let state: FinderState = { phase: "asking", attempt: 0, light: false, shooting: false };
  const listeners = new Set<() => void>();
  let waiting: (() => void)[] = [];
  /** Moved on by every open and close: an answer to an earlier one is not used. */
  let visit = 0;
  let isOpen = false;
  let isHere = false;
  let pausedUnderPhoto = false;
  /** The last attempt whose view was on the screen: only that one can be done for. */
  let seen = 0;
  let callOff: () => void = () => undefined;

  const set = (change: Partial<FinderState>) => {
    state = { ...state, ...change };
    for (const listener of [...listeners]) listener();
  };

  /** Waits for the new camera view's word: only while it is on the screen, as it starts there. */
  const wait = () => {
    callOff();
    const { attempt } = state;
    callOff = later(() => {
      if (state.attempt === attempt && state.phase === "starting") set({ phase: "failed" });
    }, START_MS);
  };
  const start = () => {
    callOff();
    set({ phase: "starting", attempt: state.attempt + 1, light: false });
    if (isHere) wait();
  };

  /** The view on the screen is done for: the next one is another. */
  const renew = () => {
    if (seen === state.attempt) start();
  };

  const ask = async (withPrompt: boolean) => {
    const mine = visit;
    let allowed: boolean;
    try {
      allowed = await camera.allowed(withPrompt);
    } catch {
      if (mine === visit) set({ phase: "failed" });
      return;
    }
    if (mine !== visit) return;
    if (!allowed) set({ phase: "refused" });
    else if (state.phase === "asking" || state.phase === "refused") start();
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open() {
      visit += 1;
      isOpen = true;
      set({ phase: "asking", light: false });
      return ask(true);
    },
    close() {
      visit += 1;
      isOpen = false;
      isHere = false;
      callOff();
      // opened again, it begins again: the camera it had is gone
      set({ phase: "asking", light: false });
    },
    here(now) {
      if (now === isHere) return;
      isHere = now;
      if (!isOpen) return;
      if (state.phase === "refused") {
        if (now) void ask(false); // back from Settings, perhaps
      } else if (state.phase === "starting" || state.phase === "live") {
        if (now) return wait();
        callOff(); // it is not waited for while it is away
        renew(); // this one is gone, and its word counts for nothing any more
      }
    },
    shown(attempt) {
      if (attempt === state.attempt) seen = attempt;
    },
    interrupted() {
      if (state.shooting) pausedUnderPhoto = true;
      else if (isOpen && (state.phase === "starting" || state.phase === "live")) renew();
    },
    ready(attempt) {
      if (attempt !== state.attempt || state.phase !== "starting") return;
      callOff();
      seen = attempt;
      set({ phase: "live" });
    },
    broken(attempt) {
      if (attempt !== state.attempt || (state.phase !== "starting" && state.phase !== "live"))
        return;
      callOff();
      set({ phase: "failed", light: false });
    },
    retry() {
      if (isOpen && state.phase === "failed") {
        set({ phase: "asking" });
        void ask(true);
      }
    },
    toggleLight() {
      if (state.phase === "live") set({ light: !state.light });
    },
    shoot(take) {
      if (!isHere || state.phase !== "live" || state.shooting) return Promise.resolve(null);
      const { attempt } = state;
      set({ shooting: true });
      return new Promise((resolve, reject) => {
        let over = false;
        const end = (tell: () => void) => {
          over = true;
          stopWaiting();
          set({ shooting: false });
          if (pausedUnderPhoto && isOpen && state.attempt === attempt && state.phase === "live")
            start();
          pausedUnderPhoto = false;
          const told = waiting;
          waiting = [];
          for (const go of told) go();
          tell();
        };
        const lost = (error: unknown) =>
          end(() => {
            if (isOpen && state.attempt === attempt && state.phase === "live") start();
            reject(error);
          });
        const stopWaiting = later(() => lost(new Error("The camera gave no photo.")), SHOT_MS);
        take().then(
          (file) => (over ? void camera.discard(file) : end(() => resolve(file))),
          (error: unknown) => {
            if (!over) lost(error);
          },
        );
      });
    },
    settled: () =>
      state.shooting ? new Promise((resolve) => void waiting.push(resolve)) : Promise.resolve(),
  };
}
