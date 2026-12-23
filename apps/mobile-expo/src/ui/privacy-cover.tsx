import { StyleSheet, View } from "react-native";
import { useTheme } from "./theme";

/**
 * Covers the screen while the app is not in the foreground, so the app switcher's snapshot shows nothing of it (a PIN
 * being chosen, its dots). React Native's own AppState and a plain view: no new dependency. iOS takes the snapshot
 * when the app leaves; the cover is drawn on "inactive", which comes first. That it is drawn in time on a device is
 * not tested here.
 */
export function PrivacyCover({ shown }: { shown: boolean }) {
  const { colors } = useTheme();
  if (!shown) return null;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas, zIndex: 10 }]}
    />
  );
}
