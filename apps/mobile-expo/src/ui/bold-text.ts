import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * Bold Text (Settings › Accessibility › Display & Text Size), read once for the whole app and kept up to date: one
 * listener, however many symbols there are on the screen.
 */
let bold = false;
let started = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (next === bold) return;
  bold = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  if (!started) {
    started = true;
    void AccessibilityInfo.isBoldTextEnabled()
      .then(set)
      .catch(() => undefined);
    AccessibilityInfo.addEventListener("boldTextChanged", set);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBoldText(): boolean {
  return useSyncExternalStore(subscribe, () => bold);
}
