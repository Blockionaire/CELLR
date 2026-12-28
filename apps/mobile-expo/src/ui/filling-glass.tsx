import { useLayoutEffect, useState } from "react";
import { Animated, Easing, Image, StyleSheet, View, type ViewStyle } from "react-native";
import dark from "../../assets/splash-icon-dark.png";
import light from "../../assets/splash-icon.png";
import poured from "../../assets/splash-wine.png";
import { GLASS } from "./boot-model";
import {
  DROP,
  EMPTY,
  OVAL,
  Pouring,
  STOPS,
  SURFACE,
  TILT,
  TURN_MS,
  WINE,
} from "./filling-glass-model";
import { useReducedMotion } from "./motion";
import { useTheme } from "./theme";

/**
 * THE APP'S LOADING PICTURE: CELLR's own glass, filling with wine (filling-glass-model.ts). The outline is the splash
 * screen's file and the wine is the inside of that same drawing (`pnpm icons`), so it goes on from the system's splash
 * screen without a jump. It says that something is on its way, never how far it is. Nothing is poured before the
 * outline is on the screen: however slow the start, it begins empty.
 *
 * Light: the same picture of the wine twice behind the outline, each seen through a window: the wine up to its level,
 * and over that edge its surface, an ellipse. The windows sink and tilt and the pictures in them move the other way, so
 * the wine stays in the bowl while its surface moves: transforms only, on the native driver. Under Reduce Motion it is a still, full glass. Decoration: whoever shows it names it.
 */

const turn = new Animated.Value(0, { useNativeDriver: true });
let turning: Animated.CompositeAnimation | null = null;
const pouring = new Pouring({
  start() {
    turn.setValue(0);
    turning = Animated.loop(
      Animated.timing(turn, {
        toValue: 1,
        duration: TURN_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    turning.start();
  },
  stop() {
    turning?.stop();
    turning = null;
  },
});

const follow = (values: readonly number[]) =>
  turn.interpolate({ inputRange: STOPS, outputRange: [...values] });
const lean = (values: readonly number[]) =>
  turn.interpolate({ inputRange: STOPS, outputRange: values.map((v) => `${v}deg`) });
const back = (values: readonly number[]) => values.map((v) => -v);

const drop = { down: follow(DROP), up: follow(back(DROP)) };
const tilt = { there: lean(TILT), back: lean(back(TILT)) };

export function FillingGlass({
  moving = true,
  onDrawn,
}: {
  /** The page it is on is in view. */
  moving?: boolean;
  /** The outline is on the screen, or will never be. */
  onDrawn?: () => void;
}) {
  const { scheme } = useTheme();
  const reduced = useReducedMotion();
  const [drawn, setDrawn] = useState(false);
  const pours = drawn && moving && !reduced;
  // before it is painted, so that the last wait's wine is never seen in this glass
  useLayoutEffect(() => (pours ? pouring.begin() : undefined), [pours]);
  const outline = () => {
    setDrawn(true);
    onDrawn?.();
  };
  const wine = WINE[scheme];
  return (
    <View pointerEvents="none" style={styles.glass}>
      {drawn ? (
        <>
          <Wine colour={wine.body} still={reduced} window={styles.body} within={styles.inBody} />
          <Wine colour={wine.surface} still={reduced} window={styles.oval} within={styles.inOval} />
        </>
      ) : null}
      <Image
        onError={outline}
        onLoad={outline}
        resizeMode="contain"
        source={scheme === "dark" ? dark : light}
        style={styles.picture}
      />
    </View>
  );
}

/** The wine as it is seen through `window`; `still`, full and level. `within` puts the picture back in its place. */
function Wine({
  colour,
  still,
  window,
  within,
}: {
  colour: string;
  still: boolean;
  window: ViewStyle;
  within: ViewStyle;
}) {
  return (
    <Animated.View
      style={[
        styles.surface,
        still ? null : { transform: [{ translateY: drop.down }, { rotate: tilt.there }] },
      ]}
    >
      <View style={window}>
        <Animated.View
          style={[
            styles.square,
            within,
            still ? null : { transform: [{ rotate: tilt.back }, { translateY: drop.up }] },
          ]}
        >
          <Image
            resizeMode="contain"
            source={poured}
            style={[styles.poured, { tintColor: colour }]}
          />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

/** The square a surface turns in, about its middle: wide enough that its ends never come into the glass. */
const SQUARE = 2 * (EMPTY + GLASS / 2);

const styles = StyleSheet.create({
  glass: { width: GLASS, height: GLASS },
  picture: { width: GLASS, height: GLASS },
  // its middle is the middle of the full glass's surface
  surface: {
    position: "absolute",
    left: (GLASS - SQUARE) / 2,
    top: SURFACE - SQUARE / 2,
    width: SQUARE,
    height: SQUARE,
  },
  body: {
    position: "absolute",
    left: 0,
    top: SQUARE / 2,
    width: SQUARE,
    height: SQUARE / 2,
    overflow: "hidden",
  },
  // a radius in percent is taken of the width and of the height, each its own: an ellipse
  oval: {
    position: "absolute",
    left: (SQUARE - OVAL.width) / 2,
    top: (SQUARE - OVAL.height) / 2,
    ...OVAL,
    borderRadius: "50%",
    overflow: "hidden",
  },
  // the same square again in each window, so that turning it back brings its picture to its place exactly
  square: { position: "absolute", width: SQUARE, height: SQUARE },
  inBody: { left: 0, top: -SQUARE / 2 },
  inOval: { left: (OVAL.width - SQUARE) / 2, top: (OVAL.height - SQUARE) / 2 },
  poured: {
    position: "absolute",
    left: (SQUARE - GLASS) / 2,
    top: SQUARE / 2 - SURFACE,
    width: GLASS,
    height: GLASS,
  },
});
