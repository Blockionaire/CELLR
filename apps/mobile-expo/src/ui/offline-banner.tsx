import { useContext, useEffect, useRef, type ReactNode } from "react";
import { AccessibilityInfo, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { savedWhen } from "../offline/when";
import { Icon } from "./icon";
import { over } from "./page-light-model";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { space, spacing } from "./tokens";
import { PageAhead, useCopyFrom, usePhoneOffline, useReadOnly } from "./use-connection";

/** A saved page that waits for the server is mostly gone within this time: VoiceOver is told only when it is not. */
const HEARD_AFTER_MS = 1_500;

/**
 * "You're offline": a line above the tab bar while nothing can be changed (offline/connection.ts). While the saved copy
 * of the cellar is on screen it says that it is one and from when, and that changing something needs a connection
 * (docs/mobile/SAVED-CELLAR.md); while the iPhone only lost its connection, the web's words (`offline`): what is on
 * screen stays. VoiceOver hears it once, when it comes, and again when it becomes the other.
 *
 * `page`: on a wine's page, when that page was fetched. That can be another moment than the list's, and one view says
 * one time: this one. It lies over what scrolls under it, so its colour is solid.
 */
export function OfflineBanner({ page }: { page?: number | undefined }) {
  const styles = useStyles();
  const t = useTranslations("offline");
  const tShell = useTranslations("mobile.shell");
  const locale = useLocale();
  const readOnly = useReadOnly();
  const from = useCopyFrom();
  const offline = usePhoneOffline();
  // shown while the server is still being asked for it
  const ahead = useContext(PageAhead) && from === null && !offline;
  const words = !readOnly
    ? null
    : page !== undefined
      ? tShell(ahead ? "savedAhead" : "savedPage", { when: savedWhen(page, locale) })
      : from === null
        ? t("notice")
        : tShell("savedCopy", { when: savedWhen(from, locale) });
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (words === null) said.current = null;
    if (words === null || said.current === words) return;
    const say = () => {
      said.current = words;
      AccessibilityInfo.announceForAccessibility(words);
    };
    if (!ahead) return say();
    const timer = setTimeout(say, HEARD_AFTER_MS);
    return () => clearTimeout(timer);
  }, [words, ahead]);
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
