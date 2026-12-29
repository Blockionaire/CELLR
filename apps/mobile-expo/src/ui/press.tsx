import { useState, type ReactNode } from "react";
import {
  Animated,
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { heldPress } from "./held-press";
import { PRESS_IN, PRESS_OUT, PRESSED_SCALE, PRESSED_STILL, useReducedMotion } from "./motion";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type State = { pressed: boolean };

export type PressProps = Omit<PressableProps, "style" | "children"> & {
  style?: StyleProp<ViewStyle> | ((state: State) => StyleProp<ViewStyle>);
  children?: ReactNode | ((state: State) => ReactNode);
  /** How far it gives under the finger: the web's 0.97 for cards and chips, 0.98 for buttons. */
  scale?: number;
  /**
   * Whether it dims as a whole under Reduce Motion. False for one with glass in it (a blur under a parent's opacity
   * may not draw): it dims its own content instead.
   */
  dims?: boolean;
};

/**
 * The give itself, for a control that is pressed as a whole but of which one part gives (a tab and its symbol): put
 * `style` on that part, and tell it when the finger comes and goes. `dims` as in PressProps.
 */
export function useGive(scale: number = PRESSED_SCALE, inactive = false, dims = true) {
  const reduced = useReducedMotion();
  const [pressed, setPressed] = useState(false);
  const [give] = useState(() => new Animated.Value(1));
  const pressIn = () => {
    setPressed(true);
    if (!reduced && !inactive)
      Animated.spring(give, { toValue: scale, useNativeDriver: true, ...PRESS_IN }).start();
  };
  const pressOut = () => {
    setPressed(false);
    if (reduced) give.setValue(1);
    else Animated.spring(give, { toValue: 1, useNativeDriver: true, ...PRESS_OUT }).start();
  };
  const style = [
    dims && reduced && pressed && !inactive ? PRESSED_STILL : null,
    { transform: [{ scale: give }] },
  ];
  return { pressed, pressIn, pressOut, style };
}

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
  dims = true,
  onPress,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: PressProps) {
  const give = useGive(scale, disabled === true, dims);
  const state = { pressed: give.pressed };

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      // another press takes the place of one that waits for the server's answer
      onPress={
        onPress &&
        ((event: GestureResponderEvent) => {
          heldPress.drop();
          onPress(event);
        })
      }
      onPressIn={(event: GestureResponderEvent) => {
        give.pressIn();
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        give.pressOut();
        onPressOut?.(event);
      }}
      style={[typeof style === "function" ? style(state) : style, give.style]}
    >
      {typeof children === "function" ? children(state) : children}
    </AnimatedPressable>
  );
}
