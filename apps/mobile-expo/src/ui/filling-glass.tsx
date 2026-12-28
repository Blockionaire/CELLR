import { useEffect } from "react";
import { Animated, Easing, Image, StyleSheet, View } from "react-native";
import dark from "../../assets/splash-icon-dark.png";
import light from "../../assets/splash-icon.png";
import poured from "../../assets/splash-wine.png";
import { GLASS } from "./boot-model";
import {
  DROP,
  EMPTY,
  FAR,
  NEAR,
  Pouring,
  STOPS,
  SURFACE,
  TURN_MS,
  WINE,
} from "./filling-glass-model";
import { useReducedMotion } from "./motion";
import { useTheme } from "./theme";

/**
 * THE APP'S LOADING PICTURE: CELLR's own glass, filling with wine (filling-glass-model.ts). The outline is the splash
 * screen's file and the wine is the inside of that same drawing (`pnpm icons`), so it goes on from the system's splash
 * screen without a jump. It says that something is on its way, never how far it is.
 *
 * Light: two pictures behind the outline, each seen through a window whose upper edge is the surface. The window sinks
 * and tilts and its picture moves the other way, so the wine stays in the bowl while its surface moves: transforms
 * only, on the native driver. Under Reduce Motion it is a still, full glass. Decoration: whoever shows it names it.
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
const tilt = (values: readonly number[]) =>
  turn.interpolate({ inputRange: STOPS, outputRange: values.map((v) => `${v}deg`) });
const back = (values: readonly number[]) => values.map((v) => -v);

const drop = { down: follow(DROP), up: follow(back(DROP)) };
const near = { there: tilt(NEAR), back: tilt(back(NEAR)) };
const far = { there: tilt(FAR), back: tilt(back(FAR)) };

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
  const pours = moving && !reduced;
  useEffect(() => (pours ? pouring.begin() : undefined), [pours]);
  const wine = WINE[scheme];
  return (
    <View pointerEvents="none" style={styles.glass}>
      {reduced ? null : <Wine colour={wine.far} tilt={far} />}
      <Wine colour={wine.near} tilt={reduced ? null : near} />
      <Image
        onError={onDrawn}
        onLoad={onDrawn}
        resizeMode="contain"
        source={scheme === "dark" ? dark : light}
        style={styles.picture}
      />
    </View>
  );
}

/** The wine up to its surface; without a `tilt`, full and level. */
function Wine({ colour, tilt }: { colour: string; tilt: typeof near | null }) {
  return (
    <Animated.View
      style={[
        styles.surface,
        tilt ? { transform: [{ translateY: drop.down }, { rotate: tilt.there }] } : null,
      ]}
    >
      <View style={styles.window}>
        <Animated.View
          style={[
            styles.behind,
            tilt ? { transform: [{ rotate: tilt.back }, { translateY: drop.up }] } : null,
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
  window: {
    position: "absolute",
    left: 0,
    top: SQUARE / 2,
    width: SQUARE,
    height: SQUARE / 2,
    overflow: "hidden",
  },
  // the same square again, so that turning it back brings its picture to its place exactly
  behind: { position: "absolute", left: 0, top: -SQUARE / 2, width: SQUARE, height: SQUARE },
  poured: {
    position: "absolute",
    left: (SQUARE - GLASS) / 2,
    top: SQUARE / 2 - SURFACE,
    width: GLASS,
    height: GLASS,
  },
});
