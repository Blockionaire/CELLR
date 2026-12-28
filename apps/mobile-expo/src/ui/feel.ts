import * as Haptics from "expo-haptics";

/** What the hand feels. Niceties: a phone without haptics says nothing, and nothing fails. */
const quietly = (said: Promise<void>) => void said.catch(() => undefined);

/** One step of a value under the finger. */
export const tick = () => quietly(Haptics.selectionAsync());

/** A bottle comes to stand. */
export const landed = () => quietly(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));

/** What was asked is not taken: a wrong PIN. */
export const refused = () =>
  quietly(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));

/** A cork comes off. */
export const popped = () => quietly(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
