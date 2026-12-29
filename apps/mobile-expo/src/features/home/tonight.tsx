import { formatVintage, type CellarItem } from "@cellr/domain";
import { LinearGradient } from "expo-linear-gradient";
import { useLayoutEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { Glow } from "../../ui/glow";
import { Icon } from "../../ui/icon";
import { useLargeText } from "../../ui/large-text";
import { useReducedMotion } from "../../ui/motion";
import { Press } from "../../ui/press";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, durations, hero, radii, space, spacing } from "../../ui/tokens";
import type { PictureToken } from "../cellar/image-source";
import { BottlePortrait } from "../cellar/portrait";
import { useWineFlight } from "../cellar/wine-flight";
import { feel } from "../places/feel";
import { phaseColour, phaseWord, pickWhy, type Translate } from "./copy";
import {
  BOTTLE_FROM,
  drawnPicks,
  entrances,
  LEAN,
  SET_DOWN,
  TOUCHDOWN_MS,
  WORDS_FROM,
  wordsHeight,
} from "./tonight-motion";

/** The gold pill's ink on the hero (the web's `text-[#2b0b14]`). */
const GOLD_INK = "#2b0b14";
const HERO_BOTTLE = 216;
/** The bottle's place: taller than the card by `RISE`. */
const BOTTLE_BOX = { width: 112, height: 240, rise: 36 } as const;
/** The words are at least as tall as the bottle reaches down, so the buttons always lie below its foot. */
const LEAST_WORDS = BOTTLE_BOX.height - BOTTLE_BOX.rise - spacing.card - space.lg;

/**
 * Tonight, as the web's TonightPick: one bottle of the household's own cellar on the deep-wine card that is the same
 * in both appearances, the bottle itself standing taller than the card in its candlelight, and why it is put forward
 * (where it is in its window, that window, how many are left). The server's suggestions, best first; "Something
 * else" walks through them: the words slide in and the next bottle is set down on its foot, which the hand feels.
 * `scrolled` is how far the page has scrolled: the bottle leans with it, very slightly. The rules and numbers are in
 * tonight-motion.ts; under Reduce Motion nothing moves. The web's "Help me choose" (the Sommelier) is not in v1.
 */
