import { LinearGradient } from "expo-linear-gradient";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { Animated, StyleSheet } from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from "react-native-gesture-handler";
import { useReducedMotion } from "../../ui/motion";
import { makeStyles } from "../../ui/theme";
import { Grip, sheenOf, SWING_BACK, TILT_MAX, TILT_SLANT, TILT_START, type Glass } from "./tilt";

/** Depth for the turn: close enough that the near side grows a little, far enough that the label stays readable. */
const PERSPECTIVE = 700;

/**
 * The bottle on a wine's page, turned by a finger (features/cellar/tilt.ts): drag it sideways and it turns up to
 * TILT_MAX degrees about its upright axis, its label turning with it and light gliding over its glass; let go and it
 * swings back to face the reader. Only a clearly sideways drag takes it, so the page still scrolls from the bottle.
 * The turn runs on the native driver and is still at rest: nothing moves until a finger does. Under Reduce Motion the
 * bottle simply stands. Decoration: VoiceOver reads the wine's name beside it, so the turn adds nothing to read.
 *
 * `children` draws the bottle and is given the turn, for the light on its glass (Sheen).
 */
export function TiltStage({ children }: { children: (turn: Animated.Value) => ReactNode }) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const [turn] = useState(() => new Animated.Value(0));
  const [grip] = useState(() => new Grip());

  // Reduce Motion turned on mid-turn: the bottle stands straight at once
  useLayoutEffect(() => {
    if (!reduced) return;
    turn.stopAnimation();
    turn.setValue(0);
  }, [reduced, turn]);

  const pan = usePanGesture({
    runOnJS: true,
    enabled: !reduced,
    maxPointers: 1,
    activeOffsetX: [-TILT_START, TILT_START],
    failOffsetY: [-TILT_SLANT, TILT_SLANT],
    onActivate: (event) => {
      // a bottle still swinging is caught where it is: it stays there until the native side has said where that is,
      // and then follows the finger on from there
      grip.catch(event.translationX);
      turn.stopAnimation((angle) => grip.caught(angle));
    },
    onUpdate: (event) => {
      const angle = grip.at(event.translationX);
      if (angle !== null) turn.setValue(angle);
    },
    onDeactivate: (event) => {
      Animated.spring(turn, {
        toValue: 0,
        velocity: grip.release(event.translationX, event.velocityX),
        useNativeDriver: true,
        ...SWING_BACK,
      }).start();
    },
  });

  const rotateY = turn.interpolate({
    inputRange: [-TILT_MAX, TILT_MAX],
    outputRange: [`${-TILT_MAX}deg`, `${TILT_MAX}deg`],
  });
  return (
    <GestureHandlerRootView style={styles.root}>
      <GestureDetector gesture={pan}>
        <Animated.View
          collapsable={false}
          style={{ transform: [{ perspective: PERSPECTIVE }, { rotateY }] }}
        >
          {children(turn)}
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

/**
 * The light gliding over a turning bottle's `glass`: a soft white band that stands still facing the reader and
 * slides across as the bottle turns, brightest at the ends of a turn, and a shade on the side turning away; both gone
 * at rest. With `light` false only the shade (a picture that may have a background of its own).
 */
export function Sheen({
  turn,
  glass,
  light = true,
}: {
  turn: Animated.Value;
  glass: Glass;
  light?: boolean;
}) {
  const styles = useStyles();
  const sheen = sheenOf(glass);
  const translateX = turn.interpolate({
    inputRange: sheen.angles,
    outputRange: sheen.travel,
    extrapolate: "clamp",
  });
  const opacity = turn.interpolate({
    inputRange: sheen.fadeAngles,
    outputRange: sheen.opacity,
    extrapolate: "clamp",
  });
  // the right side turns away as the angle grows, the left as it falls
  const duskRight = turn.interpolate({
    inputRange: sheen.duskAngles,
    outputRange: sheen.dusk,
    extrapolate: "clamp",
  });
  const duskLeft = turn.interpolate({
    inputRange: sheen.duskAngles.map((angle) => -angle).reverse(),
    outputRange: [...sheen.dusk].reverse(),
    extrapolate: "clamp",
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.glass,
        {
          left: glass.left,
          top: glass.top,
          width: glass.width,
          height: glass.height,
          borderRadius: glass.radius,
        },
      ]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: duskLeft }]}>
        <LinearGradient
          colors={["#000000", "#00000000"]}
          end={{ x: 0.6, y: 0 }}
          start={{ x: 0, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: duskRight }]}>
        <LinearGradient
          colors={["#00000000", "#000000"]}
          end={{ x: 1, y: 0 }}
          start={{ x: 0.4, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      {light ? (
        <Animated.View
          style={[styles.band, { opacity, width: sheen.band, transform: [{ translateX }] }]}
        >
          <LinearGradient
            colors={["#ffffff00", "#ffffffd9", "#ffffff00"]}
            end={{ x: 1, y: 0 }}
            start={{ x: 0, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const useStyles = makeStyles(() => ({
  root: { flex: 0 },
  glass: { position: "absolute", overflow: "hidden" },
  band: { position: "absolute", top: 0, bottom: 0, left: 0 },
}));
