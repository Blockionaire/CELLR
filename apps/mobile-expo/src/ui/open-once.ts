import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { createOpenOnce } from "./open-once-model";

/**
 * Opens a screen once per visit, however fast its button is tapped: the second tap of a double tap comes before the
 * new screen covers this one, and would open it twice. Back on this screen, the button works again.
 */
export function useOpenOnce(): (open: () => void) => void {
  const [once] = useState(createOpenOnce);
  useFocusEffect(useCallback(() => once.back(), [once]));
  return once.open;
}
