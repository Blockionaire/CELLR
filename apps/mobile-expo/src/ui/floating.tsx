import type { SFSymbol } from "expo-symbols";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View, type AccessibilityRole, type AccessibilityState } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { Icon } from "./icon";
import { useReducedMotion } from "./motion";
import { OfflineBanner } from "./offline-banner";
import { useOpenOnce } from "./open-once";
import { makeStyles, useTheme } from "./theme";
import { MIN_TOUCH, space, spacing } from "./tokens";

/**
 * A round button floating over the page, as the top of a page in Apple's own apps: 44 points, the symbol on a
 * translucent disc of the page's surface with a hairline edge, so it stays readable over a bottle or a photo in both
 * appearances. Pressed it gives a little (only dims under Reduce Motion).
 */
export function RoundButton({
  icon,
  label,
  onPress,
  role = "button",
  state,
  disabled = false,
}: {
  icon: SFSymbol;
  label: string;
  onPress: () => void;
  role?: AccessibilityRole;
  state?: AccessibilityState;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole={role}
      accessibilityState={{ ...state, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.round,
        pressed ? (reduced ? styles.pressedStill : styles.pressed) : null,
      ]}
    >
      <Icon color="ink" name={icon} size={20} />
    </Pressable>
  );
}

/** The height the floating bar takes at the top of a page, below the status bar: content may start under it. */
export const FLOATING_BAR = MIN_TOUCH + space.xs * 2;

/**
 * The top of a page without a navigation bar: a round back button on the left, the page's own round buttons on the
 * right, floating over the page; the offline line under them. Behind the clock and the Dynamic Island the page's own
 * colour, fading out below them, so text scrolling up never runs through the status bar. The route hides the native
 * header (`headerShown: false`) and keeps the back swipe; a page opened without one before it goes back to Home, and
 * a double tap goes back once.
 */
export function FloatingBar({ children }: { children?: ReactNode }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const t = useTranslations("common");
  const { colors } = useTheme();
  const once = useOpenOnce();
  const back = () => once(() => (router.canGoBack() ? router.back() : router.replace("/")));
  return (
    <>
      <View pointerEvents="none" style={[styles.status, { height: insets.top }]}>
        <View style={[styles.fill, { backgroundColor: colors.canvas }]} />
        <LinearGradient colors={[colors.canvas, `${colors.canvas}00`]} style={styles.fade} />
      </View>
      <View pointerEvents="box-none" style={[styles.bar, { top: insets.top }]}>
        <View pointerEvents="box-none" style={styles.row}>
          <RoundButton icon="chevron.left" label={t("back")} onPress={back} />
          <View pointerEvents="box-none" style={styles.right}>
            {children}
          </View>
        </View>
        {/* Read by VoiceOver, but a finger on it drags the page under it. */}
        <View pointerEvents="none">
          <OfflineBanner />
        </View>
      </View>
    </>
  );
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  bar: { position: "absolute", left: 0, right: 0, gap: space.xs },
  status: { position: "absolute", top: 0, left: 0, right: 0 },
  fill: { flex: 1 },
  // below the status bar, the page's colour fades out over a short distance
  fade: { position: "absolute", top: "100%", left: 0, right: 0, height: space.md },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: spacing.gutter - space.xs,
    paddingVertical: space.xs,
  },
  right: { flexDirection: "row", gap: space.sm },
  round: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: `${colors.surface}${scheme === "dark" ? "d9" : "cc"}`,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  pressed: { transform: [{ scale: 0.92 }] },
  pressedStill: { opacity: 0.7 },
}));
