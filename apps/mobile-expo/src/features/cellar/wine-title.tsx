import { Animated, View } from "react-native";
import { GlassFill } from "../../ui/glass";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";

/**
 * The wine's name in the floating bar, between the back button and the page's own, once the name on the page has
 * scrolled under the bar (wine-scroll.ts `titleRise`): it rises into its slot from below, on frosted glass as the round
 * buttons beside it. It moves and never fades, so its glass always draws (ui/glass.tsx), and its slot clips it while it
 * waits. VoiceOver already has the name as the page's title, so this copy is hidden from it.
 */
export function WineTitle({
  text,
  rise,
}: {
  text: string;
  /** Points below its place: MIN_TOUCH out of sight, 0 in place. */
  rise: Animated.AnimatedInterpolation<number>;
}) {
  const styles = useStyles();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.slot}
    >
      <Animated.View style={[styles.pill, { transform: [{ translateY: rise }] }]}>
        <GlassFill radius={radii.pill} />
        <Text maxFontSizeMultiplier={1.4} numberOfLines={1} variant="small" weight="semibold">
          {text}
        </Text>
      </Animated.View>
    </View>
  );
}

/** How far below its place the name waits, out of sight in its slot. */
export const TITLE_SLOT = MIN_TOUCH;

const useStyles = makeStyles(({ colors }) => ({
  slot: {
    flex: 1,
    height: TITLE_SLOT,
    marginHorizontal: space.sm,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  pill: {
    maxWidth: "100%",
    minHeight: 32,
    justifyContent: "center",
    paddingHorizontal: space.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
}));
