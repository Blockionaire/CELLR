import { useNetworkState } from "expo-network";
import { useEffect, useRef } from "react";
import { AccessibilityInfo, View } from "react-native";
import { useTranslations } from "use-intl";
import { Icon } from "./icon";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { space, spacing } from "./tokens";

/**
 * "You're offline": a line above the tab bar while the iPhone has no connection, in the web's words (`offline`).
 * Answers already loaded stay on screen; a write that failed is retried by the person, with the same key
 * (docs/mobile/NATIVE-APP-PLAN.md §2, "Offline"). VoiceOver hears it once, when the connection goes.
 */
export function OfflineBanner() {
  const styles = useStyles();
  const t = useTranslations("offline");
  const network = useNetworkState();
  // Unknown (null or undefined) is not offline: only a definite "no" shows the line.
  const offline = network.isConnected === false || network.isInternetReachable === false;
  const said = useRef(false);
  useEffect(() => {
    if (offline && !said.current) AccessibilityInfo.announceForAccessibility(t("notice"));
    said.current = offline;
  }, [offline, t]);
  if (!offline) return null;
  return (
    <View accessibilityRole="summary" accessible style={styles.banner}>
      <Icon color="peakInk" name="wifi.slash" size={14} weight="semibold" />
      <Text style={styles.text} variant="small" weight="medium">
        {t("notice")}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: spacing.gutter,
    paddingVertical: space.sm,
    backgroundColor: colors.peakBg,
  },
  text: { flex: 1, color: colors.peakInk },
}));
