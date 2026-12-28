import { useEffect, useRef } from "react";
import { AccessibilityInfo, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { savedWhen } from "../offline/when";
import { Icon } from "./icon";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { space, spacing } from "./tokens";
import { useCopyFrom, useReadOnly } from "./use-connection";

/**
 * "You're offline": a line above the tab bar while nothing can be changed (offline/connection.ts). While the saved copy
 * of the cellar is on screen it says that it is one and from when, and that changing something needs a connection
 * (docs/mobile/SAVED-CELLAR.md); while the iPhone only lost its connection, the web's words (`offline`): what is on
 * screen stays. VoiceOver hears it once, when it comes, and again when it becomes the other.
 */
export function OfflineBanner() {
  const styles = useStyles();
  const t = useTranslations("offline");
  const tShell = useTranslations("mobile.shell");
  const locale = useLocale();
  const readOnly = useReadOnly();
  const from = useCopyFrom();
  const words = !readOnly
    ? null
    : from === null
      ? t("notice")
      : tShell("savedCopy", { when: savedWhen(from, locale) });
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (words && said.current !== words) AccessibilityInfo.announceForAccessibility(words);
    said.current = words;
  }, [words]);
  if (!words) return null;
  return (
    <View accessibilityRole="summary" accessible style={styles.banner}>
      <Icon color="peakInk" name="wifi.slash" size={14} weight="semibold" />
      <Text style={styles.text} variant="small" weight="medium">
        {words}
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
