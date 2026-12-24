import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, type StyleProp, type ViewStyle } from "react-native";
import { useReducedMotion } from "./motion";

/** The web's `--ease-spring`: past its place once, and still. */
const SPRING = { stiffness: 300, damping: 24, mass: 1 } as const;
const DROP = -28;
const TILT = "-4deg";
/** Roughly when the bottle touches down: the moment to be felt. */
export const LANDS_AFTER = 180;

/** One value from 0 to 1 on the spring, once, when it is first shown; there at once when `still`. */
function useArrival(still: boolean, delay = 0) {
  const reduced = useReducedMotion();
  const [at] = useState(() => new Animated.Value(still ? 1 : 0));
  const [seen] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    if (still || reduced) {
      at.setValue(1);
      seen.setValue(1);
      return;
    }
    const arrival = Animated.parallel([
      Animated.spring(at, { toValue: 1, delay, useNativeDriver: true, ...SPRING }),
      Animated.timing(seen, {
        toValue: 1,
        duration: 200,
        delay,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    ]);
    arrival.start();
    return () => arrival.stop();
  }, [at, seen, delay, still, reduced]);
  return { at, seen };
}

/**
 * A bottle that has just gone into the cellar comes down onto its stage and settles, the web's `.settle-in`: from a
 * little above and a little aslant, turning on its foot. Once. Under Reduce Motion it simply stands there.
 */
export function Settle({ still = false, children }: { still?: boolean; children: ReactNode }) {
  const { at, seen } = useArrival(still);
  return (
    <Animated.View
      style={{
        opacity: seen,
        transformOrigin: "50% 100%",
        transform: [
          { translateY: at.interpolate({ inputRange: [0, 1], outputRange: [DROP, 0] }) },
          { rotate: at.interpolate({ inputRange: [0, 1], outputRange: [TILT, "0deg"] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** A small mark that pops up on something, the web's `.pop-in`, `delay` milliseconds later. Once. */
export function PopIn({
  delay = 0,
  still = false,
  style,
  children,
}: {
  delay?: number;
  still?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { at, seen } = useArrival(still, delay);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: seen,
          transform: [{ scale: at.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
