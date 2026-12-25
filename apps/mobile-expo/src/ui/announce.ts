import { useEffect, useRef } from "react";
import { AccessibilityInfo } from "react-native";

/** Says `text` to VoiceOver after what it is saying now (queued: a tap's own feedback is never cut off). */
export const say = (text: string) =>
  AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });

/**
 * Says a message to VoiceOver when it appears or changes, once. `accessibilityLiveRegion` is Android-only in React
 * Native: on iOS a line that appears is not read unless it is announced, so every error, notice and outcome the
 * shared components show goes through here. Nothing is said for null, or for the same message twice in a row.
 */
export function useAnnounce(message: string | null | undefined): void {
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (!message) {
      said.current = null;
      return;
    }
    if (said.current === message) return;
    said.current = message;
    AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}

/** How long a message must stand before it is said: longer than between two keys or two taps. */
const SETTLED_MS = 900;

/**
 * The same for a message that changes with every key or tap (how many wines a search leaves): said once it has stood
 * still, so VoiceOver is not talked over while someone types. `about` is what it answers (the search and the
 * filters): another question is answered too when the answer is the same.
 */
export function useAnnounceSettled(message: string | null, about: string): void {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => AccessibilityInfo.announceForAccessibility(message), SETTLED_MS);
    return () => clearTimeout(timer);
  }, [message, about]);
}
