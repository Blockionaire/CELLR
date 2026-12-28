import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * Whether VoiceOver is on, for the whole app at once: asked of iOS once, on first use, and kept up to date from then on.
 * A screen that opens later knows it in its very first frame, so nothing is laid out one way for a frame and then
 * again the other way (a preview pinned and then let go is mounted twice). Only the very first use waits for iOS's
 * answer.
 */
let on = false;
let asked = false;
const listeners = new Set<() => void>();
const tell = (value: boolean) => {
  if (value === on) return;
  on = value;
  for (const listener of listeners) listener();
};

function subscribe(listener: () => void): () => void {
  if (!asked) {
    asked = true;
    void AccessibilityInfo.isScreenReaderEnabled()
      .then(tell)
      .catch(() => undefined);
    // for the app's whole life: one listener, however many screens ask
    AccessibilityInfo.addEventListener("screenReaderChanged", tell);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const nothing = () => () => undefined;
const current = () => on;

/**
 * Whether VoiceOver is on, kept up to date while the component lives. `enabled` false: not followed (always false), for
 * a caller that only needs it some of the time.
 */
export function useScreenReader(enabled = true): boolean {
  const value = useSyncExternalStore(enabled ? subscribe : nothing, current);
  return enabled && value;
}
