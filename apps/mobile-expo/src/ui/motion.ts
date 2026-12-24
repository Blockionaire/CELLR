import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";
import { durations } from "./tokens";

/**
 * What a pressed card, place spot or chip does, the same everywhere: it gives a little, or under Reduce Motion it
 * only dims (see `useReducedMotion`).
 */
export const PRESSED_SCALE = 0.97;
export const PRESSED = { transform: [{ scale: PRESSED_SCALE }] } as const;
export const PRESSED_STILL = { opacity: 0.7 } as const;

/**
 * The two springs of a press (ui/press.tsx): in at once and without a bounce, so the finger feels it land; out a
 * little slower with a small overshoot, so it lets go softly. Animated.spring's speed and bounciness.
 */
export const PRESS_IN = { speed: 40, bounciness: 0 } as const;
export const PRESS_OUT = { speed: 16, bounciness: 8 } as const;

/**
 * Reduce Motion (Settings › Accessibility › Motion), read once for the whole app and kept up to date by one
 * listener: a cellar of cards or a place of hundreds of spots asks it as often as it likes and costs nothing.
 */
let reduced = false;
let started = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (next === reduced) return;
  reduced = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  if (!started) {
    started = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(set)
      .catch(() => undefined);
    AccessibilityInfo.addEventListener("reduceMotionChanged", set);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The web's rule holds here too: when Reduce Motion is on, nothing moves; what changes still changes. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => reduced);
}

/** The web's three durations, or zero under Reduce Motion. */
export function useDurations(): Record<keyof typeof durations, number> {
  return useReducedMotion() ? { quick: 0, base: 0, slow: 0 } : durations;
}
