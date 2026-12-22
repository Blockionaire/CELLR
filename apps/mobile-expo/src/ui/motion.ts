import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { durations } from "./tokens";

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
