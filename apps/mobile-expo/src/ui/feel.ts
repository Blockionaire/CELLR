import * as Haptics from "expo-haptics";

/** One step of a value under the finger. A nicety: a phone without haptics says nothing, and nothing fails. */
export function tick() {
  void Haptics.selectionAsync().catch(() => undefined);
}
