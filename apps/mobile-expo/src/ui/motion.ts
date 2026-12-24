import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { durations } from "./tokens";

/**
 * What a pressed card, place spot or chip does, the same everywhere: it gives a little, or under Reduce Motion it
 * only dims (see `useReducedMotion`).
 */
export const PRESSED = { transform: [{ scale: 0.97 }] } as const;
export const PRESSED_STILL = { opacity: 0.7 } as const;

/**
 * Reduce Motion (Settings › Accessibility › Motion). The web's rule holds here too: when it is on, every duration
 * is nothing; what changes still changes, it just does not move.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      if (live) setReduced(on);
    });
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

/** The web's three durations, or zero under Reduce Motion. */
export function useDurations(): Record<keyof typeof durations, number> {
  const reduced = useReducedMotion();
  return reduced ? { quick: 0, base: 0, slow: 0 } : durations;
}
