import { useState, type ReactNode } from "react";
import {
  Animated,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { PRESS_IN, PRESS_OUT, PRESSED_STILL, useReducedMotion } from "../../ui/motion";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
/** The web's `active:-translate-y-1.5`. */
const LIFT = -6;

/**
 * A bottle standing on the page under a finger, as on the web's shelf: where a card gives (ui/press.tsx), a bottle is
 * lifted off its place and springs back, with the same springs. Under Reduce Motion it only dims.
 */
export function Lift({
  style,
  children,
  ...rest
}: Omit<PressableProps, "style" | "children" | "onPressIn" | "onPressOut"> & {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [pressed, setPressed] = useState(false);
  const [y] = useState(() => new Animated.Value(0));
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={() => {
        setPressed(true);
        if (!reduced)
          Animated.spring(y, { toValue: LIFT, useNativeDriver: true, ...PRESS_IN }).start();
      }}
      onPressOut={() => {
        setPressed(false);
        if (reduced) y.setValue(0);
        else Animated.spring(y, { toValue: 0, useNativeDriver: true, ...PRESS_OUT }).start();
      }}
      style={[style, reduced && pressed ? PRESSED_STILL : null, { transform: [{ translateY: y }] }]}
    >
      {children}
    </AnimatedPressable>
  );
}
