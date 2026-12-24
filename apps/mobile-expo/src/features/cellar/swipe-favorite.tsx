import { useEffect, useState, type ReactNode } from "react";
import { Animated, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { Icon } from "../../ui/icon";
import { makeStyles } from "../../ui/theme";
import { feel } from "../places/feel";
import { isArmed, rowAt, SWIPE_AT, SWIPE_SLANT, SWIPE_START } from "./swipe";

/**
 * Swipe a row to the right to star its wine, or to un-star it, as on the web and as Mail does. The heart comes in
 * from the edge with the row; once letting go counts it springs up and the phone taps once, and once more on the way
 * back. The row then springs home either way. Only a shortcut: the heart on the row does the same for a tap and for
 * VoiceOver, so this is hidden from it. A touch that goes up or down is the list's scroll.
 */
export function SwipeFavorite({
  favorite,
  onSwipe,
  reduced,
  children,
}: {
  favorite: boolean;
  /** Null when there is no way to change it now (offline, or a heart is being sent). */
  onSwipe: (() => void) | null;
  reduced: boolean;
  children: ReactNode;
}) {
  const styles = useStyles();
  const [row] = useState(() => new SwipedRow());
  useEffect(() => row.update(onSwipe, reduced), [row, onSwipe, reduced]);
  // What letting go does: a full heart stars it, an empty one takes the star away. Settled when the swipe starts, so
  // the heart does not turn into its opposite while the row springs home.
  const [stars, setStars] = useState(!favorite);
  const pan = usePanGesture({
    runOnJS: true,
    enabled: onSwipe !== null,
    maxPointers: 1,
    activeOffsetX: SWIPE_START,
    failOffsetX: -SWIPE_SLANT,
    failOffsetY: [-SWIPE_SLANT, SWIPE_SLANT],
    onActivate: () => setStars(!favorite),
    onUpdate: (event) => row.follow(event.translationX),
    onDeactivate: (event) => row.letGo(!event.canceled),
  });
  return (
    <View style={styles.clip}>
      <GestureDetector gesture={pan}>
        <Animated.View collapsable={false} style={{ transform: [{ translateX: row.x }] }}>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={styles.behind}
          >
            <Animated.View style={{ opacity: row.hint, transform: [{ scale: row.size }] }}>
              <Icon color="accentFg" name={stars ? "heart.fill" : "heart"} size={26} />
            </Animated.View>
          </View>
          {children}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

/** A row under a finger. Its values move on the native side: nothing is drawn again while it is swiped. */
class SwipedRow {
  readonly x = new Animated.Value(0, { useNativeDriver: true });
  readonly size = new Animated.Value(SMALL, { useNativeDriver: true });
  readonly hint = this.x.interpolate({
    inputRange: [0, SWIPE_AT],
    outputRange: [0.2, 1],
    extrapolate: "clamp",
  });
  private onSwipe: (() => void) | null = null;
  private reduced = false;
  private armed = false;

  readonly update = (onSwipe: (() => void) | null, reduced: boolean) => {
    this.onSwipe = onSwipe;
    this.reduced = reduced;
  };

  follow(dx: number) {
    this.x.setValue(rowAt(dx));
    this.arm(isArmed(dx));
  }

  letGo(meant: boolean) {
    const stars = meant && this.armed;
    this.armed = false;
    if (this.reduced) {
      this.x.setValue(0);
      this.size.setValue(SMALL);
    } else {
      Animated.spring(this.x, { toValue: 0, useNativeDriver: true, ...HOME }).start(
        ({ finished }) => {
          if (finished) this.size.setValue(SMALL);
        },
      );
    }
    if (stars) this.onSwipe?.();
  }

  private arm(armed: boolean) {
    if (armed === this.armed) return;
    this.armed = armed;
    feel("land");
    const toValue = armed ? 1 : SMALL;
    if (this.reduced) this.size.setValue(toValue);
    else Animated.spring(this.size, { toValue, useNativeDriver: true, ...POP }).start();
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
    paddingRight: (SWIPE_AT - 26) / 2,
    backgroundColor: `${colors.accent}26`,
  },
}));
