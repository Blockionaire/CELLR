import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { Animated, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { useScreenReader } from "../../ui/screen-reader";
import { Text } from "../../ui/text";
import { useTheme } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { STAGE_BOTTLE } from "../cellar/wine-scroll";
import type { OpenMomentSpec } from "./moment-store";
import type { MomentKind } from "./open-moment-model";
import { MomentRun } from "./open-moment-run";
import { IN_GLASS, WineGlass } from "./wine-glass";

/**
 * OPENING A BOTTLE, THE MOMENT ITSELF (docs/mobile/OPEN-MOMENT.md). The bottle is saved as opened before this plays;
 * this only celebrates it, and is never in the way: Skip, a tap once the cork is out, the app going to the background,
 * or a newer moment, and it goes.
 *
 * The bottle comes forward in 3D (open-bottle-3d.tsx, read only now; its 2D portrait where 3D cannot be). A finger
 * pulls the cork up against a growing resistance with fine ticks until it pops; a tap, or waiting, brings it out by
 * itself. Then the bottle steps back and CELLR's glass fills with the wine's own colour, and the page takes on its
 * light; the wine stays level as the phone tilts (slosh.ts), and a sparkling wine foams and bubbles. The full glass
 * sinks into the rating, which the page opens as it goes (`onLeave`). The timeline itself: open-moment-run.ts.
 *
 * Reduce Motion: the full glass in its light, faded in and out. VoiceOver: no gesture; the cork comes out by itself
 * and what happened is said.
 */

const OpenBottle3D = lazy(() => import("./open-bottle-3d"));

/** The share of the screen's height the bottle stands in, at most so many points. */
const BOTTLE_SHARE = 0.44;
const BOTTLE_MOST = 380;
/** A bottle's width for its height (the stage's portrait's proportion, a little narrower for the 3D one). */
const BOTTLE_ASPECT = 0.46;

export function OpenMoment({
  kind,
  spec,
  onLeave,
  onGone,
}: {
  kind: MomentKind;
  spec: OpenMomentSpec;
  /** It begins to go; `rating`: into the rating, which the page now opens. */
  onLeave: (rating: boolean) => void;
  /** It is gone from the screen. */
  onGone: () => void;
}) {
  const t = useTranslations("mobile.moments.open");
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const screenReader = useScreenReader();
  const still = kind === "still";
  const sparkling = spec.type === "sparkling";
  // "pull the cork": only where the cork waits for a finger
  const hinted = kind === "full" && !screenReader;
  const opened =
    spec.count > 1
      ? t("openedMany", { count: spec.count, name: spec.name })
      : t("opened", { name: spec.name });

  const bottleHeight = Math.min(screen.height * BOTTLE_SHARE, BOTTLE_MOST);
  const bottleWidth = bottleHeight * BOTTLE_ASPECT;
  const glassSize = Math.min(screen.width * 0.62, bottleHeight * 0.9);

  const [run] = useState(() => new MomentRun(kind, spec));
  const [threeD, setThreeD] = useState(!still);
  const [poured, setPoured] = useState(still);
  // the newest of what React holds, before the timeline starts (effects run in order)
  useEffect(() =>
    run.update({ onLeave, onGone, onPoured: () => setPoured(true), screenReader, opened }),
  );
  useEffect(() => {
    run.start();
    return () => run.stop();
  }, [run]);
  const v = run.values;
  const leave = () => run.leave(true);

  // ---- the picture --------------------------------------------------------------------------------------------------
  const wine = IN_GLASS[spec.type];
  const glow = withAlpha(wine.surface, scheme === "dark" ? 0.4 : 0.34);
  const none = withAlpha(wine.surface, 0);
  const flat = (
    <Flat height={bottleHeight} lift={v.lift} width={bottleWidth}>
      {spec.portrait}
    </Flat>
  );

  return (
    <Animated.View
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, { opacity: v.shown }]}
      testID="open-moment"
    >
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: v.light,
            backgroundImage: `radial-gradient(130% 70% at 50% 42%, ${glow}, ${none} 100%)`,
          },
        ]}
      />
      {poured && !still ? (
        // once the cork is out a tap anywhere goes on; VoiceOver has Skip for it
        <Pressable accessible={false} onPress={leave} style={StyleSheet.absoluteFill} />
      ) : null}
      <View style={[styles.skip, { top: insets.top + space.sm }]}>
        <Button accessibilityHint={t("skipHint")} kind="quiet" label={t("skip")} onPress={leave} />
      </View>
      <View pointerEvents="box-none" style={styles.middle}>
        <Text
          accessibilityRole="header"
          numberOfLines={3}
          style={[styles.name, { marginHorizontal: space.xl }]}
          variant="title"
        >
          {still
            ? opened
            : spec.count > 1
              ? t("bottles", { count: spec.count, name: spec.name })
              : spec.name}
        </Text>
        <View pointerEvents="box-none" style={{ width: bottleWidth, height: bottleHeight }}>
          {still ? null : (
            <Animated.View
              {...run.pan.panHandlers}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[
                StyleSheet.absoluteFill,
                {
                  opacity: v.bottle.interpolate({
                    inputRange: [0, 1, 2],
                    outputRange: [0, 1, 0],
                  }),
                  transform: [
                    {
                      translateY: v.bottle.interpolate({
                        inputRange: [0, 1, 2],
                        outputRange: [28, 0, -18],
                      }),
                    },
                    {
                      scale: v.bottle.interpolate({
                        inputRange: [0, 1, 2],
                        outputRange: [0.94, 1, 0.82],
                      }),
                    },
                  ],
                },
              ]}
            >
              {threeD ? (
                <Failsafe fallback={flat} onFailed={() => setThreeD(false)}>
                  <Suspense fallback={flat}>
                    <OpenBottle3D
                      drive={run.drive}
                      height={bottleHeight}
                      onFailed={() => setThreeD(false)}
                      type={spec.type}
                      width={bottleWidth}
                    />
                  </Suspense>
                </Failsafe>
              ) : (
                flat
              )}
            </Animated.View>
          )}
          <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={{
              position: "absolute",
              left: (bottleWidth - glassSize) / 2,
              top: (bottleHeight - glassSize) / 2,
              opacity: v.glass,
              transform: [
                { translateY: Animated.multiply(v.sink, screen.height * 0.45) },
                { scale: v.glass.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
              ],
            }}
          >
            <WineGlass
              drop={v.drop}
              foam={sparkling ? v.foam : undefined}
              scheme={scheme}
              size={glassSize}
              still={still}
              tilt={v.tilt}
              type={spec.type}
            />
          </Animated.View>
        </View>
        {hinted ? (
          <Animated.View style={{ opacity: v.hint }}>
            <Text style={styles.hint} tone="ink2" variant="small">
              {t("pull")}
            </Text>
          </Animated.View>
        ) : null}
      </View>
    </Animated.View>
  );
}

/** The page's 2D bottle, where 3D cannot be: it comes up a little as the cork is pulled. */
function Flat({
  children,
  width,
  height,
  lift,
}: {
  children: ReactElement;
  width: number;
  height: number;
  lift: Animated.Value;
}) {
  const scale = Math.min(width / STAGE_BOTTLE.width, height / STAGE_BOTTLE.height);
  return (
    <View style={[StyleSheet.absoluteFill, styles.flat]}>
      <Animated.View style={{ transform: [{ translateY: lift }, { scale }] }}>
        {children}
      </Animated.View>
    </View>
  );
}

/** A 3D view that throws while it is drawn shows the 2D bottle instead, and says so once (as lazy-3d.tsx). */
class Failsafe extends Component<
  { children: ReactNode; fallback: ReactNode; onFailed: () => void },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch() {
    this.props.onFailed();
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** `#rrggbb` with an alpha, for the light's gradient. */
function withAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const styles = StyleSheet.create({
  skip: { position: "absolute", right: space.lg, zIndex: 2 },
  middle: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.xl,
  },
  name: { textAlign: "center" },
  hint: { textAlign: "center" },
  flat: { alignItems: "center", justifyContent: "center" },
});
