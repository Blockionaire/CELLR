import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * Reduce Transparency (Settings › Accessibility › Display & Text Size), read once for the whole app and kept up to
 * date by one listener, as Reduce Motion is (ui/motion.ts): with it on, glass is the solid surface, as iOS's own is.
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
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then(set)
      .catch(() => undefined);
    AccessibilityInfo.addEventListener("reduceTransparencyChanged", set);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useReducedTransparency(): boolean {
  return useSyncExternalStore(subscribe, () => reduced);
}
