import type { SFSymbol } from "expo-symbols";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View, type AccessibilityRole, type AccessibilityState } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { Icon } from "./icon";
import { useReducedMotion } from "./motion";
import { OfflineBanner } from "./offline-banner";
import { makeStyles } from "./theme";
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
 * right, floating over the page; the offline line under them. The page hides the native header
 * (`headerShown: false`) and keeps the back swipe; a page opened without one before it goes back to Home.
 */
export function FloatingBar({ children }: { children?: ReactNode }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const t = useTranslations("common");
  return (
    <View pointerEvents="box-none" style={[styles.bar, { top: insets.top }]}>
      <View pointerEvents="box-none" style={styles.row}>
        <RoundButton
          icon="chevron.left"
          label={t("back")}
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        />
        <View pointerEvents="box-none" style={styles.right}>
          {children}
        </View>
      </View>
      <OfflineBanner />
    </View>
  );
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  bar: { position: "absolute", left: 0, right: 0, gap: space.xs },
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
