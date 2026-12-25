import { useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { Animated, View } from "react-native";
import {
  GestureDetector,
  usePanGesture,
  type PanGestureConfig,
} from "react-native-gesture-handler";
import { Icon } from "../../ui/icon";
import { makeStyles } from "../../ui/theme";
import { feel } from "../places/feel";
import { ROW_AT, Swipe, SWIPE_SLANT, SWIPE_START, type SwipeView } from "./swipe";

/**
 * Swipe a row to the right to star its wine, or to un-star it, as on the web and as Mail does. The heart comes in
 * from the edge with the row; once letting go counts it springs up and the phone taps once, and once more on the way
 * back. The row then springs home either way. Under Reduce Motion the row stays where it is and the heart is simply
 * there, on its start, while letting go counts. What is sent and when is `Swipe`'s (swipe.ts). Only a shortcut: the
 * heart on the row does the same for a tap and for VoiceOver, so this is hidden from it. A touch that goes up or down
 * is the list's scroll.
 */
export function SwipeFavorite({
  favorite,
  onSwipe,
  reduced,
  children,
}: {
  favorite: boolean;
  /** Sends the new value. Null when there is no way to change it now (offline, or a heart is being sent). */
  onSwipe: ((on: boolean) => void) | null;
  reduced: boolean;
  children: ReactNode;
}) {
  const styles = useStyles();
  // What letting go does: a full heart stars it, an empty one takes the star away. Settled when the swipe starts, so
  // the heart does not turn into its opposite under the finger or while the row springs home.
  const [stars, setStars] = useState(!favorite);
  const [row] = useState(() => new SwipedRow(setStars));
  const [swipe] = useState(() => new Swipe(row, { favorite, onSwipe, reduced }));
  useLayoutEffect(
    () => swipe.update({ favorite, onSwipe, reduced }),
    [swipe, favorite, onSwipe, reduced],
  );
  // The same object while nothing in it changes: the handler sends a new one to the native side, for every row.
  const enabled = onSwipe !== null;
  const gesture = useMemo<PanGestureConfig>(
    () => ({
      runOnJS: true,
      enabled,
      maxPointers: 1,
      activeOffsetX: SWIPE_START,
      failOffsetX: -SWIPE_SLANT,
      failOffsetY: [-SWIPE_SLANT, SWIPE_SLANT],
      onBegin: (event) => swipe.begin(event),
      onActivate: (event) => swipe.activate(event),
      onUpdate: (event) => swipe.move(event),
      onDeactivate: (event) => swipe.end(event),
    }),
    [enabled, swipe],
  );
  const pan = usePanGesture(gesture);
  return (
    <View style={styles.clip}>
      <GestureDetector gesture={pan}>
        <Animated.View
          collapsable={false}
          style={reduced ? null : { transform: [{ translateX: row.x }] }}
        >
          <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={reduced ? [styles.mark, { opacity: row.marked }] : styles.behind}
          >
            <Animated.View
              style={reduced ? null : { opacity: row.hint, transform: [{ scale: row.size }] }}
            >
              <Icon color="accentFg" name={stars ? "heart.fill" : "heart"} size={26} />
            </Animated.View>
          </Animated.View>
          {children}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

/** The row on screen. Its values move on the native side: nothing is drawn again while it is swiped. */
class SwipedRow implements SwipeView {
  readonly x = new Animated.Value(0, { useNativeDriver: true });
  readonly size = new Animated.Value(SMALL, { useNativeDriver: true });
  readonly marked = new Animated.Value(0, { useNativeDriver: true });
  readonly hint = this.x.interpolate({
    inputRange: [0, ROW_AT],
    outputRange: [0.2, 1],
    extrapolate: "clamp",
  });
  readonly take: (on: boolean) => void;

  constructor(show: (on: boolean) => void) {
    this.take = (on) => {
      // a second swipe may start while the row still springs home from the first
      this.size.setValue(SMALL);
      show(on);
    };
  }

  move(x: number) {
    this.x.setValue(x);
  }

  arm(armed: boolean) {
    feel("land");
    const toValue = armed ? 1 : SMALL;
    Animated.spring(this.size, { toValue, useNativeDriver: true, ...POP }).start();
  }

  mark(armed: boolean) {
    feel("land");
    this.marked.setValue(armed ? 1 : 0);
  }

  home() {
    this.marked.setValue(0);
    Animated.spring(this.x, { toValue: 0, useNativeDriver: true, ...HOME }).start(
      ({ finished }) => {
        if (finished) this.size.setValue(SMALL);
      },
    );
  }

  still() {
    this.x.setValue(0);
    this.size.setValue(SMALL);
    this.marked.setValue(0);
  }
}

/** The heart before letting go counts. */
const SMALL = 0.8;
/** The web's `snap` for what springs home, and a small overshoot for the heart. */
const HOME = { stiffness: 420, damping: 34, mass: 1 } as const;
const POP = { speed: 30, bounciness: 12 } as const;

/** Wider than a row ever moves, so that its own edge never shows. */
const BEHIND = 240;

const useStyles = makeStyles(({ colors }) => ({
  clip: { overflow: "hidden" },
  // before the row's own start, so it comes in with the row and never lies under it
  behind: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: -BEHIND,
    width: BEHIND,
    alignItems: "flex-end",
    justifyContent: "center",
    paddingRight: (ROW_AT - 26) / 2,
    backgroundColor: `${colors.accent}26`,
  },
  // over the row's own start, which stays where it is
  mark: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: ROW_AT,
    zIndex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderRightWidth: 1,
    borderRightColor: colors.accentFg,
  },
}));