export function Tonight({
  picks,
  base,
  accessToken,
  scrolled,
  onOpen,
  t,
}: {
  picks: CellarItem[];
  base: string;
  accessToken: PictureToken | null;
  scrolled: Animated.Value;
  onOpen: (vintageId: string) => void;
  t: Translate;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const [turn, setTurn] = useState(0);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const current = turn % picks.length;
  const pick = picks[current]!;
  const { words, fade, drop, clear } = useEntrance(pick.vintageId, turn);
  const measured = (id: string, height: number) =>
    setHeights((old) => (old[id] === height ? old : { ...old, [id]: height }));
  // the bottle on the card flies to the wine page's stage (features/cellar/wine-flight.tsx)
  const { ref: flightRef, style: inFlight, launch } = useWineFlight(pick, base, accessToken);
  const view = () => {
    launch(
      <BottlePortrait
        accessToken={accessToken}
        base={base}
        height={HERO_BOTTLE}
        pool={false}
        wine={pick}
      />,
    );
    onOpen(pick.vintageId);
  };
  const ids = picks.map((p) => p.vintageId);

  return (
    <View style={styles.tonight}>
      <LinearGradient
        colors={[hero.from, hero.to]}
        end={{ x: 1, y: 1 }}
        start={{ x: 0, y: 0 }}
        style={styles.hero}
      >
        {/* candlelight where the bottle stands */}
        <Glow
          cx={0.85}
          cy={0.3}
          rx={0.6}
          ry={0.8}
          stops={[
            { offset: 0, color: "rgb(255, 214, 170)", opacity: 0.22 },
            { offset: 0.7, color: "rgb(255, 214, 170)", opacity: 0 },
          ]}
        />
        {/* The place is as tall as the longest suggestion: the others are laid out too, unseen and unread. */}
        <View
          style={[
            large ? styles.wordsUnder : styles.words,
            { minHeight: wordsHeight(heights, ids, large ? 0 : LEAST_WORDS) },
          ]}
        >
          <Animated.View
            style={{
              opacity: words,
              transform: [
                {
                  translateY: words.interpolate({
                    inputRange: [0, 1],
                    outputRange: [WORDS_FROM, 0],
                  }),
                },
              ],
            }}
          >
            <PickWords onHeight={measured} pick={pick} t={t} />
          </Animated.View>
          {picks
            .filter((other) => other.vintageId !== pick.vintageId)
            .map((other) => (
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                key={other.vintageId}
                pointerEvents="none"
                style={styles.unseenWords}
              >
                <PickWords onHeight={measured} pick={other} spacer t={t} />
              </View>
            ))}
        </View>
        <View style={styles.heroActions}>
          <Press
            accessibilityHint={t("mobile.home.tonightHint")}
            accessibilityRole="button"
            onPress={view}
            style={styles.gold}
          >
            <Text style={styles.goldLabel} variant="small" weight="semibold">
              {t("home.pickView")}
            </Text>
            <Icon name="chevron.right" size={12} tint={GOLD_INK} weight="semibold" />
          </Press>
          {picks.length > 1 ? (
            <Press
              accessibilityHint={t("home.pickOtherLabel")}
              accessibilityRole="button"
              hitSlop={4}
              onPress={() => {
                clear();
                setTurn((n) => n + 1);
              }}
              style={styles.other}
            >
              <Text style={styles.otherLabel} variant="small" weight="medium">
                {t("home.pickOther")}
              </Text>
            </Press>
          ) : null}
        </View>
      </LinearGradient>

      {/* the bottle itself: decoration that is also a way in (the button says where it leads) */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="box-none"
        style={styles.heroBottle}
      >
        <Glow
          cy={0.55}
          stops={[
            { offset: 0, color: "rgb(255, 226, 178)", opacity: 0.26 },
            { offset: 0.55, color: "rgb(255, 226, 178)", opacity: 0.08 },
            { offset: 1, color: "rgb(255, 226, 178)", opacity: 0 },
          ]}
          style={styles.heroHalo}
        />
        <FloorShadow drop={drop} fade={fade} />
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.stand,
            {
              transform: [
                {
                  rotate: scrolled.interpolate({
                    inputRange: [...LEAN.scrolled],
                    outputRange: LEAN.degrees.map((d) => `${d}deg`),
                    extrapolate: "clamp",
                  }),
                },
              ],
            },
          ]}
        >
          <Press accessible={false} onPress={view} style={styles.stand}>
            <Animated.View
              style={[
                styles.stand,
                {
                  opacity: fade,
                  transform: [
                    {
                      translateY: drop.interpolate({
                        inputRange: [0, 1],
                        outputRange: [BOTTLE_FROM.y, 0],
                      }),
                    },
                    {
                      rotate: drop.interpolate({
                        inputRange: [0, 1],
                        outputRange: [`${BOTTLE_FROM.degrees}deg`, "0deg"],
                      }),
                    },
                  ],
                },
              ]}
            >
              {drawnPicks(turn, picks.length).map((i) => (
                <View
                  key={picks[i]!.vintageId}
                  style={[styles.bottle, i === current ? null : styles.unseen]}
                >
                  <View
                    collapsable={false}
                    ref={i === current ? flightRef : undefined}
                    style={i === current ? inFlight : null}
                  >
                    <BottlePortrait
                      accessToken={accessToken}
                      base={base}
                      height={HERO_BOTTLE}
                      pool={false}
                      wine={picks[i]!}
                    />
                  </View>
                </View>
              ))}
            </Animated.View>
          </Press>
        </Animated.View>
      </View>
    </View>
  );
}

/**
 * The three values that move when the bottle on the card changes: `words` (0 to 1), `fade` (the bottle's opacity) and
 * `drop` (0 above the floor, 1 on it). `clear` empties the card at the tap, so the old bottle is never seen in the new
 * one's place. All on the native driver.
 */
function useEntrance(id: string, turn: number) {
  const reduced = useReducedMotion();
  const [words] = useState(() => new Animated.Value(1));
  const [drop] = useState(() => new Animated.Value(1));
  const [fade] = useState(() => new Animated.Value(entrances.seen(id) ? 1 : 0));
  const turnShown = useRef(turn);

  useLayoutEffect(() => {
    const turned = turnShown.current !== turn;
    turnShown.current = turn;
    const entrance = entrances.arrive(id, { turned, reduced });
    if (entrance === "still") {
      for (const value of [words, drop, fade]) value.setValue(1);
      return;
    }
    if (entrance === "fade") {
      words.setValue(1);
      drop.setValue(1);
      fade.setValue(0);
      Animated.timing(fade, {
        toValue: 1,
        duration: durations.base,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start();
      return;
    }
    for (const value of [words, drop, fade]) value.setValue(0);
    Animated.parallel([
      Animated.timing(words, {
        toValue: 1,
        duration: durations.base,
        // the web's --ease-out
        easing: Easing.bezier(0.2, 0.8, 0.2, 1),
        useNativeDriver: true,
      }),
      Animated.timing(fade, { toValue: 1, duration: durations.quick, useNativeDriver: true }),
      Animated.spring(drop, { toValue: 1, useNativeDriver: true, ...SET_DOWN }),
    ]).start();
    const touchdown = setTimeout(() => feel("land"), TOUCHDOWN_MS);
    return () => clearTimeout(touchdown);
  }, [drop, fade, id, reduced, turn, words]);

  const clear = () => {
    if (reduced) return;
    for (const value of [words, drop, fade]) value.setValue(0);
  };
  return { words, fade, drop, clear };
}

/**
 * The bottle's shadow on the floor, as the web's hero draws it: a dark one where the foot touches, under a wider,
 * softer one. While a bottle comes down it is wider and fainter, and gathers under the foot as it lands.
 */
function FloorShadow({ drop, fade }: { drop: Animated.Value; fade: Animated.Value }) {
  const styles = useStyles();
  return (
    <Animated.View pointerEvents="none" style={[styles.floor, { opacity: fade }]}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: drop.interpolate({
              inputRange: [0, 1],
              outputRange: [0.35, 1],
              extrapolate: "clamp",
            }),
            transform: [
              { scaleX: drop.interpolate({ inputRange: [0, 1], outputRange: [1.25, 1] }) },
            ],
          },
        ]}
      >
        <Glow
          stops={[
            { offset: 0, color: "#000000", opacity: 0.5 },
            { offset: 0.5, color: "#000000", opacity: 0.24 },
            { offset: 1, color: "#000000", opacity: 0 },
          ]}
        />
        <Glow
          stops={[
            { offset: 0, color: "#000000", opacity: 0.6 },
            { offset: 1, color: "#000000", opacity: 0 },
          ]}
          style={styles.contact}
        />
      </Animated.View>
    </Animated.View>
  );
}

