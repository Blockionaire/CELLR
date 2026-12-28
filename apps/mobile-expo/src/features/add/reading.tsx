import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { useAnnounce } from "../../ui/announce";
import { useReducedMotion } from "../../ui/motion";
import { Text } from "../../ui/text";
import { hero, radii, space } from "../../ui/tokens";
import type { Translate } from "./copy";

/** The web's `.reading-line` (globals.css): 1.6 s from side to side, for as long as it takes. */
const SWEEP_MS = 1_600;
const LINE = 64;
const LIGHT = LINE * 0.45;

/** A gold hairline with light passing along it; a still one under Reduce Motion. Decoration: words say what it means. */
export function ReadingLine() {
  const reduced = useReducedMotion();
  const [sweep] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.timing(sweep, {
        toValue: 1,
        duration: SWEEP_MS,
        easing: Easing.bezier(0.45, 0, 0.25, 1),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      sweep.setValue(0);
    };
  }, [reduced, sweep]);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.line}
    >
      {reduced ? (
        <View style={styles.still} />
      ) : (
        <Animated.View
          style={[
            styles.light,
            {
              transform: [
                {
                  translateX: sweep.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-LIGHT, LINE],
                  }),
                },
              ],
            },
          ]}
        >
          <LinearGradient
            colors={[`${hero.gold}00`, hero.gold, `${hero.gold}00`]}
            end={{ x: 1, y: 0.5 }}
            start={{ x: 0, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}
    </View>
  );
}

/**
 * The label being read, as on the web: the photo just taken pops in on the deep wine, over the gold line, with what is
 * happening in words under it. The same in both appearances.
 */
export function ReadingPhoto({ uri, t }: { uri: string; t: Translate }) {
  const reduced = useReducedMotion();
  const [pop] = useState(() => new Animated.Value(0));
  useAnnounce(t("scan.reading"));
  useEffect(() => {
    if (reduced) return pop.setValue(1);
    const spring = Animated.spring(pop, {
      toValue: 1,
      stiffness: 300,
      damping: 26,
      mass: 1,
      useNativeDriver: true,
    });
    spring.start();
    return () => spring.stop();
  }, [pop, reduced]);
  return (
    <LinearGradient colors={[hero.from, hero.to]} style={styles.stage}>
      <Animated.View
        style={{
          opacity: pop.interpolate({
            inputRange: [0, 0.4],
            outputRange: [0, 1],
            extrapolate: "clamp",
          }),
          transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }],
        }}
      >
        <Image
          accessibilityLabel={t("scan.photoAlt")}
          accessible
          cachePolicy="none"
          contentFit="cover"
          source={{ uri }}
          style={styles.photo}
        />
      </Animated.View>
      <ReadingLine />
      <View style={styles.words}>
        <Text style={styles.ink} variant="headline">
          {t("scan.reading")}
        </Text>
        <Text style={[styles.ink, styles.quiet]} variant="small">
          {t("scan.readingHint")}
        </Text>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  line: {
    width: LINE,
    height: 2,
    borderRadius: 1,
    overflow: "hidden",
    backgroundColor: "rgba(227, 194, 133, 0.22)",
  },
  still: { flex: 1, backgroundColor: hero.gold, opacity: 0.6 },
  light: { width: LIGHT, height: 2 },
  stage: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.xl,
    padding: space.xl,
    borderRadius: radii.sheet,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  photo: {
    width: 216,
    height: 288,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.2)",
  },
  words: { alignItems: "center", gap: space.xs },
  ink: { color: hero.ink, textAlign: "center" },
  quiet: { opacity: 0.8 },
});
