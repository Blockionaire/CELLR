import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocale, useTranslations } from "use-intl";
import { savedWhen } from "../offline/when";
import { Icon } from "./icon";
import { createLineVoice } from "./line-voice";
import { over } from "./page-light-model";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { space, spacing } from "./tokens";
import { useCopyFrom, useReadOnly } from "./use-connection";

/** One voice for every line that is on screen (ui/line-voice.ts). */
const voice = createLineVoice((words) => AccessibilityInfo.announceForAccessibility(words));

/**
 * "You're offline": a line above the tab bar while nothing can be changed (offline/connection.ts). While the saved copy
 * of the cellar is on screen it says that it is one and from when, and that changing something needs a connection
 * (docs/mobile/SAVED-CELLAR.md); while the iPhone only lost its connection, the web's words (`offline`): what is on
 * screen stays. VoiceOver hears it once, when it comes.
 *
 * `page`: on a wine's page, when that page was fetched. That can be another moment than the list's, and one view says
 * one time: this one. Its colour is solid, whatever is under it.
 */
export function OfflineBanner({ page }: { page?: number | undefined }) {
  const styles = useStyles();
  const t = useTranslations("offline");
  const tShell = useTranslations("mobile.shell");
  const locale = useLocale();
  const readOnly = useReadOnly();
  const from = useCopyFrom();
  const words = !readOnly
    ? null
    : page !== undefined
      ? tShell("savedPage", { when: savedWhen(page, locale) })
      : from === null
        ? t("notice")
        : tShell("savedCopy", { when: savedWhen(from, locale) });
  const [line] = useState(voice.join);
  useEffect(() => voice.words(line, words), [line, words]);
  useEffect(() => () => voice.words(line, null), [line]);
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

/** The line at the foot of a page over the tabs without a navigation bar, above the home indicator. */
export function OfflineFoot() {
  const insets = useSafeAreaInsets();
  return useReadOnly() ? (
    <View style={{ paddingBottom: insets.bottom }}>
      <OfflineBanner />
    </View>
  ) : null;
}

/** A page over the tabs with a navigation bar of its own: the line stands right below that, and the page under it. */
export function UnderOfflineLine({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.page}>
      <OfflineBanner />
      {children}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  page: { flex: 1, backgroundColor: colors.canvas },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: spacing.gutter,
    paddingVertical: space.sm,
    // on Noir the tint itself is see-through
    backgroundColor: over(colors.peakBg, colors.canvas),
  },
  text: { flex: 1, color: colors.peakInk },
}));
