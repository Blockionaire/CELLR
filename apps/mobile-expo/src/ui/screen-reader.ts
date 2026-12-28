import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * Whether VoiceOver is on, kept up to date while the component lives. `enabled` false: not asked (always false), for a
 * caller that only needs it some of the time.
 */
export function useScreenReader(enabled = true): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void AccessibilityInfo.isScreenReaderEnabled()
      .then((value) => {
        if (live) setOn(value);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("screenReaderChanged", setOn);
    return () => {
      live = false;
      subscription.remove();
    };
  }, [enabled]);
  return enabled && on;
}
