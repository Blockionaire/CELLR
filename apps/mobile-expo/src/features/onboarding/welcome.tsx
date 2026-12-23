import type { WineType } from "@cellr/domain";
import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import { BottleGlyph } from "../../ui/bottle";
import { Glow } from "../../ui/glow";
import { Text } from "../../ui/text";
import { hero, radii, space } from "../../ui/tokens";

/** Three of CELLR's bottles, as on the web's welcome: a red, a white and a sparkling, the middle one tallest. */
const BOTTLES: readonly { type: WineType; height: number }[] = [
  { type: "white", height: 112 },
  { type: "red", height: 136 },
  { type: "sparkling", height: 120 },
];

/**
 * The first step's heading on the web's deep-wine card (`--hero-*`, the same in both appearances), with the step
 * line in gold and three drawn bottles standing in candlelight. The bottles are decorative; the words are the
 * heading.
 */
export function Welcome({ step, title }: { step: string; title: string }) {
  return (
    <LinearGradient
      colors={[hero.from, hero.to]}
      end={{ x: 1, y: 1 }}
      start={{ x: 0, y: 0 }}
      style={styles.card}
    >
      <Glow
        cx={0.5}
        cy={0.8}
        rx={0.7}
        ry={0.6}
        stops={[
          { offset: 0, color: "rgb(255, 214, 170)", opacity: 0.24 },
          { offset: 0.7, color: "rgb(255, 214, 170)", opacity: 0 },
        ]}
      />
      <View style={styles.words}>
        <Text style={styles.gold} variant="caption" weight="semibold">
          {step}
        </Text>
        <Text accessibilityRole="header" style={styles.ink} variant="display">
          {title}
        </Text>
      </View>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={styles.bottles}
      >
        {BOTTLES.map((bottle) => (
          <BottleGlyph height={bottle.height} key={bottle.type} type={bottle.type} />
        ))}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: "hidden",
    borderRadius: radii.card,
    borderCurve: "continuous",
    padding: space.xl,
    gap: space.lg,
  },
  words: { gap: space.xs },
  gold: { color: hero.gold, letterSpacing: 1.6, textTransform: "uppercase" },
  ink: { color: hero.ink },
  bottles: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
    gap: space.md,
  },
});
