import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";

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
 * still, so VoiceOver is not talked over while someone types.
 */
export function useAnnounceSettled(message: string | null): void {
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(message), message ? SETTLED_MS : 0);
    return () => clearTimeout(timer);
  }, [message]);
  useAnnounce(settled);
}
