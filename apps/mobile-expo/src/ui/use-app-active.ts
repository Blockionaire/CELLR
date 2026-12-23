import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

/**
 * Whether the app is in the foreground. iOS reports "inactive" while the app switcher is open or a call comes in, and
 * "background" once it has left: both are false here. `onLeave` runs as soon as the app leaves the foreground, in the
 * AppState event itself: screens that hold a PIN clear it there, and cover themselves while this is false
 * (ui/privacy-cover.tsx).
 */
export function useAppActive(onLeave?: () => void): boolean {
  const [active, setActive] = useState(AppState.currentState === "active");
  const leave = useRef(onLeave);
  useEffect(() => {
    leave.current = onLeave;
  });
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      const now = state === "active";
      setActive(now);
      if (!now) leave.current?.();
    });
    return () => subscription.remove();
  }, []);
  return active;
}
