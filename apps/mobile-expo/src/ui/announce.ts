import { useEffect, useRef } from "react";
import { AccessibilityInfo } from "react-native";
import { LongWaits } from "./long-wait";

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

const waits = new LongWaits((label) => AccessibilityInfo.announceForAccessibility(label), {
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
});

/** Says what is being waited for once it has lasted about a second (ui/long-wait.ts), while `waiting`. */
export function useAnnounceLongWait(label: string, waiting: boolean): void {
  useEffect(() => (waiting ? waits.begin(label) : undefined), [label, waiting]);
}
