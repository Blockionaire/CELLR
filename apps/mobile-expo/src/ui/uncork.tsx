import { useEffect, useState } from "react";
import { Animated, Easing, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { popped } from "./feel";
import { useReducedMotion } from "./motion";
import { useTheme } from "./theme";

/** The web's drawing (apps/web/src/ui/toast.tsx, `Uncork`): a neck in a 20 × 28 box, its cork a small upright pill. */
export const NECK = "M6.5 27V15.5c0-2 1.5-3 1.5-5V9h4v1.5c0 2 1.5 3 1.5 5V27";
export const CORK = { x: 7.75, y: 3.5, width: 4.5, height: 6, radius: 1.2 } as const;
const HEIGHT = 24;
const UNIT = HEIGHT / 28;
/** The cork waits a moment, so that it is seen before it goes. */
const WAIT = 200;
const LIFT = 700;

/**
 * A bottle's neck whose cork lifts off once, tilts and is gone: the opening, in a glance, with a small tap in the
 * hand. `of` is what it is for: another one opens again. Decoration beside the words that say it. Under Reduce
 * Motion the bottle is simply open.
 */
export function Uncork({ of }: { of: unknown }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [off] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      off.setValue(1);
      return;
    }
    off.setValue(0);
    const lift = Animated.timing(off, {
      toValue: 1,
      duration: LIFT,
      delay: WAIT,
      easing: Easing.bezier(0.2, 0.8, 0.2, 1),
      useNativeDriver: true,
    });
    lift.start();
    return () => lift.stop();
  }, [of, off, reduced]);
  useEffect(() => {
    const felt = setTimeout(popped, WAIT);
    return () => clearTimeout(felt);
  }, [of]);
  const go = (to: number) => off.interpolate({ inputRange: [0, 1], outputRange: [0, to * UNIT] });
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: 20 * UNIT, height: HEIGHT }}
    >
      <Svg height={HEIGHT} viewBox="0 0 20 28" width={20 * UNIT}>
        <Path
          d={NECK}
          fill="none"
          stroke={colors.accentFg}
          strokeLinejoin="round"
          strokeWidth={1.6}
        />
      </Svg>
      <Animated.View
        style={{
          position: "absolute",
          left: CORK.x * UNIT,
          top: CORK.y * UNIT,
          width: CORK.width * UNIT,
          height: CORK.height * UNIT,
          borderRadius: CORK.radius * UNIT,
          backgroundColor: colors.accentFg,
          opacity: off.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          transformOrigin: "50% 100%",
          transform: [
            { translateX: go(3) },
            { translateY: go(-12) },
            { rotate: off.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "24deg"] }) },
          ],
        }}
      />
    </View>
  );
}
