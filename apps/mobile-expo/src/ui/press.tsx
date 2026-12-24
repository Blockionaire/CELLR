import { useState, type ReactNode } from "react";
import {
  Animated,
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { PRESS_IN, PRESS_OUT, PRESSED_SCALE, PRESSED_STILL, useReducedMotion } from "./motion";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type State = { pressed: boolean };

export type PressProps = Omit<PressableProps, "style" | "children"> & {
  style?: StyleProp<ViewStyle> | ((state: State) => StyleProp<ViewStyle>);
  children?: ReactNode | ((state: State) => ReactNode);
  /** How far it gives under the finger: the web's 0.97 for cards and chips, 0.98 for buttons. */
  scale?: number;
};

/**
 * What a card, a chip or a button does under a finger, the web's `active:scale`: it gives a little at once and
 * springs back when the finger lets go, on the native driver, so it stays smooth while the screen is busy. Under
 * Reduce Motion nothing moves: it dims while pressed instead. A disabled one does neither. Everything else is
 * Pressable's own; `style` and `children` may still be functions of `pressed`.
 */
export function Press({
  style,
  children,
  scale = PRESSED_SCALE,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: PressProps) {
  const reduced = useReducedMotion();
  const [pressed, setPressed] = useState(false);
  const [give] = useState(() => new Animated.Value(1));
  const state = { pressed };
  const inactive = disabled === true;

  const pressIn = (event: GestureResponderEvent) => {
    setPressed(true);
    if (!reduced && !inactive)
      Animated.spring(give, { toValue: scale, useNativeDriver: true, ...PRESS_IN }).start();
    onPressIn?.(event);
  };
  const pressOut = (event: GestureResponderEvent) => {
    setPressed(false);
    if (reduced) give.setValue(1);
    else Animated.spring(give, { toValue: 1, useNativeDriver: true, ...PRESS_OUT }).start();
    onPressOut?.(event);
  };

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={pressIn}
      onPressOut={pressOut}
      style={[
        typeof style === "function" ? style(state) : style,
        reduced && pressed && !inactive ? PRESSED_STILL : null,
        { transform: [{ scale: give }] },
      ]}
    >
      {typeof children === "function" ? children(state) : children}
    </AnimatedPressable>
  );
}
