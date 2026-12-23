import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, type StyleProp, type ViewStyle } from "react-native";
import { useReducedMotion } from "./motion";

/** The web's `.reveal` (globals.css): rise-in over 460 ms, each next item 50 ms later, at most the seventh. */
const RISE_MS = 460;
const STEP_MS = 50;
const RISE_PX = 8;

/**
 * Arrive: an item of a row or list rises into place and fades in the first time it is shown, one after another, as
 * the web's `.reveal` does. Under Reduce Motion it is simply there.
 */
export function Reveal({
  index = 0,
  style,
  children,
}: {
  index?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: RISE_MS,
      delay: Math.min(index, 6) * STEP_MS,
      // the web's --ease-out, cubic-bezier(0.2, 0.8, 0.2, 1)
      easing: Easing.bezier(0.2, 0.8, 0.2, 1),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [index, progress, reduced]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [RISE_PX, 0] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
