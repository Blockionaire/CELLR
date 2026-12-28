import { useEffect, useState } from "react";
import { Keyboard } from "react-native";

/**
 * Whether the keyboard is up (iOS says so just before it moves). For what should step aside while someone types: a
 * picture pinned over a form is not pinned then, so the field being typed in has the room above the keyboard.
 */
export function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardWillShow", () => setShown(true));
    const hide = Keyboard.addListener("keyboardWillHide", () => setShown(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return shown;
}
