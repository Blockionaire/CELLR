/**
 * DRAWING ONLY WHILE SOMETHING MOVES. A 3D view that redraws sixty times a second while nothing changes drains the
 * battery and warms the phone; this loop draws one frame when asked (`invalidate`), keeps going only while `step` says
 * something is still moving (a spin coming to rest, a bottle sliding out, the camera swinging in), and then stops
 * completely: no timer, no frame callback left waiting. `pause` (the screen out of view, the app in the background)
 * stops it at once and keeps it stopped until `resume`, which draws one frame, so the view is right when it is back.
 *
 * A frame that throws (the graphics gave out) stops the loop for good and is handed to `onError` once: the view then
 * lets the screen fall back, instead of an error that nobody catches on a frame callback.
 *
 * Pure: the frame callback is passed in, so the tests drive it by hand.
 */

export interface DrawLoopDeps {
  requestFrame: (cb: (now: number) => void) => number;
  cancelFrame: (handle: number) => void;
  /** Move everything on by `dt` seconds; true while something is still moving and needs another frame. */
  step: (dt: number) => boolean;
  draw: () => void;
  /** A frame threw: the loop has stopped. */
  onError: (error: unknown) => void;
}

export interface DrawLoop {
  /** Something changed (a finger moved, a colour changed): draw a frame soon. Many calls before it make one frame. */
  invalidate: () => void;
  pause: () => void;
  resume: () => void;
  /** For good: the view is gone. */
  stop: () => void;
  /** Whether a frame is waiting to be drawn (for tests and the view's own checks). */
  readonly running: boolean;
}

/** A frame after a long gap (the phone was busy) moves things on by at most this much, so nothing jumps. */
export const MAX_STEP = 1 / 20;

export function createDrawLoop(deps: DrawLoopDeps): DrawLoop {
  let handle: number | null = null;
  let last: number | null = null;
  let paused = false;
  let stopped = false;

  const frame = (now: number) => {
    handle = null;
    if (paused || stopped) return;
    const dt = last === null ? 0 : Math.min(MAX_STEP, Math.max(0, (now - last) / 1000));
    let moving: boolean;
    try {
      moving = deps.step(dt);
      deps.draw();
    } catch (error) {
      stopped = true;
      last = null;
      deps.onError(error);
      return;
    }
    if (moving) {
      last = now;
      handle = deps.requestFrame(frame);
    } else {
      last = null;
    }
  };

  const invalidate = () => {
    if (paused || stopped || handle !== null) return;
    handle = deps.requestFrame(frame);
  };

  const cancel = () => {
    if (handle !== null) deps.cancelFrame(handle);
    handle = null;
    last = null;
  };

  return {
    invalidate,
    pause: () => {
      paused = true;
      cancel();
    },
    resume: () => {
      if (stopped) return;
      paused = false;
      invalidate();
    },
    stop: () => {
      stopped = true;
      cancel();
    },
    get running() {
      return handle !== null;
    },
  };
}

/**
 * Giving up on the graphics: the loop stops and the GPU's things are freed, each in its own try (freeing a context
 * that is already lost can throw too), and then, always, the screen is told, so that it falls back.
 */
export function giveUp(steps: { stop: () => void; dispose: () => void; report: () => void }): void {
  try {
    steps.stop();
  } catch {
    // stopped anyway: nothing more is drawn
  }
  try {
    steps.dispose();
  } catch {
    // what could not be freed goes with the view
  }
  steps.report();
}
