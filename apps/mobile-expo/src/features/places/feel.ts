import * as Haptics from "expo-haptics";

/** What the hand feels of a drag. A nicety: a phone without haptics (or the simulator) says nothing, nothing fails. */
export function feel(kind: "lift" | "land" | "no") {
  const said =
    kind === "no"
      ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
      : Haptics.impactAsync(
          kind === "lift" ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light,
        );
  void said.catch(() => undefined);
}
