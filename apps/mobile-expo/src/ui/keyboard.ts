import { useEffect, useState } from "react";
import { Keyboard } from "react-native";

/**
 * Whether the keyboard is up (iOS says so just before it moves). For what should step aside while someone types: a
 * picture pinned over a form is not pinned then, so the field being typed in has the room above the keyboard.
 * `enabled` false: not listened to (always false), so a caller that pins nothing is not drawn again for each keyboard.
 */
export function useKeyboardShown(enabled = true): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const show = Keyboard.addListener("keyboardWillShow", () => setShown(true));
    const hide = Keyboard.addListener("keyboardWillHide", () => setShown(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [enabled]);
  return enabled && shown;
}