/**
 * A suggestion in words: whose wine, which, its year, and why now. As a `spacer` it only takes up its room: it is not
 * said when it appears.
 */
function PickWords({
  pick,
  spacer = false,
  onHeight,
  t,
}: {
  pick: CellarItem;
  spacer?: boolean;
  onHeight: (vintageId: string, height: number) => void;
  t: Translate;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const { colors } = useTheme();
  const phase = phaseWord(t, pick.drink);
  return (
    <View
      accessible={!spacer}
      onLayout={(e) => onHeight(pick.vintageId, e.nativeEvent.layout.height)}
      style={styles.pick}
    >
      <Text style={[styles.heroEyebrow, { color: hero.gold }]} variant="caption" weight="medium">
        {t("home.heroEyebrow")}
      </Text>
      <Text numberOfLines={large ? 0 : 1} style={styles.heroProducer} variant="caption">
        {pick.producer}
      </Text>
      {/* Live: "Something else" brings another bottle, and VoiceOver hears which. */}
      <Text
        accessibilityLiveRegion={spacer ? "none" : "polite"}
        numberOfLines={large ? 0 : 3}
        style={[styles.heroName, { color: hero.ink }]}
        variant="display"
      >
        {pick.wineName}
      </Text>
      <Text serif style={{ color: hero.gold }} variant="title">
        {formatVintage(pick.year)}
      </Text>
      <View style={styles.why}>
        {phase ? (
          <View
            style={[styles.heroDot, { backgroundColor: colors[phaseColour(pick.drink.phase)] }]}
          />
        ) : null}
        <Text style={[styles.flex, styles.heroWhy]} variant="small">
          {pickWhy(t, pick)}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  flex: { flex: 1 },
  tonight: { marginTop: BOTTLE_BOX.rise },
  hero: {
    borderRadius: radii.sheet,
    borderCurve: "continuous",
    overflow: "hidden",
    padding: spacing.card,
    gap: space.lg,
  },
  words: { marginRight: BOTTLE_BOX.width },
  // large text: under the bottle's foot, over the whole width of the card
  wordsUnder: { marginTop: LEAST_WORDS + space.lg + space.sm },
  unseen: { opacity: 0 },
  unseenWords: { position: "absolute", top: 0, left: 0, right: 0, opacity: 0 },
  pick: { gap: space.xxs },
  heroEyebrow: { letterSpacing: 2.2, textTransform: "uppercase" },
  heroProducer: {
    color: hero.ink,
    opacity: 0.75,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    marginTop: space.xs,
  },
  heroName: { fontSize: 32, lineHeight: 34 },
  why: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: space.sm },
  heroWhy: { color: hero.ink, opacity: 0.9 },
  heroDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "rgba(247, 238, 221, 0.4)",
  },
  heroActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.lg },
  gold: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.lg + space.xs,
    borderRadius: radii.pill,
    backgroundColor: hero.gold,
  },
  goldLabel: { color: GOLD_INK },
  other: { minHeight: MIN_TOUCH, justifyContent: "center" },
  otherLabel: {
    color: hero.ink,
    textDecorationLine: "underline",
    textDecorationColor: "rgba(247, 238, 221, 0.4)",
  },
  heroBottle: {
    position: "absolute",
    top: -BOTTLE_BOX.rise,
    right: space.sm,
    width: BOTTLE_BOX.width,
    height: BOTTLE_BOX.height,
  },
  heroHalo: { left: -28, right: -28, top: "10%", bottom: "2%" },
  // everything that moves the bottle pivots on its foot
  stand: { width: "100%", height: "100%", transformOrigin: "50% 100%" },
  bottle: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  // 18 high around the foot, which the drawn bottle has 3 points above its box's bottom
  floor: { position: "absolute", left: space.sm, right: space.sm, bottom: -6, height: 18 },
  contact: { left: "28%", right: "28%", top: 5, bottom: 5 },
}));
