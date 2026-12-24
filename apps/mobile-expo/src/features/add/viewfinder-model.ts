import type { TakenFile } from "../../scan/flow";

/**
 * THE VIEWFINDER'S RULES, without a screen (viewfinder.tsx draws it, device/live-camera.tsx is the camera):
 *
 * - the camera is asked for when the scanner opens, never sooner, and after a refusal never again: then the scanner
 *   leads to Settings, and coming back from there is noticed;
 * - a camera that reports a fault, or says nothing for `START_MS` in front of the person, has failed: iOS's own camera takes the photos then,
 *   and "Try the camera again" starts a new one;
 * - one photo at a time. A photo that is not there after `SHOT_MS` (the app left the screen in the middle of it) is
 *   given up and the camera starts afresh, as expo-camera would refuse every next one; should its file still come, it
 *   is deleted;
 * - the light goes out whenever the camera stops.
 */
export const START_MS = 8_000;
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
  /** Whether the viewfinder is in front of the person now (the app in the foreground, nothing over the screen). */
  here(now: boolean): void;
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
  let inFront = true;
  let callOff: () => void = () => undefined;

  const set = (change: Partial<FinderState>) => {
    state = { ...state, ...change };
    for (const listener of [...listeners]) listener();
  };

  /** Out of sight the camera rests, so its time to start only runs while the viewfinder is in front. */
  const limitStart = () => {
    callOff();
    if (!inFront) return;
    const { attempt } = state;
    callOff = later(() => {
      if (state.attempt === attempt && state.phase === "starting") set({ phase: "failed" });
    }, START_MS);
  };
  const start = () => {
    set({ phase: "starting", attempt: state.attempt + 1, light: false });
    limitStart();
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
      callOff();
      set({ light: false });
    },
    here(now) {
      inFront = now;
      if (isOpen && state.phase === "starting") limitStart();
      if (!now) {
        if (state.light) set({ light: false });
      } else if (isOpen && state.phase === "refused") void ask(false); // back from Settings, perhaps
    },
    ready(attempt) {
      if (attempt !== state.attempt || state.phase !== "starting") return;
      callOff();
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
      if (state.phase !== "live" || state.shooting) return Promise.resolve(null);
      const { attempt } = state;
      set({ shooting: true });
      return new Promise((resolve, reject) => {
        let over = false;
        const end = (tell: () => void) => {
          over = true;
          stopWaiting();
          set({ shooting: false });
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
