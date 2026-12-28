import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import dark from "../../assets/splash-icon-dark.png";
import light from "../../assets/splash-icon.png";
import { BOOT, GLASS, PASSES, PASSING, ROOMS, THREAD } from "./boot-model";
import { useAnnounceLongWait } from "./announce";
import { useReducedMotion } from "./motion";
import { Text } from "./text";
import { makeStyles, useTheme } from "./theme";
import { hero, space } from "./tokens";

const EASE_OUT = Easing.bezier(0.2, 0.8, 0.2, 1);

/**
 * THE LAUNCH, the web's boot splash (apps/web/src/ui/boot-splash.tsx): it goes on from the system's own splash screen,
 * with the same glass on the same canvas in the same place, and brings it to life while the app finds out who is
 * signed in and opens their cellar: a warm light breathes behind the glass, light passes along a thread under it, and
 * after a while it says what it is waiting for.
 *
 * It never makes anyone wait: the page is built underneath meanwhile, and the moment there is nothing left to wait
 * for, the scene dissolves over a page that is already there and already takes taps. Under Reduce Motion nothing
 * breathes or passes, and it is gone at once.
 *
 * Who has it says whether it is there (`useCover`), because what is changed under it must not move: see the root.
 */
export function Boot({
  waiting,
  covered,
  label,
  onDrawn,
  onGone,
}: {
  waiting: boolean;
  /** The scene is on the screen: while waiting, and until it has dissolved. */
  covered: boolean;
  /** "Opening your cellar" */
  label: string;
  /** The glass is on the screen, or there is no scene to show: the system's splash screen can go. */
  onDrawn: () => void;
  onGone: () => void;
}) {
  useAnnounceLongWait(label, waiting);
  useEffect(() => {
    if (!waiting) onDrawn();
  }, [waiting, onDrawn]);
  if (!covered) return null;
  return <Scene label={label} onDrawn={onDrawn} onGone={onGone} waiting={waiting} />;
}

/** Whether the launch scene is on the screen, and what to call once it has dissolved. */
export function useCover(waiting: boolean) {
  const [covered, setCovered] = useState(waiting);
  if (waiting && !covered) setCovered(true); // signing in opens a cellar too
  return { covered: covered || waiting, uncover: () => setCovered(false) };
}

function Scene({
  waiting,
  label,
  onDrawn,
  onGone,
}: {
  waiting: boolean;
  label: string;
  onDrawn: () => void;
  onGone: () => void;
}) {
  const styles = useStyles();
  const { colors, scheme } = useTheme();
  const reduced = useReducedMotion();
  const room = ROOMS[scheme];
  const [shown] = useState(() => new Animated.Value(1));
  const [lit] = useState(() => new Animated.Value(0));
  const [breath] = useState(() => new Animated.Value(0));
  const [thread] = useState(() => new Animated.Value(0));
  const [passing] = useState(() => new Animated.Value(0));
  const [words] = useState(() => new Animated.Value(0));

  // What comes in while there is something to wait for. All of it stops with the waiting.
  useEffect(() => {
    if (!waiting) return;
    const come = (value: Animated.Value, duration: number, delay = 0) =>
      Animated.timing(value, {
        toValue: 1,
        duration: reduced ? 0 : duration,
        delay,
        easing: EASE_OUT,
        useNativeDriver: true,
      });
    const all = [
      come(lit, BOOT.room),
      come(thread, BOOT.lineIn, BOOT.lineAfter),
      come(words, BOOT.wordsIn, BOOT.wordsAfter),
    ];
    if (!reduced) {
      const breathe = (toValue: number) =>
        Animated.timing(breath, {
          toValue,
          duration: BOOT.breath,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        });
      all.push(
        Animated.loop(Animated.sequence([breathe(1), breathe(0)])),
        Animated.loop(
          Animated.timing(passing, {
            toValue: 1,
            duration: BOOT.sweep,
            easing: Easing.bezier(0.45, 0, 0.25, 1),
            useNativeDriver: true,
          }),
        ),
      );
    }
    for (const animation of all) animation.start();
    return () => {
      for (const animation of all) animation.stop();
    };
  }, [waiting, reduced, lit, breath, thread, passing, words]);

  // Nothing left to wait for: it dissolves over the page. Waiting again meanwhile brings it back whole.
  useEffect(() => {
    if (waiting) {
      shown.setValue(1);
      return;
    }
    const dissolve = Animated.timing(shown, {
      toValue: 0,
      duration: reduced ? 0 : BOOT.dissolve,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    });
    dissolve.start(({ finished }) => {
      if (finished) onGone();
    });
    return () => dissolve.stop();
    // onGone only sets state: a new function each render must not start the dissolving again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, reduced, shown]);

  return (
    <Animated.View
      accessibilityElementsHidden={!waiting}
      accessibilityViewIsModal={waiting}
      importantForAccessibility={waiting ? "yes" : "no-hide-descendants"}
      pointerEvents={waiting ? "auto" : "none"}
      style={[styles.cover, { opacity: shown }]}
    >
      <View accessibilityLabel={label} accessible style={StyleSheet.absoluteFill}>
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundImage: room.room, opacity: lit }]}
        />
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: lit }]}>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundImage: room.glow,
                opacity: breath.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }),
              },
            ]}
          />
        </Animated.View>
        <View style={styles.middle}>
          <Animated.Image
            onError={onDrawn}
            onLoad={onDrawn}
            resizeMode="contain"
            source={scheme === "dark" ? dark : light}
            style={[
              styles.glass,
              // it comes a little towards you as the room opens
              {
                transform: [
                  {
                    scale: reduced
                      ? 1
                      : shown.interpolate({ inputRange: [0, 1], outputRange: [1.08, 1] }),
                  },
                ],
              },
            ]}
          />
        </View>
        <View style={styles.under}>
          <Animated.View style={[styles.thread, { backgroundColor: room.thread, opacity: thread }]}>
            {reduced ? null : (
              <Animated.View
                style={[
                  styles.passing,
                  {
                    transform: [
                      {
                        translateX: passing.interpolate({
                          inputRange: [0, 1],
                          outputRange: [...PASSES],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <Passing colour={scheme === "dark" ? hero.gold : colors.accentFg} />
              </Animated.View>
            )}
          </Animated.View>
          <Animated.View style={{ opacity: words }}>
            <Text style={[styles.words, { color: room.words }]} variant="micro" weight="medium">
              {label}
            </Text>
          </Animated.View>
        </View>
      </View>
    </Animated.View>
  );
}

/** The light on the thread: strongest in its middle, nothing at its ends. */
function Passing({ colour }: { colour: string }) {
  return (
    <LinearGradient
      colors={[`${colour}00`, colour, `${colour}00`]}
      end={{ x: 1, y: 0 }}
      start={{ x: 0, y: 0 }}
      style={StyleSheet.absoluteFill}
    />
  );
}

const useStyles = makeStyles(({ colors }) => ({
  cover: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.canvas,
  },
  middle: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  glass: { width: GLASS, height: GLASS },
  under: {
    position: "absolute",
    top: "50%",
    left: space.xl,
    right: space.xl,
    marginTop: GLASS / 2 + space.xl,
    alignItems: "center",
    gap: space.xl,
  },
  thread: { width: THREAD, height: 1, overflow: "hidden" },
  passing: { width: PASSING, height: 1 },
  words: { letterSpacing: 2.9, textTransform: "uppercase", textAlign: "center" },
}));
