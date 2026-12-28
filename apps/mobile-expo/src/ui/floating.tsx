import type { SFSymbol } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Animated, View, type AccessibilityRole, type AccessibilityState } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { GlassFill } from "./glass";
import { Icon } from "./icon";
import { PRESSED_STILL, useReducedMotion } from "./motion";
import { OfflineBanner } from "./offline-banner";
import { useOpenOnce } from "./open-once";
import { usePageLight } from "./page-light";
import { LIGHT_REACH, over } from "./page-light-model";
import { Press } from "./press";
import { springsOn } from "./spring-on";
import { makeStyles, useTheme } from "./theme";
import { MIN_TOUCH, shadows, space, spacing } from "./tokens";
import { useOffReason, useReadOnly } from "./use-connection";

/**
 * A round button floating over the page, as the top of a page in Apple's own apps: 44 points, the symbol on frosted
 * glass of the page's surface with a hairline edge (ui/glass.tsx), so it stays readable over a bottle or a photo in
 * both appearances. Pressed it gives a little, the web's active:scale-[0.92]; under Reduce Motion only its symbol dims
 * (the glass never sits under a parent's opacity, where a blur may not draw).
 *
 * `on`, for a toggle such as the heart: when it turns on, the symbol springs up from small to a little too large and
 * settles, with a light tap; turning off it simply changes. Not under Reduce Motion, and not when the page opens.
 */
export function RoundButton({
  icon,
  label,
  onPress,
  role = "button",
  state,
  disabled: isDisabled = false,
  needsConnection = false,
  on,
}: {
  icon: SFSymbol;
  label: string;
  onPress: () => void;
  role?: AccessibilityRole;
  state?: AccessibilityState;
  disabled?: boolean;
  /** It changes something: off without a connection (ui/button.tsx). Its reason is read out; the page says it too. */
  needsConnection?: boolean;
  on?: boolean;
}) {
  const styles = useStyles();
  const reason = useOffReason(needsConnection);
  const disabled = isDisabled || reason !== null;
  const reduced = useReducedMotion();
  const size = useSpringOn(on, reduced);
  const press = () => {
    if (on === false)
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    onPress();
  };
  return (
    <Press
      accessibilityLabel={reason ? `${label}, ${reason}` : label}
      accessibilityRole={role}
      accessibilityState={{ ...state, disabled }}
      disabled={disabled}
      dims={false}
      onPress={press}
      scale={ROUND_PRESSED}
      style={styles.round}
    >
      {({ pressed }) => (
        <>
          <GlassFill radius={MIN_TOUCH / 2} />
          <Animated.View
            style={[
              { transform: [{ scale: size }] },
              reduced && pressed && !disabled ? PRESSED_STILL : null,
            ]}
          >
            <Icon color={reason ? "ink3" : "ink"} name={icon} size={20} />
          </Animated.View>
        </>
      )}
    </Press>
  );
}

/** The web's active:scale-[0.92] for a round button. */
const ROUND_PRESSED = 0.92;

/**
 * The symbol's size: it springs from SPRING_FROM when `on` turns true, on the native driver (spring-on.ts). Whenever
 * no spring starts (turned off, a failed write, Reduce Motion) it is its own size at once, also when cut off mid-spring.
 */
const SPRING_FROM = 0.6;
function useSpringOn(on: boolean | undefined, reduced: boolean): Animated.Value {
  const [size] = useState(() => new Animated.Value(1));
  const was = useRef(on);
  useLayoutEffect(() => {
    const before = was.current;
    was.current = on;
    if (!springsOn(before, on, reduced)) {
      size.stopAnimation();
      size.setValue(1);
      return;
    }
    size.setValue(SPRING_FROM);
    const spring = Animated.spring(size, {
      toValue: 1,
      useNativeDriver: true,
      speed: 14,
      bounciness: 14,
    });
    spring.start();
    return () => spring.stop();
  }, [on, reduced, size]);
  return size;
}

/** The height the floating bar takes at the top of a page, below the status bar: content may start under it. */
export const FLOATING_BAR = MIN_TOUCH + space.xs * 2;

/** How high the offline line last was, so a page that opens with one starts below it from its first frame. */
let lastLine = 0;
/**
 * How far below the bar the offline line reaches on this page, 0 without one: the page starts below that
 * (features/cellar/wine-scroll.ts), so the line never lies over a bottle at rest. `onLine` is for the bar.
 */
export function useLineRoom(): { room: number; onLine: (height: number) => void } {
  const there = useReadOnly();
  const [line, setLine] = useState(lastLine);
  const onLine = useCallback((height: number) => {
    if (height > 0) setLine((lastLine = height));
  }, []);
  return { room: there && line > 0 ? space.xs + line : 0, onLine };
}

/**
 * The top of a page without a navigation bar: a round back button on the left, the page's own round buttons on the
 * right, floating over the page; the offline line under them. Behind the clock and the Dynamic Island the page's own
 * colour, fading out below them, so text scrolling up never runs through the status bar. The route hides the native
 * header (`headerShown: false`) and keeps the back swipe; a page opened without one before it goes back to Home, and
 * a double tap goes back once. `title`: what stands between the buttons (a wine's name once its own has scrolled away).
 * `onBack`: just before the back button goes back (a picture flying home, ui/flight.tsx). `lit`: the page stands in
 * the page's light from the top (ui/page-light.tsx), and so does the colour behind the clock: the same light at the
 * same place, so no band shows. `savedAt`: when this page was fetched, for the offline line; `onLine`: how high that is.
 */
export function FloatingBar({
  children,
  title,
  onBack,
  lit = false,
  savedAt,
  onLine,
}: {
  children?: ReactNode;
  title?: ReactNode;
  onBack?: () => void;
  lit?: boolean;
  savedAt?: number | undefined;
  onLine?: (height: number) => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const t = useTranslations("common");
  const { colors } = useTheme();
  const once = useOpenOnce();
  const light = usePageLight();
  const band = lit ? light : null;
  // where the band ends, the light has faded by that share of its reach (at the middle; the fade is short)
  const edge = band
    ? over(colors.pageGlow, colors.canvas, Math.max(0, 1 - insets.top / LIGHT_REACH))
    : colors.canvas;
  const back = () =>
    once(() => {
      if (!router.canGoBack()) return router.replace("/");
      onBack?.();
      router.back();
    });
  return (
    <>
      <View pointerEvents="none" style={[styles.status, { height: insets.top }]}>
        <View style={[styles.fill, { backgroundColor: colors.canvas }, band]} />
        <LinearGradient colors={[edge, `${edge}00`]} style={styles.fade} />
      </View>
      <View pointerEvents="box-none" style={[styles.bar, { top: insets.top }]}>
        <View pointerEvents="box-none" style={styles.row}>
          <RoundButton icon="chevron.left" label={t("back")} onPress={back} />
          {title}
          <View pointerEvents="box-none" style={styles.right}>
            {children}
          </View>
        </View>
        {/* Read by VoiceOver, but a finger on it drags the page under it. */}
        <View onLayout={(e) => onLine?.(e.nativeEvent.layout.height)} pointerEvents="none">
          <OfflineBanner page={savedAt} />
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
    borderWidth: 1,
    borderColor: colors.hairline,
    boxShadow: scheme === "dark" ? undefined : shadows.raised,
  },
}));
